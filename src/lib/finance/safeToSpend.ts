import { getDaysInMonth, isSameMonth, startOfDay } from 'date-fns';
import type { RecurringBill, Transaction } from '@/db/schema';
import { parseMonthKey } from './dateUtils';

export type SafeToSpendStatus = 'safe' | 'warning' | 'danger';

export interface SafeToSpendResult {
  dailyAllowance: number;      // Hạn mức chuẩn đầu ngày hôm nay
  remainingToday: number;      // Số tiền còn được tiêu trong hôm nay
  spentToday: number;          // Đã tiêu từ 00:00 hôm nay
  spentMonthToDate: number;    // Tổng chi từ đầu tháng (gồm cả hôm nay)
  unpaidFixedBills: number;    // Hóa đơn cố định chưa thanh toán tháng này
  daysRemaining: number;       // Số ngày còn lại trong tháng (tính cả hôm nay)
  progressRatio: number;       // 0 -> 1 phục vụ vẽ vòng cung Radial Gauge
  status: SafeToSpendStatus;
  rebalanceCutTomorrow: number; // Số tiền cần cắt giảm ngày mai nếu hôm nay lố tay
}

/**
 * Công thức động "Đồng hồ Hôm nay được tiêu bao nhiêu?" (Safe-to-Spend):
 * Hạn mức đầu ngày = (Ngân sách tháng - Hóa đơn cố định chưa trả - Đã chi trước hôm nay) / Số ngày còn lại
 * Còn được tiêu hôm nay = Hạn mức đầu ngày - Đã chi hôm nay
 */
export function calculateSafeToSpend(params: {
  monthlyBudget: number;
  transactions: Transaction[];
  recurringBills: RecurringBill[];
  monthKey: string;
  now?: Date;
}): SafeToSpendResult {
  const {
    monthlyBudget,
    transactions,
    recurringBills,
    monthKey,
    now = new Date(),
  } = params;

  const targetMonthDate = parseMonthKey(monthKey);
  const totalDays = getDaysInMonth(targetMonthDate);
  const isCurrentMonth = isSameMonth(targetMonthDate, now);

  const todayStartMs = startOfDay(now).getTime();
  const tomorrowStartMs = todayStartMs + 86_400_000;

  let spentBeforeToday = 0;
  let spentToday = 0;

  for (const tx of transactions) {
    if (tx.type !== 'expense' || tx.isBalanceAdjustment || tx.isDebtSettlement) {
      continue;
    }
    if (isCurrentMonth) {
      if (tx.date >= todayStartMs && tx.date < tomorrowStartMs) {
        spentToday += tx.amount;
      } else if (tx.date < todayStartMs) {
        spentBeforeToday += tx.amount;
      }
    } else {
      spentBeforeToday += tx.amount;
    }
  }

  const unpaidFixedBills = recurringBills
    .filter((b) => b.isActive && b.lastPaidMonth !== monthKey)
    .reduce((acc, b) => acc + b.amount, 0);

  const currentDay = isCurrentMonth ? now.getDate() : totalDays;
  const daysRemaining = isCurrentMonth
    ? Math.max(1, totalDays - currentDay + 1)
    : 1;

  const poolStartOfToday =
    monthlyBudget - unpaidFixedBills - spentBeforeToday;
  const dailyAllowance = Math.round(poolStartOfToday / daysRemaining);
  const remainingToday = dailyAllowance - spentToday;
  const spentMonthToDate = spentBeforeToday + spentToday;

  let status: SafeToSpendStatus = 'safe';
  if (remainingToday < 0 || dailyAllowance <= 0) {
    status = 'danger';
  } else if (remainingToday <= dailyAllowance * 0.3) {
    status = 'warning';
  }

  const progressRatio =
    dailyAllowance > 0
      ? Math.min(1, Math.max(0, remainingToday / dailyAllowance))
      : 0;

  const nextDays = Math.max(1, daysRemaining - 1);
  const rebalanceCutTomorrow =
    remainingToday < 0 ? Math.ceil(Math.abs(remainingToday) / nextDays) : 0;

  return {
    dailyAllowance,
    remainingToday,
    spentToday,
    spentMonthToDate,
    unpaidFixedBills,
    daysRemaining,
    progressRatio,
    status,
    rebalanceCutTomorrow,
  };
}
