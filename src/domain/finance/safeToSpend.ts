import { addDays, startOfDay } from 'date-fns';
import type {
  LedgerAccount,
  LedgerEntry,
  RecurringBill,
} from '@/domain/ledger/types';
import type { BudgetCycleWindow } from './budgetCycle';
import {
  entryMatchesAnyTag,
  getEntryCategoryAmounts,
  isRecurringBillPaidInCycle,
} from './ledgerSelectors';

export interface CycleSafeToSpendResult {
  status: 'uninitialized' | 'safe' | 'warning' | 'danger';
  isUninitialized: boolean;
  isCashConstrained: boolean;
  temporalStatus: BudgetCycleWindow['status'];
  dailyAllowance: number;
  remainingToday: number;
  spentTodayDiscretionary: number;
  spentTodayFixed: number;
  spentTotalCycle: number;
  unpaidFixedBills: number;
  creditCardObligationReserve: number;
  remainingCyclePool: number;
  daysRemaining: number;
  progressRatio: number;
  rebalanceCutTomorrow: number;
}

/**
 * Đồng hồ Safe-to-Spend 4 luồng độc lập (Trị triệt để P0-02 & Điểm mù #1):
 * - Phân tách: beforeToday / today, fixed / eventExcluded / discretionary, liquidWallet / creditCard
 * - Ngày đóng tiền nhà cố định (`fixed`) KHÔNG còn làm âm `remainingToday`!
 * - Quẹt thẻ tín dụng (dù chi linh hoạt hay đóng hóa đơn cố định) KHÔNG tạo tiền mặt ảo nhờ `creditCardObligationReserve`!
 * - Kỳ `PAST`: `unpaidFixedBills = 0`; trạng thái hóa đơn suy diễn từ `entries` SSOT!
 */
