import {
  differenceInCalendarDays,
  getDaysInMonth,
  parse,
  startOfDay,
} from 'date-fns';
import type {
  LedgerAccount,
  LedgerEntry,
  RecurringBill,
} from '@/domain/ledger/types';
import {
  getEntryCategoryAmounts,
  isRecurringBillPaidInCycle,
} from './ledgerSelectors';

export interface CycleInsight {
  id: string;
  emoji: string;
  title: string;
  description: string;
  tone: 'emerald' | 'amber' | 'rose' | 'indigo';
  /** Số tiền gắn kèm để UI format qua <MoneyDisplay /> — bảo toàn 100% Privacy Mode! */
  moneyValue?: number;
  moneyTemplate?: 'bill' | 'boba' | 'credit';
  extraCount?: number;
}

function resolveBillDueDateInCycle(cycleKey: string, dayOfMonth: number): Date {
  const base = parse(`${cycleKey}-01`, 'yyyy-MM-dd', new Date());
  const maxDay = getDaysInMonth(base);
  const clamped = Math.min(Math.max(1, dayOfMonth), maxDay);
  return startOfDay(new Date(base.getFullYear(), base.getMonth(), clamped));
}

/**
 * Trợ lý Cảnh báo Thông minh (100% Privacy-Safe, không ẩn dụ sinh viên, an toàn ranh giới tháng):
 * - Dùng `differenceInCalendarDays` giữa ngày hạn thật của kỳ đang xem và hôm nay (không lỗi cuối tháng!)
 * - Không `break` sau hóa đơn đầu tiên (hiển thị tối đa 3 hóa đơn cấp bách nhất)
 * - Dùng SSOT từ `entries` để xác định hóa đơn đã đóng hay chưa
 */
