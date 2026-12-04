import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_USER_SETTINGS,
  createDefaultWallets,
} from './defaults';
import type {
  Category,
  DebtRecord,
  RecurringBill,
  SavingsGoal,
  Transaction,
  UserSettings,
  Wallet,
} from './schema';

export class FinFlowDatabase extends Dexie {
  wallets!: Table<Wallet, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  debts!: Table<DebtRecord, string>;
  savingsGoals!: Table<SavingsGoal, string>;
  recurringBills!: Table<RecurringBill, string>;
  settings!: Table<UserSettings, string>;

  constructor() {
    super('VibeViLocalFirstDB');

    this.version(1).stores({
      wallets: 'id, type, bankCode, sortOrder, createdAt',
      categories: 'id, type, isSystem',
      transactions:
        'id, type, walletId, toWalletId, categoryId, date, [type+date], createdAt',
      debts: 'id, type, status, dueDate, createdAt',
      savingsGoals: 'id, createdAt',
      recurringBills: 'id, dayOfMonth, isActive',
      settings: 'id',
    });
  }
}

export const db = new FinFlowDatabase();

/**
 * ACID Balance Sync Engine:
 * Tính toán lại số dư chuẩn xác đến từng đồng từ initialBalance + toàn bộ sổ giao dịch.
 * Loại bỏ 100% rủi ro lệch số dư khi sửa/xóa/undo/chuyển tiền nội bộ.
 */
export async function syncAllWalletBalances(): Promise<void> {
  await db.transaction('rw', db.wallets, db.transactions, async () => {
    const [wallets, transactions] = await Promise.all([
      db.wallets.toArray(),
      db.transactions.toArray(),
    ]);

    const deltaMap = new Map<string, number>();
    for (const w of wallets) {
      deltaMap.set(w.id, Math.round(w.initialBalance));
    }

    for (const tx of transactions) {
      const amount = Math.round(Math.abs(tx.amount));
      if (tx.type === 'income') {
        deltaMap.set(tx.walletId, (deltaMap.get(tx.walletId) ?? 0) + amount);
      } else if (tx.type === 'expense') {
        deltaMap.set(tx.walletId, (deltaMap.get(tx.walletId) ?? 0) - amount);
      } else if (tx.type === 'transfer') {
        deltaMap.set(tx.walletId, (deltaMap.get(tx.walletId) ?? 0) - amount);
        if (tx.toWalletId) {
          deltaMap.set(
            tx.toWalletId,
            (deltaMap.get(tx.toWalletId) ?? 0) + amount
          );
        }
      }
    }

    await Promise.all(
      wallets.map((w) => {
        const computed = deltaMap.get(w.id) ?? w.initialBalance;
        if (w.balance !== computed) {
          return db.wallets.update(w.id, { balance: computed });
        }
        return Promise.resolve(0);
      })
    );
  });
}

/**
 * Khởi tạo dữ liệu hệ thống lần đầu mở ứng dụng (Idempotent)
 */
export async function ensureDatabaseInitialized(): Promise<void> {
  await db.transaction(
    'rw',
    db.settings,
    db.categories,
    db.wallets,
    async () => {
      const existingSettings = await db.settings.get('default');
      if (!existingSettings) {
        await db.settings.put(DEFAULT_USER_SETTINGS);
      }

      const categoryCount = await db.categories.count();
      if (categoryCount === 0) {
        await db.categories.bulkPut(DEFAULT_CATEGORIES);
      }

      const walletCount = await db.wallets.count();
      if (walletCount === 0) {
        await db.wallets.bulkPut(createDefaultWallets());
      }
    }
  );
}

/**
 * Ghi giao dịch mới & đồng bộ số dư ví nguyên tử (ACID)
 */
