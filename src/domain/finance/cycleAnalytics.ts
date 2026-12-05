import {
  differenceInCalendarDays,
  format,
  getDay,
  startOfDay,
} from 'date-fns';
import type {
  CashflowBehavior,
  LedgerAccount,
  LedgerEntry,
  RecurringBill,
} from '@/domain/ledger/types';
import {
  shiftCycleKey,
  type BudgetCycleWindow,
} from './budgetCycle';

export interface CycleTotals {
  totalIncome: number;
  totalExpense: number;         // Tổng chi ròng (đã trừ refund!)
  fixedExpense: number;         // Chi cố định (trọ, điện nước, 4G)
  discretionaryExpense: number; // Chi linh hoạt hằng ngày (ăn, cafe, đi lại, mua sắm)
  irregularExpense: number;     // Chi đột xuất (sách, thuốc, quà, thiết bị)
  totalRefunds: number;
  netCashflow: number;
  savingsRate: number;
}

export interface CycleSafeToSpendResult {
  status: 'uninitialized' | 'safe' | 'warning' | 'danger';
  isUninitialized: boolean;
  isCashConstrained: boolean;
  temporalStatus: BudgetCycleWindow['status'];
  dailyAllowance: number;
  remainingToday: number;
  spentTodayDiscretionary: number;
  spentTotalCycle: number;
  unpaidFixedBills: number;
  remainingCyclePool: number;
  daysRemaining: number;
  progressRatio: number;
  rebalanceCutTomorrow: number;
}

export interface CycleBurnPoint {
  dayIndex: number; // 1..totalDays của chu kỳ
  label: string;
  thisCycle: number | null;
  prevCycle: number;
  budgetPace: number;
}

