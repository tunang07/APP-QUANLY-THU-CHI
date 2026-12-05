import { format } from 'date-fns';
import type {
  CashflowBehavior,
  EventBudget,
  LedgerAccount,
  LedgerEntry,
  RecurringBill,
} from '@/domain/ledger/types';
import { shiftCycleKey } from './budgetCycle';

export interface CycleTotals {
  totalIncome: number;
  totalExpense: number;         // Tổng chi ròng (đã trừ refund!)
  fixedExpense: number;         // Chi cố định (nhà ở, điện nước, 4G)
  discretionaryExpense: number; // Chi linh hoạt hằng ngày
  irregularExpense: number;     // Chi đột xuất
  totalRefunds: number;
  netCashflow: number;
  savingsRate: number;
}

/**
 * Xây dựng tập #tag sự kiện cần tách khỏi biểu đồ chi tiêu sinh hoạt tháng
 */
export function getExcludedEventTagSet(
  eventBudgets: EventBudget[]
): Set<string> {
  const out = new Set<string>();
  for (const ev of eventBudgets) {
    if (
      ev.archivedAt === null &&
      (ev.deletedAt ?? null) === null &&
      (ev.excludeFromMonthlyAnalytics ?? true)
    ) {
      out.add(ev.tag.toLowerCase());
    }
  }
  return out;
}

export function entryMatchesAnyTag(
  entry: LedgerEntry,
  tagSet?: ReadonlySet<string>
): boolean {
  if (!tagSet || tagSet.size === 0 || !entry.tags || entry.tags.length === 0) {
    return false;
  }
  return entry.tags.some((t) => tagSet.has(t.toLowerCase()));
}

/**
 * Single Source of Truth (SSOT) cho trạng thái đã đóng Hóa đơn Định kỳ trong chu kỳ `cycleKey`:
 * Suy diễn trực tiếp từ bảng `entries` (không phụ thuộc biến đơn `bill.lastPaidCycle` gây sai kỳ cũ!).
 * Chỉ fallback sang `bill.lastPaidCycle === cycleKey` nếu không có bút toán mang `recurringBillId` (tương thích ngược).
 */
export function isRecurringBillPaidInCycle(
  bill: RecurringBill,
  cycleKey: string,
  entries: LedgerEntry[]
): boolean {
  const hasMatchingEntry = entries.some(
    (e) =>
      e.deletedAt === null &&
      e.budgetCycle === cycleKey &&
      e.metadata?.recurringBillId === bill.id
  );
  if (hasMatchingEntry) return true;

  // Tương thích ngược với dữ liệu cũ tạo trước khi gắn recurringBillId
  if (bill.lastPaidCycle === cycleKey) {
    const hasAnyBillLinkedInLedger = entries.some(
      (e) => e.deletedAt === null && e.metadata?.recurringBillId === bill.id
    );
    if (!hasAnyBillLinkedInLedger) return true;
  }
  return false;
}

/**
 * Đọc số tiền chi/thu ròng từ một LedgerEntry (hỗ trợ cả expense, refund, split-bill & split-category!)
 */
export function getEntryCategoryAmounts(
  entry: LedgerEntry,
  accountMap: ReadonlyMap<string, LedgerAccount>
): Array<{
  categoryId: string;
  type: 'expense' | 'income';
  signedAmount: number;
}> {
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
      res.push({ categoryId: acc.id, type: 'expense', signedAmount: p.amount });
    } else if (acc.type === 'income') {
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
  accountMap: ReadonlyMap<string, LedgerAccount>,
  excludedEventTags?: ReadonlySet<string>
): CycleTotals {
  let totalIncome = 0;
  let fixedExpense = 0;
  let discretionaryExpense = 0;
  let irregularExpense = 0;
  let totalRefunds = 0;

  for (const entry of entries) {
    if (entry.deletedAt !== null || entry.budgetCycle !== cycleKey) continue;
    const isExcludedEvent = entryMatchesAnyTag(entry, excludedEventTags);

    const catPostings = getEntryCategoryAmounts(entry, accountMap);
    for (const cp of catPostings) {
      if (cp.type === 'income') {
        totalIncome += cp.signedAmount;
      } else if (cp.type === 'expense') {
        if (isExcludedEvent) continue;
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
