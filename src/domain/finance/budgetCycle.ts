import {
  addMonths,
  differenceInCalendarDays,
  endOfDay,
  format,
  getDaysInMonth,
  parse,
  startOfDay,
  subDays,
} from 'date-fns';
import type {
  BudgetCycleMode,
  LedgerEntry,
} from '@/domain/ledger/types';

export type CycleTemporalStatus = 'PAST' | 'CURRENT' | 'FUTURE';

export interface BudgetCycleWindow {
  cycleKey: string;            // VD: "2026-12"
  startMs: number;             // 00:00:00 ngày bắt đầu chu kỳ
  endMs: number;               // 23:59:59.999 ngày kết thúc chu kỳ
  totalDays: number;           // Tổng số ngày của chu kỳ (28..31)
  elapsedDays: number;         // Số ngày đã đi qua (tính cả hôm nay nếu CURRENT)
  daysRemaining: number;       // Số ngày còn lại tính cả hôm nay (>= 1 nếu CURRENT, 0 nếu PAST)
  timeProgressRatio: number;   // 0..1 dùng vẽ vạch chỉ báo tốc độ tiêu (Pacing Marker)
  status: CycleTemporalStatus; // PAST | CURRENT | FUTURE
  label: string;               // VD: "Chu kỳ 12/2026" hoặc "05/12 – 04/01"
}

function clampDayInMonth(year: number, monthIndex0: number, anchorDay: number): Date {
  const days = getDaysInMonth(new Date(year, monthIndex0, 1));
  return new Date(year, monthIndex0, Math.min(Math.max(1, anchorDay), days));
}

/**
 * Xác định mã chu kỳ (YYYY-MM) tương ứng với một thời điểm occurredAt
 * theo ngày chốt chu kỳ lương/trợ cấp `anchorDay` (1..28).
 */
export function resolveCycleKeyForDate(
  timestamp: number,
  anchorDay = 1
): string {
  const d = new Date(timestamp);
  const safeAnchor = Math.min(28, Math.max(1, Math.round(anchorDay)));
  if (safeAnchor === 1) {
    return format(d, 'yyyy-MM');
  }
  if (d.getDate() >= safeAnchor) {
    return format(d, 'yyyy-MM');
  }
  return format(addMonths(d, -1), 'yyyy-MM');
}

export function shiftCycleKey(cycleKey: string, deltaMonths: number): string {
  const base = parse(`${cycleKey}-01`, 'yyyy-MM-dd', new Date());
  return format(addMonths(base, deltaMonths), 'yyyy-MM');
}

/**
 * Tính khung thời gian chi tiết của 1 chu kỳ ngân sách linh hoạt (P1-4 & P1-3):
 * - Hỗ trợ Ngày cố định (1..28, kẹp cuối tháng Math.min(anchorDay, daysInMonth))
 * - Hỗ trợ chế độ Sự kiện Lương ("Khởi động chu kỳ mới khi có giao dịch income fixed gần nhất")
 * - Ràng buộc rõ trạng thái PAST | CURRENT | FUTURE để Safe-to-Spend không bao giờ báo sai!
 */
export function resolveBudgetCycleWindow(params: {
  cycleKey: string;
  anchorDay: number;
  mode?: BudgetCycleMode;
  entries?: LedgerEntry[];
  now?: Date;
}): BudgetCycleWindow {
  const {
    cycleKey,
    anchorDay,
    mode = 'fixed_day',
    entries = [],
    now = new Date(),
  } = params;

  const safeAnchor = Math.min(28, Math.max(1, Math.round(anchorDay)));
  const baseDate = parse(`${cycleKey}-01`, 'yyyy-MM-dd', new Date());
  const y = baseDate.getFullYear();
  const m = baseDate.getMonth();

  let startDate = startOfDay(clampDayInMonth(y, m, safeAnchor));
  const nextMonthStart = clampDayInMonth(
    m === 11 ? y + 1 : y,
    (m + 1) % 12,
    safeAnchor
  );
  let endDate = endOfDay(subDays(nextMonthStart, 1));

  // Chế độ linh hoạt theo sự kiện nhận Lương / Chu cấp của chu kỳ này
  if (mode === 'payday_event' && entries.length > 0) {
    const paydayIncome = entries
      .filter(
        (e) =>
          e.deletedAt === null &&
          e.kind === 'income' &&
          e.behavior === 'fixed' &&
          e.budgetCycle === cycleKey
      )
      .sort((a, b) => a.occurredAt - b.occurredAt)[0];

    if (paydayIncome) {
      startDate = startOfDay(new Date(paydayIncome.occurredAt));
      const nextCycleKey = shiftCycleKey(cycleKey, 1);
      const nextPayday = entries
        .filter(
          (e) =>
            e.deletedAt === null &&
            e.kind === 'income' &&
            e.behavior === 'fixed' &&
            e.budgetCycle === nextCycleKey
        )
        .sort((a, b) => a.occurredAt - b.occurredAt)[0];

      endDate = nextPayday
        ? endOfDay(subDays(new Date(nextPayday.occurredAt), 1))
        : endOfDay(subDays(addMonths(startDate, 1), 1));
    }
  }

  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  const nowMs = now.getTime();
  const totalDays = Math.max(1, differenceInCalendarDays(endDate, startDate) + 1);

  let status: CycleTemporalStatus = 'CURRENT';
  if (nowMs > endMs) status = 'PAST';
  else if (nowMs < startMs) status = 'FUTURE';

  let elapsedDays = totalDays;
  let daysRemaining = 0;

  if (status === 'CURRENT') {
    elapsedDays = Math.min(
      totalDays,
      Math.max(1, differenceInCalendarDays(now, startDate) + 1)
    );
    daysRemaining = Math.max(1, totalDays - elapsedDays + 1);
  } else if (status === 'FUTURE') {
    elapsedDays = 0;
    daysRemaining = totalDays;
  }

  const timeProgressRatio =
    status === 'PAST'
      ? 1
      : status === 'FUTURE'
        ? 0
        : Math.min(1, Math.max(0, elapsedDays / totalDays));

  const label =
    safeAnchor === 1 && mode === 'fixed_day'
      ? `Tháng ${format(baseDate, 'MM/yyyy')}`
      : `${format(startDate, 'dd/MM')} – ${format(endDate, 'dd/MM')}`;

  return {
    cycleKey,
    startMs,
    endMs,
    totalDays,
    elapsedDays,
    daysRemaining,
    timeProgressRatio,
    status,
    label,
  };
}