export interface CycleCategorySlice {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  amount: number;
  prevAmount: number;
  sharePct: number;
  changePct: number | null;
  txCount: number;
  monthlyBudget?: number;
  budgetUsedPct?: number;
  isFixedDominant: boolean;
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

export interface SixCycleCashflowPoint {
  cycleKey: string;
  label: string;
  income: number;
  expense: number;
  fixedExpense: number;
  discretionaryExpense: number;
  savingsRate: number;
}

export interface SankeyGroupedItem {
  id: string;
  name: string;
  icon: string;
  color: string;
  amount: number;
}

export interface SankeyGraphData {
  nodes: Array<{ id: string; name: string; color: string; amount: number }>;
  links: Array<{ source: number; target: number; value: number; color: string }>;
  groupedRestItems?: SankeyGroupedItem[];
}

export interface WeekdayStat {
  dayIndex: number; // 1=T2..7=CN
  label: string;
  totalAmount: number;
  occurrencesInCycle: number;
  averageAmount: number; // Đã chia số lần thứ đó xuất hiện trong chu kỳ (trị P1-9!)
  medianAmount: number;  // Trung vị chống nhiễu ngày đột biến!
  txCount: number;
}

export interface TimeOfDayStat {
  slot: string;
  rangeLabel: string;
  amount: number;
  count: number;
}

export interface CycleInsight {
  id: string;
  emoji: string;
  title: string;
  description: string;
  tone: 'emerald' | 'amber' | 'rose' | 'indigo';
  /** Số tiền gắn kèm nếu cần format qua useMoney() để không bao giờ lộ Privacy Mode! */
  moneyValue?: number;
  moneyTemplate?: 'bill' | 'boba' | 'credit';
  /** Quy đổi bát phở — chỉ hiển thị khi privacyMode === false! */
  phoBowls?: number;
  extraCount?: number;
}

/**
 * Đọc số tiền chi ròng từ một LedgerEntry (hỗ trợ cả expense, refund và split-bill!)
 */
export function getEntryCategoryAmounts(
  entry: LedgerEntry,
  accountMap: Map<string, LedgerAccount>
): Array<{ categoryId: string; type: 'expense' | 'income'; signedAmount: number }> {
  if (entry.deletedAt !== null) return [];
  const res: Array<{
    categoryId: string;
    type: 'expense' | 'income';
    signedAmount: number;
  }> = [];

  for (const p of entry.postings) {
    const acc = accountMap.get(p.accountId);
    if (!acc) continue;
    if (acc.type === 'expense') {
      // Expense account: dương = chi tiêu, âm = hoàn tiền (refund)!
      res.push({ categoryId: acc.id, type: 'expense', signedAmount: p.amount });
    } else if (acc.type === 'income') {
      // Income account: âm = thu nhập thực -> đảo dấu thành dương!
      res.push({ categoryId: acc.id, type: 'income', signedAmount: -p.amount });
    }
  }
  return res;
}

export function getEntryPrimaryAmount(entry: LedgerEntry): number {
  if (entry.postings.length === 0) return 0;
  return Math.max(...entry.postings.map((p) => Math.abs(p.amount)));
}

/**
 * Tổng hợp Thu/Chi phân lớp theo Hành vi dòng tiền (fixed | discretionary | irregular)
 * và tự động khấu trừ hoàn tiền (refund) vào đúng chi tiêu ròng!
 */
export function computeCycleTotals(
  entries: LedgerEntry[],
  cycleKey: string,
  accountMap: Map<string, LedgerAccount>
): CycleTotals {
  let totalIncome = 0;
  let fixedExpense = 0;
  let discretionaryExpense = 0;
  let irregularExpense = 0;
  let totalRefunds = 0;

  for (const entry of entries) {
    if (entry.deletedAt !== null || entry.budgetCycle !== cycleKey) continue;

    const catPostings = getEntryCategoryAmounts(entry, accountMap);
    for (const cp of catPostings) {
      if (cp.type === 'income') {
        totalIncome += cp.signedAmount;
      } else if (cp.type === 'expense') {
        if (entry.kind === 'refund' && cp.signedAmount < 0) {
          totalRefunds += Math.abs(cp.signedAmount);
        }
        const behavior: CashflowBehavior = entry.behavior ?? 'discretionary';
        if (behavior === 'fixed') fixedExpense += cp.signedAmount;
        else if (behavior === 'irregular') irregularExpense += cp.signedAmount;
        else discretionaryExpense += cp.signedAmount;
      }
    }
  }

  fixedExpense = Math.max(0, fixedExpense);
  discretionaryExpense = Math.max(0, discretionaryExpense);
  irregularExpense = Math.max(0, irregularExpense);

  const totalExpense = fixedExpense + discretionaryExpense + irregularExpense;
  const netCashflow = totalIncome - totalExpense;
  const savingsRate =
    totalIncome > 0
      ? Math.max(-100, Math.min(100, Math.round((netCashflow / totalIncome) * 100)))
      : 0;

  return {
    totalIncome,
    totalExpense,
    fixedExpense,
    discretionaryExpense,
    irregularExpense,
    totalRefunds,
    netCashflow,
    savingsRate,
  };
}

/**
 * Đồng hồ Safe-to-Spend chống nhiễu & bị chặn trên bởi tiền mặt khả dụng thực tế (v2.1):
 * - Nếu sổ thật chưa có giao dịch nào & tiền mặt = 0 -> trả trạng thái UNINITIALIZED (không bao giờ báo 203.704đ ảo!)
 * - Công thức: SafeToSpend_daily = max(0, min(BudgetPool_rem, LiquidUnallocatedCash_startOfDay - UnpaidFixedBills) / DaysRemaining)
 * - Ràng buộc trạng thái PAST | CURRENT | FUTURE
 */
export function calculateCycleSafeToSpend(params: {
  monthlyBudget: number;
  entries: LedgerEntry[];
  recurringBills: RecurringBill[];
  accountMap: Map<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  liquidUnallocatedCash?: number;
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
    totalActiveEntriesCount,
    now = new Date(),
  } = params;

  const activeTotalCount =
    totalActiveEntriesCount ??
    entries.filter((e) => e.deletedAt === null).length;

  // Trạng thái UNINITIALIZED: sổ trống chưa khởi tạo số dư hoặc chưa có khoản lương đầu tiên
  if (activeTotalCount === 0 && (liquidUnallocatedCash ?? 0) === 0) {
    return {
      status: 'uninitialized',
      isUninitialized: true,
      isCashConstrained: false,
      temporalStatus: cycleWindow.status,
      dailyAllowance: 0,
      remainingToday: 0,
      spentTodayDiscretionary: 0,
      spentTotalCycle: 0,
      unpaidFixedBills: 0,
      remainingCyclePool: 0,
      daysRemaining: cycleWindow.daysRemaining,
      progressRatio: 0,
      rebalanceCutTomorrow: 0,
    };
  }

  const todayStartMs = startOfDay(now).getTime();
  const tomorrowStartMs = todayStartMs + 86_400_000;

  let spentBeforeToday = 0;
  let spentTodayAll = 0;
  let spentTodayDiscretionary = 0;

  for (const entry of entries) {
    if (entry.deletedAt !== null || entry.budgetCycle !== cycleWindow.cycleKey) {
      continue;
    }
    const expSum = getEntryCategoryAmounts(entry, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (expSum === 0) continue;

    if (
      cycleWindow.status === 'CURRENT' &&
      entry.occurredAt >= todayStartMs &&
      entry.occurredAt < tomorrowStartMs
    ) {
      spentTodayAll += expSum;
      if (entry.behavior !== 'fixed') {
        spentTodayDiscretionary += expSum;
      }
    } else if (
      cycleWindow.status !== 'CURRENT' ||
      entry.occurredAt < todayStartMs
    ) {
      spentBeforeToday += expSum;
    }
  }

  const spentTotalCycle = Math.max(0, spentBeforeToday + spentTodayAll);

  const unpaidFixedBills = recurringBills
    .filter(
      (b) =>
        b.isActive &&
        b.archivedAt === null &&
        b.lastPaidCycle !== cycleWindow.cycleKey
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
      spentTotalCycle,
      unpaidFixedBills,
      remainingCyclePool: budgetRemainingPool,
      daysRemaining: cycleWindow.daysRemaining,
      progressRatio: ratio,
      rebalanceCutTomorrow: 0,
    };
  }

  const budgetPoolStartOfToday =
    monthlyBudget - unpaidFixedBills - spentBeforeToday;

  // Chặn trên bởi tiền mặt khả dụng thực tế (cộng lại spentTodayAll để ra tiền đầu ngày, tránh trừ kép!)
  let effectivePoolStartOfToday = budgetPoolStartOfToday;
  let isCashConstrained = false;
  let remainingCyclePool = budgetRemainingPool;

  if (liquidUnallocatedCash !== undefined) {
    const cashStartOfToday = liquidUnallocatedCash + spentTodayAll;
    const cashPoolStartOfToday = cashStartOfToday - unpaidFixedBills;
    if (cashPoolStartOfToday < budgetPoolStartOfToday) {
      effectivePoolStartOfToday = cashPoolStartOfToday;
      isCashConstrained = true;
    }
    remainingCyclePool = Math.min(
      budgetRemainingPool,
      liquidUnallocatedCash - unpaidFixedBills
    );
  }

  const dailyAllowance = Math.max(
    0,
    Math.round(effectivePoolStartOfToday / Math.max(1, cycleWindow.daysRemaining))
  );
  const remainingToday = dailyAllowance - spentTodayAll;

  let status: 'safe' | 'warning' | 'danger' = 'safe';
  if (effectivePoolStartOfToday <= 0 || remainingToday < 0 || dailyAllowance <= 0) {
    status = 'danger';
  } else if (remainingToday <= dailyAllowance * 0.3) {
    status = 'warning';
  }

  const progressRatio =
    dailyAllowance > 0
      ? Math.min(1, Math.max(0, remainingToday / dailyAllowance))
      : 0;

  const nextDays = Math.max(1, cycleWindow.daysRemaining - 1);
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
    spentTotalCycle,
    unpaidFixedBills,
    remainingCyclePool,
    daysRemaining: cycleWindow.daysRemaining,
    progressRatio,
    rebalanceCutTomorrow,
  };
}

