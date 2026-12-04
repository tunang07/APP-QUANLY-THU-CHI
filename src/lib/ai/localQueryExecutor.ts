import {
  buildCycleCategoryBreakdown,
  computeCycleTotals,
} from '@/domain/finance/cycleAnalytics';
import { shiftCycleKey } from '@/domain/finance/budgetCycle';
import type { DerivedLedgerState } from '@/domain/ledger/invariants';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';

export type LocalQueryIntent =
  | 'cycle_summary'
  | 'category_compare'
  | 'top_discretionary'
  | 'net_worth_breakdown';

export interface LocalQueryPlan {
  intent: LocalQueryIntent;
  cycleKey: string;
  categoryKeyword?: string;
}

export interface LocalQueryFactSheet {
  intent: LocalQueryIntent;
  cycleKey: string;
  prevCycleKey: string;
  facts: Record<string, unknown>;
}

/**
 * Tầng 6 — Ranh giới an toàn AI (Text-to-Query Plan Executor):
 * Tuyệt đối KHÔNG để LLM tự cộng trừ số liệu hay đọc toàn bộ lịch sử giao dịch thô!
 * Mọi con số đều do TypeScript tính chính xác tuyệt đối từ Sổ cái Kép cục bộ rồi mới gửi bản tổng hợp ẩn danh cho AI diễn giải.
 */
export function executeLocalFinanceQuery(params: {
  question: string;
  cycleKey: string;
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  derived: DerivedLedgerState;
}): LocalQueryFactSheet {
  const { question, cycleKey, accounts, entries, derived } = params;
  const q = question.toLowerCase();
  const prevCycleKey = shiftCycleKey(cycleKey, -1);
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  const currTotals = computeCycleTotals(entries, cycleKey, accountMap);
  const prevTotals = computeCycleTotals(entries, prevCycleKey, accountMap);
  const currBreakdown = buildCycleCategoryBreakdown({
    entries,
    accountMap,
    cycleKey,
    prevCycleKey,
    excludeFixed: false,
  });

  if (/(tài sản|net worth|còn bao nhiêu|ví|tiết kiệm|nợ)/i.test(q)) {
    return {
      intent: 'net_worth_breakdown',
      cycleKey,
      prevCycleKey,
      facts: {
        netWorthVND: derived.netWorth,
        liquidWalletsVND: derived.totalWalletAssets,
        savingsEnvelopesVND: derived.totalEnvelopes,
        friendsOweMeVND: derived.totalReceivables,
        iOweFriendsVND: derived.totalPayables,
      },
    };
  }

  // Tìm xem câu hỏi có nhắc danh mục cụ thể không (cafe, trà sữa, ăn uống, xăng...)
  const matchedCat = currBreakdown.find(
    (s) =>
      q.includes(s.name.toLowerCase().split(' & ')[0]) ||
      (accountMap.get(s.categoryId)?.keywords ?? []).some((kw) =>
        q.includes(kw.toLowerCase())
      )
  );

  if (matchedCat) {
    return {
      intent: 'category_compare',
      cycleKey,
      prevCycleKey,
      facts: {
        categoryName: matchedCat.name,
        thisCycleVND: matchedCat.amount,
        prevCycleVND: matchedCat.prevAmount,
        changePct: matchedCat.changePct,
        transactionCount: matchedCat.txCount,
        monthlyBudgetVND: matchedCat.monthlyBudget ?? null,
      },
    };
  }

  if (/(nhiều nhất|top|tốn nhất|ngốn tiền)/i.test(q)) {
    return {
      intent: 'top_discretionary',
      cycleKey,
      prevCycleKey,
      facts: {
        totalDiscretionaryVND: currTotals.discretionaryExpense,
        totalFixedVND: currTotals.fixedExpense,
        topCategories: currBreakdown.slice(0, 5).map((c) => ({
          name: c.name,
          amountVND: c.amount,
          sharePct: Number(c.sharePct.toFixed(1)),
          isFixed: c.isFixedDominant,
        })),
      },
    };
  }

  return {
    intent: 'cycle_summary',
    cycleKey,
    prevCycleKey,
    facts: {
      thisCycle: currTotals,
      prevCycle: prevTotals,
      topCategories: currBreakdown.slice(0, 4).map((c) => ({
        name: c.name,
        amountVND: c.amount,
      })),
    },
  };
}
