import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createDefaultLedgerAccounts } from '@/db/v2/presets';
import { computeCycleTotals } from '@/domain/finance/cycleAnalytics';
import {
  buildAdjustmentEntry,
  buildCreditSettlementEntry,
  buildDebtIssueEntry,
  buildDebtSettleEntry,
  buildExpenseEntry,
  buildIncomeEntry,
  buildPaydayAllocationEntry,
  buildRefundEntry,
  buildSplitBillEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import {
  assertLedgerEntryInvariant,
  assertValidLedgerMutation,
  deriveLedgerBalances,
  LedgerKindMutationError,
} from '@/domain/ledger/invariants';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import {
  serializeLedgerBackupSync,
  stageBackupImport,
} from '@/lib/backup/atomicBackup';

describe('Tầng 1 — Double-Entry Shadow Ledger: Stateful Model-Based Fuzzing (fast-check)', () => {
  const baseAccounts: LedgerAccount[] = [
    ...createDefaultLedgerAccounts(1_700_000_000_000),
    {
      id: 'wallet_credit_test',
      name: 'Thẻ tín dụng Visa',
      type: 'asset_wallet',
      walletSubType: 'credit',
      creditLimit: 20_000_000,
      statementDay: 10,
      color: '#EC4899',
      icon: '💳',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
    {
      id: 'env_emergency',
      name: 'Quỹ dự phòng 6 tháng',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vtb',
      targetAmount: 30_000_000,
      color: '#6366F1',
      icon: '🛡️',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
    {
      id: 'recv_tuan',
      name: 'Anh Tuấn',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
    {
      id: 'pay_lan',
      name: 'Chị Lan',
      type: 'payable',
      color: '#F43F5E',
      icon: '🧾',
      createdAt: 1_700_000_000_000,
      archivedAt: null,
    },
  ];
  const accountMap = new Map(baseAccounts.map((a) => [a.id, a]));

  const walletIds = [
    'wallet_vtb',
    'wallet_agb',
    'wallet_momo',
    'wallet_cash',
    'wallet_credit_test',
  ];
  const liquidWallets = ['wallet_vtb', 'wallet_agb', 'wallet_momo', 'wallet_cash'];
  const expCats = ['cat_food', 'cat_drink', 'cat_shopping', 'cat_housing'];
  const incCats = ['cat_parttime', 'cat_scholarship'];

  const opArb = fc.oneof(
    fc.record({
      op: fc.constant('income' as const),
      amount: fc.integer({ min: 1_000, max: 25_000_000 }),
      wallet: fc.constantFrom(...liquidWallets),
      cat: fc.constantFrom(...incCats),
    }),
    fc.record({
      op: fc.constant('payday' as const),
      salary: fc.integer({ min: 5_000_000, max: 35_000_000 }),
      envShare: fc.integer({ min: 500_000, max: 3_000_000 }),
      agriShare: fc.integer({ min: 500_000, max: 2_000_000 }),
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
      from: fc.constant('wallet_vtb'),
      to: fc.constantFrom('wallet_agb', 'wallet_momo', 'env_emergency'),
    }),
    fc.record({
      op: fc.constant('credit_settle' as const),
      amount: fc.integer({ min: 100_000, max: 3_000_000 }),
      from: fc.constantFrom('wallet_vtb', 'wallet_agb'),
    }),
    fc.record({
      op: fc.constant('lent' as const),
      amount: fc.integer({ min: 1_000, max: 1_000_000 }),
      wallet: fc.constantFrom(...liquidWallets),
    }),
    fc.record({
      op: fc.constant('collect' as const),
      amount: fc.integer({ min: 1_000, max: 500_000 }),
      wallet: fc.constantFrom(...liquidWallets),
    }),
    fc.record({
      op: fc.constant('borrowed' as const),
      amount: fc.integer({ min: 1_000, max: 1_000_000 }),
      wallet: fc.constantFrom(...liquidWallets),
    }),
    fc.record({
      op: fc.constant('repay' as const),
      amount: fc.integer({ min: 1_000, max: 500_000 }),
      wallet: fc.constantFrom(...liquidWallets),
    }),
    fc.record({
      op: fc.constant('adjust' as const),
      delta: fc.integer({ min: -500_000, max: 500_000 }).filter((n) => n !== 0),
      wallet: fc.constantFrom(...walletIds),
    }),
    fc.record({
      op: fc.constant('soft_delete_last' as const),
    }),
    fc.record({
      op: fc.constant('restore_last' as const),
    }),
    fc.record({
      op: fc.constant('edit_last_expense' as const),
      nextAmount: fc.integer({ min: 5_000, max: 1_000_000 }),
    })
  );

  it('Stateful Model-Based Fuzzing: giữ vững 4 bất biến sổ cái kép qua 250 chuỗi hỗn hợp dài đến 50 bước', () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 5, maxLength: 50 }), (ops) => {
        const entries: LedgerEntry[] = [];
        let ts = 1_765_000_000_000;

        for (const item of ops) {
          ts += 60_000;
          let entry: LedgerEntry | null = null;
          switch (item.op) {
            case 'income':
              entry = buildIncomeEntry({
                amount: item.amount,
                walletAccountId: item.wallet,
                categoryAccountId: item.cat,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Income fuzz',
              });
              break;
            case 'payday':
              entry = buildPaydayAllocationEntry({
                totalSalary: item.salary,
                incomeCategoryAccountId: 'cat_parttime',
                primaryWalletAccountId: 'wallet_vtb',
                allocations: [
                  { targetAccountId: 'env_emergency', amount: item.envShare },
                  { targetAccountId: 'wallet_agb', amount: item.agriShare },
                ],
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Payday fuzz',
              });
              break;
            case 'expense':
              entry = buildExpenseEntry({
                amount: item.amount,
                walletAccountId: item.wallet,
                categoryAccountId: item.cat,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Expense fuzz',
              });
              break;
            case 'refund':
              entry = buildRefundEntry({
                amount: item.amount,
                walletAccountId: item.wallet,
                categoryAccountId: item.cat,
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Refund fuzz',
              });
              break;
            case 'transfer':
              entry = buildTransferEntry({
                amount: item.amount,
                fromAccountId: item.from,
                toAccountId: item.to,
                isEnvelopeTransfer: item.to === 'env_emergency',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Transfer fuzz',
              });
              break;
            case 'credit_settle':
              entry = buildCreditSettlementEntry({
                amount: item.amount,
                sourceWalletAccountId: item.from,
                creditWalletAccountId: 'wallet_credit_test',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Settle credit fuzz',
              });
              break;
            case 'lent':
              entry = buildDebtIssueEntry({
                direction: 'lent',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'recv_tuan',
                counterpartyName: 'Anh Tuấn',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Ứng hộ Anh Tuấn',
              });
              break;
            case 'collect':
              entry = buildDebtSettleEntry({
                direction: 'collect',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'recv_tuan',
                counterpartyName: 'Anh Tuấn',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Anh Tuấn hoàn tiền',
              });
              break;
            case 'borrowed':
              entry = buildDebtIssueEntry({
                direction: 'borrowed',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'pay_lan',
                counterpartyName: 'Chị Lan',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Vay Chị Lan',
              });
              break;
            case 'repay':
              entry = buildDebtSettleEntry({
                direction: 'repay',
                amount: item.amount,
                walletAccountId: item.wallet,
                counterpartyAccountId: 'pay_lan',
                counterpartyName: 'Chị Lan',
                occurredAt: ts,
                budgetCycle: '2026-12',
                note: 'Trả Chị Lan',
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
            case 'soft_delete_last': {
              const idx = entries.findIndex((e) => e.deletedAt === null);
              if (idx >= 0) {
                entries[idx] = { ...entries[idx], deletedAt: ts };
              }
              break;
            }
            case 'restore_last': {
              const idx = entries.findIndex((e) => e.deletedAt !== null);
              if (idx >= 0) {
                entries[idx] = { ...entries[idx], deletedAt: null };
              }
              break;
            }
            case 'edit_last_expense': {
              const idx = entries.findIndex(
                (e) =>
                  e.deletedAt === null &&
                  e.kind === 'expense' &&
                  e.postings.length === 2
              );
              if (idx >= 0) {
                const prev = entries[idx];
                const next = buildExpenseEntry({
                  id: prev.id,
                  amount: item.nextAmount,
                  walletAccountId: prev.metadata?.primaryWalletId ?? 'wallet_vtb',
                  categoryAccountId:
                    prev.metadata?.primaryCategoryId ?? 'cat_food',
                  occurredAt: prev.occurredAt,
                  budgetCycle: prev.budgetCycle,
                  note: 'Edited fuzz',
                });
                assertValidLedgerMutation(prev, next, accountMap);
                entries[idx] = next;
              }
              break;
            }
          }

          if (entry) {
            assertLedgerEntryInvariant(entry, accountMap);
            entries.push(entry);
          }

          // Kiểm tra toàn bộ bất biến sau MỖI bước (Stateful step invariant!)
          const derived = deriveLedgerBalances(baseAccounts, entries);
          expect(derived.accountingBalanceCheck).toBe(0);
          expect(
            derived.totalWalletAssets +
              derived.totalEnvelopes +
              derived.totalReceivables -
              derived.totalPayables
          ).toBe(derived.netWorth);

          let allAccSum = 0;
          for (const v of derived.accountBalances.values()) allAccSum += v;
          expect(allAccSum).toBe(0);
          expect(derived.creditCardObligationReserve).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 250 }
    );
  });

  it('chặn đứng dữ liệu hỏng ở Domain Guard: posting = 0, số thập phân, tự chuyển cùng ví, khóa ngoại mồ côi & ép kiểu hũ↔ví', () => {
    const ts = 1_765_000_000_000;

    // 1. Chặn posting = 0 hoặc số thực dấu phẩy động
    expect(() =>
      assertLedgerEntryInvariant({
        id: 'bad-zero',
        kind: 'expense',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Bad',
        postings: [
          { id: 'p1', accountId: 'wallet_vtb', amount: 0 },
          { id: 'p2', accountId: 'cat_food', amount: 0 },
        ],
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      })
    ).toThrow();

    expect(() =>
      assertLedgerEntryInvariant({
        id: 'bad-float',
        kind: 'expense',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Bad float',
        postings: [
          { id: 'p1', accountId: 'wallet_vtb', amount: -45_000.5 },
          { id: 'p2', accountId: 'cat_food', amount: 45_000.5 },
        ],
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      })
    ).toThrow();

    // 2. Chặn tự chuyển cùng 1 ví (distinctAccounts < 2)
    expect(() =>
      assertLedgerEntryInvariant({
        id: 'bad-self',
        kind: 'transfer',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Self transfer',
        postings: [
          { id: 'p1', accountId: 'wallet_vtb', amount: -100_000 },
          { id: 'p2', accountId: 'wallet_vtb', amount: 100_000 },
        ],
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      })
    ).toThrow();

    // 3. Chặn khóa ngoại mồ côi (accountId không tồn tại)
    const orphanEntry = buildExpenseEntry({
      amount: 50_000,
      walletAccountId: 'wallet_khong_ton_tai',
      categoryAccountId: 'cat_food',
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Orphan',
    });
    expect(() => assertLedgerEntryInvariant(orphanEntry, accountMap)).toThrow();

    // 4. Chặn biến đổi nạp/rút hũ phong bì thành chuyển ví thường
    const envMove = buildTransferEntry({
      amount: 1_000_000,
      fromAccountId: 'wallet_vtb',
      toAccountId: 'env_emergency',
      isEnvelopeTransfer: true,
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Bỏ quỹ dự phòng',
    });
    const mutatedToWallet = buildTransferEntry({
      id: envMove.id,
      amount: 1_000_000,
      fromAccountId: 'wallet_vtb',
      toAccountId: 'wallet_agb',
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Ép sang chuyển ví thường',
    });
    expect(() =>
      assertValidLedgerMutation(envMove, mutatedToWallet, accountMap)
    ).toThrow(LedgerKindMutationError);
  });

  it('bảo toàn ví mẹ + hũ phong bì + chia bill + hoàn tiền không phồng thu nhập & Round-Trip Backup DeepEqual', async () => {
    const ts = 1_765_000_000_000;

    const entries: LedgerEntry[] = [
      buildIncomeEntry({
        amount: 18_000_000,
        walletAccountId: 'wallet_vtb',
        categoryAccountId: 'cat_parttime',
        behavior: 'fixed',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Lương T12 VietinBank',
      }),
      buildTransferEntry({
        amount: 3_000_000,
        fromAccountId: 'wallet_vtb',
        toAccountId: 'env_emergency',
        isEnvelopeTransfer: true,
        occurredAt: ts + 1000,
        budgetCycle: '2026-12',
        note: 'Bỏ quỹ dự phòng',
      }),
      buildSplitBillEntry({
        walletAccountId: 'wallet_vtb',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        myShare: 300_000,
        friendShares: [
          {
            counterpartyAccountId: 'recv_tuan',
            counterpartyName: 'Anh Tuấn',
            amount: 300_000,
          },
        ],
        occurredAt: ts + 2000,
        budgetCycle: '2026-12',
        note: 'Liên hoan phòng',
      }),
      buildDebtSettleEntry({
        direction: 'collect',
        amount: 100_000,
        walletAccountId: 'wallet_agb',
        counterpartyAccountId: 'recv_tuan',
        counterpartyName: 'Anh Tuấn',
        occurredAt: ts + 3000,
        budgetCycle: '2026-12',
        note: 'Anh Tuấn hoàn đợt 1',
      }),
      buildRefundEntry({
        amount: 50_000,
        walletAccountId: 'wallet_vtb',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        occurredAt: ts + 4000,
        budgetCycle: '2026-12',
        note: 'Hoàn tiền khuyến mãi nhà hàng',
      }),
    ];

    const derived = deriveLedgerBalances(baseAccounts, entries);
    const totals = computeCycleTotals(entries, '2026-12', accountMap);

    expect(derived.walletAvailableTotals.get('wallet_vtb')).toBe(14_450_000);
    expect(derived.walletBankTotals.get('wallet_vtb')).toBe(17_450_000);
    expect(derived.accountBalances.get('env_emergency')).toBe(3_000_000);
    expect(derived.accountBalances.get('recv_tuan')).toBe(200_000);
    expect(derived.netWorth).toBe(17_750_000);

    expect(totals.totalIncome).toBe(18_000_000);
    expect(totals.totalExpense).toBe(250_000);

    const { json } = serializeLedgerBackupSync({
      accounts: baseAccounts,
      entries,
      recurringBills: [],
      eventBudgets: [],
      quickTemplates: [],
      nlpMemory: [],
    });
    const staged = await stageBackupImport({
      rawText: json,
      existingEntries: [],
      existingAccounts: baseAccounts,
    });
    expect(staged.checksumVerified).toBe(true);
    expect(staged.data.entries).toEqual(entries);
    expect(staged.data.accounts).toEqual(baseAccounts);
  });
});
