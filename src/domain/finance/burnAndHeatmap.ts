import {
  addDays,
  differenceInCalendarDays,
  endOfDay,
  format,
  getDay,
  startOfDay,
} from 'date-fns';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import type { BudgetCycleWindow } from './budgetCycle';
import { entryMatchesAnyTag, getEntryCategoryAmounts } from './ledgerSelectors';

export interface CycleBurnPoint {
  dayIndex: number; // 1..totalDays của chu kỳ
  label: string;
  thisCycle: number | null;
  prevCycle: number;
  budgetPace: number;
}

export interface CycleHeatmapCell {
  dayIndex: number;
  dateMs: number;
  dayOfMonth: number;
  amount: number;
  txCount: number;
  isFuture: boolean;
  isBeforeEpoch: boolean;
  isZeroSpend: boolean;
  intensity: 0 | 1 | 2 | 3 | 4;
}

/**
 * Thống kê "Ngày 0đ" chính xác theo ledgerEpoch & an toàn DST (date-fns/addDays),
 * hỗ trợ tách đồng thời Chi cố định và Ngân sách Sự kiện (#tag).
 */
export function buildCycleZeroSpendAndHeatmap(params: {
  entries: LedgerEntry[];
  accountMap: ReadonlyMap<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  excludeFixed: boolean;
  excludedEventTags?: ReadonlySet<string>;
  ledgerEpoch?: number;
  now?: Date;
}): {
  leadingEmptyCells: number;
  cells: CycleHeatmapCell[];
  zeroSpendDays: number;
  longestZeroStreak: number;
  peakSpendDay: { dateMs: number; dayOfMonth: number; amount: number } | null;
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

  const activeEntries = entries.filter((e) => e.deletedAt === null);
  const earliestEntryMs = activeEntries.reduce(
    (min, e) => (e.occurredAt < min ? e.occurredAt : min),
    Number.POSITIVE_INFINITY
  );
  const minEpochRaw = Math.min(
    ledgerEpoch ?? Number.POSITIVE_INFINITY,
    earliestEntryMs
  );
  const effectiveEpoch = Number.isFinite(minEpochRaw)
    ? startOfDay(new Date(minEpochRaw)).getTime()
    : Number.POSITIVE_INFINITY;

  const startDate = startOfDay(new Date(cycleWindow.startMs));
  const jsDow = getDay(startDate);
  const leadingEmptyCells = jsDow === 0 ? 6 : jsDow - 1;
  const todayEndMs = endOfDay(now).getTime();

  const daySums = new Map<number, { amount: number; count: number }>();

  for (const entry of activeEntries) {
    if (entry.budgetCycle !== cycleWindow.cycleKey) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;
    if (entryMatchesAnyTag(entry, excludedEventTags)) continue;

    const expSum = getEntryCategoryAmounts(entry, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (expSum <= 0) continue;

    const dayKey = startOfDay(new Date(entry.occurredAt)).getTime();
    const prev = daySums.get(dayKey) ?? { amount: 0, count: 0 };
    daySums.set(dayKey, { amount: prev.amount + expSum, count: prev.count + 1 });
  }

  const cells: CycleHeatmapCell[] = [];
  let zeroSpendDays = 0;
  let longestZeroStreak = 0;
  let currentStreak = 0;
  let peakSpendDay: { dateMs: number; dayOfMonth: number; amount: number } | null =
    null;

  for (let i = 0; i < cycleWindow.totalDays; i++) {
    const dObj = startOfDay(addDays(startDate, i));
    const cellDateMs = dObj.getTime();
    const isFuture = cellDateMs > todayEndMs;
    const isBeforeEpoch =
      !Number.isFinite(effectiveEpoch) || cellDateMs < effectiveEpoch;

    const stat = daySums.get(cellDateMs) ?? { amount: 0, count: 0 };
    const isZeroSpend = !isFuture && !isBeforeEpoch && stat.amount === 0;

    if (isZeroSpend) {
      zeroSpendDays += 1;
      currentStreak += 1;
      if (currentStreak > longestZeroStreak) longestZeroStreak = currentStreak;
    } else if (!isFuture && !isBeforeEpoch) {
      currentStreak = 0;
    }

    if (stat.amount > 0 && (!peakSpendDay || stat.amount > peakSpendDay.amount)) {
      peakSpendDay = {
        dateMs: cellDateMs,
        dayOfMonth: dObj.getDate(),
        amount: stat.amount,
      };
    }

    let intensity: 0 | 1 | 2 | 3 | 4 = 0;
    if (stat.amount > 0) {
      if (stat.amount <= 50_000) intensity = 1;
      else if (stat.amount <= 130_000) intensity = 2;
      else if (stat.amount <= 350_000) intensity = 3;
      else intensity = 4;
    }

    cells.push({
      dayIndex: i + 1,
      dateMs: cellDateMs,
      dayOfMonth: dObj.getDate(),
      amount: stat.amount,
      txCount: stat.count,
      isFuture,
      isBeforeEpoch,
      isZeroSpend,
      intensity,
    });
  }

  return {
    leadingEmptyCells,
    cells,
    zeroSpendDays,
    longestZeroStreak,
    peakSpendDay,
  };
}

/**
 * Biểu đồ Đường Chi Tiêu Lũy Kế (hỗ trợ tách Chi cố định & Ngân sách Sự kiện #tag, an toàn DST)
 */
export function buildCycleBurnRate(params: {
  entries: LedgerEntry[];
  accountMap: ReadonlyMap<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  prevCycleWindow: BudgetCycleWindow;
  monthlyBudget: number;
  plannedFixedBudget?: number;
  excludeFixed: boolean;
  excludedEventTags?: ReadonlySet<string>;
}): CycleBurnPoint[] {
  const {
    entries,
    accountMap,
    cycleWindow,
    prevCycleWindow,
    monthlyBudget,
    plannedFixedBudget = 0,
    excludeFixed,
    excludedEventTags,
  } = params;

  const effectiveBudgetCap = excludeFixed
    ? Math.max(0, monthlyBudget - plannedFixedBudget)
    : monthlyBudget;

  const dailyThis = new Array<number>(cycleWindow.totalDays + 1).fill(0);
  const dailyPrev = new Array<number>(prevCycleWindow.totalDays + 1).fill(0);
  const startDateThis = startOfDay(new Date(cycleWindow.startMs));
  const startDatePrev = startOfDay(new Date(prevCycleWindow.startMs));

  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;
    if (entryMatchesAnyTag(entry, excludedEventTags)) continue;

    const expSum = getEntryCategoryAmounts(entry, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (expSum === 0) continue;

    if (entry.budgetCycle === cycleWindow.cycleKey) {
      const idx = Math.min(
        cycleWindow.totalDays,
        Math.max(
          1,
          differenceInCalendarDays(new Date(entry.occurredAt), startDateThis) + 1
        )
      );
      dailyThis[idx] += expSum;
    } else if (entry.budgetCycle === prevCycleWindow.cycleKey) {
      const idx = Math.min(
        prevCycleWindow.totalDays,
        Math.max(
          1,
          differenceInCalendarDays(new Date(entry.occurredAt), startDatePrev) + 1
        )
      );
      dailyPrev[idx] += expSum;
    }
  }

  const cutoff =
    cycleWindow.status === 'FUTURE'
      ? 0
      : cycleWindow.status === 'CURRENT'
        ? cycleWindow.elapsedDays
        : cycleWindow.totalDays;

  const points: CycleBurnPoint[] = [];
  let accThis = 0;
  let accPrev = 0;

  for (let d = 1; d <= cycleWindow.totalDays; d++) {
    accThis += dailyThis[d] ?? 0;
    accPrev += dailyPrev[d] ?? 0;
    const dayDate = addDays(startDateThis, d - 1);

    points.push({
      dayIndex: d,
      label: format(dayDate, 'dd/MM'),
      thisCycle: d <= cutoff ? Math.max(0, accThis) : null,
      prevCycle: Math.max(0, accPrev),
      budgetPace: Math.round(
        (effectiveBudgetCap / Math.max(1, cycleWindow.totalDays)) * d
      ),
    });
  }

  return points;
}
