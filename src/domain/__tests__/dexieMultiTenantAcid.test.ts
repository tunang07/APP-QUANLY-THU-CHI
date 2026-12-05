import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { demoDb, prodDb } from '@/db/v2/database';
import { DEFAULT_USER_SETTINGS } from '@/db/v2/presets';
import { resolveBudgetCycleWindow } from '@/domain/finance/budgetCycle';
import { calculateCycleSafeToSpend } from '@/domain/finance/cycleAnalytics';
import {
  buildAdjustmentEntry,
  buildDebtIssueEntry,
  buildExpenseEntry,
  buildPaydayAllocationEntry,
} from '@/domain/ledger/builders';
import { LedgerKindMutationError } from '@/domain/ledger/invariants';
import {
  commitStagedImport,
  prepareVerifiedBackupFile,
  stageBackupImport,
} from '@/lib/backup/atomicBackup';
import { useLedgerStore } from '@/stores/useLedgerStore';

describe('Tầng 2 — Dexie fake-indexeddb Multi-Tenant Isolation, Repository Guard & ACID Rollback', () => {
  beforeEach(async () => {
    await prodDb.delete();
    await demoDb.delete();
    await useLedgerStore.getState().hydrate('prod');
  });

  it('cô lập hoàn toàn vibevidb_demo và vibevidb_prod: sửa cài đặt/learner trên demo không rò rỉ sang prod & prod giữ UNINITIALIZED', async () => {
    // Kiểm chứng mặc định prod có VietinBank & Agribank và trống 0 bút toán
    const initProd = useLedgerStore.getState();
    expect(initProd.tenant).toBe('prod');
    expect(initProd.entries).toHaveLength(0);
    expect(initProd.accounts.some((a) => a.id === 'wallet_vtb')).toBe(true);
    expect(initProd.accounts.some((a) => a.id === 'wallet_agb')).toBe(true);

    // Chuyển sang Demo Sandbox, thay đổi cài đặt ngân sách + ghi giao dịch để kích hoạt Personal Learner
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

    // Quay về vibevidb_prod -> Mọi dữ liệu, cài đặt, learner, undoStack phải hoàn toàn sạch sẽ!
    await useLedgerStore.getState().switchTenant('prod');
    const backProd = useLedgerStore.getState();
    expect(backProd.tenant).toBe('prod');
    expect(backProd.entries).toHaveLength(0);
    expect(backProd.nlpMemory).toHaveLength(0);
    expect(backProd.undoStack).toHaveLength(0);
    expect(backProd.settings.monthlyBudget).toBe(
      DEFAULT_USER_SETTINGS.monthlyBudget
    );

    const accountMap = new Map(backProd.accounts.map((a) => [a.id, a]));
    const win = resolveBudgetCycleWindow({
      cycleKey: '2026-12',
      anchorDay: 1,
      now: new Date('2026-12-05T10:00:00+07:00'),
    });
    const sts = calculateCycleSafeToSpend({
      monthlyBudget: backProd.settings.monthlyBudget,
      entries: backProd.entries,
      recurringBills: backProd.recurringBills,
      accountMap,
      cycleWindow: win,
      liquidUnallocatedCash: backProd.derived.liquidUnallocatedCash,
      totalActiveEntriesCount: backProd.entries.length,
    });
    expect(sts.status).toBe('uninitialized');
    expect(sts.isUninitialized).toBe(true);
    expect(sts.remainingToday).toBe(0);
  });

  it('Lớp Phòng thủ 2 (Domain Repository): từ chối đổi adjustment / debt_issue thành expense ở tầng Dexie Store', async () => {
    const ts = new Date('2026-12-05T10:00:00+07:00').getTime();
    const opening = buildAdjustmentEntry({
      walletAccountId: 'wallet_vtb',
      deltaAmount: 20_000_000,
      isOpening: true,
      occurredAt: ts,
      budgetCycle: '2026-12',
      note: 'Số dư đầu kỳ VietinBank',
    });
    const debt = buildDebtIssueEntry({
      direction: 'lent',
      amount: 500_000,
      walletAccountId: 'wallet_agb',
      counterpartyAccountId: 'recv_test',
      counterpartyName: 'Bạn A',
      occurredAt: ts + 1000,
      budgetCycle: '2026-12',
      note: 'Cho Bạn A mượn',
    });

    await useLedgerStore.getState().addEntry(opening);
    await useLedgerStore.getState().addEntry(debt);

    // Thử tấn công đổi adjustment -> expense
    await expect(
      useLedgerStore.getState().updateEntry({
        ...opening,
        kind: 'expense',
        behavior: 'discretionary',
      })
    ).rejects.toThrow(LedgerKindMutationError);

    // Thử tấn công đổi debt_issue -> expense
    await expect(
      useLedgerStore.getState().updateEntry({
        ...debt,
        kind: 'expense',
        behavior: 'discretionary',
      })
    ).rejects.toThrow(LedgerKindMutationError);

    // Bản ghi trong IndexedDB phải còn nguyên vẹn loại gốc!
    const persistedOpening = await prodDb.entries.get(opening.id);
    const persistedDebt = await prodDb.entries.get(debt.id);
    expect(persistedOpening?.kind).toBe('adjustment');
    expect(persistedDebt?.kind).toBe('debt_issue');

    // Sửa metadata phi kế toán (note) qua updateEntryMetadataOnly phải thành công & giữ nguyên postings
    await useLedgerStore.getState().updateEntryMetadataOnly(opening.id, {
      note: 'Số dư đầu kỳ VietinBank đã xác nhận',
      occurredAt: ts,
      budgetCycle: '2026-12',
    });
    const updatedOpening = await prodDb.entries.get(opening.id);
    expect(updatedOpening?.kind).toBe('adjustment');
    expect(updatedOpening?.note).toBe('Số dư đầu kỳ VietinBank đã xác nhận');
    expect(updatedOpening?.postings).toEqual(opening.postings);
  });

  it(
    'ACID Import Rollback 100% khi crash giữa transaction & Full Export (.enc.json) -> Wipe -> Import DeepEqual',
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
        quickTemplates: useLedgerStore.getState().quickTemplates,
        nlpMemory: useLedgerStore.getState().nlpMemory,
        settings: useLedgerStore.getState().settings,
      };

      // 1) Xuất file mã hóa AES-256 + AAD
      const encFile = await prepareVerifiedBackupFile(snapshotBefore, 'Vietin#Agri2026');
      const encText = await encFile.text();
      const staged = await stageBackupImport({
        rawText: encText,
        passphrase: 'Vietin#Agri2026',
        existingEntries: [],
      });

      // 2) Giả lập crash giữa chừng khi đang Replace All -> ACID transaction rollback 100%, giữ nguyên 2 bút toán cũ!
      await expect(
        commitStagedImport({
          tenant: 'prod',
          staged: {
            ...staged,
            data: { ...staged.data, entries: [eLunch] }, // Giả sử file mới chỉ có 1 dòng
          },
          mode: 'replace',
          onBeforeCommitHook: () => {
            throw new Error('SIMULATED_CRASH_MID_TRANSACTION');
          },
        })
      ).rejects.toThrow('SIMULATED_CRASH_MID_TRANSACTION');

      const entriesAfterCrash = await prodDb.entries.toArray();
      expect(entriesAfterCrash).toHaveLength(2);
      expect(entriesAfterCrash.map((e) => e.id).sort()).toEqual(
        [eSalary.id, eLunch.id].sort()
      );

      // 3) Xóa sạch prodDb (mô phỏng mất máy / đổi iPhone mới) -> Import lại từ file .enc.json -> DeepEqual 100%!
      await prodDb.entries.clear();
      await prodDb.accounts.clear();
      expect(await prodDb.entries.count()).toBe(0);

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
