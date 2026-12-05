import Dexie, { type Table } from 'dexie';
import { format } from 'date-fns';
import {
  buildAdjustmentEntry,
  buildDebtIssueEntry,
  buildExpenseEntry,
  buildIncomeEntry,
  buildTransferEntry,
} from '@/domain/ledger/builders';
import {
  type DbTenant,
  type LedgerAccount,
  type LedgerEntry,
  type NlpMemoryRecord,
  type QuickTemplate,
  type RecurringBill,
  type UserSettings,
} from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import {
  CATEGORY_DEFAULT_BEHAVIOR,
  createDefaultLedgerAccounts,
  DEFAULT_USER_SETTINGS,
} from './presets';

export interface RollbackSnapshot {
  id: string;
  createdAt: number;
  reason: string;
  payloadJson: string;
}

export class VibeViLedgerDB extends Dexie {
  accounts!: Table<LedgerAccount, string>;
  entries!: Table<LedgerEntry, string>;
  recurringBills!: Table<RecurringBill, string>;
  quickTemplates!: Table<QuickTemplate, string>;
  nlpMemory!: Table<NlpMemoryRecord, string>;
  settings!: Table<UserSettings, string>;
  snapshots!: Table<RollbackSnapshot, string>;

  constructor(name: string) {
    super(name);

    this.version(2).stores({
      accounts: 'id, type, parentWalletId, archivedAt, sortOrder',
      entries: 'id, kind, behavior, occurredAt, budgetCycle, deletedAt, [kind+budgetCycle]',
      recurringBills: 'id, dayOfMonth, isActive, archivedAt',
      quickTemplates: 'id, usageCount, pinned, lastUsedAt',
      nlpMemory: 'id, token, categoryAccountId',
      settings: 'id',
      snapshots: 'id, createdAt',
    });
  }
}

/**
 * Kiến trúc Multi-Tenant IndexedDB (Triệt tiêu P0-2):
 * Hai cơ sở dữ liệu hoàn toàn tách biệt:
 * - vibevidb_prod: Dữ liệu thật của bạn (KHÔNG BAO GIỜ bị clear() bởi nút dữ liệu mẫu!)
 * - vibevidb_demo: Sandbox minh họa độc lập — xóa chỉ gọi Dexie.delete('vibevidb_demo')
 */
export const prodDb = new VibeViLedgerDB('vibevidb_prod');
export const demoDb = new VibeViLedgerDB('vibevidb_demo');

export function getTenantDb(tenant: DbTenant): VibeViLedgerDB {
  return tenant === 'demo' ? demoDb : prodDb;
}

export async function ensureTenantInitialized(tenant: DbTenant): Promise<void> {
  const db = getTenantDb(tenant);
  await db.open();

  await db.transaction('rw', db.settings, db.accounts, async () => {
    const existingSettings = await db.settings.get('default');
    if (!existingSettings) {
      await db.settings.put({ ...DEFAULT_USER_SETTINGS });
    }
    const defaults = createDefaultLedgerAccounts();
    const accountCount = await db.accounts.count();
    if (accountCount === 0) {
      await db.accounts.bulkPut(defaults);
    } else {
      // Tự động bổ sung 2 ví chính VietinBank & Agribank và xếp đầu danh sách trên sổ nâng cấp từ v2.0
      for (const reqId of ['wallet_vtb', 'wallet_agb']) {
        const exists = await db.accounts.get(reqId);
        const defAcc = defaults.find((a) => a.id === reqId);
        if (!exists && defAcc) {
          await db.accounts.put(defAcc);
        }
      }
      const existingCash = await db.accounts.get('wallet_cash');
      if (existingCash && existingCash.sortOrder === 1) {
        await db.accounts.update('wallet_cash', { sortOrder: 3 });
      }
      const existingVcb = await db.accounts.get('wallet_vcb');
      if (existingVcb && existingVcb.sortOrder === 2) {
        await db.accounts.update('wallet_vcb', { sortOrder: 6 });
      }
      const existingMb = await db.accounts.get('wallet_mb');
      if (existingMb && existingMb.sortOrder === 3) {
        await db.accounts.update('wallet_mb', { sortOrder: 7 });
      }
    }
  });
}

/**
 * Migration tự động từ Schema v1 (VibeViLocalFirstDB) sang v2 (vibevidb_prod)
 * Giữ trọn vẹn toàn bộ giao dịch thật nếu người dùng đã nhập từ bản v1!
 */
