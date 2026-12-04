import { useLiveQuery } from 'dexie-react-hooks';
import { getDaysInMonth, isSameMonth, startOfMonth, subMonths } from 'date-fns';
import { db } from '@/db';
import { DEFAULT_USER_SETTINGS } from '@/db/defaults';
import type { Category, Transaction, Wallet } from '@/db/schema';
import {
  formatTransactionGroupHeader,
  getDayStartKey,
  getMonthDateRange,
  parseMonthKey,
  shiftMonthKey,
} from '@/lib/finance/dateUtils';
import { calculateSafeToSpend } from '@/lib/finance/safeToSpend';

export interface TransactionDayGroup {
  dayStartMs: number;
  label: string;
  netAmount: number;
  totalExpense: number;
  totalIncome: number;
  items: Transaction[];
}

export function useFinanceSummary(monthKey: string) {
  return useLiveQuery(async () => {
    const { startMs, endMs } = getMonthDateRange(monthKey);
    const prevMonthKey = shiftMonthKey(monthKey, -1);
    const prevRange = getMonthDateRange(prevMonthKey);

    // Lấy dữ liệu 6 tháng tính từ tháng đang chọn để phục vụ biểu đồ 6 tháng & so sánh
    const sixMonthStartMs = startOfMonth(
      subMonths(parseMonthKey(monthKey), 5)
    ).getTime();

    const [
      settingsRow,
      wallets,
      categories,
      sixMonthTransactions,
      totalTransactionCount,
      debts,
      savingsGoals,
      recurringBills,
    ] = await Promise.all([
      db.settings.get('default'),
      db.wallets.orderBy('sortOrder').toArray(),
      db.categories.toArray(),
      db.transactions
        .where('date')
        .between(sixMonthStartMs, endMs, true, true)
        .toArray(),
      db.transactions.count(),
      db.debts.orderBy('createdAt').reverse().toArray(),
      db.savingsGoals.orderBy('createdAt').toArray(),
      db.recurringBills.orderBy('dayOfMonth').toArray(),
    ]);

    const settings = settingsRow ?? DEFAULT_USER_SETTINGS;

    const walletMap = new Map<string, Wallet>(wallets.map((w) => [w.id, w]));
    const categoryMap = new Map<string, Category>(
      categories.map((c) => [c.id, c])
    );

    const monthTransactions = sixMonthTransactions
      .filter((tx) => tx.date >= startMs && tx.date <= endMs)
      .sort((a, b) => b.date - a.date);

    const prevMonthTransactions = sixMonthTransactions.filter(
      (tx) => tx.date >= prevRange.startMs && tx.date <= prevRange.endMs
    );

    const netWorth = wallets
      .filter((w) => !w.isExcludedFromTotal)
      .reduce((acc, w) => acc + w.balance, 0);

    const totalSavings = savingsGoals.reduce(
      (acc, g) => acc + g.currentAmount,
      0
    );

    const totalSavingsTarget = savingsGoals.reduce(
      (acc, g) => acc + g.targetAmount,
      0
    );

    let monthlyIncome = 0;
    let monthlyExpense = 0;
    const spentDaysSet = new Set<number>();

    const groupMap = new Map<number, TransactionDayGroup>();

    for (const tx of monthTransactions) {
      if (
        tx.type === 'income' &&
        !tx.isBalanceAdjustment &&
        !tx.isDebtSettlement
      ) {
        monthlyIncome += tx.amount;
      } else if (
        tx.type === 'expense' &&
        !tx.isBalanceAdjustment &&
        !tx.isDebtSettlement
      ) {
        monthlyExpense += tx.amount;
        spentDaysSet.add(new Date(tx.date).getDate());
      }

      const dayKey = getDayStartKey(tx.date);
      let group = groupMap.get(dayKey);
      if (!group) {
        group = {
          dayStartMs: dayKey,
          label: formatTransactionGroupHeader(tx.date),
          netAmount: 0,
          totalExpense: 0,
          totalIncome: 0,
          items: [],
        };
        groupMap.set(dayKey, group);
      }

      group.items.push(tx);
      if (tx.type === 'income') {
        group.totalIncome += tx.amount;
        group.netAmount += tx.amount;
      } else if (tx.type === 'expense') {
        group.totalExpense += tx.amount;
        group.netAmount -= tx.amount;
      }
    }

    const dayGroups = Array.from(groupMap.values()).sort(
      (a, b) => b.dayStartMs - a.dayStartMs
    );

    const now = new Date();
    const targetMonthDate = parseMonthKey(monthKey);
    const elapsedDays = isSameMonth(targetMonthDate, now)
      ? now.getDate()
      : getDaysInMonth(targetMonthDate);

    let zeroSpendDays = 0;
    let longestZeroStreak = 0;
    let currentZeroStreak = 0;

    if (monthTransactions.length > 0) {
      for (let d = 1; d <= elapsedDays; d++) {
        if (!spentDaysSet.has(d)) {
          zeroSpendDays += 1;
          currentZeroStreak += 1;
          if (currentZeroStreak > longestZeroStreak) {
            longestZeroStreak = currentZeroStreak;
          }
        } else {
          currentZeroStreak = 0;
        }
      }
    }

    const safeToSpend = calculateSafeToSpend({
      monthlyBudget: settings.monthlyBudget,
      transactions: monthTransactions,
      recurringBills,
      monthKey,
      now,
    });

    const totalLentRemaining = debts
      .filter((d) => d.type === 'lent' && d.status !== 'paid')
      .reduce((acc, d) => acc + Math.max(0, d.amount - d.paidAmount), 0);

    const totalBorrowedRemaining = debts
      .filter((d) => d.type === 'borrowed' && d.status !== 'paid')
      .reduce((acc, d) => acc + Math.max(0, d.amount - d.paidAmount), 0);

    return {
      settings,
      wallets,
      walletMap,
      categories,
      categoryMap,
      monthTransactions,
      prevMonthTransactions,
      sixMonthTransactions,
      totalTransactionCount,
      dayGroups,
      netWorth,
      totalSavings,
      totalSavingsTarget,
      monthlyIncome,
      monthlyExpense,
      monthlyNetCashflow: monthlyIncome - monthlyExpense,
      zeroSpendDays,
      longestZeroStreak,
      safeToSpend,
      debts,
      totalLentRemaining,
      totalBorrowedRemaining,
      savingsGoals,
      recurringBills,
    };
  }, [monthKey]);
}