export async function addTransactionAtomic(
  input: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<Transaction> {
  const now = Date.now();
  const tx: Transaction = {
    ...input,
    id: input.id ?? `tx_${now}_${Math.random().toString(36).slice(2, 8)}`,
    amount: Math.round(Math.abs(input.amount)),
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction('rw', db.transactions, db.wallets, async () => {
    await db.transactions.put(tx);
    await syncAllWalletBalances();
  });

  return tx;
}

/**
 * Cập nhật giao dịch hiện có & đồng bộ lại toàn bộ ví
 */
export async function updateTransactionAtomic(
  txId: string,
  updates: Partial<Omit<Transaction, 'id' | 'createdAt'>>
): Promise<void> {
  await db.transaction('rw', db.transactions, db.wallets, async () => {
    const existing = await db.transactions.get(txId);
    if (!existing) return;

    await db.transactions.put({
      ...existing,
      ...updates,
      amount:
        updates.amount !== undefined
          ? Math.round(Math.abs(updates.amount))
          : existing.amount,
      updatedAt: Date.now(),
    });
    await syncAllWalletBalances();
  });
}

/**
 * Nhân bản nhanh giao dịch vào thời điểm hiện tại (Phục vụ Vuốt phải trên danh sách)
 */
export async function duplicateTransactionAtomic(
  txId: string
): Promise<Transaction | undefined> {
  const source = await db.transactions.get(txId);
  if (!source) return undefined;

  const now = Date.now();
  return addTransactionAtomic({
    type: source.type,
    amount: source.amount,
    walletId: source.walletId,
    toWalletId: source.toWalletId,
    categoryId: source.categoryId,
    note: source.note,
    tags: source.tags,
    isFixedExpense: source.isFixedExpense,
    date: now,
  });
}

/**
 * Xóa giao dịch kèm trả về bản ghi cũ để hỗ trợ nút "Hoàn tác" (Sonner Undo)
 */
export async function deleteTransactionAtomic(
  txId: string
): Promise<Transaction | undefined> {
  let snapshot: Transaction | undefined;
  await db.transaction('rw', db.transactions, db.wallets, async () => {
    snapshot = await db.transactions.get(txId);
    if (snapshot) {
      await db.transactions.delete(txId);
      await syncAllWalletBalances();
    }
  });
  return snapshot;
}

/**
 * Khôi phục giao dịch vừa xóa khi bấm "Hoàn tác"
 */
export async function restoreTransactionAtomic(tx: Transaction): Promise<void> {
  await db.transaction('rw', db.transactions, db.wallets, async () => {
    await db.transactions.put(tx);
    await syncAllWalletBalances();
  });
}

/**
 * Khớp số dư thực tế (Balance Reconciliation):
 * So sánh số tiền thực tế trong túi/app ngân hàng với số dư trên sổ,
 * tự sinh 1 giao dịch điều chỉnh "Chênh lệch kiểm kê" không làm lệch báo cáo ăn tiêu.
 */
export async function reconcileWalletBalanceAtomic(
  walletId: string,
  actualBalance: number
): Promise<{ diff: number; tx?: Transaction }> {
  const target = Math.round(actualBalance);
  let diff = 0;
  let createdTx: Transaction | undefined;

  await db.transaction('rw', db.wallets, db.transactions, async () => {
    await syncAllWalletBalances();
    const wallet = await db.wallets.get(walletId);
    if (!wallet) return;

    diff = target - wallet.balance;
    if (diff === 0) return;

    const now = Date.now();
    createdTx = {
      id: `tx_reconcile_${now}`,
      type: diff > 0 ? 'income' : 'expense',
      amount: Math.abs(diff),
      walletId: wallet.id,
      categoryId: diff > 0 ? 'cat_other_inc' : 'cat_other_exp',
      note: `Chênh lệch kiểm kê ví ${wallet.name}`,
      tags: ['#kiemke'],
      date: now,
      isBalanceAdjustment: true,
      createdAt: now,
      updatedAt: now,
    };

    await db.transactions.put(createdTx);
    await syncAllWalletBalances();
  });

  return { diff, tx: createdTx };
}

/**
 * Thêm hoặc cập nhật thông tin Ví ngân hàng / Tiền mặt
 */
export async function saveWalletAtomic(
  walletInput: Omit<Wallet, 'id' | 'balance' | 'createdAt'> & { id?: string }
): Promise<Wallet> {
  const now = Date.now();
  const id =
    walletInput.id ?? `wallet_${now}_${Math.random().toString(36).slice(2, 6)}`;

  let saved!: Wallet;
  await db.transaction('rw', db.wallets, db.transactions, async () => {
    const existing = walletInput.id
      ? await db.wallets.get(walletInput.id)
      : undefined;
    const count = await db.wallets.count();

    saved = {
      ...walletInput,
      id,
      initialBalance: Math.round(walletInput.initialBalance),
      balance: existing ? existing.balance : Math.round(walletInput.initialBalance),
      sortOrder: existing?.sortOrder ?? count + 1,
      createdAt: existing?.createdAt ?? now,
    };

    await db.wallets.put(saved);
    await syncAllWalletBalances();
  });

  return saved;
}
