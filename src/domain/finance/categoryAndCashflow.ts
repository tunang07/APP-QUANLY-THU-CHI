import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import { shiftCycleKey } from './budgetCycle';
import {
  computeCycleTotals,
  entryMatchesAnyTag,
  getEntryCategoryAmounts,
} from './ledgerSelectors';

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

/**
 * Cơ cấu Danh mục Chi Tiêu (có thanh Ngân sách từng danh mục, so sánh kỳ trước & tách sự kiện #tag)
 */
export function buildCycleCategoryBreakdown(params: {
  entries: LedgerEntry[];
  accountMap: ReadonlyMap<string, LedgerAccount>;
  cycleKey: string;
  prevCycleKey: string;
  excludeFixed: boolean;
  excludedEventTags?: ReadonlySet<string>;
}): CycleCategorySlice[] {
  const {
    entries,
    accountMap,
    cycleKey,
    prevCycleKey,
    excludeFixed,
    excludedEventTags,
  } = params;

  const curr = new Map<
    string,
    { amount: number; fixedAmt: number; count: number }
  >();
  const prev = new Map<string, number>();

  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    if (excludeFixed && entry.behavior === 'fixed') continue;
    if (entryMatchesAnyTag(entry, excludedEventTags)) continue;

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
  accountMap: ReadonlyMap<string, LedgerAccount>;
  excludedEventTags?: ReadonlySet<string>;
}): SixCycleCashflowPoint[] {
  const { cycleKey, entries, accountMap, excludedEventTags } = params;
  const out: SixCycleCashflowPoint[] = [];

  for (let offset = 5; offset >= 0; offset--) {
    const k = shiftCycleKey(cycleKey, -offset);
    const totals = computeCycleTotals(entries, k, accountMap, excludedEventTags);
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
  accountMap: ReadonlyMap<string, LedgerAccount>;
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
