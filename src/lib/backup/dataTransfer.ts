import { format } from 'date-fns';
import { z } from 'zod';
import { db, syncAllWalletBalances } from '@/db';
import { DEFAULT_CATEGORIES, DEFAULT_USER_SETTINGS } from '@/db/defaults';
import type {
  Category,
  DebtRecord,
  RecurringBill,
  SavingsGoal,
  Transaction,
  UserSettings,
  Wallet,
} from '@/db/schema';

const BackupPayloadSchema = z.object({
  app: z.literal('vibevi-local-first'),
  version: z.number(),
  exportedAt: z.number(),
  data: z.object({
    wallets: z.array(z.record(z.unknown())),
    categories: z.array(z.record(z.unknown())),
    transactions: z.array(z.record(z.unknown())),
    debts: z.array(z.record(z.unknown())).optional().default([]),
    savingsGoals: z.array(z.record(z.unknown())).optional().default([]),
    recurringBills: z.array(z.record(z.unknown())).optional().default([]),
    settings: z.record(z.unknown()).optional(),
  }),
});

function downloadBlobFallback(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Sao lưu toàn bộ Database ra file .json (Hỗ trợ lưu thẳng vào iCloud Drive / Tệp trên iPhone 13)
 */
export async function exportDatabaseBackupJson(): Promise<void> {
  const [
    wallets,
    categories,
    transactions,
    debts,
    savingsGoals,
    recurringBills,
    settings,
  ] = await Promise.all([
    db.wallets.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.debts.toArray(),
    db.savingsGoals.toArray(),
    db.recurringBills.toArray(),
    db.settings.get('default'),
  ]);

  const now = Date.now();
  await db.settings.update('default', { lastBackupAt: now });

  const payload = {
    app: 'vibevi-local-first' as const,
    version: 1,
    exportedAt: now,
    data: {
      wallets,
      categories,
      transactions,
      debts,
      savingsGoals,
      recurringBills,
      settings: settings
        ? { ...settings, geminiApiKey: undefined } // Không xuất lộ API key ra file chia sẻ
        : undefined,
    },
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const filename = `VibeVi-Backup-${format(now, 'yyyy-MM-dd-HHmm')}.json`;
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });

  // Ưu tiên mở Share Sheet gốc của iOS để lưu vào iCloud Drive chỉ 1 chạm
  const fileObj = new File([blob], filename, { type: 'application/json' });
  if (
    typeof navigator !== 'undefined' &&
    navigator.canShare &&
    navigator.canShare({ files: [fileObj] })
  ) {
    try {
      await navigator.share({
        title: 'Sao lưu dữ liệu VibeVí',
        files: [fileObj],
      });
      return;
    } catch {
      // Nếu người dùng đóng hộp thoại Share thì tải trực tiếp
    }
  }

  downloadBlobFallback(blob, filename);
}

/**
 * Khôi phục toàn bộ Database từ file .json đã sao lưu
 */
export async function importDatabaseBackupJson(
  file: File
): Promise<{ txCount: number; walletCount: number }> {
  const rawText = await file.text();
  const parsedJson: unknown = JSON.parse(rawText);
  const validated = BackupPayloadSchema.parse(parsedJson);

  const wallets = validated.data.wallets as unknown as Wallet[];
  const categories =
    validated.data.categories.length > 0
      ? (validated.data.categories as unknown as Category[])
      : DEFAULT_CATEGORIES;
  const transactions = validated.data.transactions as unknown as Transaction[];
  const debts = validated.data.debts as unknown as DebtRecord[];
  const savingsGoals = validated.data.savingsGoals as unknown as SavingsGoal[];
  const recurringBills =
    validated.data.recurringBills as unknown as RecurringBill[];

  await db.transaction(
    'rw',
    [
      db.wallets,
      db.categories,
      db.transactions,
      db.debts,
      db.savingsGoals,
      db.recurringBills,
      db.settings,
    ],
    async () => {
      const currentSettings =
        (await db.settings.get('default')) ?? DEFAULT_USER_SETTINGS;

      await Promise.all([
        db.wallets.clear(),
        db.categories.clear(),
        db.transactions.clear(),
        db.debts.clear(),
        db.savingsGoals.clear(),
        db.recurringBills.clear(),
      ]);

      await db.wallets.bulkPut(wallets);
      await db.categories.bulkPut(categories);
      await db.transactions.bulkPut(transactions);
      await db.debts.bulkPut(debts);
      await db.savingsGoals.bulkPut(savingsGoals);
      await db.recurringBills.bulkPut(recurringBills);

      if (validated.data.settings) {
        const incoming = validated.data.settings as Partial<UserSettings>;
        await db.settings.put({
          ...currentSettings,
          ...incoming,
          id: 'default',
          geminiApiKey: currentSettings.geminiApiKey,
        });
      }

      await syncAllWalletBalances();
    }
  );

  return {
    txCount: transactions.length,
    walletCount: wallets.length,
  };
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Xuất báo cáo Excel (.csv) kèm ký tự UTF-8 BOM (\uFEFF) đầu file
 * Đảm bảo mở trên Microsoft Excel & Google Sheets hiển thị chuẩn 100% dấu tiếng Việt!
 */
export async function exportTransactionsCsvUtf8Bom(): Promise<number> {
  const [transactions, wallets, categories] = await Promise.all([
    db.transactions.orderBy('date').reverse().toArray(),
    db.wallets.toArray(),
    db.categories.toArray(),
  ]);

  const walletMap = new Map(wallets.map((w) => [w.id, w.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const headers = [
    'Ngày',
    'Giờ',
    'Loại giao dịch',
    'Số tiền (VND)',
    'Danh mục',
    'Ví nguồn',
    'Ví đích',
    'Ghi chú',
    'Tags',
  ];

  const rows = transactions.map((tx) => {
    const d = new Date(tx.date);
    const typeVi =
      tx.type === 'expense'
        ? 'Chi tiêu'
        : tx.type === 'income'
          ? 'Thu nhập'
          : 'Chuyển ví';

    return [
      format(d, 'dd/MM/yyyy'),
      format(d, 'HH:mm'),
      typeVi,
      tx.type === 'expense' ? -tx.amount : tx.amount,
      tx.categoryId ? catMap.get(tx.categoryId) ?? '' : 'Chuyển nội bộ',
      walletMap.get(tx.walletId) ?? tx.walletId,
      tx.toWalletId ? walletMap.get(tx.toWalletId) ?? '' : '',
      tx.note,
      (tx.tags ?? []).join(' '),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // \uFEFF = UTF-8 Byte Order Mark chống lỗi font tiếng Việt trên Excel Windows/Mac
  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const filename = `VibeVi-SoGiaoDich-${format(new Date(), 'yyyy-MM-dd')}.csv`;

  downloadBlobFallback(blob, filename);
  return transactions.length;
}
