import { describe, expect, it } from 'vitest';
import { createDefaultLedgerAccounts } from '@/db/v2/presets';
import {
  resolveBudgetCycleWindow,
  resolveCycleKeyForDate,
  shiftCycleKey,
} from '@/domain/finance/budgetCycle';
import {
  buildBehaviorAndTimeOfDay,
  buildCycleBurnRate,
  buildCycleCategoryBreakdown,
  buildCycleSankey,
  buildCycleSmartInsights,
  buildCycleZeroSpendAndHeatmap,
  buildSixCycleCashflow,
  calculateCycleSafeToSpend,
  computeCycleTotals,
} from '@/domain/finance/cycleAnalytics';
import {
  buildAdjustmentEntry,
  buildDebtIssueEntry,
  buildDebtSettleEntry,
  buildExpenseEntry,
  buildIncomeEntry,
  buildMultiCategoryExpenseEntry,
  buildPaydayAllocationEntry,
  buildRefundEntry,
  buildSplitBillEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import {
  assertLedgerEntryInvariant,
  assertValidKindTransition,
  deriveLedgerBalances,
  LedgerKindMutationError,
} from '@/domain/ledger/invariants';
import {
  isQuickAddEditableEntry,
  type LedgerAccount,
  type LedgerEntry,
  type RecurringBill,
} from '@/domain/ledger/types';
import { generateNicePercentTicks } from '@/features/analytics/SixMonthCashflowChart';
import { redactMoneyTokensInText } from '@/hooks/useMoney';
import { parseVietnameseBankNotification } from '@/domain/nlp/bankSmsParser';
import {
  recordNlpPersonalMemory,
  scorePersonalMemory,
} from '@/domain/nlp/personalLearner';
import { parseVietnameseLedgerInput } from '@/domain/nlp/vietnameseNlp';
import { executeLocalFinanceQuery } from '@/lib/ai/localQueryExecutor';
import {
  buildCsvFileSync,
  isEncryptedBackupText,
  prepareVerifiedBackupFile,
  serializeLedgerBackupSync,
  stageBackupImport,
} from '@/lib/backup/atomicBackup';
import { evaluateVndExpression } from '@/lib/finance/calculator';
import {
  computeSha256Hex,
  decryptWithPassphrase,
  encryptWithPassphrase,
} from '@/lib/security/cryptoVault';

const BASE_EPOCH = new Date('2026-12-01T08:00:00+07:00').getTime();

function createTestAccounts(): LedgerAccount[] {
  return [
    ...createDefaultLedgerAccounts(BASE_EPOCH),
    {
      id: 'wallet_vcb',
      name: 'Vietcombank',
      type: 'asset_wallet',
      walletSubType: 'bank',
      bankCode: 'VCB',
      color: '#16A34A',
      icon: '🏦',
      sortOrder: 5,
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'wallet_mb',
      name: 'MB Bank',
      type: 'asset_wallet',
      walletSubType: 'bank',
      bankCode: 'MB',
      color: '#2563EB',
      icon: '💳',
      sortOrder: 6,
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'wallet_postpaid',
      name: 'Thẻ tín dụng',
      type: 'asset_wallet',
      walletSubType: 'credit',
      creditLimit: 15_000_000,
      statementDay: 10,
      color: '#EC4899',
      icon: '💎',
      sortOrder: 7,
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'env_ipad',
      name: 'Quỹ Nâng cấp Laptop',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vcb',
      targetAmount: 10_000_000,
      color: '#6366F1',
      icon: '💻',
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'env_emergency',
      name: 'Quỹ dự phòng',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vcb',
      targetAmount: 5_000_000,
      color: '#10B981',
      icon: '🛡️',
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'recv_minh',
      name: 'Minh cùng phòng',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'recv_lan',
      name: 'Lan CLB',
      type: 'receivable',
      color: '#06B6D4',
      icon: '🤝',
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
    {
      id: 'pay_hung',
      name: 'Hùng bạn thân',
      type: 'payable',
      color: '#F43F5E',
      icon: '🧾',
      createdAt: BASE_EPOCH,
      archivedAt: null,
    },
  ];
}

describe('VibeVí v2.0 — Full-System E2E & Regression Test Suite', () => {
  const accounts = createTestAccounts();
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  // =========================================================================
  // 1. DOUBLE-ENTRY LEDGER CORE, GUARDRAILS, ENVELOPES & SOFT-DELETE
  // =========================================================================
  describe('1. Double-Entry Ledger Core & Guardrails', () => {
    it('chặn đứng dữ liệu lỗi: số tiền <= 0, chuyển trùng ví, đối soát 0đ, posting lệch tổng != 0', () => {
      const ts = new Date('2026-12-05T10:00:00+07:00').getTime();

      expect(() =>
        buildExpenseEntry({
          amount: 0,
          walletAccountId: 'wallet_momo',
          categoryAccountId: 'cat_food',
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'Invalid zero',
        })
      ).toThrow();

      expect(() =>
        buildTransferEntry({
          amount: 100_000,
          fromAccountId: 'wallet_vcb',
          toAccountId: 'wallet_vcb',
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'Self transfer',
        })
      ).toThrow();

      expect(() =>
        buildAdjustmentEntry({
          walletAccountId: 'wallet_vcb',
          deltaAmount: 0,
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'Zero adjust',
        })
      ).toThrow();

      expect(() =>
        buildSplitBillEntry({
          walletAccountId: 'wallet_vcb',
          categoryAccountId: 'cat_food',
          myShare: 100_000,
          friendShares: [],
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'No friends',
        })
      ).toThrow();

      const brokenEntry: LedgerEntry = {
        id: 'broken-1',
        kind: 'expense',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Unbalanced',
        postings: [
          { id: 'p1', accountId: 'wallet_vcb', amount: -50_000 },
          { id: 'p2', accountId: 'cat_food', amount: 40_000 },
        ],
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      };
      expect(() => assertLedgerEntryInvariant(brokenEntry)).toThrow();

      const singlePostingEntry: LedgerEntry = {
        ...brokenEntry,
        postings: [{ id: 'p1', accountId: 'wallet_vcb', amount: 0 }],
      };
      expect(() => assertLedgerEntryInvariant(singlePostingEntry)).toThrow();
    });

    it('tính chính xác Ví khả dụng vs Tổng App NH với nhiều Hũ phong bì & Ví Trả Sau âm', () => {
      const ts = new Date('2026-12-03T09:00:00+07:00').getTime();
      const entries: LedgerEntry[] = [
        buildAdjustmentEntry({
          walletAccountId: 'wallet_vcb',
          deltaAmount: 10_000_000,
          isOpening: true,
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'Số dư đầu kỳ VCB',
        }),
        buildTransferEntry({
          amount: 3_000_000,
          fromAccountId: 'wallet_vcb',
          toAccountId: 'env_ipad',
          occurredAt: ts + 1000,
          budgetCycle: '2026-12',
          note: 'Khoanh iPad',
        }),
        buildTransferEntry({
          amount: 1_500_000,
          fromAccountId: 'wallet_vcb',
          toAccountId: 'env_emergency',
          occurredAt: ts + 2000,
          budgetCycle: '2026-12',
          note: 'Khoanh dự phòng',
        }),
        buildExpenseEntry({
          amount: 450_000,
          walletAccountId: 'wallet_postpaid',
          categoryAccountId: 'cat_shopping',
          behavior: 'discretionary',
          occurredAt: ts + 3000,
          budgetCycle: '2026-12',
          note: 'Mua chuột bằng Ví Trả Sau',
        }),
      ];

      const derived = deriveLedgerBalances(accounts, entries);
      expect(derived.accountingBalanceCheck).toBe(0);
      expect(derived.walletAvailableTotals.get('wallet_vcb')).toBe(5_500_000);
      expect(derived.walletBankTotals.get('wallet_vcb')).toBe(10_000_000);
      expect(derived.totalEnvelopes).toBe(4_500_000);
      expect(derived.accountBalances.get('wallet_postpaid')).toBe(-450_000);
      expect(derived.netWorth).toBe(9_550_000);
    });

    it('hỗ trợ Soft-Delete + Restore nguyên vẹn & Chia hóa đơn nhiều người (kể cả trả hộ 100%)', () => {
      const ts = new Date('2026-12-04T19:00:00+07:00').getTime();
      const eIncome = buildIncomeEntry({
        amount: 5_000_000,
        walletAccountId: 'wallet_mb',
        categoryAccountId: 'cat_family',
        behavior: 'fixed',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Mẹ gửi',
      });
      // Trả hộ 100% cho 2 người bạn (myShare = 0)
      const eSplitProxy = buildSplitBillEntry({
        walletAccountId: 'wallet_mb',
        categoryAccountId: 'cat_food',
        myShare: 0,
        friendShares: [
          {
            counterpartyAccountId: 'recv_minh',
            counterpartyName: 'Minh cùng phòng',
            amount: 120_000,
          },
          {
            counterpartyAccountId: 'recv_lan',
            counterpartyName: 'Lan CLB',
            amount: 180_000,
          },
        ],
        occurredAt: ts + 1000,
        budgetCycle: '2026-12',
        note: 'Đặt đồ ăn hộ Minh và Lan',
      });
      const eDeleted = buildExpenseEntry({
        amount: 999_000,
        walletAccountId: 'wallet_mb',
        categoryAccountId: 'cat_shopping',
        occurredAt: ts + 2000,
        budgetCycle: '2026-12',
        note: 'Ghi nhầm đã xóa mềm',
      });
      eDeleted.deletedAt = ts + 5000;

      const entries = [eIncome, eSplitProxy, eDeleted];
      const derived = deriveLedgerBalances(accounts, entries);
      const totals = computeCycleTotals(entries, '2026-12', accountMap);

      expect(derived.accountingBalanceCheck).toBe(0);
      expect(derived.walletAvailableTotals.get('wallet_mb')).toBe(4_700_000);
      expect(derived.totalReceivables).toBe(300_000);
      expect(derived.netWorth).toBe(5_000_000); // Trả hộ không làm giảm Net Worth!
      expect(totals.totalExpense).toBe(0); // myShare = 0 và eDeleted đã xóa mềm!

      // Restore eDeleted -> số dư và chi tiêu lập tức cập nhật chính xác
      eDeleted.deletedAt = null;
      const afterRestore = deriveLedgerBalances(accounts, entries);
      expect(afterRestore.walletAvailableTotals.get('wallet_mb')).toBe(3_701_000);
      expect(computeCycleTotals(entries, '2026-12', accountMap).totalExpense).toBe(
        999_000
      );

      // Thu nợ từng phần từ Minh + Hoàn tiền 99k vào cat_shopping -> chi ròng giảm còn 900k
      const eSettle = buildDebtSettleEntry({
        direction: 'collect',
        amount: 70_000,
        walletAccountId: 'wallet_mb',
        counterpartyAccountId: 'recv_minh',
        counterpartyName: 'Minh cùng phòng',
        occurredAt: ts + 6000,
        budgetCycle: '2026-12',
        note: 'Minh trả đợt 1',
      });
      const eRefund = buildRefundEntry({
        amount: 99_000,
        walletAccountId: 'wallet_mb',
        categoryAccountId: 'cat_shopping',
        behavior: 'discretionary',
        occurredAt: ts + 7000,
        budgetCycle: '2026-12',
        note: 'Shopee hoàn tiền 1 món',
      });
      const fullEntries = [...entries, eSettle, eRefund];
      const finalDerived = deriveLedgerBalances(accounts, fullEntries);
      const finalTotals = computeCycleTotals(fullEntries, '2026-12', accountMap);
      expect(finalDerived.accountingBalanceCheck).toBe(0);
      expect(finalDerived.accountBalances.get('recv_minh')).toBe(50_000);
      expect(finalTotals.totalIncome).toBe(5_000_000);
      expect(finalTotals.totalRefunds).toBe(99_000);
      expect(finalTotals.totalExpense).toBe(900_000);
    });
  });

  // =========================================================================
  // 2. FLEXIBLE BUDGET CYCLES (FIXED_DAY, FEB CLAMPING, PAYDAY_EVENT)
  // =========================================================================
  describe('2. Flexible Budget Cycles & Temporal States', () => {
    it('resolveCycleKeyForDate phân bổ đúng chu kỳ theo ngày chốt (anchorDay = 10)', () => {
      const dec09 = new Date('2026-12-09T12:00:00+07:00').getTime();
      const dec10 = new Date('2026-12-10T12:00:00+07:00').getTime();

      expect(resolveCycleKeyForDate(dec09, 1)).toBe('2026-12');
      expect(resolveCycleKeyForDate(dec09, 10)).toBe('2026-11');
      expect(resolveCycleKeyForDate(dec10, 10)).toBe('2026-12');
      expect(shiftCycleKey('2026-12', 1)).toBe('2027-01');
      expect(shiftCycleKey('2026-01', -1)).toBe('2025-12');
    });

    it('kẹp ngày cuối tháng 2 chuẩn xác (năm thường 2026 vs năm nhuận 2028) & hỗ trợ payday_event', () => {
      const febNonLeap = resolveBudgetCycleWindow({
        cycleKey: '2026-02',
        anchorDay: 28,
        now: new Date('2026-03-05T10:00:00+07:00'),
      });
      expect(febNonLeap.totalDays).toBe(28);
      expect(febNonLeap.status).toBe('CURRENT');

      const febLeap = resolveBudgetCycleWindow({
        cycleKey: '2028-02',
        anchorDay: 28,
        now: new Date('2028-03-05T10:00:00+07:00'),
      });
      expect(febLeap.totalDays).toBe(29);

      // Chế độ sự kiện nhận lương (payday_event): nhận lương ngày 07/12 và 06/01 -> chu kỳ 30 ngày
      const paydayEntries: LedgerEntry[] = [
        buildIncomeEntry({
          amount: 6_000_000,
          walletAccountId: 'wallet_vcb',
          categoryAccountId: 'cat_parttime',
          behavior: 'fixed',
          occurredAt: new Date('2026-12-07T09:00:00+07:00').getTime(),
          budgetCycle: '2026-12',
          note: 'Lương T12',
        }),
        buildIncomeEntry({
          amount: 6_000_000,
          walletAccountId: 'wallet_vcb',
          categoryAccountId: 'cat_parttime',
          behavior: 'fixed',
          occurredAt: new Date('2027-01-06T09:00:00+07:00').getTime(),
          budgetCycle: '2027-01',
          note: 'Lương T1',
        }),
      ];

      const paydayWin = resolveBudgetCycleWindow({
        cycleKey: '2026-12',
        anchorDay: 1,
        mode: 'payday_event',
        entries: paydayEntries,
        now: new Date('2026-12-17T10:00:00+07:00'),
      });
      expect(paydayWin.status).toBe('CURRENT');
      expect(paydayWin.totalDays).toBe(30);
      expect(paydayWin.label).toBe('07/12 – 05/01');
      expect(paydayWin.elapsedDays).toBe(11);
      expect(paydayWin.daysRemaining).toBe(20);
    });
  });

  // =========================================================================
  // 3. SAFE-TO-SPEND, 6 ANALYTICS CHARTS & SMART INSIGHTS
  // =========================================================================
  describe('3. Safe-to-Spend & Noise-Free Analytics Suite (6 Charts + Insights)', () => {
    const now = new Date('2026-12-10T15:00:00+07:00');
    const currWin = resolveBudgetCycleWindow({
      cycleKey: '2026-12',
      anchorDay: 1,
      now,
    });
    const prevWin = resolveBudgetCycleWindow({
      cycleKey: '2026-11',
      anchorDay: 1,
      now,
    });
    const futureWin = resolveBudgetCycleWindow({
      cycleKey: '2027-02',
      anchorDay: 1,
      now,
    });

    const bills: RecurringBill[] = [
      {
        id: 'bill_rent',
        name: 'Tiền phòng trọ',
        amount: 2_200_000,
        categoryAccountId: 'cat_housing',
        walletAccountId: 'wallet_vcb',
        behavior: 'fixed',
        dayOfMonth: 1,
        lastPaidCycle: '2026-12', // Đã đóng -> KHÔNG trừ kép!
        isActive: true,
        archivedAt: null,
      },
      {
        id: 'bill_4g',
        name: 'Gói 4G Viettel',
        amount: 90_000,
        categoryAccountId: 'cat_telecom',
        walletAccountId: 'wallet_momo',
        behavior: 'fixed',
        dayOfMonth: 12, // Còn 2 ngày tới hạn, chưa đóng -> PHẢI trừ khỏi pool!
        isActive: true,
        archivedAt: null,
      },
    ];

    const analyticsEntries: LedgerEntry[] = [
      // Kỳ trước (2026-11)
      buildIncomeEntry({
        amount: 5_000_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_family',
        behavior: 'fixed',
        occurredAt: new Date('2026-11-02T09:00:00+07:00').getTime(),
        budgetCycle: '2026-11',
        note: 'Lương T11',
      }),
      buildExpenseEntry({
        amount: 100_000,
        walletAccountId: 'wallet_momo',
        categoryAccountId: 'cat_drink',
        behavior: 'discretionary',
        occurredAt: new Date('2026-11-05T14:00:00+07:00').getTime(),
        budgetCycle: '2026-11',
        note: 'Highlands T11',
      }),
      // Kỳ này (2026-12) — bắt đầu ghi từ ngày 05/12 để test ledgerEpoch!
      buildIncomeEntry({
        amount: 6_000_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_family',
        behavior: 'fixed',
        occurredAt: new Date('2026-12-05T08:00:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Lương T12',
      }),
      // Tiền trọ CỐ ĐỊNH 2.2tr ngày 05/12
      buildExpenseEntry({
        amount: 2_200_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_housing',
        behavior: 'fixed',
        occurredAt: new Date('2026-12-05T09:00:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Tiền phòng trọ T12',
      }),
      // Ngày 06/12: Ăn sáng 35k (08h - Sáng) + Cơm trưa 40k (12h - Trưa)
      buildExpenseEntry({
        amount: 35_000,
        walletAccountId: 'wallet_cash',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        occurredAt: new Date('2026-12-06T08:15:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Phở sáng',
      }),
      buildExpenseEntry({
        amount: 40_000,
        walletAccountId: 'wallet_cash',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        occurredAt: new Date('2026-12-06T12:15:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Cơm trưa',
      }),
      // Ngày 07/12 và 08/12: KHÔNG CHI GÌ (2 ngày 0đ liên tiếp!)
      // Ngày 09/12: Trà sữa 150k (16h - Chiều) + Ăn đêm 45k (23h - Đêm khuya)
      buildExpenseEntry({
        amount: 150_000,
        walletAccountId: 'wallet_momo',
        categoryAccountId: 'cat_drink',
        behavior: 'discretionary',
        occurredAt: new Date('2026-12-09T16:00:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Trà sữa Highlands cùng nhóm',
      }),
      buildExpenseEntry({
        amount: 45_000,
        walletAccountId: 'wallet_postpaid',
        categoryAccountId: 'cat_food',
        behavior: 'discretionary',
        occurredAt: new Date('2026-12-09T23:10:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Mì cay đêm khuya',
      }),
      // Ngày 10/12 (Hôm nay): Mua áo 300k (19h - Tối)
      buildExpenseEntry({
        amount: 300_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_shopping',
        behavior: 'discretionary',
        occurredAt: new Date('2026-12-10T19:00:00+07:00').getTime(),
        budgetCycle: '2026-12',
        note: 'Áo khoác Shopee',
      }),
    ];

    it('Safe-to-Spend tính chính xác cho CURRENT (safe & danger rebalance), PAST và FUTURE', () => {
      // Ngân sách 5.5tr, unpaidFixedBills = 90k (4G), spentBeforeToday = 2.47tr, daysRemaining = 22
      // poolStartOfToday = 5_500_000 - 90_000 - 2_470_000 = 2_940_000 -> dailyAllowance = round(2_940_000 / 22) = 133_636
      // spentToday = 300_000 -> remainingToday = -166_364 -> status = 'danger'!
      const dangerRes = calculateCycleSafeToSpend({
        monthlyBudget: 5_500_000,
        entries: analyticsEntries,
        recurringBills: bills,
        accountMap,
        cycleWindow: currWin,
        now,
      });
      expect(dangerRes.temporalStatus).toBe('CURRENT');
      expect(dangerRes.unpaidFixedBills).toBe(90_000);
      expect(dangerRes.status).toBe('danger');
      expect(dangerRes.remainingToday).toBeLessThan(0);
      expect(dangerRes.rebalanceCutTomorrow).toBeGreaterThan(0);

      // Khi nâng ngân sách đủ lớn -> status = 'safe'
      const safeRes = calculateCycleSafeToSpend({
        monthlyBudget: 15_000_000,
        entries: analyticsEntries,
        recurringBills: bills,
        accountMap,
        cycleWindow: currWin,
        now,
      });
      expect(safeRes.status).toBe('safe');
      expect(safeRes.rebalanceCutTomorrow).toBe(0);

      // PAST và FUTURE không chia theo ngày hôm nay
      const pastRes = calculateCycleSafeToSpend({
        monthlyBudget: 5_500_000,
        entries: analyticsEntries,
        recurringBills: bills,
        accountMap,
        cycleWindow: prevWin,
        now,
      });
      expect(pastRes.temporalStatus).toBe('PAST');
      expect(pastRes.daysRemaining).toBe(0);

      const futureRes = calculateCycleSafeToSpend({
        monthlyBudget: 5_500_000,
        entries: analyticsEntries,
        recurringBills: bills,
        accountMap,
        cycleWindow: futureWin,
        now,
      });
      expect(futureRes.temporalStatus).toBe('FUTURE');
      expect(futureRes.daysRemaining).toBe(28);
    });

    it('Heatmap + ledgerEpoch chống Ngày 0đ ảo & tách Chi cố định khỏi Peak Spend Day', () => {
      const dec05Epoch = new Date('2026-12-05T00:00:00+07:00').getTime();
      const decOnlyEntries = analyticsEntries.filter((e) => e.budgetCycle === '2026-12');

      const hmDiscretionary = buildCycleZeroSpendAndHeatmap({
        entries: decOnlyEntries,
        accountMap,
        cycleWindow: currWin,
        excludeFixed: true,
        ledgerEpoch: dec05Epoch,
        now,
      });

      // Các ngày 01..04/12 trước ledgerEpoch phải bị đánh dấu isBeforeEpoch = true và KHÔNG tính là Ngày 0đ!
      expect(hmDiscretionary.cells[0].isBeforeEpoch).toBe(true);
      expect(hmDiscretionary.cells[0].isZeroSpend).toBe(false);
      // Ngày 05 (chỉ có tiền trọ fixed nên discretionary = 0đ), 07, 08 là 0đ -> 3 ngày 0đ, streak dài nhất = 2 (07-08)!
      expect(hmDiscretionary.zeroSpendDays).toBe(3);
      expect(hmDiscretionary.longestZeroStreak).toBe(2);
      // Peak spend day (khi đã ẩn trọ 2.2tr) phải là ngày 10/12 (300k), KHÔNG phải ngày 05/12!
      expect(hmDiscretionary.peakSpendDay?.dayOfMonth).toBe(10);
      expect(hmDiscretionary.peakSpendDay?.amount).toBe(300_000);

      // Khi gộp Chi cố định -> Peak spend day chuyển thành ngày 05/12 (2.2tr tiền trọ)
      const hmAll = buildCycleZeroSpendAndHeatmap({
        entries: decOnlyEntries,
        accountMap,
        cycleWindow: currWin,
        excludeFixed: false,
        ledgerEpoch: dec05Epoch,
        now,
      });
      expect(hmAll.peakSpendDay?.dayOfMonth).toBe(5);
      expect(hmAll.peakSpendDay?.amount).toBe(2_200_000);
    });

    it('Burn Rate, Category Breakdown, 6-Cycle Cashflow & Sankey (cả thặng dư lẫn bội chi)', () => {
      const burnDisc = buildCycleBurnRate({
        entries: analyticsEntries,
        accountMap,
        cycleWindow: currWin,
        prevCycleWindow: prevWin,
        monthlyBudget: 5_500_000,
        excludeFixed: true,
      });
      expect(burnDisc).toHaveLength(31);
      expect(burnDisc[9].thisCycle).toBe(570_000); // 35+40+150+45+300
      expect(burnDisc[10].thisCycle).toBeNull(); // Ngày tương lai phải null!

      const slices = buildCycleCategoryBreakdown({
        entries: analyticsEntries,
        accountMap,
        cycleKey: '2026-12',
        prevCycleKey: '2026-11',
        excludeFixed: true,
      });
      const drinkSlice = slices.find((s) => s.categoryId === 'cat_drink');
      expect(drinkSlice?.amount).toBe(150_000);
      expect(drinkSlice?.prevAmount).toBe(100_000);
      expect(drinkSlice?.changePct).toBe(50); // +50% so với T11
      expect(drinkSlice?.budgetUsedPct).toBe(30); // 150k / 500k (ngân sách Cà phê & Đồ uống người đi làm)

      const sixCycle = buildSixCycleCashflow({
        cycleKey: '2026-12',
        entries: analyticsEntries,
        accountMap,
      });
      expect(sixCycle).toHaveLength(6);
      expect(sixCycle[5].cycleKey).toBe('2026-12');
      expect(sixCycle[5].income).toBe(6_000_000);
      expect(sixCycle[5].expense).toBe(2_770_000);

      // Sankey thặng dư (Thu 6tr > Chi 2.77tr): Tổng link vào hub === Tổng link ra khỏi hub
      const sankeySurplus = buildCycleSankey({
        entries: analyticsEntries,
        accountMap,
        cycleKey: '2026-12',
      });
      expect(sankeySurplus).not.toBeNull();
      const hubIdx = sankeySurplus!.nodes.findIndex((n) => n.id === 'hub');
      const inFlow = sankeySurplus!.links
        .filter((l) => l.target === hubIdx)
        .reduce((s, l) => s + l.value, 0);
      const outFlow = sankeySurplus!.links
        .filter((l) => l.source === hubIdx)
        .reduce((s, l) => s + l.value, 0);
      expect(inFlow).toBe(outFlow);
      expect(sankeySurplus!.nodes.some((n) => n.id === 'out_saved')).toBe(true);

      // Sankey bội chi (không có thu nhập trong kỳ 2026-09, chỉ có chi 500k) -> tự sinh "Quỹ kỳ trước" cân bằng 2 vế!
      const deficitEntries = [
        buildExpenseEntry({
          amount: 500_000,
          walletAccountId: 'wallet_vcb',
          categoryAccountId: 'cat_food',
          occurredAt: new Date('2026-09-10T12:00:00+07:00').getTime(),
          budgetCycle: '2026-09',
          note: 'Ăn tháng 9',
        }),
      ];
      const sankeyDeficit = buildCycleSankey({
        entries: deficitEntries,
        accountMap,
        cycleKey: '2026-09',
      });
      expect(sankeyDeficit!.nodes.some((n) => n.id === 'in_reserve')).toBe(true);
    });

    it('Behavioral Patterns (Weekday Mean/Median + 5 Time-of-Day + Latte Factor) & Smart Insights', () => {
      const behavior = buildBehaviorAndTimeOfDay({
        entries: analyticsEntries,
        accountMap,
        cycleWindow: currWin,
        excludeFixed: true,
        now,
      });

      expect(behavior.weekdays).toHaveLength(7);
      // Tổng occurrences CHỈ tính số ngày đã thực sự diễn ra từ 01/12 đến 10/12 (10 ngày, KHÔNG pha loãng bởi 21 ngày tương lai!)
      const totalOcc = behavior.weekdays.reduce(
        (s, w) => s + w.occurrencesInCycle,
        0
      );
      expect(totalOcc).toBe(10);

      // Khung giờ: Sáng 35k, Trưa 40k, Chiều 150k, Tối 300k, Đêm khuya 45k
      expect(behavior.timeOfDay.map((t) => t.amount)).toEqual([
        35_000, 40_000, 150_000, 300_000, 45_000,
      ]);
      // Latte Factor (<= 50k): 35k + 40k + 45k = 120k (3 giao dịch)
      expect(behavior.smallTxCount).toBe(3);
      expect(behavior.smallTxTotal).toBe(120_000);

      // Smart Insights: có hóa đơn 4G sắp hạn (12/12), trà sữa 150k, ngày 0đ >= 2, dư nợ Ví Trả Sau 45k
      const derived = deriveLedgerBalances(accounts, analyticsEntries);
      const insights = buildCycleSmartInsights({
        entries: analyticsEntries,
        accounts,
        accountMap,
        accountBalances: derived.accountBalances,
        recurringBills: bills,
        cycleKey: '2026-12',
        zeroSpendDays: 3,
        now,
      });

      expect(insights.some((i) => i.id === 'bill_bill_4g')).toBe(true);
      expect(insights.some((i) => i.id === 'boba_total')).toBe(true);
      expect(insights.some((i) => i.id === 'zero_days')).toBe(true);
      expect(insights.some((i) => i.id === 'credit_wallet_postpaid')).toBe(true);
    });
  });

  // =========================================================================
  // 4. LOCAL AI QUERY EXECUTOR (ZERO-HALLUCINATION TEXT-TO-QUERY)
  // =========================================================================
  describe('4. Local AI Query Executor (4 Intents)', () => {
    const ts = new Date('2026-12-06T12:00:00+07:00').getTime();
    const entries: LedgerEntry[] = [
      buildIncomeEntry({
        amount: 5_000_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_family',
        behavior: 'fixed',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Gia đình gửi',
      }),
      buildExpenseEntry({
        amount: 210_000,
        walletAccountId: 'wallet_momo',
        categoryAccountId: 'cat_drink',
        behavior: 'discretionary',
        occurredAt: ts + 1000,
        budgetCycle: '2026-12',
        note: 'Trà sữa tuần này',
      }),
      buildDebtIssueEntry({
        direction: 'lent',
        amount: 300_000,
        walletAccountId: 'wallet_vcb',
        counterpartyAccountId: 'recv_minh',
        counterpartyName: 'Minh cùng phòng',
        occurredAt: ts + 2000,
        budgetCycle: '2026-12',
        note: 'Cho Minh mượn',
      }),
    ];
    const derived = deriveLedgerBalances(accounts, entries);

    it('định tuyến chuẩn 4 ý định câu hỏi & trả số liệu kế toán tuyệt đối không ảo giác', () => {
      const qNet = executeLocalFinanceQuery({
        question: 'Tài sản ròng và các ví của mình còn bao nhiêu?',
        cycleKey: '2026-12',
        accounts,
        entries,
        derived,
      });
      expect(qNet.intent).toBe('net_worth_breakdown');
      expect(qNet.facts.netWorthVND).toBe(4_790_000);
      expect(qNet.facts.friendsOweMeVND).toBe(300_000);

      const qCat = executeLocalFinanceQuery({
        question: 'Kỳ này mình tốn bao nhiêu tiền trà sữa rồi?',
        cycleKey: '2026-12',
        accounts,
        entries,
        derived,
      });
      expect(qCat.intent).toBe('category_compare');
      expect(qCat.facts.thisCycleVND).toBe(210_000);

      const qTop = executeLocalFinanceQuery({
        question: 'Nhóm nào ngốn tiền nhiều nhất kỳ này?',
        cycleKey: '2026-12',
        accounts,
        entries,
        derived,
      });
      expect(qTop.intent).toBe('top_discretionary');
      expect(qTop.facts.totalDiscretionaryVND).toBe(210_000);

      const qSummary = executeLocalFinanceQuery({
        question: 'Tóm tắt tình hình chi tiêu tháng này giúp mình',
        cycleKey: '2026-12',
        accounts,
        entries,
        derived,
      });
      expect(qSummary.intent).toBe('cycle_summary');
      expect(
        (qSummary.facts.thisCycle as { totalIncome: number }).totalIncome
      ).toBe(5_000_000);
    });
  });

  // =========================================================================
  // 5. BANK SMS PARSER (ALL 8 BANKS), PERSONAL LEARNER DECAY & CALCULATOR
  // =========================================================================
  describe('5. Bank SMS (8 Banks), Time-Decayed Memory & Calculator', () => {
    it('bóc tách đủ 8 định dạng thông báo VN: VietinBank, Agribank, VCB, MB, TCB, BIDV, TPB, MoMo', () => {
      const samples = [
        {
          raw: 'VietinBank iPay: TK 105xxx GD: +15,000,000VND. ND: TRA LUONG THANG 12',
          bank: 'VietinBank',
          kind: 'income',
          amount: 15_000_000,
          cat: 'cat_parttime',
          wallet: 'wallet_vtb',
        },
        {
          raw: 'Agribank Plus: TK 310xxx -800,000VND luc 09:15. ND: DONG TIEN DIEN THANG 12',
          bank: 'Agribank',
          kind: 'expense',
          amount: 800_000,
          cat: 'cat_housing',
          wallet: 'wallet_agb',
        },
        {
          raw: 'SD TK 1029384756 -45,000VND luc 12:30. ND: HIGHLANDS COFFEE',
          bank: 'Vietcombank',
          kind: 'expense',
          amount: 45_000,
          cat: 'cat_drink',
          wallet: 'wallet_vcb',
        },
        {
          raw: 'TK 098xxx|GD: +2,500,000VND 05/12|ND: LUONG DU AN THANG 12',
          bank: 'MB Bank',
          kind: 'income',
          amount: 2_500_000,
          cat: 'cat_parttime',
          wallet: 'wallet_mb',
        },
        {
          raw: 'Techcombank: So tien GD -120,000VND. Noi dung: SHOPEE PAY',
          bank: 'Techcombank',
          kind: 'expense',
          amount: 120_000,
          cat: 'cat_shopping',
        },
        {
          raw: 'BIDV SmartBanking: TK 123456 -60.000VND. ND: DO XANG A95',
          bank: 'BIDV',
          kind: 'expense',
          amount: 60_000,
          cat: 'cat_transport',
        },
        {
          raw: 'TPBank: +350,000VND. ND: HOAN TIEN SHOPEE DON HANG',
          bank: 'TPBank',
          kind: 'refund',
          amount: 350_000,
          cat: 'cat_shopping',
        },
        {
          raw: 'Bạn vừa thanh toán 35.000đ cho Cơm Tấm Phúc Lộc Thọ qua MoMo',
          bank: 'MoMo',
          kind: 'expense',
          amount: 35_000,
          cat: 'cat_food',
          wallet: 'wallet_momo',
        },
      ];

      for (const s of samples) {
        const res = parseVietnameseBankNotification(s.raw, accounts);
        expect(res).not.toBeNull();
        expect(res?.bankLabel).toBe(s.bank);
        expect(res?.kind).toBe(s.kind);
        expect(res?.amount).toBe(s.amount);
        expect(res?.categoryAccountId).toBe(s.cat);
        if (s.wallet) expect(res?.walletAccountId).toBe(s.wallet);
      }

      expect(parseVietnameseBankNotification('abc', accounts)).toBeNull();
    });

    it('Personal Learner ưu tiên thói quen gần đây hơn thói quen cũ 180 ngày (Exponential Decay)', () => {
      const nowMs = new Date('2026-12-05T12:00:00+07:00').getTime();
      const oldMs = nowMs - 180 * 86_400_000;

      // 180 ngày trước từng gán "Tiệm Mèo" vào Giải trí (2 lần cũ)
      let mem = recordNlpPersonalMemory({
        existing: [],
        note: 'Tiệm Mèo',
        categoryAccountId: 'cat_entertainment',
        timestamp: oldMs,
      });
      mem = recordNlpPersonalMemory({
        existing: mem,
        note: 'Tiệm Mèo',
        categoryAccountId: 'cat_entertainment',
        timestamp: oldMs + 1000,
      });
      // Hôm nay gán "Tiệm Mèo" vào Trà sữa & Cà phê (1 lần mới tinh -> điểm exp(0) > 2 * exp(-2.7))
      mem = recordNlpPersonalMemory({
        existing: mem,
        note: 'Tiệm Mèo',
        categoryAccountId: 'cat_drink',
        walletAccountId: 'wallet_momo',
        timestamp: nowMs,
      });

      const scored = scorePersonalMemory({
        inputText: 'tiệm mèo 45k',
        memory: mem,
        nowMs,
      });
      expect(scored.bestCategoryId).toBe('cat_drink');
      expect(scored.suggestedWalletId).toBe('wallet_momo');

      const nlp = parseVietnameseLedgerInput({
        rawInput: 'tiệm mèo 45k',
        accounts,
        memory: mem,
        now: new Date(nowMs),
      });
      expect(nlp.categoryAccountId).toBe('cat_drink');
      expect(nlp.matchedByMemory).toBe(true);
    });

    it('Calculator xử lý đúng thứ tự ưu tiên phép tính, chia 0 an toàn & hậu tố tr/k', () => {
      expect(evaluateVndExpression('10+5×2', true).vndAmount).toBe(20_000);
      expect(evaluateVndExpression('35+5+', true).vndAmount).toBe(40_000);
      expect(evaluateVndExpression('1tr250+50k', true).vndAmount).toBe(1_300_000);
      expect(evaluateVndExpression('50÷0', true).isValid).toBe(true);
      expect(evaluateVndExpression('10-50', true).isValid).toBe(false);
    });
  });

  // =========================================================================
  // 6. AES-GCM 256-BIT VAULT, SHA-256 TAMPER GUARD, ATOMIC STAGING & CSV BOM
  // =========================================================================
  describe('6. Crypto Vault, Atomic Backup Integrity & UTF-8 BOM CSV', () => {
    it(
      'mã hóa/giải mã AES-GCM 256-bit (PBKDF2 310k) & từ chối sai mật khẩu hoặc dữ liệu bị sửa',
      async () => {
        const secret = JSON.stringify({ hello: 'VibeVí Tuấn Anh 2026' });
        const env = await encryptWithPassphrase(secret, 'MatKhau@2026');
        expect(env.encrypted).toBe(true);
        expect(env.alg).toBe('AES-GCM-256');
        expect(env.iterations).toBe(310_000);

        const decrypted = await decryptWithPassphrase(env, 'MatKhau@2026');
        expect(decrypted).toBe(secret);

        await expect(
          decryptWithPassphrase(env, 'SaiMatKhau')
        ).rejects.toThrow();

        const tampered = { ...env, ciphertext: env.ciphertext.slice(0, -2) + 'AA' };
        await expect(
          decryptWithPassphrase(tampered, 'MatKhau@2026')
        ).rejects.toThrow();
      },
      15_000
    );

    it('Atomic Staging Import (Instant JSON) gỡ geminiApiKey, chặn bút toán lệch, tính Diff Merge & CSV UTF-8 BOM', async () => {
      const ts = new Date('2026-12-05T11:00:00+07:00').getTime();
      const e1 = buildExpenseEntry({
        amount: 35_000,
        walletAccountId: 'wallet_momo',
        categoryAccountId: 'cat_food',
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Cơm tấm, "ngon"',
        tags: ['#comtrua'],
      });
      const e2 = buildExpenseEntry({
        amount: 49_000,
        walletAccountId: 'wallet_vcb',
        categoryAccountId: 'cat_drink',
        occurredAt: ts + 60_000,
        budgetCycle: '2026-12',
        note: 'Highlands',
      });

      const snapshot = {
        accounts,
        entries: [e1, e2],
        recurringBills: [],
        quickTemplates: [],
        nlpMemory: [],
        settings: {
          userName: 'Tuấn Anh',
          geminiApiKey: 'AIza-SECRET-DO-NOT-EXPORT',
        },
      };

      // 1) Xuất JSON đồng bộ (Instant Export) không rò rỉ geminiApiKey & tính Diff Merge chuẩn xác
      const { json: plainJson } = serializeLedgerBackupSync(snapshot);
      expect(plainJson).not.toContain('AIza-SECRET-DO-NOT-EXPORT');

      const stagedMerge = await stageBackupImport({
        rawText: plainJson,
        existingEntries: [e1], // 1 trùng ID, 1 mới
      });
      expect(stagedMerge.wasEncrypted).toBe(false);
      expect(stagedMerge.newEntriesOnMerge).toBe(1);
      expect(stagedMerge.updatedEntriesOnMerge).toBe(1);

      // 2) File backup chứa bút toán lệch (sum postings !== 0) -> từ chối nhập!
      const { json: brokenBackup } = serializeLedgerBackupSync({
        accounts,
        entries: [
          {
            ...e1,
            postings: [
              { id: 'x1', accountId: 'wallet_momo', amount: -35_000 },
              { id: 'x2', accountId: 'cat_food', amount: 30_000 },
            ],
          },
        ],
        recurringBills: [],
        quickTemplates: [],
        nlpMemory: [],
      });
      await expect(
        stageBackupImport({ rawText: brokenBackup, existingEntries: [] })
      ).rejects.toThrow();

      // 3) CSV chuẩn UTF-8 BOM (byte thực 0xEF 0xBB 0xBF), escape dấu phẩy & dấu ngoặc kép RFC 4180, loại bỏ xóa mềm
      const eDeleted = { ...e2, id: 'deleted-entry', deletedAt: ts + 999 };
      const csvFile = buildCsvFileSync(accounts, [e1, eDeleted]);
      const csvBytes = new Uint8Array(await csvFile.arrayBuffer());
      expect([csvBytes[0], csvBytes[1], csvBytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
      const csvText = await csvFile.text();
      expect(csvText).toContain('"Cơm tấm, ""ngon"""');
      expect(csvText).not.toContain('Highlands');

      // 4) SHA-256 deterministic check
      const h1 = await computeSha256Hex('vibevi-test');
      const h2 = await computeSha256Hex('vibevi-test');
      expect(h1).toBe(h2);
      expect(h1.length).toBeGreaterThanOrEqual(16);
    });

    it(
      'Verify-Then-Parse + AES-GCM AAD (.enc.json) PASS 100% kể cả khi đảo key & thêm trường lạ, đồng thời chặn sửa header AAD',
      async () => {
        const ts = new Date('2026-12-05T11:00:00+07:00').getTime();
        const e1 = buildExpenseEntry({
          amount: 49_000,
          walletAccountId: 'wallet_vtb',
          categoryAccountId: 'cat_drink',
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'Highlands',
        });

        // 1) Export mã hóa AES-256 + AAD -> Import -> DeepEqual & checksumVerified === true
        const encFile = await prepareVerifiedBackupFile(
          {
            accounts,
            entries: [e1],
            recurringBills: [],
            quickTemplates: [],
            nlpMemory: [],
          },
          'VibeVi#13'
        );
        const encText = await encFile.text();
        expect(isEncryptedBackupText(encText)).toBe(true);

        const staged = await stageBackupImport({
          rawText: encText,
          passphrase: 'VibeVi#13',
          existingEntries: [],
        });
        expect(staged.wasEncrypted).toBe(true);
        expect(staged.checksumVerified).toBe(true);
        expect(staged.data.entries).toEqual([e1]);

        // 2) Sửa siêu dữ liệu tiêu đề AAD (VD: đổi formatVersion hoặc iterations) -> AES-GCM phải chặn ngay!
        const parsedEnv = JSON.parse(encText) as Record<string, unknown>;
        const tamperedHeader = JSON.stringify({
          ...parsedEnv,
          formatVersion: 99,
        });
        await expect(
          stageBackupImport({
            rawText: tamperedHeader,
            passphrase: 'VibeVi#13',
            existingEntries: [],
          })
        ).rejects.toThrow();

        // 3) Schema Evolution Test: xáo trộn thứ tự key ngẫu nhiên + chèn trường tương lai v3
        const shuffledAcc = accounts.map((a) => ({
          futureFieldV3: 'ok',
          archivedAt: a.archivedAt,
          icon: a.icon,
          color: a.color,
          type: a.type,
          name: a.name,
          id: a.id,
          createdAt: a.createdAt,
        }));
        const rawEvolutionPayload = JSON.stringify({
          settings: { userName: 'Tuấn Anh', futureThemeV3: 'aurora' },
          nlpMemory: [],
          quickTemplates: [],
          recurringBills: [],
          entries: [e1],
          accounts: shuffledAcc,
        });
        const evoHash = await computeSha256Hex(rawEvolutionPayload);
        const evoDoc = JSON.stringify({
          app: 'vibevi-shadow-ledger',
          schemaVersion: 2,
          formatVersion: 2,
          exportedAt: ts,
          payloadRaw: rawEvolutionPayload,
          checksumSha256: evoHash,
        });
        const encEvo = await encryptWithPassphrase(evoDoc, 'EvoPass@2026');
        const stagedEvo = await stageBackupImport({
          rawText: JSON.stringify(encEvo),
          passphrase: 'EvoPass@2026',
          existingEntries: [],
        });
        expect(stagedEvo.checksumVerified).toBe(true);
        expect(stagedEvo.data.entries).toEqual([e1]);

        // 4) Sửa 1 byte trong payloadRaw của file plain -> Verify-Then-Parse phải chặn SHA-256 TRƯỚC JSON.parse!
        const tamperedPlain = evoDoc.replace('Highlands', 'Highlandz');
        await expect(
          stageBackupImport({ rawText: tamperedPlain, existingEntries: [] })
        ).rejects.toThrow(/SHA-256/i);
      },
      20_000
    );

    it('NLP Span Consumption xử lý chuẩn VietinBank, Agribank, "Nạp ví" không dư chữ "từ" & bảo toàn "Mua sách từ điển"', () => {
      const fixedNow = new Date('2026-12-05T14:00:00+07:00');

      const rTransfer1 = parseVietnameseLedgerInput({
        rawInput: 'nạp ví 500k từ vcb sang momo',
        accounts,
        now: fixedNow,
      });
      expect(rTransfer1.kind).toBe('transfer');
      expect(rTransfer1.note).toBe('Nạp ví');

      const rTransferVtbAgb = parseVietnameseLedgerInput({
        rawInput: 'chuyển 3tr từ vietin sang agri',
        accounts,
        now: fixedNow,
      });
      expect(rTransferVtbAgb.kind).toBe('transfer');
      expect(rTransferVtbAgb.amount).toBe(3_000_000);
      expect(rTransferVtbAgb.walletAccountId).toBe('wallet_vtb');
      expect(rTransferVtbAgb.toWalletAccountId).toBe('wallet_agb');

      const rSalaryVtb = parseVietnameseLedgerInput({
        rawInput: 'nhận lương 15tr vietinbank',
        accounts,
        now: fixedNow,
      });
      expect(rSalaryVtb.kind).toBe('income');
      expect(rSalaryVtb.amount).toBe(15_000_000);
      expect(rSalaryVtb.walletAccountId).toBe('wallet_vtb');
      expect(rSalaryVtb.categoryAccountId).toBe('cat_parttime');

      const rLunchAgri = parseVietnameseLedgerInput({
        rawInput: 'ăn trưa 45k agri',
        accounts,
        now: fixedNow,
      });
      expect(rLunchAgri.kind).toBe('expense');
      expect(rLunchAgri.amount).toBe(45_000);
      expect(rLunchAgri.walletAccountId).toBe('wallet_agb');
      expect(rLunchAgri.categoryAccountId).toBe('cat_food');

      // Không được ăn nhầm chữ "từ" trong ghi chú thật!
      const rDict = parseVietnameseLedgerInput({
        rawInput: 'mua sách từ điển 120k vietinbank',
        accounts,
        now: fixedNow,
      });
      expect(rDict.kind).toBe('expense');
      expect(rDict.walletAccountId).toBe('wallet_vtb');
      expect(rDict.note).toBe('Mua sách từ điển');
    });

    it('Phòng thủ 3 lớp (LedgerKindMutationError), Payday Allocation, Split Expense, SafeToSpend UNINITIALIZED & Privacy Redaction', () => {
      const ts = new Date('2026-12-05T10:00:00+07:00').getTime();

      // 1) Phòng thủ đột biến kind
      expect(() => assertValidKindTransition('debt_issue', 'expense')).toThrow(
        LedgerKindMutationError
      );
      expect(() => assertValidKindTransition('adjustment', 'expense')).toThrow(
        LedgerKindMutationError
      );
      expect(() => assertValidKindTransition('debt_issue', 'adjustment')).toThrow(
        LedgerKindMutationError
      );
      expect(() => assertValidKindTransition('expense', 'refund')).not.toThrow();

      // 2) Phân bổ lương 1 chạm (15tr vào VietinBank -> Hũ + Agribank) trong 1 LedgerEntry cân bằng
      const payday = buildPaydayAllocationEntry({
        totalSalary: 15_000_000,
        incomeCategoryAccountId: 'cat_parttime',
        primaryWalletAccountId: 'wallet_vtb',
        allocations: [
          { targetAccountId: 'env_emergency', amount: 3_000_000 },
          { targetAccountId: 'wallet_agb', amount: 4_500_000 },
        ],
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Lương T12 VietinBank',
      });
      expect(payday.postings).toHaveLength(4);
      expect(isQuickAddEditableEntry(payday)).toBe(false); // Đa ví -> mở Audit Detail Sheet!

      // 3) Tách nhiều danh mục (Siêu thị 450k -> 3 mục)
      const splitExp = buildMultiCategoryExpenseEntry({
        walletAccountId: 'wallet_agb',
        splits: [
          { categoryAccountId: 'cat_food', amount: 250_000 },
          { categoryAccountId: 'cat_shopping', amount: 140_000 },
          { categoryAccountId: 'cat_health', amount: 60_000 },
        ],
        occurredAt: ts + 1000,
        budgetCycle: '2026-12',
        note: 'WinMart',
      });
      expect(isQuickAddEditableEntry(splitExp)).toBe(true);
      const derived = deriveLedgerBalances(accounts, [payday, splitExp]);
      expect(derived.accountingBalanceCheck).toBe(0);
      expect(derived.walletAvailableTotals.get('wallet_vtb')).toBe(7_500_000);
      expect(derived.walletAvailableTotals.get('wallet_agb')).toBe(4_050_000);
      expect(derived.accountBalances.get('env_emergency')).toBe(3_000_000);

      // 4) Safe-to-Spend UNINITIALIZED khi sổ 0đ & Cash-Bounded khi tiền mặt < ngân sách
      const win = resolveBudgetCycleWindow({
        cycleKey: '2026-12',
        anchorDay: 1,
        now: new Date('2026-12-05T10:00:00+07:00'),
      });
      const uninit = calculateCycleSafeToSpend({
        monthlyBudget: 8_500_000,
        entries: [],
        recurringBills: [],
        accountMap,
        cycleWindow: win,
        liquidUnallocatedCash: 0,
        totalActiveEntriesCount: 0,
      });
      expect(uninit.status).toBe('uninitialized');
      expect(uninit.isUninitialized).toBe(true);
      expect(uninit.remainingToday).toBe(0);

      const cashCapped = calculateCycleSafeToSpend({
        monthlyBudget: 10_000_000,
        entries: [splitExp],
        recurringBills: [],
        accountMap,
        cycleWindow: win,
        liquidUnallocatedCash: 1_350_000, // Thấp hơn nhiều so với ngân sách 10tr!
        totalActiveEntriesCount: 1,
        now: new Date('2026-12-06T10:00:00+07:00'),
      });
      expect(cashCapped.isCashConstrained).toBe(true);
      expect(cashCapped.dailyAllowance).toBeLessThanOrEqual(60_000);

      // 5) Che số tiền trong ghi chú tự do & trục phần trăm động
      expect(redactMoneyTokensInText('Trả trước 50k và 1.5tr tiền nhà')).toBe(
        'Trả trước ••• và ••• tiền nhà'
      );
      const niceAxis = generateNicePercentTicks(-75, 40);
      expect(niceAxis.domain[0]).toBe(-100);
      expect(niceAxis.ticks).toEqual([-100, -50, 0, 50]);
    });
  });
});
