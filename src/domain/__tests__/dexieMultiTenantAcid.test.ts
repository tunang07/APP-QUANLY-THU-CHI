import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  demoDb,
  migrateLegacyV1ToProdV2,
  prodDb,
} from '@/db/v2/database';
import { DEFAULT_USER_SETTINGS } from '@/db/v2/presets';
import { resolveBudgetCycleWindow } from '@/domain/finance/budgetCycle';
import {
  calculateCycleSafeToSpend,
  getExcludedEventTagSet,
} from '@/domain/finance/cycleAnalytics';
import {
  buildAdjustmentEntry,
  buildDebtIssueEntry,
  buildExpenseEntry,
  buildPaydayAllocationEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import { LedgerKindMutationError } from '@/domain/ledger/invariants';
import type { EventBudget, LedgerAccount, RecurringBill } from '@/domain/ledger/types';
import {
  buildCsvFileSync,
  commitStagedImport,
  prepareVerifiedBackupFile,
  serializeLedgerBackupSync,
  stageBackupImport,
} from '@/lib/backup/atomicBackup';
import { computeSha256Hex, sha256HexSync } from '@/lib/security/cryptoVault';
import { useLedgerStore } from '@/stores/useLedgerStore';

describe('Tầng 2B — Dexie fake-indexeddb Multi-Tenant, Migration, HLC Merge, 4-Track Math & Atomic Undo', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await prodDb.delete();
    await demoDb.delete();
    await Dexie.delete('VibeViLocalFirstDB');
    await useLedgerStore.getState().hydrate('prod');
  });

  it('cô lập hoàn toàn vibevidb_demo và vibevidb_prod + đúng 4 ví mặc định (VietinBank, Agribank, Tiền mặt, MoMo)', async () => {
    const initProd = useLedgerStore.getState();
    expect(initProd.tenant).toBe('prod');
    expect(initProd.entries).toHaveLength(0);

    const activeWallets = initProd.accounts.filter(
      (a) => a.type === 'asset_wallet' && a.archivedAt === null
    );
    expect(activeWallets.map((w) => w.id)).toEqual([
      'wallet_vtb',
      'wallet_agb',
      'wallet_cash',
      'wallet_momo',
    ]);

    const demoRes = await useLedgerStore.getState().rebuildDemoAndSwitch();
    expect(demoRes.entryCount).toBeGreaterThan(15);
    await useLedgerStore.getState().updateSettings({ monthlyBudget: 99_000_000 });
    await useLedgerStore.getState().addEntry(
      buildExpenseEntry({
        amount: 65_000,
        walletAccountId: 'wallet_agb',
        categoryAccountId: 'cat_food',
        occurredAt: Date.now(),
        budgetCycle: '2026-12',
        note: 'Quán Demo Riêng Biệt',
      })
    );
    expect(useLedgerStore.getState().nlpMemory.length).toBeGreaterThan(0);

    await useLedgerStore.getState().switchTenant('prod');
    const backProd = useLedgerStore.getState();
    expect(backProd.tenant).toBe('prod');
    expect(backProd.entries).toHaveLength(0);
    expect(backProd.nlpMemory).toHaveLength(0);
    expect(backProd.undoStack).toHaveLength(0);
    expect(backProd.settings.monthlyBudget).toBe(
      DEFAULT_USER_SETTINGS.monthlyBudget
    );
  });

  it('Pure-TS FIPS 180-4 sha256HexSync khớp bit-exact 100% với WebCrypto SHA-256 trên cả tiếng Việt UTF-8', async () => {
    const vectors = [
      '',
      'abc',
      'vibevi-shadow-ledger-2026',
      'Sổ cái phản chiếu VietinBank & Agribank — 15.000.000đ 🇻🇳',
      'a'.repeat(1024),
    ];
    for (const v of vectors) {
      const syncHash = sha256HexSync(v);
      const webHash = await computeSha256Hex(v);
      expect(syncHash).toBe(webHash);
      expect(syncHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('Di trú Legacy v1 (VibeViLocalFirstDB) -> v3 (vibevidb_prod) bảo toàn số dư đầu kỳ, giao dịch & bất biến Σ = 0', async () => {
    // Tạo database v1 giả lập như thiết bị người dùng nâng cấp từ bản cũ
    const legacy = new Dexie('VibeViLocalFirstDB');
    legacy.version(1).stores({
      wallets: 'id',
      categories: 'id',
      transactions: 'id',
      debts: 'id',
      savingsGoals: 'id',
      recurringBills: 'id',
      settings: 'id',
    });
    await legacy.open();
    const ts = new Date('2026-11-10T10:00:00+07:00').getTime();
    await legacy.table('settings').put({
      id: 'default',
      isDemoDataLoaded: false,
      monthlyBudget: 9_000_000,
    });
    await legacy.table('wallets').put({
      id: 'wallet_vtb',
      name: 'VietinBank',
      type: 'bank',
      bankCode: 'VTB',
      color: '#005AAB',
      icon: '🏛️',
      initialBalance: 10_000_000,
      createdAt: ts,
    });
    await legacy.table('transactions').put({
      id: 'tx_old_1',
      type: 'expense',
      amount: 120_000,
      walletId: 'wallet_vtb',
      categoryId: 'cat_food',
      date: ts + 3600_000,
      note: 'Bữa trưa v1',
    });
    legacy.close();

    // Xóa prodDb và chạy migration thực
    await prodDb.delete();
    const migrated = await migrateLegacyV1ToProdV2();
    expect(migrated).toBe(true);

    await useLedgerStore.getState().hydrate('prod');
    const st = useLedgerStore.getState();
    expect(st.entries.length).toBeGreaterThanOrEqual(2);
    expect(st.derived.accountingBalanceCheck).toBe(0);
    expect(st.derived.walletAvailableTotals.get('wallet_vtb')).toBe(9_880_000);
  });

  it('HLC Conflict Resolution khi merge 2 thiết bị & TUYỆT ĐỐI KHÔNG ghi đè deviceConfig (PIN, Theme, Privacy, Key)', async () => {
    // Cài đặt thiết bị cục bộ (PIN, light theme, privacyMode, geminiKey)
    await useLedgerStore.getState().updateDeviceConfig({
      theme: 'light',
      privacyMode: true,
      pinHash: 'local_pin_hash_secret',
      geminiApiKey: 'AIzaLocalDeviceOnly',
    });

    const ts = new Date('2026-12-05T09:00:00+07:00').getTime();
    const eLocal = buildExpenseEntry({
      amount: 45_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_food',
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Bản máy iPhone',
    });
    await useLedgerStore.getState().addEntry(eLocal);

    // Giả lập file backup từ Laptop sửa cùng entry ID đó nhưng mới hơn
    const incomingModified = {
      ...eLocal,
      note: 'Bản máy Laptop mới hơn',
      updatedAt: eLocal.updatedAt + 60_000,
      hlc: `${String(eLocal.updatedAt + 60_000).padStart(15, '0')}:0001:lap001`,
    };
    const eNewFromLaptop = buildExpenseEntry({
      amount: 90_000,
      walletAccountId: 'wallet_vtb',
      categoryAccountId: 'cat_drink',
      occurredAt: ts + 3600_000,
      budgetCycle: '2026-12',
      note: 'Cà phê ghi trên Laptop',
    });

    const { json } = serializeLedgerBackupSync({
      accounts: useLedgerStore.getState().accounts,
      entries: [incomingModified, eNewFromLaptop],
      recurringBills: [],
      eventBudgets: [],
      quickTemplates: [],
      nlpMemory: [],
      settings: {
        ...useLedgerStore.getState().settings,
        userName: 'Laptop Sync',
      },
    });

    // Kiểm chứng JSON không bao giờ chứa thông tin deviceConfig
    expect(json).not.toContain('local_pin_hash_secret');
    expect(json).not.toContain('AIzaLocalDeviceOnly');

    const staged = await stageBackupImport({
      rawText: json,
      existingEntries: useLedgerStore.getState().entries,
      existingAccounts: useLedgerStore.getState().accounts,
    });
    expect(staged.conflicts).toHaveLength(1);
    expect(staged.conflicts[0].entryId).toBe(eLocal.id);
    expect(staged.conflicts[0].recommended).toBe('use_incoming');

    // Người dùng chọn "keep_local" cho xung đột -> phải giữ bản iPhone, đồng thời vẫn gộp bản mới từ Laptop!
    await commitStagedImport({
      tenant: 'prod',
      staged,
      mode: 'merge',
      conflictResolutions: { [eLocal.id]: 'keep_local' },
    });
    await useLedgerStore.getState().hydrate('prod');

    const after = useLedgerStore.getState();
    expect(after.entries).toHaveLength(2);
    expect(after.entries.find((e) => e.id === eLocal.id)?.note).toBe(
      'Bản máy iPhone'
    );
    expect(after.entries.some((e) => e.id === eNewFromLaptop.id)).toBe(true);

    // deviceConfig cục bộ vẫn nguyên vẹn 100%!
    expect(after.deviceConfig.pinHash).toBe('local_pin_hash_secret');
    expect(after.deviceConfig.theme).toBe('light');
    expect(after.deviceConfig.privacyMode).toBe(true);
    expect(after.deviceConfig.geminiApiKey).toBe('AIzaLocalDeviceOnly');
  });

  it('4-Track Safe-to-Spend: tiền nhà cố định hôm nay KHÔNG làm âm remainingToday, thẻ TD KHÔNG tạo tiền mặt ảo, PAST unpaid=0 & tách #EventTag', () => {
    const now = new Date('2026-12-10T18:00:00+07:00');
    const win = resolveBudgetCycleWindow({
      cycleKey: '2026-12',
      anchorDay: 1,
      now,
    });
    const creditWallet: LedgerAccount = {
      id: 'wallet_credit_1',
      name: 'Thẻ tín dụng',
      type: 'asset_wallet',
      walletSubType: 'credit',
      creditLimit: 15_000_000,
      statementDay: 15,
      color: '#EC4899',
      icon: '💳',
      createdAt: now.getTime() - 10 * 86_400_000,
      archivedAt: null,
    };
    const accounts = [...useLedgerStore.getState().accounts, creditWallet];
    const accountMap = new Map(accounts.map((a) => [a.id, a]));

    const eventBudgets: EventBudget[] = [
      {
        id: 'evt_dn',
        tag: '#danang2026',
        name: 'Du lịch Đà Nẵng',
        targetBudget: 6_000_000,
        icon: '✈️',
        color: '#6366F1',
        excludeFromMonthlyAnalytics: true,
        createdAt: now.getTime() - 5 * 86_400_000,
        archivedAt: null,
      },
    ];
    const excludedEventTags = getExcludedEventTagSet(eventBudgets);

    // 1) Ngày 10/12 đóng tiền nhà CỐ ĐỊNH 4.000.000đ bằng VietinBank -> remainingToday PHẢI VẪN DƯƠNG!
    const rentToday = buildExpenseEntry({
      amount: 4_000_000,
      walletAccountId: 'wallet_vtb',
      categoryAccountId: 'cat_housing',
      behavior: 'fixed',
      occurredAt: new Date('2026-12-10T09:00:00+07:00').getTime(),
      budgetCycle: '2026-12',
      note: 'Đóng tiền nhà T12',
    });
    // 2) Quẹt thẻ tín dụng ăn tối linh hoạt 200k hôm nay -> reserve=200k triệt tiêu tiền mặt ảo!
    const ccDinnerToday = buildExpenseEntry({
      amount: 200_000,
      walletAccountId: 'wallet_credit_1',
      categoryAccountId: 'cat_food',
      behavior: 'discretionary',
      occurredAt: new Date('2026-12-10T12:00:00+07:00').getTime(),
      budgetCycle: '2026-12',
      note: 'Ăn trưa quẹt thẻ',
    });
    // 3) Chi sự kiện du lịch #danang2026 3.000.000đ -> tách khỏi hạn mức sinh hoạt tháng!
    const tripEvent = buildExpenseEntry({
      amount: 3_000_000,
      walletAccountId: 'wallet_vtb',
      categoryAccountId: 'cat_entertainment',
      behavior: 'irregular',
      occurredAt: new Date('2026-12-08T10:00:00+07:00').getTime(),
      budgetCycle: '2026-12',
      note: 'Vé máy bay Đà Nẵng',
      tags: ['#danang2026'],
    });

    const sts = calculateCycleSafeToSpend({
      monthlyBudget: 10_000_000,
      entries: [rentToday, ccDinnerToday, tripEvent],
      recurringBills: [],
      accountMap,
      cycleWindow: win,
      liquidUnallocatedCash: 8_000_000,
      creditCardObligationReserve: 200_000,
      excludedEventTags,
      totalActiveEntriesCount: 3,
      now,
    });

    // Ngân sách 10tr - 4tr tiền nhà (fixed today trừ vào pool) = 6tr / 22 ngày = 272.727đ/ngày - 200k ăn trưa = +72.727đ!
    expect(sts.spentTodayFixed).toBe(4_000_000);
    expect(sts.spentTodayDiscretionary).toBe(200_000);
    expect(sts.remainingToday).toBeGreaterThan(0);
    expect(sts.remainingToday).toBe(Math.floor(6_000_000 / 22) - 200_000);

    // Kỳ PAST: unpaidFixedBills PHẢI = 0
    const pastWin = resolveBudgetCycleWindow({
      cycleKey: '2026-10',
      anchorDay: 1,
      now,
    });
    const unpaidBill: RecurringBill = {
      id: 'bill_past',
      name: 'Internet',
      amount: 250_000,
      categoryAccountId: 'cat_housing',
      walletAccountId: 'wallet_vtb',
      behavior: 'fixed',
      dayOfMonth: 15,
      isActive: true,
      archivedAt: null,
    };
    const stsPast = calculateCycleSafeToSpend({
      monthlyBudget: 10_000_000,
      entries: [rentToday],
      recurringBills: [unpaidBill],
      accountMap,
      cycleWindow: pastWin,
      totalActiveEntriesCount: 1,
      now,
    });
    expect(stsPast.unpaidFixedBills).toBe(0);
  });

  it('Boomerang Undo zero-leak, Atomic settleCreditCard Undo & Double-Tap Idempotency (clientRequestId)', async () => {
    const ts = new Date('2026-12-05T10:00:00+07:00').getTime();

    // 1) Idempotency: gọi addEntry 2 lần cùng clientRequestId chỉ lưu ĐÚNG 1 bút toán!
    const dupReqId = 'req-double-tap-001';
    const e1 = buildExpenseEntry({
      amount: 55_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_food',
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Bún chả double-tap',
      clientRequestId: dupReqId,
    });
    const e2Dup = buildExpenseEntry({
      amount: 55_000,
      walletAccountId: 'wallet_agb',
      categoryAccountId: 'cat_food',
      occurredAt: ts + 50,
      budgetCycle: '2026-12',
      note: 'Bún chả double-tap',
      clientRequestId: dupReqId,
    });
    await useLedgerStore.getState().addEntry(e1);
    await useLedgerStore.getState().addEntry(e2Dup);
    expect(useLedgerStore.getState().entries).toHaveLength(1);

    // 2) Soft-delete + undoCommandById không để lại Undo mồ côi (Boomerang Undo = 0!)
    const removed = await useLedgerStore.getState().softDeleteEntry(e1.id);
    expect(removed).toBeDefined();
    expect(useLedgerStore.getState().entries[0].deletedAt).not.toBeNull();
    await useLedgerStore.getState().undoCommandById(removed!.undoCommandId);
    expect(useLedgerStore.getState().entries[0].deletedAt).toBeNull();
    expect(
      useLedgerStore
        .getState()
        .undoStack.some((u) => u.id === removed!.undoCommandId)
    ).toBe(false);

    // 3) Atomic settleCreditCard + 1-click Undo khôi phục cả entry lẫn statementBalance!
    const ccWallet: LedgerAccount = {
      id: 'wallet_cc_atomic',
      name: 'Thẻ Visa',
      type: 'asset_wallet',
      walletSubType: 'credit',
      creditLimit: 20_000_000,
      statementDay: 10,
      statementBalance: 2_000_000,
      color: '#EC4899',
      icon: '💳',
      createdAt: ts,
      archivedAt: null,
    };
    await useLedgerStore.getState().saveAccount(ccWallet);
    await useLedgerStore.getState().settleCreditCard({
      creditWallet: ccWallet,
      sourceWalletId: 'wallet_vtb',
      amount: 1_500_000,
      occurredAt: ts + 1000,
      budgetCycle: '2026-12',
      clientRequestId: 'settle-cc-001',
    });

    expect(
      useLedgerStore
        .getState()
        .accounts.find((a) => a.id === 'wallet_cc_atomic')?.statementBalance
    ).toBe(500_000);

    await useLedgerStore.getState().undoLast();
    expect(
      useLedgerStore
        .getState()
        .accounts.find((a) => a.id === 'wallet_cc_atomic')?.statementBalance
    ).toBe(2_000_000);
  });

  it('CSV Formula Injection Guard & giữ dấu âm cho adjustment âm + Domain Repository chặn đột biến kind & hũ', async () => {
    const ts = new Date('2026-12-05T10:00:00+07:00').getTime();
    const negAdj = buildAdjustmentEntry({
      walletAccountId: 'wallet_vtb',
      deltaAmount: -250_000,
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: '=HYPERLINK("http://evil.example","Click")',
    });
    const csvFile = buildCsvFileSync(useLedgerStore.getState().accounts, [
      negAdj,
    ]);
    const csvText = await csvFile.text();
    expect(csvText).toContain(',-250000,');
    expect(csvText).toContain("'=HYPERLINK");

    // Repository guard: chặn đổi adjustment / debt / envelope transfer
    await useLedgerStore.getState().saveAccount({
      id: 'recv_test',
      name: 'Anh A',
      type: 'receivable',
      color: '#10B981',
      icon: '🤝',
      createdAt: ts,
      archivedAt: null,
    });
    const debt = buildDebtIssueEntry({
      direction: 'lent',
      amount: 500_000,
      walletAccountId: 'wallet_agb',
      counterpartyAccountId: 'recv_test',
      counterpartyName: 'Anh A',
      occurredAt: ts + 1000,
      budgetCycle: '2026-12',
      note: 'Ứng hộ Anh A',
    });
    const envAcc: LedgerAccount = {
      id: 'env_save_1',
      name: 'Quỹ Tết',
      type: 'asset_envelope',
      parentWalletId: 'wallet_vtb',
      targetAmount: 10_000_000,
      color: '#10B981',
      icon: '🧧',
      createdAt: ts,
      archivedAt: null,
    };
    await useLedgerStore.getState().saveAccount(envAcc);
    const envMove = buildTransferEntry({
      amount: 1_000_000,
      fromAccountId: 'wallet_vtb',
      toAccountId: 'env_save_1',
      isEnvelopeTransfer: true,
      occurredAt: ts + 2000,
      budgetCycle: '2026-12',
      note: 'Bỏ Quỹ Tết',
    });

    await useLedgerStore.getState().addEntry(negAdj);
    await useLedgerStore.getState().addEntry(debt);
    await useLedgerStore.getState().addEntry(envMove);

    await expect(
      useLedgerStore.getState().updateEntry(
        buildExpenseEntry({
          id: negAdj.id,
          amount: 250_000,
          walletAccountId: 'wallet_vtb',
          categoryAccountId: 'cat_food',
          behavior: 'discretionary',
          occurredAt: ts,
          budgetCycle: '2026-12',
          note: 'Cố ép adjustment thành expense',
        })
      )
    ).rejects.toThrow(LedgerKindMutationError);
    await expect(
      useLedgerStore.getState().updateEntry(
        buildExpenseEntry({
          id: debt.id,
          amount: 500_000,
          walletAccountId: 'wallet_agb',
          categoryAccountId: 'cat_food',
          behavior: 'discretionary',
          occurredAt: ts + 1000,
          budgetCycle: '2026-12',
          note: 'Cố ép debt_issue thành expense',
        })
      )
    ).rejects.toThrow(LedgerKindMutationError);
    await expect(
      useLedgerStore.getState().updateEntry(
        buildTransferEntry({
          id: envMove.id,
          amount: 1_000_000,
          fromAccountId: 'wallet_vtb',
          toAccountId: 'wallet_agb',
          occurredAt: ts + 2000,
          budgetCycle: '2026-12',
          note: 'Đổi sang ví thường',
        })
      )
    ).rejects.toThrow(LedgerKindMutationError);
  });

  it(
    'ACID Import Rollback 100% khi crash giữa transaction & Full Export (.enc.json) -> Wipe -> Restore DeepEqual',
    async () => {
      const ts = new Date('2026-12-05T09:00:00+07:00').getTime();
      const eSalary = buildPaydayAllocationEntry({
        totalSalary: 15_000_000,
        incomeCategoryAccountId: 'cat_parttime',
        primaryWalletAccountId: 'wallet_vtb',
        allocations: [{ targetAccountId: 'wallet_agb', amount: 4_000_000 }],
        occurredAt: ts,
        budgetCycle: '2026-12',
        note: 'Lương T12 VietinBank',
      });
      const eLunch = buildExpenseEntry({
        amount: 45_000,
        walletAccountId: 'wallet_agb',
        categoryAccountId: 'cat_food',
        occurredAt: ts + 3600_000,
        budgetCycle: '2026-12',
        note: 'Cơm trưa Agribank',
      });

      await useLedgerStore.getState().addEntry(eSalary);
      await useLedgerStore.getState().addEntry(eLunch);

      const snapshotBefore = {
        accounts: useLedgerStore.getState().accounts,
        entries: useLedgerStore.getState().entries,
        recurringBills: useLedgerStore.getState().recurringBills,
        eventBudgets: useLedgerStore.getState().eventBudgets,
        quickTemplates: useLedgerStore.getState().quickTemplates,
        nlpMemory: useLedgerStore.getState().nlpMemory,
        settings: useLedgerStore.getState().settings,
      };

      const encFile = await prepareVerifiedBackupFile(
        snapshotBefore,
        'Vietin#Agri2026'
      );
      const encText = await encFile.text();
      const staged = await stageBackupImport({
        rawText: encText,
        passphrase: 'Vietin#Agri2026',
        existingEntries: [],
        existingAccounts: snapshotBefore.accounts,
      });

      await expect(
        commitStagedImport({
          tenant: 'prod',
          staged: {
            ...staged,
            data: { ...staged.data, entries: [eLunch] },
          },
          mode: 'replace',
          onBeforeCommitHook: () => {
            throw new Error('SIMULATED_CRASH_MID_TRANSACTION');
          },
        })
      ).rejects.toThrow('SIMULATED_CRASH_MID_TRANSACTION');

      const entriesAfterCrash = await prodDb.entries.toArray();
      expect(entriesAfterCrash).toHaveLength(2);

      await prodDb.entries.clear();
      await prodDb.accounts.clear();
      await commitStagedImport({ tenant: 'prod', staged, mode: 'replace' });
      await useLedgerStore.getState().hydrate('prod');

      const restored = useLedgerStore.getState();
      expect(restored.entries).toEqual(snapshotBefore.entries);
      expect(restored.derived.accountingBalanceCheck).toBe(0);
      expect(restored.derived.walletAvailableTotals.get('wallet_vtb')).toBe(
        11_000_000
      );
      expect(restored.derived.walletAvailableTotals.get('wallet_agb')).toBe(
        3_955_000
      );
    },
    20_000
  );
});