/**
 * Thống kê "Ngày 0đ" chính xác theo ledgerEpoch = ngày có giao dịch đầu tiên (trị P1-2!)
 */
export function buildCycleZeroSpendAndHeatmap(params: {
  entries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  excludeFixed: boolean;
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
    ledgerEpoch,
    now = new Date(),
  } = params;

  const activeEntries = entries.filter((e) => e.deletedAt === null);
  const earliestEntryMs = activeEntries.reduce(
    (min, e) => (e.occurredAt < min ? e.occurredAt : min),
    Number.POSITIVE_INFINITY
  );
  const effectiveEpoch = startOfDay(
    new Date(
      Math.min(
        ledgerEpoch ?? Number.POSITIVE_INFINITY,
        earliestEntryMs
      )
    )
  ).getTime();

  const startDate = new Date(cycleWindow.startMs);
  const jsDow = getDay(startDate);
  const leadingEmptyCells = jsDow === 0 ? 6 : jsDow - 1;
  const todayEndMs = startOfDay(now).getTime() + 86_400_000 - 1;

  const daySums = new Map<number, { amount: number; count: number }>();

  for (const entry of activeEntries) {
    if (entry.budgetCycle !== cycleWindow.cycleKey) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;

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
    const cellDateMs = startOfDay(
      new Date(cycleWindow.startMs + i * 86_400_000)
    ).getTime();
    const dObj = new Date(cellDateMs);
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
 * Biểu đồ Đường Chi Tiêu Lũy Kế (hỗ trợ bật/tắt lọc Chi cố định & vạch mục tiêu ổn định không nhảy giữa tháng!)
 */
export function buildCycleBurnRate(params: {
  entries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  prevCycleWindow: BudgetCycleWindow;
  monthlyBudget: number;
  plannedFixedBudget?: number;
  excludeFixed: boolean;
}): CycleBurnPoint[] {
  const {
    entries,
    accountMap,
    cycleWindow,
    prevCycleWindow,
    monthlyBudget,
    plannedFixedBudget = 0,
    excludeFixed,
  } = params;

  const effectiveBudgetCap = excludeFixed
    ? Math.max(0, monthlyBudget - plannedFixedBudget)
    : monthlyBudget;

  const dailyThis = new Array<number>(cycleWindow.totalDays + 1).fill(0);
  const dailyPrev = new Array<number>(prevCycleWindow.totalDays + 1).fill(0);

  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;
    const expSum = getEntryCategoryAmounts(entry, accountMap)
      .filter((c) => c.type === 'expense')
      .reduce((s, c) => s + c.signedAmount, 0);
    if (expSum === 0) continue;

    if (entry.budgetCycle === cycleWindow.cycleKey) {
      const idx = Math.min(
        cycleWindow.totalDays,
        Math.max(
          1,
          differenceInCalendarDays(
            new Date(entry.occurredAt),
            new Date(cycleWindow.startMs)
          ) + 1
        )
      );
      dailyThis[idx] += expSum;
    } else if (entry.budgetCycle === prevCycleWindow.cycleKey) {
      const idx = Math.min(
        prevCycleWindow.totalDays,
        Math.max(
          1,
          differenceInCalendarDays(
            new Date(entry.occurredAt),
            new Date(prevCycleWindow.startMs)
          ) + 1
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
    const dayDate = new Date(cycleWindow.startMs + (d - 1) * 86_400_000);

    points.push({
      dayIndex: d,
      label: format(dayDate, 'dd/MM'),
      thisCycle: d <= cutoff ? Math.max(0, accThis) : null,
      prevCycle: Math.max(0, accPrev),
      budgetPace: Math.round((effectiveBudgetCap / cycleWindow.totalDays) * d),
    });
  }

  return points;
}

/**
 * Cơ cấu Danh mục Chi Tiêu (có thanh Ngân sách từng danh mục + so sánh chu kỳ trước!)
 */
export function buildCycleCategoryBreakdown(params: {
  entries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  cycleKey: string;
  prevCycleKey: string;
  excludeFixed: boolean;
}): CycleCategorySlice[] {
  const { entries, accountMap, cycleKey, prevCycleKey, excludeFixed } = params;

  const curr = new Map<
    string,
    { amount: number; fixedAmt: number; count: number }
  >();
  const prev = new Map<string, number>();

  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;

    const cats = getEntryCategoryAmounts(entry, accountMap).filter(
      (c) => c.type === 'expense'
    );
    for (const c of cats) {
      if (entry.budgetCycle === cycleKey) {
        const cur = curr.get(c.categoryId) ?? { amount: 0, fixedAmt: 0, count: 0 };
        curr.set(c.categoryId, {
          amount: cur.amount + c.signedAmount,
          fixedAmt:
            cur.fixedAmt + (entry.behavior === 'fixed' ? c.signedAmount : 0),
          count: cur.count + 1,
        });
      } else if (entry.budgetCycle === prevCycleKey) {
        prev.set(c.categoryId, (prev.get(c.categoryId) ?? 0) + c.signedAmount);
      }
    }
  }

  const totalExpense = Array.from(curr.values()).reduce(
    (s, v) => s + Math.max(0, v.amount),
    0
  );

  const slices: CycleCategorySlice[] = [];
  for (const [catId, stat] of curr.entries()) {
    const netAmt = Math.max(0, stat.amount);
    if (netAmt === 0) continue;
    const acc = accountMap.get(catId);
    if (!acc) continue;

    const prevAmt = Math.max(0, prev.get(catId) ?? 0);
    const changePct =
      prevAmt > 0 ? Math.round(((netAmt - prevAmt) / prevAmt) * 100) : null;

    slices.push({
      categoryId: catId,
      name: acc.name,
      icon: acc.icon,
      color: acc.color,
      amount: netAmt,
      prevAmount: prevAmt,
      sharePct: totalExpense > 0 ? (netAmt / totalExpense) * 100 : 0,
      changePct,
      txCount: stat.count,
      monthlyBudget: acc.monthlyBudget,
      budgetUsedPct:
        acc.monthlyBudget && acc.monthlyBudget > 0
          ? Math.round((netAmt / acc.monthlyBudget) * 100)
          : undefined,
      isFixedDominant: stat.fixedAmt >= netAmt * 0.5,
    });
  }

  return slices.sort((a, b) => b.amount - a.amount);
}

/**
 * Dòng tiền 6 Chu kỳ gần nhất (tách rõ Thu / Chi cố định / Chi linh hoạt / % Tiết kiệm)
 */
export function buildSixCycleCashflow(params: {
  cycleKey: string;
  entries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
}): SixCycleCashflowPoint[] {
  const { cycleKey, entries, accountMap } = params;
  const out: SixCycleCashflowPoint[] = [];

  for (let offset = 5; offset >= 0; offset--) {
    const k = shiftCycleKey(cycleKey, -offset);
    const totals = computeCycleTotals(entries, k, accountMap);
    const monthNum = Number(k.split('-')[1] ?? '1');
    out.push({
      cycleKey: k,
      label: `T${monthNum}`,
      income: totals.totalIncome,
      expense: totals.totalExpense,
      fixedExpense: totals.fixedExpense,
      discretionaryExpense: totals.discretionaryExpense + totals.irregularExpense,
      savingsRate: totals.savingsRate,
    });
  }

  return out;
}

/**
 * Biểu đồ Sankey Dòng Chảy Tiền Tệ cân bằng tuyệt đối 2 vế
 */
export function buildCycleSankey(params: {
  entries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  cycleKey: string;
}): SankeyGraphData | null {
  const { entries, accountMap, cycleKey } = params;

  const incMap = new Map<string, number>();
  const expMap = new Map<string, number>();

  for (const entry of entries) {
    if (entry.deletedAt !== null || entry.budgetCycle !== cycleKey) continue;
    for (const c of getEntryCategoryAmounts(entry, accountMap)) {
      if (c.type === 'income') {
        incMap.set(c.categoryId, (incMap.get(c.categoryId) ?? 0) + c.signedAmount);
      } else {
        expMap.set(c.categoryId, (expMap.get(c.categoryId) ?? 0) + c.signedAmount);
      }
    }
  }

  const positiveIncomes = Array.from(incMap.entries())
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const positiveExpenses = Array.from(expMap.entries())
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  const totalIn = positiveIncomes.reduce((s, [, v]) => s + v, 0);
  const totalOut = positiveExpenses.reduce((s, [, v]) => s + v, 0);
  if (totalIn === 0 && totalOut === 0) return null;

  const nodes: SankeyGraphData['nodes'] = [];
  const links: SankeyGraphData['links'] = [];

  for (const [id, val] of positiveIncomes) {
    const acc = accountMap.get(id);
    nodes.push({
      id: `in_${id}`,
      name: acc ? `${acc.icon} ${acc.name.split(' & ')[0]}` : 'Thu nhập',
      color: acc?.color ?? '#10B981',
      amount: val,
    });
  }

  if (totalOut > totalIn) {
    nodes.push({
      id: 'in_reserve',
      name: '🏦 Quỹ kỳ trước',
      color: '#F59E0B',
      amount: totalOut - totalIn,
    });
  }

  const hubIdx = nodes.length;
  nodes.push({
    id: 'hub',
    name: 'Tổng quỹ kỳ',
    color: '#34D399',
    amount: Math.max(totalIn, totalOut),
  });

  for (let i = 0; i < hubIdx; i++) {
    links.push({
      source: i,
      target: hubIdx,
      value: nodes[i].amount,
      color: nodes[i].color,
    });
  }

  // Gom tự động ở mức Top 6 danh mục lớn nhất + 1 nhánh "Khác (N mục)" có thể chạm mở rộng!
  const topExp = positiveExpenses.slice(0, 6);
  const restEntries = positiveExpenses.slice(6);
  const restExp = restEntries.reduce((s, [, v]) => s + v, 0);
  const groupedRestItems: SankeyGroupedItem[] = restEntries.map(([id, val]) => {
    const acc = accountMap.get(id);
    return {
      id,
      name: acc?.name ?? 'Khác',
      icon: acc?.icon ?? '📦',
      color: acc?.color ?? '#64748B',
      amount: val,
    };
  });

  for (const [id, val] of topExp) {
    const acc = accountMap.get(id);
    const idx = nodes.length;
    const color = acc?.color ?? '#F43F5E';
    nodes.push({
      id: `out_${id}`,
      name: acc ? `${acc.icon} ${acc.name.split(' & ')[0]}` : 'Chi tiêu',
      color,
      amount: val,
    });
    links.push({ source: hubIdx, target: idx, value: val, color });
  }

  if (restExp > 0) {
    const idx = nodes.length;
    nodes.push({
      id: 'out_rest',
      name: `📦 Khác (${groupedRestItems.length} mục)`,
      color: '#64748B',
      amount: restExp,
    });
    links.push({ source: hubIdx, target: idx, value: restExp, color: '#64748B' });
  }

  if (totalIn > totalOut) {
    const idx = nodes.length;
    nodes.push({
      id: 'out_saved',
      name: '💎 Giữ lại / Tích lũy',
      color: '#6366F1',
      amount: totalIn - totalOut,
    });
    links.push({
      source: hubIdx,
      target: idx,
      value: totalIn - totalOut,
      color: '#6366F1',
    });
  }

  return { nodes, links, groupedRestItems };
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
 * Phân tích Hành vi theo Thứ (Trung bình + Trung vị, loại chi cố định!) & 5 Khung giờ trong ngày (P1-9)
 */
export function buildBehaviorAndTimeOfDay(params: {
  entries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  cycleWindow: BudgetCycleWindow;
  excludeFixed: boolean;
}): {
  weekdays: WeekdayStat[];
  peakDay: WeekdayStat | null;
  timeOfDay: TimeOfDayStat[];
  smallTxCount: number;
  smallTxTotal: number;
} {
  const { entries, accountMap, cycleWindow, excludeFixed } = params;
  const labels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  // Đếm chính xác số lần mỗi Thứ xuất hiện trong chu kỳ để chia trung bình không bị méo (trị P1-9!)
  const occurrences = new Array<number>(7).fill(0);
  const dailyTotalsByDow: Array<Map<number, number>> = Array.from(
    { length: 7 },
    () => new Map()
  );

  for (let i = 0; i < cycleWindow.totalDays; i++) {
    const dayStart = startOfDay(
      new Date(cycleWindow.startMs + i * 86_400_000)
    ).getTime();
    const jsDow = getDay(new Date(dayStart));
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

  for (const entry of entries) {
    if (entry.deletedAt !== null || entry.budgetCycle !== cycleWindow.cycleKey) {
      continue;
    }
    if (excludeFixed && entry.behavior === 'fixed') continue;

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
    const occ = Math.max(1, occurrences[idx]);
    const dayVals = Array.from(dailyTotalsByDow[idx].values());
    return {
      dayIndex: idx + 1,
      label,
      totalAmount: totalByDow[idx],
      occurrencesInCycle: occ,
      averageAmount: Math.round(totalByDow[idx] / occ),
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

/**
 * Trợ lý Cảnh báo Thông minh (Chống nhiễu Chi cố định P1-1 & tuyệt đối không formatVND trực tiếp -> bảo toàn Privacy Mode!)
 */
export function buildCycleSmartInsights(params: {
  entries: LedgerEntry[];
  accounts: LedgerAccount[];
  accountMap: Map<string, LedgerAccount>;
  accountBalances: Map<string, number>;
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
  const todayDay = now.getDate();

  // 1. Hóa đơn định kỳ sắp đến hạn
  for (const bill of recurringBills) {
    if (!bill.isActive || bill.archivedAt !== null || bill.lastPaidCycle === cycleKey) {
      continue;
    }
    const diff = bill.dayOfMonth - todayDay;
    if (diff >= -3 && diff <= 5) {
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
      break;
    }
  }

  // 2. Tốc độ tiêu CHI LINH HOẠT 7 ngày qua (loại trừ tiền trọ/học phí cố định -> trị P1-1!)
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
    else if (e.occurredAt >= nowMs - 14 * dayMs && e.occurredAt < nowMs - 7 * dayMs) {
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
          'Đã loại trừ chi cố định (tiền trọ/4G) — tuần này bạn tiêu nhanh hơn tuần trước.',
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

  // 3. Cà phê & Đồ uống (Privacy-safe: tách phoBowls ra trường riêng để ẩn khi bật Privacy Mode!)
  let bobaTotal = 0;
  for (const e of entries) {
    if (e.deletedAt !== null || e.budgetCycle !== cycleKey) continue;
    for (const c of getEntryCategoryAmounts(e, accountMap)) {
      if (c.categoryId === 'cat_drink') bobaTotal += c.signedAmount;
    }
  }
  if (bobaTotal >= 70_000) {
    insights.push({
      id: 'boba_total',
      emoji: '🧋',
      title: 'Chi cho Cà phê & Đồ uống kỳ này',
      description: 'Theo dõi nhịp chi đồ uống hằng ngày để tối ưu ngân sách linh hoạt.',
      tone: bobaTotal > 500_000 ? 'amber' : 'indigo',
      moneyValue: bobaTotal,
      moneyTemplate: 'boba',
      phoBowls: Math.max(1, Math.round(bobaTotal / 45_000)),
    });
  }

  // 4. Ngày 0đ thực tế (từ ledgerEpoch)
  if (zeroSpendDays >= 2) {
    insights.push({
      id: 'zero_days',
      emoji: '✨',
      title: `Kỷ luật ${zeroSpendDays} ngày "0 đồng"`,
      description: 'Những ngày không tiêu linh hoạt giúp bạn dư hạn mức cho cuối kỳ.',
      tone: 'emerald',
    });
  }

  // 5. Dư nợ Thẻ tín dụng / Ví Trả Sau (ưu tiên dư nợ sao kê đến hạn nếu có!)
  const indebtedCredit = accounts.find(
    (a) =>
      a.type === 'asset_wallet' &&
      a.walletSubType === 'credit' &&
      a.archivedAt === null &&
      ((a.statementBalance ?? 0) > 0 || (accountBalances.get(a.id) ?? 0) < 0)
  );
  if (indebtedCredit) {
    const currentDebt = Math.abs(Math.min(0, accountBalances.get(indebtedCredit.id) ?? 0));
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

/**
 * Sắp xếp lịch sử ngân sách dự phòng cho Bộ nhớ NLP (chuyển vào `useLedgerStore`)
 */
export function resolveActiveCycleFromSettings(
  anchorDay: number,
  now = new Date()
): string {
  const safeAnchor = Math.min(28, Math.max(1, anchorDay));
  if (safeAnchor === 1) return format(now, 'yyyy-MM');
  return now.getDate() >= safeAnchor
    ? format(now, 'yyyy-MM')
    : shiftCycleKey(format(now, 'yyyy-MM'), -1);
}
