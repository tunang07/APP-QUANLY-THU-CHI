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
  getExcludedEventTagSet,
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
 * Selector đọc trực tiếp từ In-Memory Read Model:
 * 0 lượt đọc Dexie lặp lại khi đổi tab / lọc, tách sạch Event Budgets khỏi chi tiêu sinh hoạt tháng!
 */
export function useCycleViewModel(cycleKey: string) {
  const tenant = useLedgerStore((s) => s.tenant);
  const accounts = useLedgerStore((s) => s.accounts);
  const entries = useLedgerStore((s) => s.entries);
  const recurringBills = useLedgerStore((s) => s.recurringBills);
  const eventBudgets = useLedgerStore((s) => s.eventBudgets);
  const quickTemplates = useLedgerStore((s) => s.quickTemplates);
  const nlpMemory = useLedgerStore((s) => s.nlpMemory);
  const settings = useLedgerStore((s) => s.settings);
  const deviceConfig = useLedgerStore((s) => s.deviceConfig);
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

    const activeEventBudgets = eventBudgets.filter(
      (ev) => ev.archivedAt === null && (ev.deletedAt ?? null) === null
    );
    const excludedEventTags = getExcludedEventTagSet(activeEventBudgets);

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
      creditCardObligationReserve: derived.creditCardObligationReserve,
      excludedEventTags,
      totalActiveEntriesCount: activeEntries.length,
    });

    const plannedFixedBudget = recurringBills
      .filter(
        (b) =>
          b.isActive &&
          b.archivedAt === null &&
          (b.deletedAt ?? null) === null &&
          b.behavior === 'fixed'
      )
      .reduce((sum, b) => sum + b.amount, 0);

    const zeroSpendAndHeatmap = buildCycleZeroSpendAndHeatmap({
      entries: activeEntries,
      accountMap,
      cycleWindow,
      excludeFixed: true,
      excludedEventTags,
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
      recurringBills: recurringBills.filter(
        (b) => b.archivedAt === null && (b.deletedAt ?? null) === null
      ),
      eventBudgets: activeEventBudgets,
      excludedEventTags,
      quickTemplates,
      nlpMemory,
      settings,
      deviceConfig,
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
    eventBudgets,
    quickTemplates,
    nlpMemory,
    settings,
    deviceConfig,
    derived,
    cycleKey,
  ]);
}

export type CycleViewModel = ReturnType<typeof useCycleViewModel>;