export async function migrateLegacyV1ToProdV2(): Promise<boolean> {
  await ensureTenantInitialized('prod');
  const existingEntries = await prodDb.entries.count();
  if (existingEntries > 0) return false;

  const exists = await Dexie.exists('VibeViLocalFirstDB');
  if (!exists) return false;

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

  try {
    await legacy.open();
    const legacySettings = await legacy.table('settings').get('default');
    // Bỏ qua nếu bản v1 chỉ đang chứa dữ liệu mẫu demo
    if (legacySettings?.isDemoDataLoaded) {
      legacy.close();
      return false;
    }

    const [legacyWallets, legacyTxs, legacyDebts, legacyGoals, legacyBills] =
      await Promise.all([
        legacy.table('wallets').toArray(),
        legacy.table('transactions').toArray(),
        legacy.table('debts').toArray(),
        legacy.table('savingsGoals').toArray(),
        legacy.table('recurringBills').toArray(),
      ]);

    if (legacyTxs.length === 0 && legacyDebts.length === 0) {
      legacy.close();
      return false;
    }

    const accountsToPut: LedgerAccount[] = [];
    const entriesToPut: LedgerEntry[] = [];
    const now = Date.now();

    for (const w of legacyWallets) {
      accountsToPut.push({
        id: w.id,
        name: w.name,
        type: 'asset_wallet',
        walletSubType: w.type,
        bankCode: w.bankCode,
        creditLimit: w.creditLimit,
        statementDay: w.statementDay,
        color: w.color,
        icon: w.icon,
        isExcludedFromTotal: w.isExcludedFromTotal,
        sortOrder: w.sortOrder,
        createdAt: w.createdAt ?? now,
        archivedAt: null,
      });

      if (w.initialBalance && Math.round(w.initialBalance) !== 0) {
        entriesToPut.push(
          buildAdjustmentEntry({
            walletAccountId: w.id,
            deltaAmount: Math.round(w.initialBalance),
            isOpening: true,
            occurredAt: w.createdAt ?? now,
            budgetCycle: format(w.createdAt ?? now, 'yyyy-MM'),
            note: `Số dư đầu kỳ ví ${w.name}`,
          })
        );
      }
    }

    for (const tx of legacyTxs) {
      const cycle = format(tx.date, 'yyyy-MM');
      const amt = Math.round(Math.abs(tx.amount));
      if (amt <= 0) continue;

      if (tx.isBalanceAdjustment) {
        entriesToPut.push(
          buildAdjustmentEntry({
            id: uuidv7(tx.date),
            walletAccountId: tx.walletId,
            deltaAmount: tx.type === 'income' ? amt : -amt,
            occurredAt: tx.date,
            budgetCycle: cycle,
            note: tx.note || 'Chênh lệch kiểm kê',
          })
        );
      } else if (tx.type === 'transfer' && tx.toWalletId) {
        entriesToPut.push(
          buildTransferEntry({
            id: uuidv7(tx.date),
            amount: amt,
            fromAccountId: tx.walletId,
            toAccountId: tx.toWalletId,
            occurredAt: tx.date,
            budgetCycle: cycle,
            note: tx.note || 'Chuyển tiền nội bộ',
            tags: tx.tags,
          })
        );
      } else if (tx.type === 'income') {
        entriesToPut.push(
          buildIncomeEntry({
            id: uuidv7(tx.date),
            amount: amt,
            walletAccountId: tx.walletId,
            categoryAccountId: tx.categoryId ?? 'cat_other_inc',
            behavior: CATEGORY_DEFAULT_BEHAVIOR[tx.categoryId ?? ''] ?? 'fixed',
            occurredAt: tx.date,
            budgetCycle: cycle,
            note: tx.note || 'Thu nhập',
            tags: tx.tags,
          })
        );
      } else if (tx.type === 'expense') {
        entriesToPut.push(
          buildExpenseEntry({
            id: uuidv7(tx.date),
            amount: amt,
            walletAccountId: tx.walletId,
            categoryAccountId: tx.categoryId ?? 'cat_other_exp',
            behavior: tx.isFixedExpense
              ? 'fixed'
              : CATEGORY_DEFAULT_BEHAVIOR[tx.categoryId ?? ''] ?? 'discretionary',
            occurredAt: tx.date,
            budgetCycle: cycle,
            note: tx.note || 'Chi tiêu',
            tags: tx.tags,
          })
        );
      }
    }

    for (const g of legacyGoals) {
      accountsToPut.push({
        id: `env_${g.id}`,
        name: g.name,
        type: 'asset_envelope',
        parentWalletId: legacyWallets[0]?.id ?? 'wallet_vcb',
        targetAmount: g.targetAmount,
        deadline: g.deadline,
        color: g.color,
        icon: g.icon,
        createdAt: g.createdAt ?? now,
        archivedAt: null,
      });
    }

    for (const d of legacyDebts) {
      if (d.status === 'paid') continue;
      const remain = Math.max(0, Math.round(d.amount - d.paidAmount));
      if (remain <= 0) continue;
      const accId = `${d.type === 'lent' ? 'recv' : 'pay'}_${d.id}`;
      accountsToPut.push({
        id: accId,
        name: d.personName,
        type: d.type === 'lent' ? 'receivable' : 'payable',
        color: d.type === 'lent' ? '#10B981' : '#F43F5E',
        icon: d.type === 'lent' ? '🤝' : '🧾',
        createdAt: d.createdAt ?? now,
        archivedAt: null,
      });
      entriesToPut.push(
        buildDebtIssueEntry({
          direction: d.type,
          amount: remain,
          walletAccountId: d.walletId ?? legacyWallets[0]?.id ?? 'wallet_mb',
          counterpartyAccountId: accId,
          counterpartyName: d.personName,
          occurredAt: d.createdAt ?? now,
          budgetCycle: format(d.createdAt ?? now, 'yyyy-MM'),
          note: d.note || 'Chuyển từ sổ nợ v1',
        })
      );
    }

    const billsToPut: RecurringBill[] = legacyBills.map((b) => ({
      id: b.id,
      name: b.name,
      amount: Math.round(b.amount),
      categoryAccountId: b.categoryId,
      walletAccountId: b.walletId,
      behavior: 'fixed',
      dayOfMonth: b.dayOfMonth,
      lastPaidCycle: b.lastPaidMonth,
      isActive: Boolean(b.isActive),
      archivedAt: null,
    }));

    await prodDb.transaction(
      'rw',
      [prodDb.accounts, prodDb.entries, prodDb.recurringBills, prodDb.settings],
      async () => {
        await prodDb.accounts.bulkPut(accountsToPut);
        await prodDb.entries.bulkPut(entriesToPut);
        if (billsToPut.length > 0) {
          await prodDb.recurringBills.bulkPut(billsToPut);
        }
        if (legacySettings) {
          await prodDb.settings.put({
            ...DEFAULT_USER_SETTINGS,
            userName: legacySettings.userName ?? DEFAULT_USER_SETTINGS.userName,
            monthlyBudget:
              legacySettings.monthlyBudget ?? DEFAULT_USER_SETTINGS.monthlyBudget,
            privacyMode: Boolean(legacySettings.privacyMode),
            theme: legacySettings.theme ?? 'dark',
            pinHash: legacySettings.pinHash,
            biometricEnabled: legacySettings.biometricEnabled,
            geminiApiKey: legacySettings.geminiApiKey,
            vietQrConfig: null,
          });
        }
      }
    );

    legacy.close();
    return true;
  } catch {
    try {
      legacy.close();
    } catch {
      // Ignore
    }
    return false;
  }
}