export function calculateCycleSafeToSpend(params: {
  monthlyBudget: number;
  entries: LedgerEntry[];
  recurringBills: RecurringBill[];
  accountMap: ReadonlyMap<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  liquidUnallocatedCash?: number;
  creditCardObligationReserve?: number;
  excludedEventTags?: ReadonlySet<string>;
  totalActiveEntriesCount?: number;
  now?: Date;
}): CycleSafeToSpendResult {
  const {
    monthlyBudget,
    entries,
    recurringBills,
    accountMap,
    cycleWindow,
    liquidUnallocatedCash,
    creditCardObligationReserve = 0,
    excludedEventTags,
    totalActiveEntriesCount,
    now = new Date(),
  } = params;

  const activeTotalCount =
    totalActiveEntriesCount ??
    entries.filter((e) => e.deletedAt === null).length;

  if (activeTotalCount === 0 && (liquidUnallocatedCash ?? 0) === 0) {
    return {
      status: 'uninitialized',
      isUninitialized: true,
      isCashConstrained: false,
      temporalStatus: cycleWindow.status,
      dailyAllowance: 0,
      remainingToday: 0,
      spentTodayDiscretionary: 0,
      spentTodayFixed: 0,
      spentTotalCycle: 0,
      unpaidFixedBills: 0,
      creditCardObligationReserve: 0,
      remainingCyclePool: 0,
      daysRemaining: cycleWindow.daysRemaining,
      progressRatio: 0,
      rebalanceCutTomorrow: 0,
    };
  }

  // Chuẩn hóa ranh giới ngày theo múi giờ cục bộ (an toàn DST nhờ date-fns/addDays)
  const todayStartDate = startOfDay(now);
  const todayStartMs = todayStartDate.getTime();
  const tomorrowStartMs = addDays(todayStartDate, 1).getTime();

  let spentBeforeTodayMonthly = 0;
  let spentTodayFixed = 0;
  let spentTodayDiscretionary = 0;
  let spentTodayDiscretionaryFromLiquid = 0;
  let spentTodayDiscretionaryFromCredit = 0;

  for (const entry of entries) {
    if (entry.deletedAt !== null || entry.budgetCycle !== cycleWindow.cycleKey) {
      continue;
    }
    if (entryMatchesAnyTag(entry, excludedEventTags)) {
      continue;
    }

    const expSum = getEntryCategoryAmounts(entry, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (expSum === 0) continue;

    const isToday =
      cycleWindow.status === 'CURRENT' &&
      entry.occurredAt >= todayStartMs &&
      entry.occurredAt < tomorrowStartMs;

    if (isToday) {
      if (entry.behavior === 'fixed') {
        spentTodayFixed += expSum;
      } else {
        spentTodayDiscretionary += expSum;
        // Phân rã đúng phần rút từ ví tiền mặt/ngân hàng vs phần quẹt thẻ tín dụng hôm nay
        let liquidDelta = 0;
        let creditDelta = 0;
        for (const p of entry.postings) {
          const acc = accountMap.get(p.accountId);
          if (!acc || acc.type !== 'asset_wallet' || acc.isExcludedFromTotal) {
            continue;
          }
          // Với expense: posting ví âm (-amt); với refund: posting ví dương (+amt)
          if (acc.walletSubType === 'credit') {
            creditDelta += -p.amount;
          } else {
            liquidDelta += -p.amount;
          }
        }
        spentTodayDiscretionaryFromLiquid += liquidDelta;
        spentTodayDiscretionaryFromCredit += creditDelta;
      }
    } else if (
      cycleWindow.status !== 'CURRENT' ||
      entry.occurredAt < todayStartMs
    ) {
      spentBeforeTodayMonthly += expSum;
    }
  }

  const spentTotalCycle = Math.max(
    0,
    spentBeforeTodayMonthly + spentTodayFixed + spentTodayDiscretionary
  );

  // Kỳ PAST không còn hóa đơn chờ đóng -> unpaidFixedBills === 0 (tránh trừ kép lịch sử!)
  const unpaidFixedBills =
    cycleWindow.status === 'PAST'
      ? 0
      : recurringBills
          .filter(
            (b) =>
              b.isActive &&
              b.archivedAt === null &&
              (b.deletedAt ?? null) === null &&
              !isRecurringBillPaidInCycle(b, cycleWindow.cycleKey, entries)
          )
          .reduce((acc, b) => acc + b.amount, 0);

  const budgetRemainingPool = monthlyBudget - unpaidFixedBills - spentTotalCycle;

  if (cycleWindow.status !== 'CURRENT') {
    const ratio =
      monthlyBudget > 0
        ? Math.min(1, Math.max(0, budgetRemainingPool / monthlyBudget))
        : 0;
    return {
      status:
        budgetRemainingPool < 0
          ? 'danger'
          : ratio < 0.25
            ? 'warning'
            : 'safe',
      isUninitialized: false,
      isCashConstrained: false,
      temporalStatus: cycleWindow.status,
      dailyAllowance: Math.round(
        monthlyBudget / Math.max(1, cycleWindow.totalDays)
      ),
      remainingToday: budgetRemainingPool,
      spentTodayDiscretionary: 0,
      spentTodayFixed: 0,
      spentTotalCycle,
      unpaidFixedBills,
      creditCardObligationReserve,
      remainingCyclePool: budgetRemainingPool,
      daysRemaining: cycleWindow.daysRemaining,
      progressRatio: ratio,
      rebalanceCutTomorrow: 0,
    };
  }

  // Quỹ ngân sách đầu ngày ĐÃ trừ cả khoản cố định đóng hôm nay (`spentTodayFixed`)
  const budgetPoolStart =
    monthlyBudget - unpaidFixedBills - spentBeforeTodayMonthly - spentTodayFixed;

  let effectivePoolStart = budgetPoolStart;
  let isCashConstrained = false;
  let remainingCyclePool = budgetRemainingPool;

  if (liquidUnallocatedCash !== undefined) {
    // Dự phòng nghĩa vụ thẻ tín dụng tại thời điểm ĐẦU NGÀY (trừ phần quẹt linh hoạt hôm nay đã nằm trong creditCardObligationReserve để tránh trừ kép, nhưng GIỮ NGUYÊN phần đóng hóa đơn cố định bằng thẻ tín dụng!)
    const creditReserveStartOfToday = Math.max(
      0,
      creditCardObligationReserve - Math.max(0, spentTodayDiscretionaryFromCredit)
    );
    const cashPoolStart =
      liquidUnallocatedCash +
      spentTodayDiscretionaryFromLiquid -
      unpaidFixedBills -
      creditReserveStartOfToday;

    if (cashPoolStart < budgetPoolStart) {
      effectivePoolStart = cashPoolStart;
      isCashConstrained = true;
    }

    remainingCyclePool = Math.min(
      budgetRemainingPool,
      liquidUnallocatedCash - unpaidFixedBills - creditCardObligationReserve
    );
  }

  const safeDaysRemaining = Math.max(1, cycleWindow.daysRemaining);
  const dailyAllowance = Math.max(
    0,
    Math.round(effectivePoolStart / safeDaysRemaining)
  );
  // Định mức còn lại hôm nay CHỈ trừ chi linh hoạt hôm nay — KHÔNG trừ tiền nhà cố định!
  const remainingToday = dailyAllowance - spentTodayDiscretionary;

  let status: 'safe' | 'warning' | 'danger' = 'safe';
  if (effectivePoolStart <= 0 || remainingToday < 0 || dailyAllowance <= 0) {
    status = 'danger';
  } else if (remainingToday <= dailyAllowance * 0.3) {
    status = 'warning';
  }

  const progressRatio =
    dailyAllowance > 0
      ? Math.min(1, Math.max(0, remainingToday / dailyAllowance))
      : 0;

  const nextDays = Math.max(1, safeDaysRemaining - 1);
  const rebalanceCutTomorrow =
    remainingToday < 0 ? Math.ceil(Math.abs(remainingToday) / nextDays) : 0;

  return {
    status,
    isUninitialized: false,
    isCashConstrained,
    temporalStatus: 'CURRENT',
    dailyAllowance,
    remainingToday,
    spentTodayDiscretionary,
    spentTodayFixed,
    spentTotalCycle,
    unpaidFixedBills,
    creditCardObligationReserve,
    remainingCyclePool,
    daysRemaining: cycleWindow.daysRemaining,
    progressRatio,
    rebalanceCutTomorrow,
  };
}