export function buildCycleSmartInsights(params: {
  entries: LedgerEntry[];
  accounts: LedgerAccount[];
  accountMap: ReadonlyMap<string, LedgerAccount>;
  accountBalances: ReadonlyMap<string, number>;
  recurringBills: RecurringBill[];
  cycleKey: string;
  zeroSpendDays: number;
  now?: Date;
}): CycleInsight[] {
  const {
    entries,
    accounts,
    accountMap,
    accountBalances,
    recurringBills,
    cycleKey,
    zeroSpendDays,
    now = new Date(),
  } = params;

  const insights: CycleInsight[] = [];
  const todayStart = startOfDay(now);

  // 1. Hóa đơn định kỳ sắp đến hạn / quá hạn (dùng differenceInCalendarDays xuyên ranh giới tháng)
  const urgentBills = recurringBills
    .filter(
      (b) =>
        b.isActive &&
        b.archivedAt === null &&
        (b.deletedAt ?? null) === null &&
        !isRecurringBillPaidInCycle(b, cycleKey, entries)
    )
    .map((bill) => {
      const dueDate = resolveBillDueDateInCycle(cycleKey, bill.dayOfMonth);
      const diff = differenceInCalendarDays(dueDate, todayStart);
      return { bill, diff };
    })
    .filter(({ diff }) => diff >= -7 && diff <= 5)
    .sort((a, b) => a.diff - b.diff)
    .slice(0, 3);

  for (const { bill, diff } of urgentBills) {
    insights.push({
      id: `bill_${bill.id}`,
      emoji: '⏰',
      title:
        diff < 0
          ? `Quá hạn ${Math.abs(diff)} ngày: ${bill.name}`
          : diff === 0
            ? `Hôm nay đóng: ${bill.name}`
            : `Còn ${diff} ngày tới hạn ${bill.name}`,
      description: 'Hóa đơn cố định chưa được đánh dấu thanh toán kỳ này.',
      tone: diff <= 1 ? 'rose' : 'amber',
      moneyValue: bill.amount,
      moneyTemplate: 'bill',
    });
  }

  // 2. Tốc độ chi linh hoạt 7 ngày qua (loại trừ hóa đơn cố định)
  const nowMs = now.getTime();
  const dayMs = 86_400_000;
  let last7 = 0;
  let prev7 = 0;

  for (const e of entries) {
    if (e.deletedAt !== null || e.behavior === 'fixed') continue;
    const exp = getEntryCategoryAmounts(e, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (exp <= 0) continue;

    if (e.occurredAt >= nowMs - 7 * dayMs && e.occurredAt <= nowMs) last7 += exp;
    else if (
      e.occurredAt >= nowMs - 14 * dayMs &&
      e.occurredAt < nowMs - 7 * dayMs
    ) {
      prev7 += exp;
    }
  }

  if (prev7 > 0 && last7 > 0) {
    const pct = Math.round(((last7 - prev7) / prev7) * 100);
    if (pct >= 15) {
      insights.push({
        id: 'vel_up',
        emoji: '🔥',
        title: `Chi linh hoạt 7 ngày tăng ${pct}%`,
        description:
          'Đã tách hóa đơn cố định — tuần này nhịp chi sinh hoạt cao hơn tuần trước.',
        tone: 'rose',
      });
    } else if (pct <= -12) {
      insights.push({
        id: 'vel_down',
        emoji: '🛡️',
        title: `Tiết kiệm hơn ${Math.abs(pct)}% tuần trước`,
        description: 'Nhịp chi tiêu hằng ngày đang rất kỷ luật và bám sát ngân sách.',
        tone: 'emerald',
      });
    }
  }

  // 3. Cà phê & Đồ uống (100% Privacy-safe & chuẩn người đi làm)
  let drinkTotal = 0;
  for (const e of entries) {
    if (e.deletedAt !== null || e.budgetCycle !== cycleKey) continue;
    for (const c of getEntryCategoryAmounts(e, accountMap)) {
      if (c.categoryId === 'cat_drink') drinkTotal += c.signedAmount;
    }
  }
  if (drinkTotal >= 100_000) {
    insights.push({
      id: 'boba_total',
      emoji: '☕',
      title: 'Chi cho Cà phê & Đồ uống kỳ này',
      description: 'Theo dõi nhóm chi nhỏ lặp lại hằng ngày để tối ưu ngân sách linh hoạt.',
      tone: drinkTotal > 500_000 ? 'amber' : 'indigo',
      moneyValue: drinkTotal,
      moneyTemplate: 'boba',
    });
  }

  // 4. Ngày 0đ thực tế (từ ledgerEpoch)
  if (zeroSpendDays >= 2) {
    insights.push({
      id: 'zero_days',
      emoji: '✨',
      title: `Kỷ luật ${zeroSpendDays} ngày "0 đồng"`,
      description: 'Những ngày không phát sinh chi linh hoạt giúp dư hạn mức cho cuối kỳ.',
      tone: 'emerald',
    });
  }

  // 5. Dư nợ Thẻ tín dụng / Ví Trả Sau
  const indebtedCredit = accounts.find(
    (a) =>
      a.type === 'asset_wallet' &&
      a.walletSubType === 'credit' &&
      a.archivedAt === null &&
      ((a.statementBalance ?? 0) > 0 || (accountBalances.get(a.id) ?? 0) < 0)
  );
  if (indebtedCredit) {
    const currentDebt = Math.abs(
      Math.min(0, accountBalances.get(indebtedCredit.id) ?? 0)
    );
    const dueAmount =
      indebtedCredit.statementBalance && indebtedCredit.statementBalance > 0
        ? indebtedCredit.statementBalance
        : currentDebt;
    insights.push({
      id: `credit_${indebtedCredit.id}`,
      emoji: '💳',
      title:
        indebtedCredit.statementBalance && indebtedCredit.statementBalance > 0
          ? `Sao kê đến hạn: ${indebtedCredit.name}`
          : `Dư nợ ${indebtedCredit.name}`,
      description: `Nhớ tất toán trước ngày ${indebtedCredit.statementDay ?? 10} để 0đ lãi/phí phạt.`,
      tone: 'amber',
      moneyValue: dueAmount,
      moneyTemplate: 'credit',
    });
  }

  return insights;
}