/**
 * Dump nguyên bản toàn bộ IndexedDB bằng raw API (KHÔNG dùng Dexie/Zustand)
 * Dùng riêng cho nút "Xuất JSON khẩn cấp" bên trong RootErrorBoundary (P0-7).
 */
export async function rawEmergencyIndexedDbDump(
  dbName = 'vibevidb_prod'
): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName);
    req.onerror = () => reject(req.error ?? new Error('Không mở được IndexedDB'));
    req.onsuccess = () => {
      const idb = req.result;
      const storeNames = Array.from(idb.objectStoreNames);
      if (storeNames.length === 0) {
        idb.close();
        resolve(JSON.stringify({ dbName, exportedAt: Date.now(), stores: {} }));
        return;
      }

      const tx = idb.transaction(storeNames, 'readonly');
      const dump: Record<string, unknown[]> = {};
      let remaining = storeNames.length;

      for (const name of storeNames) {
        const getAllReq = tx.objectStore(name).getAll();
        getAllReq.onsuccess = () => {
          dump[name] = getAllReq.result;
          remaining -= 1;
          if (remaining === 0) {
            idb.close();
            resolve(
              JSON.stringify(
                { dbName, exportedAt: Date.now(), emergencyDump: true, stores: dump },
                null,
                2
              )
            );
          }
        };
        getAllReq.onerror = () => {
          idb.close();
          reject(getAllReq.error ?? new Error(`Lỗi đọc bảng ${name}`));
        };
      }
    };
  });
}
