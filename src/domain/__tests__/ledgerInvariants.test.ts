import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createDefaultLedgerAccounts } from '@/db/v2/presets';
import { computeCycleTotals } from '@/domain/finance/cycleAnalytics';
import {
  buildAdjustmentEntry,
  buildDebtIssueEntry,
  buildDebtSettleEntry,
  buildExpenseEntry,
  buildIncomeEntry,
  buildRefundEntry,
  buildSplitBillEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import {
  assertLedgerEntryInvariant,
  deriveLedgerBalances,
} from '@/domain/ledger/invariants';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import {
  serializeLedgerBackupSync,
  stageBackupImport,
} from '@/lib/backup/atomicBackup';

describe('Double-Entry Shadow Ledger — Property-Based Invariants (fast-check)', () => {
  const baseAccounts: LedgerAccount[] = [
    ...createDefaultLedgerAccounts(1_700_000_000_000),
    {
      id: 'env_ipad',
      name: 'Hũ iPad',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vcb',
      targetAmount: 10_000_000,
      color: '#6366F1',
      icon: '📱',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
    {
      id: 'recv_minh',
      name: 'Minh',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
    {
      id: 'pay_tuan',
      name: 'Tuấn',
      type: 'payable',
      color: '#F43F5E',
      icon: '🧾',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
  ];

  const walletIds = ['wallet_vcb', 'wallet_mb', 'wallet_momo', 'wallet_cash'];
  const expCats = ['cat_food', 'cat_drink', 'cat_shopping', 'cat_housing'];
  const incCats = ['cat_family', 'cat_parttime'];

  const opArb = fc.oneof(
    fc.record({
      op: fc.constant('income' as const),
      amount: fc.integer({ min: 1_000, max: 20_000_000 }),
      wallet: fc.constantFrom(...walletIds),
      cat: fc.constantFrom(...incCats),
    }),
    fc.record({
      op: fc.constant('expense' as const),
      amount: fc.integer({ min: 1_000, max: 5_000_000 }),
      wallet: fc.constantFrom(...walletIds),
      cat: fc.constantFrom(...expCats),
    }),
    fc.record({
      op: fc.constant('refund' as const),
      amount: fc.integer({ min: 1_000, max: 1_000_000 }),
      wallet: fc.constantFrom(...walletIds),
      cat: fc.constantFrom(...expCats),
    }),
    fc.record({
      op: fc.constant('transfer' as const),
      amount: fc.integer({ min: 1_000, max: 2_000_000 }),
      from: fc.constant('wallet_vcb'),
      to: fc.constantFrom('wallet_momo', 'env_ipad'),
    }),
    fc.record({
      op: fc.constant('lent' as const),
      amount: fc.integer({ min: 1_000, max: 1_000_000 }),
      wallet: fc.constantFrom(...walletIds),
    }),
    fc.record({
      op: fc.constant('collect' as const),
      amount: fc.integer({ min: 1_000, max: 500_000 }),
      wallet: fc.constantFrom(...walletIds),
    }),
    fc.record({
      op: fc.constant('borrowed' as const),
      amount: fc.integer({ min: 1_000, max: 1_000_000 }),
      wallet: fc.constantFrom(...walletIds),
    }),
    fc.record({
      op: fc.constant('repay' as const),
      amount: fc.integer({ min: 1_000, max: 500_000 }),
      wallet: fc.constantFrom(...walletIds),
    }),
    fc.record({
      op: fc.constant('adjust' as const),
      delta: fc.integer({ min: -500_000, max: 500_000 }).filter((n) => n !== 0),
      wallet: fc.constantFrom(...walletIds),
    })
  );

  it('giữ chặt 3 bất biến kế toán kép qua 1.000 chuỗi giao dịch ngẫu nhiên', () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 35 }), (ops) => {
        const entries: LedgerEntry[] = [];
        let ts = 1_765_000_000_000;

        for (const item of ops) {
          ts += 60_000;
          let entry: LedgerEntry;
          switch (item.op) {
            case 'income':
              entry = buildIncomeEntry({
                amount: item.amount,
                walletAccountId: item.wallet,
                categoryAccountId: item.cat,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Income test',
              });
              break;
            case 'expense':
              entry = buildExpenseEntry({
                amount: item.amount,
                walletAccountId: item.wallet,
                categoryAccountId: item.cat,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Expense test',
              });
              break;
            case 'refund':
              entry = buildRefundEntry({
                amount: item.amount,
                walletAccountId: item.wallet,
                categoryAccountId: item.cat,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Refund test',
              });
              break;
            case 'transfer':
              entry = buildTransferEntry({
                amount: item.amount,
                fromAccountId: item.from,
                toAccountId: item.to,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Transfer test',
              });
              break;
            case 'lent':
              entry = buildDebtIssueEntry({
                direction: 'lent',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'recv_minh',
                counterpartyName: 'Minh',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Cho Minh vay',
              });
              break;
            case 'collect':
              entry = buildDebtSettleEntry({
                direction: 'collect',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'recv_minh',
                counterpartyName: 'Minh',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Minh trả từng phần',
              });
              break;
            case 'borrowed':
              entry = buildDebtIssueEntry({
                direction: 'borrowed',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'pay_tuan',
                counterpartyName: 'Tuấn',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Vay Tuấn',
              });
              break;
            case 'repay':
              entry = buildDebtSettleEntry({
                direction: 'repay',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'pay_tuan',
                counterpartyName: 'Tuấn',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Trả Tuấn từng phần',
              });
              break;
            case 'adjust':
              entry = buildAdjustmentEntry({
                walletAccountId: item.wallet,
                deltaAmount: item.delta,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Đối soát',
              });
              break;
          }
          assertLedgerEntryInvariant(entry);
          entries.push(entry);
        }

        const derived = deriveLedgerBalances(baseAccounts, entries);

        // Bất biến 1: Tổng mọi posting trong toàn sổ cái = 0 tuyệt đối
        expect(derived.accountingBalanceCheck).toBe(0);

        // Bất biến 2: Tổng Ví + Tổng Hũ + Phải thu - Phải trả === Tài sản ròng
        expect(
          derived.totalWalletAssets +
            derived.totalEnvelopes +
            derived.totalReceivables -
            derived.totalPayables
        ).toBe(derived.netWorth);

        // Bất biến 3: Tổng mọi tài khoản kế toán (Asset + Liability + Income + Expense + Equity) === 0
        let allAccSum = 0;
        for (const v of derived.accountBalances.values()) allAccSum += v;
        expect(allAccSum).toBe(0);
      }),
      { numRuns: 1000 }
    );
  });

  it('triệt tiêu P0-3, P1-6, P1-7 & Refund không làm phồng thu nhập', async () => {
    const accountMap = new Map(baseAccounts.map((a) => [a.id, a]));
    const ts = 1_765_000_000_000;

    const entries: LedgerEntry[] = [
      // Nhận lương 10tr vào VCB
      buildIncomeEntry({
        amount: 10_000_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_parttime',
        behavior: 'fixed',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Lương',
      }),
      // Bỏ 2tr từ VCB vào Hũ iPad (tổng App VCB vẫn là 10tr, khả dụng còn 8tr, Net Worth vẫn 10tr!)
      buildTransferEntry({
        amount: 2_000_000,
        fromAccountId: 'wallet_vcb',
        toAccountId: 'env_ipad',
        occurredAt: ts + 1000,
        budgetCycle: '2026-12',
        note: 'Bỏ hũ iPad',
      }),
      // Chia bill 600k (phần mình 300k vào cat_entertainment, Minh nợ 300k)
      buildSplitBillEntry({
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_entertainment',
        behavior: 'discretionary',
        myShare: 300_000,
        friendShares: [
          {
            counterpartyAccountId: 'recv_minh',
            counterpartyName: 'Minh',
            amount: 300_000,
          },
        ],
        occurredAt: ts + 2000,
        budgetCycle: '2026-12',
        note: 'Xem phim nhóm',
      }),
      // Minh trả trước 100k vào MoMo -> còn nợ 200k
      buildDebtSettleEntry({
        direction: 'collect',
        amount: 100_000,
        walletAccountId: 'wallet_momo',
        counterpartyAccountId: 'recv_minh',
        counterpartyName: 'Minh',
        occurredAt: ts + 3000,
        budgetCycle: '2026-12',
        note: 'Minh trả đợt 1',
      }),
      // Hoàn tiền 50k vào cat_entertainment -> chi ròng giảm còn 250k, thu nhập vẫn 10tr!
      buildRefundEntry({
        amount: 50_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_entertainment',
        behavior: 'discretionary',
        occurredAt: ts + 4000,
        budgetCycle: '2026-12',
        note: 'Hoàn vé bắp nước',
      }),
    ];

    const derived = deriveLedgerBalances(baseAccounts, entries);
    const totals = computeCycleTotals(entries, '2026-12', accountMap);

    expect(derived.walletAvailableTotals.get('wallet_vcb')).toBe(7_450_000);
    expect(derived.walletBankTotals.get('wallet_vcb')).toBe(9_450_000);
    expect(derived.accountBalances.get('env_ipad')).toBe(2_000_000);
    expect(derived.accountBalances.get('recv_minh')).toBe(200_000);
    expect(derived.netWorth).toBe(9_750_000);

    expect(totals.totalIncome).toBe(10_000_000); // Hoàn tiền KHÔNG làm phồng thu nhập!
    expect(totals.totalExpense).toBe(250_000);   // 300k phần mình - 50k hoàn tiền!

    // Kiểm chứng Export -> Stage Import Round-Trip deepEqual!
    const { json } = serializeLedgerBackupSync({
      accounts: baseAccounts,
      entries,
      recurringBills: [],
      quickTemplates: [],
      nlpMemory: [],
    });
    const staged = await stageBackupImport({
      rawText: json,
      existingEntries: [],
    });
    expect(staged.data.entries).toEqual(entries);
    expect(staged.data.accounts).toEqual(baseAccounts);
  });
});
