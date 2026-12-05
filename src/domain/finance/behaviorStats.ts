import { addDays, endOfDay, getDay, startOfDay } from 'date-fns';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import type { BudgetCycleWindow } from './budgetCycle';
import { entryMatchesAnyTag, getEntryCategoryAmounts } from './ledgerSelectors';

export interface WeekdayStat {
  dayIndex: number; // 1=T2..7=CN
  label: string;
  totalAmount: number;
  occurrencesInCycle: number;
  averageAmount: number; // Chỉ chia cho số ngày ĐÃ DIỄN RA thực tế trong chu kỳ!
  medianAmount: number;  // Trung vị chống nhiễu ngày đột biến (không bị pha loãng bởi ngày tương lai!)
  txCount: number;
}

export interface TimeOfDayStat {
  slot: string;
  rangeLabel: string;
  amount: number;
  count: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Phân tích Hành vi theo Thứ (Trung bình + Trung vị) & 5 Khung giờ trong ngày (Trị triệt để P1-06!):
 * - CHỈ lặp các ngày đã diễn ra trong `[max(cycleStart, effectiveEpoch), min(cycleEnd, todayEnd)]`
 * - Dùng `date-fns/addDays` an toàn tuyệt đối với DST!
 */
export function buildBehaviorAndTimeOfDay(params: {
  entries: LedgerEntry[];
  accountMap: ReadonlyMap<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  excludeFixed: boolean;
  excludedEventTags?: ReadonlySet<string>;
  ledgerEpoch?: number;
  now?: Date;
}): {
  weekdays: WeekdayStat[];
  peakDay: WeekdayStat | null;
  timeOfDay: TimeOfDayStat[];
  smallTxCount: number;
  smallTxTotal: number;
} {
  const {
    entries,
    accountMap,
    cycleWindow,
    excludeFixed,
    excludedEventTags,
    ledgerEpoch,
    now = new Date(),
  } = params;
  const labels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  const activeEntries = entries.filter((e) => e.deletedAt === null);
  const earliestEntryMs = activeEntries.reduce(
    (min, e) => (e.occurredAt < min ? e.occurredAt : min),
    Number.POSITIVE_INFINITY
  );
  const rawEpoch =
    ledgerEpoch !== undefined
      ? Math.min(ledgerEpoch, earliestEntryMs)
      : earliestEntryMs;
  const effectiveEpochStart = Number.isFinite(rawEpoch)
    ? startOfDay(new Date(rawEpoch)).getTime()
    : cycleWindow.startMs;

  const cycleStartDate = startOfDay(new Date(cycleWindow.startMs));
  const todayEndMs = endOfDay(now).getTime();
  const effectiveEndMs =
    cycleWindow.status === 'FUTURE'
      ? cycleWindow.startMs - 1
      : cycleWindow.status === 'PAST'
        ? cycleWindow.endMs
        : Math.min(cycleWindow.endMs, todayEndMs);

  const occurrences = new Array<number>(7).fill(0);
  const dailyTotalsByDow: Array<Map<number, number>> = Array.from(
    { length: 7 },
    () => new Map()
  );

  for (let i = 0; i < cycleWindow.totalDays; i++) {
    const dayDate = startOfDay(addDays(cycleStartDate, i));
    const dayStart = dayDate.getTime();
    if (dayStart > effectiveEndMs) break;
    if (dayStart < effectiveEpochStart) continue;

    const jsDow = getDay(dayDate);
    const idx = jsDow === 0 ? 6 : jsDow - 1;
    occurrences[idx] += 1;
    dailyTotalsByDow[idx].set(dayStart, 0);
  }

  const txCountByDow = new Array<number>(7).fill(0);
  const totalByDow = new Array<number>(7).fill(0);

  const timeSlots: TimeOfDayStat[] = [
    { slot: 'Sáng', rangeLabel: '05h–10h', amount: 0, count: 0 },
    { slot: 'Trưa', rangeLabel: '11h–13h', amount: 0, count: 0 },
    { slot: 'Chiều', rangeLabel: '14h–17h', amount: 0, count: 0 },
    { slot: 'Tối', rangeLabel: '18h–21h', amount: 0, count: 0 },
    { slot: 'Đêm khuya', rangeLabel: '22h–04h', amount: 0, count: 0 },
  ];

  let smallTxCount = 0;
  let smallTxTotal = 0;

  for (const entry of activeEntries) {
    if (entry.budgetCycle !== cycleWindow.cycleKey) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;
    if (entryMatchesAnyTag(entry, excludedEventTags)) continue;

    const expSum = getEntryCategoryAmounts(entry, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (expSum <= 0) continue;

    const d = new Date(entry.occurredAt);
    const jsDow = getDay(d);
    const dowIdx = jsDow === 0 ? 6 : jsDow - 1;
    const dayKey = startOfDay(d).getTime();

    totalByDow[dowIdx] += expSum;
    txCountByDow[dowIdx] += 1;
    if (!dailyTotalsByDow[dowIdx].has(dayKey)) {
      occurrences[dowIdx] += 1;
    }
    dailyTotalsByDow[dowIdx].set(
      dayKey,
      (dailyTotalsByDow[dowIdx].get(dayKey) ?? 0) + expSum
    );

    const h = d.getHours();
    const slotIdx =
      h >= 5 && h <= 10
        ? 0
        : h >= 11 && h <= 13
          ? 1
          : h >= 14 && h <= 17
            ? 2
            : h >= 18 && h <= 21
              ? 3
              : 4;
    timeSlots[slotIdx].amount += expSum;
    timeSlots[slotIdx].count += 1;

    if (expSum <= 50_000) {
      smallTxCount += 1;
      smallTxTotal += expSum;
    }
  }

  const weekdays: WeekdayStat[] = labels.map((label, idx) => {
    const occ = occurrences[idx];
    const dayVals = Array.from(dailyTotalsByDow[idx].values());
    return {
      dayIndex: idx + 1,
      label,
      totalAmount: totalByDow[idx],
      occurrencesInCycle: occ,
      averageAmount: occ > 0 ? Math.round(totalByDow[idx] / occ) : 0,
      medianAmount: median(dayVals),
      txCount: txCountByDow[idx],
    };
  });

  const peakDay =
    weekdays.reduce<WeekdayStat | null>(
      (best, cur) =>
        !best || cur.averageAmount > best.averageAmount ? cur : best,
      null
    ) ?? null;

  return {
    weekdays,
    peakDay: peakDay && peakDay.averageAmount > 0 ? peakDay : null,
    timeOfDay: timeSlots,
    smallTxCount,
    smallTxTotal,
  };
}
