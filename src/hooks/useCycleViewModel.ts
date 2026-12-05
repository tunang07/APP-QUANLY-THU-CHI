import { useMemo } from 'react';
import {
  resolveBudgetCycleWindow,
  shiftCycleKey,
} from '@/domain/finance/budgetCycle';
import {
  buildCycleSmartInsights,
  buildCycleZeroSpendAndHeatmap,
  calculateCycleSafeToSpend,
  computeCycleTotals,
  getEntryCategoryAmounts,
} from '@/domain/finance/cycleAnalytics';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import {
  formatTransactionGroupHeader,
  getDayStartKey,
} from '@/lib/finance/dateUtils';
import { useLedgerStore } from '@/stores/useLedgerStore';

export interface EntryDayGroup {
  dayStartMs: number;
  label: string;
  netCashflow: number;
  items: LedgerEntry[];
}

/**
 * Selector đọc trực tiếp từ In-Memory Read Model (CQRS-lite):
 * 0 lượt đọc Dexie lặp lại khi đổi tab / tìm kiếm / lọc, phản hồi < 1ms!
 */
export function useCycleViewModel(cycleKey: string) {
  const tenant = useLedgerStore((s) => s.tenant);
  const accounts = useLedgerStore((s) => s.accounts);
  const entries = useLedgerStore((s) => s.entries);
  const recurringBills = useLedgerStore((s) => s.recurringBills);
  const quickTemplates = useLedgerStore((s) => s.quickTemplates);
  const nlpMemory = useLedgerStore((s) => s.nlpMemory);
  const settings = useLedgerStore((s) => s.settings);
  const derived = useLedgerStore((s) => s.derived);

  return useMemo(() => {
    const accountMap = new Map<string, LedgerAccount>(
      accounts.map((a) => [a.id, a])
    );
    const activeEntries = entries.filter((e) => e.deletedAt === null);
    const prevCycleKey = shiftCycleKey(cycleKey, -1);

    const cycleWindow = resolveBudgetCycleWindow({
      cycleKey,
      anchorDay: settings.cycleAnchorDay,
      mode: settings.budgetCycleMode,
      entries: activeEntries,
    });

    const prevCycleWindow = resolveBudgetCycleWindow({
      cycleKey: prevCycleKey,
      anchorDay: settings.cycleAnchorDay,
      mode: settings.budgetCycleMode,
      entries: activeEntries,
    });

    const activeWallets = accounts.filter(
      (a) => a.type === 'asset_wallet' && a.archivedAt === null
    );
    const activeEnvelopes = accounts.filter(
      (a) => a.type === 'asset_envelope' && a.archivedAt === null
    );
    const activeCategories = accounts.filter(
      (a) => (a.type === 'expense' || a.type === 'income') && a.archivedAt === null
    );
    const activeCounterparties = accounts.filter(
      (a) =>
        (a.type === 'receivable' || a.type === 'payable') &&
        a.archivedAt === null
    );

    const cycleEntries = activeEntries.filter(
      (e) => e.budgetCycle === cycleKey
    );

    const totals = computeCycleTotals(activeEntries, cycleKey, accountMap);
    const safeToSpend = calculateCycleSafeToSpend({
      monthlyBudget: settings.monthlyBudget,
      entries: activeEntries,
      recurringBills,
      accountMap,
      cycleWindow,
      liquidUnallocatedCash: derived.liquidUnallocatedCash,
      totalActiveEntriesCount: activeEntries.length,
    });

    const plannedFixedBudget = recurringBills
      .filter(
        (b) => b.isActive && b.archivedAt === null && b.behavior === 'fixed'
      )
      .reduce((sum, b) => sum + b.amount, 0);

    const zeroSpendAndHeatmap = buildCycleZeroSpendAndHeatmap({
      entries: activeEntries,
      accountMap,
      cycleWindow,
      excludeFixed: true, // Loại tiền trọ khỏi ngày 0đ & ngày cháy ví!
      ledgerEpoch: settings.ledgerEpoch,
    });

    const insights = buildCycleSmartInsights({
      entries: activeEntries,
      accounts,
      accountMap,
      accountBalances: derived.accountBalances,
      recurringBills,
      cycleKey,
      zeroSpendDays: zeroSpendAndHeatmap.zeroSpendDays,
    });

    // Nhóm giao dịch theo ngày
    const groupMap = new Map<number, EntryDayGroup>();
    for (const entry of cycleEntries) {
      const dayKey = getDayStartKey(entry.occurredAt);
      let g = groupMap.get(dayKey);
      if (!g) {
        g = {
          dayStartMs: dayKey,
          label: formatTransactionGroupHeader(entry.occurredAt),
          netCashflow: 0,
          items: [],
        };
        groupMap.set(dayKey, g);
      }
      g.items.push(entry);
      const cats = getEntryCategoryAmounts(entry, accountMap);
      for (const c of cats) {
        if (c.type === 'income') g.netCashflow += c.signedAmount;
        else g.netCashflow -= c.signedAmount;
      }
    }

    const dayGroups = Array.from(groupMap.values()).sort(
      (a, b) => b.dayStartMs - a.dayStartMs
    );

    const totalEnvelopeTarget = activeEnvelopes.reduce(
      (s, e) => s + (e.targetAmount ?? 0),
      0
    );

    return {
      tenant,
      accounts,
      accountMap,
      activeWallets,
      activeEnvelopes,
      activeCategories,
      activeCounterparties,
      allActiveEntries: activeEntries,
      cycleEntries,
      dayGroups,
      recurringBills: recurringBills.filter((b) => b.archivedAt === null),
      quickTemplates,
      nlpMemory,
      settings,
      derived,
      cycleWindow,
      prevCycleWindow,
      prevCycleKey,
      totals,
      safeToSpend,
      plannedFixedBudget,
      zeroSpendDays: zeroSpendAndHeatmap.zeroSpendDays,
      longestZeroStreak: zeroSpendAndHeatmap.longestZeroStreak,
      peakDiscretionaryDay: zeroSpendAndHeatmap.peakSpendDay,
      insights,
      totalEnvelopeTarget,
    };
  }, [
    tenant,
    accounts,
    entries,
    recurringBills,
    quickTemplates,
    nlpMemory,
    settings,
    derived,
    cycleKey,
  ]);
}

export type CycleViewModel = ReturnType<typeof useCycleViewModel>;
