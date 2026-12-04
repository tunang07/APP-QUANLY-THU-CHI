import {
  format,
  getDay,
  getDaysInMonth,
  isSameMonth,
  subMonths,
} from 'date-fns';
import type { Category, Transaction } from '@/db/schema';
import { getMonthDateRange, parseMonthKey } from './dateUtils';

export interface BurnRatePoint {
  day: number;
  label: string;
  thisMonth: number | null;
  prevMonth: number;
  budgetPace: number;
}

export interface CategorySliceItem {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  amount: number;
  prevAmount: number;
  sharePct: number;
  changePct: number | null;
  txCount: number;
}

export interface HeatmapDayCell {
  day: number;
  amount: number;
  txCount: number;
  isFuture: boolean;
  isZeroSpend: boolean;
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface SixMonthPoint {
  monthKey: string;
  label: string;
  income: number;
  expense: number;
  savingsRate: number;
}

export interface SankeyGraphData {
  nodes: Array<{ id: string; name: string; color: string; amount: number }>;
  links: Array<{ source: number; target: number; value: number; color: string }>;
}

export interface DayOfWeekStat {
  dayIndex: number; // 1=T2 ... 7=CN
  label: string;
  amount: number;
  count: number;
}

const isRealExpense = (tx: Transaction) =>
  tx.type === 'expense' && !tx.isBalanceAdjustment && !tx.isDebtSettlement;

const isRealIncome = (tx: Transaction) =>
  tx.type === 'income' && !tx.isBalanceAdjustment && !tx.isDebtSettlement;

/**
 * 1. Dữ liệu Biểu đồ Đường Chi tiêu Lũy kế (Copilot-style Cumulative Burn Rate)
 */
export function buildCumulativeBurnData(params: {
  monthKey: string;
  monthTransactions: Transaction[];
  prevMonthTransactions: Transaction[];
  monthlyBudget: number;
  now?: Date;
}): BurnRatePoint[] {
  const {
    monthKey,
    monthTransactions,
    prevMonthTransactions,
    monthlyBudget,
    now = new Date(),
  } = params;

  const targetDate = parseMonthKey(monthKey);
  const daysInThisMonth = getDaysInMonth(targetDate);
  const prevDate = subMonths(targetDate, 1);
  const daysInPrevMonth = getDaysInMonth(prevDate);
  const maxDays = Math.max(daysInThisMonth, daysInPrevMonth);

  const isCurrent = isSameMonth(targetDate, now);
  const isFutureMonth = targetDate.getTime() > now.getTime() && !isCurrent;
  const cutoffDay = isFutureMonth
    ? 0
    : isCurrent
      ? now.getDate()
      : daysInThisMonth;

  const dailyThis = new Array<number>(maxDays + 1).fill(0);
  const dailyPrev = new Array<number>(maxDays + 1).fill(0);

  for (const tx of monthTransactions) {
    if (isRealExpense(tx)) {
      const d = new Date(tx.date).getDate();
      dailyThis[d] += tx.amount;
    }
  }

  for (const tx of prevMonthTransactions) {
    if (isRealExpense(tx)) {
      const d = new Date(tx.date).getDate();
      dailyPrev[d] += tx.amount;
    }
  }

  const points: BurnRatePoint[] = [];
  let accThis = 0;
  let accPrev = 0;

  for (let d = 1; d <= daysInThisMonth; d++) {
    accThis += dailyThis[d] ?? 0;
    accPrev += dailyPrev[d] ?? 0;

    points.push({
      day: d,
      label: `Ngày ${d}`,
      thisMonth: d <= cutoffDay ? accThis : null,
      prevMonth: accPrev,
      budgetPace: Math.round((monthlyBudget / daysInThisMonth) * d),
    });
  }

  return points;
}

/**
 * 2. Cơ cấu Danh mục Chi tiêu + So sánh % Tháng trước
 */
export function buildCategoryBreakdown(params: {
  monthTransactions: Transaction[];
  prevMonthTransactions: Transaction[];
  categoryMap: Map<string, Category>;
}): CategorySliceItem[] {
  const { monthTransactions, prevMonthTransactions, categoryMap } = params;

  const currSums = new Map<string, { amount: number; count: number }>();
  const prevSums = new Map<string, number>();
  let totalExpense = 0;

  for (const tx of monthTransactions) {
    if (isRealExpense(tx) && tx.categoryId) {
      const prev = currSums.get(tx.categoryId) ?? { amount: 0, count: 0 };
      currSums.set(tx.categoryId, {
        amount: prev.amount + tx.amount,
        count: prev.count + 1,
      });
      totalExpense += tx.amount;
    }
  }

  for (const tx of prevMonthTransactions) {
    if (isRealExpense(tx) && tx.categoryId) {
      prevSums.set(
        tx.categoryId,
        (prevSums.get(tx.categoryId) ?? 0) + tx.amount
      );
    }
  }

  const items: CategorySliceItem[] = [];
  for (const [catId, stat] of currSums.entries()) {
    const cat = categoryMap.get(catId);
    if (!cat) continue;
    const prevAmount = prevSums.get(catId) ?? 0;
    const changePct =
      prevAmount > 0
        ? Math.round(((stat.amount - prevAmount) / prevAmount) * 100)
        : null;

    items.push({
      categoryId: catId,
      name: cat.name,
      icon: cat.icon,
      color: cat.color,
      amount: stat.amount,
      prevAmount,
      sharePct: totalExpense > 0 ? (stat.amount / totalExpense) * 100 : 0,
      changePct,
      txCount: stat.count,
    });
  }

  return items.sort((a, b) => b.amount - a.amount);
}

/**
 * 3. Lịch Nhiệt Chi tiêu (GitHub-Style Monthly Calendar Heatmap)
 */
export function buildCalendarHeatmap(params: {
  monthKey: string;
  monthTransactions: Transaction[];
  now?: Date;
}): {
  leadingEmptyCells: number;
  cells: HeatmapDayCell[];
} {
  const { monthKey, monthTransactions, now = new Date() } = params;
  const monthStart = parseMonthKey(monthKey);
  const totalDays = getDaysInMonth(monthStart);

  // Chuyển Chủ Nhật (0) -> 6, Thứ Hai (1) -> 0 để tuần bắt đầu từ Thứ Hai chuẩn VN
  const jsDow = getDay(monthStart);
  const leadingEmptyCells = jsDow === 0 ? 6 : jsDow - 1;

  const isCurrent = isSameMonth(monthStart, now);
  const isFutureMonth = monthStart.getTime() > now.getTime() && !isCurrent;

  const dayMap = new Map<number, { amount: number; count: number }>();
  for (const tx of monthTransactions) {
    if (isRealExpense(tx)) {
      const d = new Date(tx.date).getDate();
      const prev = dayMap.get(d) ?? { amount: 0, count: 0 };
      dayMap.set(d, { amount: prev.amount + tx.amount, count: prev.count + 1 });
    }
  }

  const hasAnyHistory = monthTransactions.length > 0;
  const cells: HeatmapDayCell[] = [];

  for (let d = 1; d <= totalDays; d++) {
    const isFuture = isFutureMonth || (isCurrent && d > now.getDate());
    const stat = dayMap.get(d) ?? { amount: 0, count: 0 };

    let intensity: 0 | 1 | 2 | 3 | 4 = 0;
    if (stat.amount > 0) {
      if (stat.amount <= 50_000) intensity = 1;
      else if (stat.amount <= 120_000) intensity = 2;
      else if (stat.amount <= 350_000) intensity = 3;
      else intensity = 4;
    }

    cells.push({
      day: d,
      amount: stat.amount,
      txCount: stat.count,
      isFuture,
      isZeroSpend: !isFuture && hasAnyHistory && stat.amount === 0,
      intensity,
    });
  }

  return { leadingEmptyCells, cells };
}

/**
 * 4. Dòng tiền 6 Tháng + Tỉ lệ Tiết kiệm (%)
 */
export function buildSixMonthCashflow(params: {
  monthKey: string;
  sixMonthTransactions: Transaction[];
}): SixMonthPoint[] {
  const { monthKey, sixMonthTransactions } = params;
  const anchor = parseMonthKey(monthKey);
  const result: SixMonthPoint[] = [];

  for (let offset = 5; offset >= 0; offset--) {
    const mDate = subMonths(anchor, offset);
    const mKey = format(mDate, 'yyyy-MM');
    const { startMs, endMs } = getMonthDateRange(mKey);

    let income = 0;
    let expense = 0;
    for (const tx of sixMonthTransactions) {
      if (tx.date < startMs || tx.date > endMs) continue;
      if (isRealIncome(tx)) income += tx.amount;
      else if (isRealExpense(tx)) expense += tx.amount;
    }

    const rawRate =
      income > 0 ? Math.round(((income - expense) / income) * 100) : 0;
    const savingsRate = Math.max(-100, Math.min(100, rawRate));

    result.push({
      monthKey: mKey,
      label: `T${format(mDate, 'M')}`,
      income,
      expense,
      savingsRate,
    });
  }

  return result;
}

/**
 * 5. Dữ liệu Biểu đồ Dòng chảy Tiền tệ (Sankey Cashflow)
 * Cân bằng toán học tuyệt đối giữa Đầu vào -> Tổng Thu -> Các Nhánh Chi & Tiết kiệm
 */
export function buildSankeyCashflow(params: {
  monthTransactions: Transaction[];
  categoryMap: Map<string, Category>;
}): SankeyGraphData | null {
  const { monthTransactions, categoryMap } = params;

  const incomeByCat = new Map<string, number>();
  const expenseByCat = new Map<string, number>();
  let totalIn = 0;
  let totalOut = 0;

  for (const tx of monthTransactions) {
    if (isRealIncome(tx)) {
      const key = tx.categoryId ?? 'cat_other_inc';
      incomeByCat.set(key, (incomeByCat.get(key) ?? 0) + tx.amount);
      totalIn += tx.amount;
    } else if (isRealExpense(tx)) {
      const key = tx.categoryId ?? 'cat_other_exp';
      expenseByCat.set(key, (expenseByCat.get(key) ?? 0) + tx.amount);
      totalOut += tx.amount;
    }
  }

  if (totalIn === 0 && totalOut === 0) return null;

  const nodes: SankeyGraphData['nodes'] = [];
  const links: SankeyGraphData['links'] = [];

  const hubVolume = Math.max(totalIn, totalOut);

  // Cột trái: Nguồn thu
  const sortedIncomes = Array.from(incomeByCat.entries()).sort(
    (a, b) => b[1] - a[1]
  );

  for (const [catId, val] of sortedIncomes) {
    const cat = categoryMap.get(catId);
    nodes.push({
      id: `in_${catId}`,
      name: cat ? `${cat.icon} ${cat.name.split(' & ')[0]}` : 'Thu nhập',
      color: cat?.color ?? '#10B981',
      amount: val,
    });
  }

  // Nếu tháng này tiêu nhiều hơn thu, thêm nút "Trích số dư cũ" để Sankey cân bằng 100%
  if (totalOut > totalIn) {
    nodes.push({
      id: 'in_reserve',
      name: '🏦 Quỹ tháng trước',
      color: '#F59E0B',
      amount: totalOut - totalIn,
    });
  }

  // Nút trung tâm: Tổng dòng tiền
  const hubIndex = nodes.length;
  nodes.push({
    id: 'hub_total',
    name: 'Tổng quỹ tháng',
    color: '#34D399',
    amount: hubVolume,
  });

  for (let i = 0; i < hubIndex; i++) {
    links.push({
      source: i,
      target: hubIndex,
      value: nodes[i].amount,
      color: nodes[i].color,
    });
  }

  // Cột phải: Top 4 Danh mục Chi + Chi khác + Tiết kiệm còn dư
  const sortedExpenses = Array.from(expenseByCat.entries()).sort(
    (a, b) => b[1] - a[1]
  );
  const topExpenses = sortedExpenses.slice(0, 4);
  const restExpensesSum = sortedExpenses
    .slice(4)
    .reduce((acc, [, v]) => acc + v, 0);

  for (const [catId, val] of topExpenses) {
    const cat = categoryMap.get(catId);
    const targetIdx = nodes.length;
    const color = cat?.color ?? '#F43F5E';
    nodes.push({
      id: `out_${catId}`,
      name: cat ? `${cat.icon} ${cat.name.split(' & ')[0]}` : 'Chi tiêu',
      color,
      amount: val,
    });
    links.push({
      source: hubIndex,
      target: targetIdx,
      value: val,
      color,
    });
  }

  if (restExpensesSum > 0) {
    const targetIdx = nodes.length;
    nodes.push({
      id: 'out_others',
      name: '📦 Khoản nhỏ khác',
      color: '#64748B',
      amount: restExpensesSum,
    });
    links.push({
      source: hubIndex,
      target: targetIdx,
      value: restExpensesSum,
      color: '#64748B',
    });
  }

  if (totalIn > totalOut) {
    const saved = totalIn - totalOut;
    const targetIdx = nodes.length;
    nodes.push({
      id: 'out_saved',
      name: '💎 Giữ lại / Tiết kiệm',
      color: '#6366F1',
      amount: saved,
    });
    links.push({
      source: hubIndex,
      target: targetIdx,
      value: saved,
      color: '#6366F1',
    });
  }

  return { nodes, links };
}

/**
 * 6. Thói quen Hành vi theo Thứ trong tuần & Latte Factor (Khoản nhỏ <= 50k)
 */
export function buildBehavioralPattern(monthTransactions: Transaction[]): {
  weekdays: DayOfWeekStat[];
  peakDay: DayOfWeekStat | null;
  smallTxCount: number;
  smallTxTotal: number;
} {
  const labels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  const weekdays: DayOfWeekStat[] = labels.map((label, idx) => ({
    dayIndex: idx + 1,
    label,
    amount: 0,
    count: 0,
  }));

  let smallTxCount = 0;
  let smallTxTotal = 0;

  for (const tx of monthTransactions) {
    if (!isRealExpense(tx)) continue;

    const jsDay = getDay(new Date(tx.date)); // 0=CN, 1=T2..6=T7
    const mappedIdx = jsDay === 0 ? 6 : jsDay - 1;
    weekdays[mappedIdx].amount += tx.amount;
    weekdays[mappedIdx].count += 1;

    if (tx.amount <= 50_000) {
      smallTxCount += 1;
      smallTxTotal += tx.amount;
    }
  }

  const peakDay =
    weekdays.reduce<DayOfWeekStat | null>(
      (best, cur) => (!best || cur.amount > best.amount ? cur : best),
      null
    ) ?? null;

  return {
    weekdays,
    peakDay: peakDay && peakDay.amount > 0 ? peakDay : null,
    smallTxCount,
    smallTxTotal,
  };
}
