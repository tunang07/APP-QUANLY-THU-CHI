import { format } from 'date-fns';
import { z } from 'zod';
import { getTenantDb } from '@/db/v2/database';
import { assertLedgerEntryInvariant } from '@/domain/ledger/invariants';
import type {
  DbTenant,
  LedgerAccount,
  LedgerEntry,
  NlpMemoryRecord,
  QuickTemplate,
  RecurringBill,
  UserSettings,
} from '@/domain/ledger/types';
import {
  computeSha256Hex,
  decryptWithPassphrase,
  encryptWithPassphrase,
  type EncryptedEnvelope,
} from '@/lib/security/cryptoVault';

// === STRICT ZOD SCHEMAS CHO ATOMIC STAGING IMPORT (TƯƠNG THÍCH TIẾN HÓA SCHEMA) ===
const PostingSchema = z
  .object({
    id: z.string().min(1),
    accountId: z.string().min(1),
    amount: z.number().int(),
  })
  .passthrough();

const LedgerAccountSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: z.enum([
      'asset_wallet',
      'asset_envelope',
      'receivable',
      'payable',
      'income',
      'expense',
      'equity',
    ]),
    walletSubType: z.enum(['cash', 'bank', 'ewallet', 'credit']).optional(),
    parentWalletId: z.string().optional(),
    bankCode: z.string().optional(),
    creditLimit: z.number().optional(),
    statementDay: z.number().int().min(1).max(31).optional(),
    statementBalance: z.number().optional(),
    targetAmount: z.number().optional(),
    deadline: z.number().optional(),
    monthlyBudget: z.number().optional(),
    color: z.string(),
    icon: z.string(),
    keywords: z.array(z.string()).optional(),
    isSystem: z.boolean().optional(),
    isExcludedFromTotal: z.boolean().optional(),
    sortOrder: z.number().optional(),
    createdAt: z.number(),
    archivedAt: z.number().nullable(),
  })
  .passthrough();

const LedgerEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum([
      'income',
      'expense',
      'refund',
      'transfer',
      'debt_issue',
      'debt_settle',
      'adjustment',
    ]),
    behavior: z.enum(['fixed', 'discretionary', 'irregular']).optional(),
    occurredAt: z.number(),
    budgetCycle: z.string().regex(/^\d{4}-\d{2}$/),
    note: z.string(),
    tags: z.array(z.string()).optional(),
    postings: z.array(PostingSchema).min(2),
    metadata: z
      .object({
        counterpartyName: z.string().optional(),
        debtGroupId: z.string().optional(),
        recurringBillId: z.string().optional(),
        primaryWalletId: z.string().optional(),
        primaryCategoryId: z.string().optional(),
        isPaydayAllocation: z.boolean().optional(),
        isSplitExpense: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
    createdAt: z.number(),
    updatedAt: z.number(),
    deletedAt: z.number().nullable(),
  })
  .passthrough();

const RecurringBillSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    amount: z.number().int().positive(),
    categoryAccountId: z.string().min(1),
    walletAccountId: z.string().min(1),
    behavior: z.enum(['fixed', 'discretionary', 'irregular']),
    dayOfMonth: z.number().int().min(1).max(31),
    lastPaidCycle: z.string().optional(),
    isActive: z.boolean(),
    archivedAt: z.number().nullable(),
  })
  .passthrough();

const QuickTemplateSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    kind: z.enum(['expense', 'income']),
    behavior: z.enum(['fixed', 'discretionary', 'irregular']),
    amount: z.number().int().positive(),
    walletAccountId: z.string().min(1),
    categoryAccountId: z.string().min(1),
    note: z.string(),
    usageCount: z.number().int().nonnegative(),
    pinned: z.boolean().optional(),
    lastUsedAt: z.number(),
  })
  .passthrough();

const NlpMemorySchema = z
  .object({
    id: z.string().min(1),
    token: z.string().min(1),
    categoryAccountId: z.string().min(1),
    walletAccountId: z.string().optional(),
    lastAmount: z.number().optional(),
    occurrences: z.array(z.number()),
  })
  .passthrough();

const BackupDataSchema = z
  .object({
    accounts: z.array(LedgerAccountSchema),
    entries: z.array(LedgerEntrySchema),
    recurringBills: z.array(RecurringBillSchema).default([]),
    quickTemplates: z.array(QuickTemplateSchema).default([]),
    nlpMemory: z.array(NlpMemorySchema).default([]),
    settings: z.record(z.unknown()).optional(),
  })
  .passthrough();

const EncryptedEnvelopeHeaderSchema = z.object({
  encrypted: z.literal(true),
  formatVersion: z.number().int().min(1).optional(),
  alg: z.literal('AES-GCM-256'),
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.number().int().min(100_000),
  salt: z.string().min(8),
  iv: z.string().min(8),
  ciphertext: z.string().min(8),
});

/**
 * Vỏ bọc Verify-Then-Parse v2.1:
 * `payloadRaw` lưu chuỗi JSON gốc để kiểm chứng SHA-256 TRƯỚC KHI chạm vào JSON.parse/Zod.parse!
 * Nhờ đó hoàn toàn miễn nhiễm với việc đảo thứ tự key JSON hay thêm trường optional ở các bản v2.2+.
 */
const RawPayloadEnvelopeSchema = z.object({
  app: z.literal('vibevi-shadow-ledger'),
  schemaVersion: z.literal(2),
  formatVersion: z.number().int().min(2).optional(),
  exportedAt: z.number(),
  payloadRaw: z.string().min(2),
  checksumSha256: z.string().optional(),
});

const LegacyDataEnvelopeSchema = z.object({
  app: z.literal('vibevi-shadow-ledger'),
  schemaVersion: z.literal(2),
  exportedAt: z.number(),
  checksumSha256: z.string().optional(),
  data: z.unknown(),
});

export interface LedgerSnapshotData {
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  recurringBills: RecurringBill[];
  quickTemplates: QuickTemplate[];
  nlpMemory: NlpMemoryRecord[];
  settings?: Partial<UserSettings>;
}

export interface StagedImportPreview {
  exportedAt: number;
  checksumVerified: boolean;
  wasEncrypted: boolean;
  incomingAccounts: number;
  incomingEntries: number;
  existingEntries: number;
  newEntriesOnMerge: number;
  updatedEntriesOnMerge: number;
  data: LedgerSnapshotData;
}

function buildSanitizedDataPayload(snapshot: LedgerSnapshotData): LedgerSnapshotData {
  const safeSettings = snapshot.settings
    ? { ...snapshot.settings, geminiApiKey: undefined }
    : undefined;
  return {
    accounts: snapshot.accounts,
    entries: snapshot.entries,
    recurringBills: snapshot.recurringBills,
    quickTemplates: snapshot.quickTemplates,
    nlpMemory: snapshot.nlpMemory,
    settings: safeSettings,
  };
}

/**
 * Tạo chuỗi JSON sao lưu ĐỒNG BỘ (format Verify-Then-Parse) ngay trong tick đầu tiên từ In-Memory Read Model
 * (không await Dexie — giữ nguyên Transient User Activation trên Safari iOS!)
 */
export function serializeLedgerBackupSync(
  snapshot: LedgerSnapshotData,
  checksumSha256?: string
): { filename: string; json: string; payloadRaw: string; file: File } {
  const now = Date.now();
  const payloadRaw = JSON.stringify(buildSanitizedDataPayload(snapshot));

  const doc = {
    app: 'vibevi-shadow-ledger' as const,
    schemaVersion: 2 as const,
    formatVersion: 2 as const,
    exportedAt: now,
    payloadRaw,
    checksumSha256,
  };

  const json = JSON.stringify(doc, null, 2);
  const filename = `VibeVi-Ledger-v2-${format(now, 'yyyy-MM-dd-HHmm')}.json`;
  const file = new File([json], filename, { type: 'application/json' });
  return { filename, json, payloadRaw, file };
}

/**
 * Tạo File JSON đã ký SHA-256 trên raw UTF-8 payloadRaw (và tùy chọn mã hóa AES-GCM 256-bit + AAD)
 * để người dùng chia sẻ 1 chạm.
 */
export async function prepareVerifiedBackupFile(
  snapshot: LedgerSnapshotData,
  passphrase?: string
): Promise<File> {
  const now = Date.now();
  const payloadRaw = JSON.stringify(buildSanitizedDataPayload(snapshot));
  const checksumSha256 = await computeSha256Hex(payloadRaw);

  const doc = {
    app: 'vibevi-shadow-ledger' as const,
    schemaVersion: 2 as const,
    formatVersion: 2 as const,
    exportedAt: now,
    payloadRaw,
    checksumSha256,
  };

  const json = JSON.stringify(doc, null, 2);
  const filename = `VibeVi-Ledger-v2-${format(now, 'yyyy-MM-dd-HHmm')}.json`;

  if (passphrase && passphrase.trim().length >= 4) {
    const encrypted = await encryptWithPassphrase(json, passphrase.trim());
    const encName = filename.replace(/\.json$/, '.enc.json');
    return new File([JSON.stringify(encrypted, null, 2)], encName, {
      type: 'application/json',
    });
  }

  return new File([json], filename, { type: 'application/json' });
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Tạo File CSV chuẩn UTF-8 BOM (\uFEFF) ĐỒNG BỘ từ In-Memory Read Model (0 await -> share mượt trên Safari!)
 */
export function buildCsvFileSync(
  accounts: LedgerAccount[],
  entries: LedgerEntry[]
): File {
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const headers = [
    'Ngày',
    'Giờ',
    'Kỳ ngân sách',
    'Loại (Kind)',
    'Hành vi (Behavior)',
    'Số tiền ròng (VND)',
    'Tài khoản / Bút toán',
    'Ghi chú',
    'Tags',
  ];

  const activeEntries = entries
    .filter((e) => e.deletedAt === null)
    .sort((a, b) => b.occurredAt - a.occurredAt);

  const rows = activeEntries.map((entry) => {
    const d = new Date(entry.occurredAt);
    const postingsDesc = entry.postings
      .map((p) => {
        const name = accMap.get(p.accountId)?.name ?? p.accountId;
        const sign = p.amount >= 0 ? '+' : '';
        return `${name}: ${sign}${p.amount}`;
      })
      .join(' | ');

    const primaryAmount = Math.max(
      ...entry.postings.map((p) => Math.abs(p.amount))
    );

    return [
      format(d, 'dd/MM/yyyy'),
      format(d, 'HH:mm'),
      entry.budgetCycle,
      entry.kind,
      entry.behavior ?? '',
      entry.kind === 'expense' ? -primaryAmount : primaryAmount,
      postingsDesc,
      entry.note,
      (entry.tags ?? []).join(' '),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  const filename = `VibeVi-SoCai-${format(new Date(), 'yyyy-MM-dd')}.csv`;
  return new File([csvContent], filename, { type: 'text/csv;charset=utf-8' });
}

/**
 * Xuất File an toàn trên cả iPhone 13 PWA Standalone lẫn Laptop:
 * - Gọi ĐỒNG BỘ trong tick đầu tiên của onClick để giữ nguyên Transient User Activation trên Safari!
 */
export async function shareOrDownloadFileSafe(
  file: File,
  title: string
): Promise<'shared' | 'downloaded'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({ title, files: [file] });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export function isEncryptedBackupText(rawText: string): boolean {
  try {
    const obj = JSON.parse(rawText) as Partial<EncryptedEnvelope>;
    return obj?.encrypted === true && obj?.alg === 'AES-GCM-256';
  } catch {
    return false;
  }
}

/**
 * Giai đoạn 1 của Atomic Staging Import — Chuẩn Verify-Then-Parse:
 * Trình tự bất biến: Verify/Decrypt (AEAD + AAD / Raw SHA-256) -> JSON.parse -> Zod.parse -> Invariant Check!
 */
export async function stageBackupImport(params: {
  rawText: string;
  passphrase?: string;
  existingEntries: LedgerEntry[];
}): Promise<StagedImportPreview> {
  let plainText = params.rawText;
  let wasEncrypted = false;
  let checksumVerified = false;

  if (isEncryptedBackupText(plainText)) {
    wasEncrypted = true;
    if (!params.passphrase) {
      throw new Error('ENCRYPTED_NEEDS_PASSPHRASE');
    }
    const header = EncryptedEnvelopeHeaderSchema.parse(JSON.parse(plainText));
    // Giải mã AEAD + AAD xác thực toàn vẹn cả tiêu đề lẫn ciphertext TRƯỚC KHI parse dữ liệu!
    plainText = await decryptWithPassphrase(header, params.passphrase);
    checksumVerified = true;
  }

  let parsedOuter: unknown;
  try {
    parsedOuter = JSON.parse(plainText);
  } catch {
    throw new Error('File không phải định dạng JSON hợp lệ');
  }

  let exportedAt = Date.now();
  let rawDataObj: unknown;

  // Nhánh chuẩn v2.1+: Verify SHA-256 trên đúng chuỗi UTF-8 `payloadRaw` TRƯỚC khi parse JSON & Zod!
  const rawEnvelopeResult = RawPayloadEnvelopeSchema.safeParse(parsedOuter);
  if (rawEnvelopeResult.success) {
    const env = rawEnvelopeResult.data;
    exportedAt = env.exportedAt;

    if (env.checksumSha256) {
      const recomputed = await computeSha256Hex(env.payloadRaw);
      if (recomputed !== env.checksumSha256) {
        throw new Error(
          'Mã băm SHA-256 không khớp — File sao lưu đã bị hỏng hoặc chỉnh sửa ngoài!'
        );
      }
      checksumVerified = true;
    }

    try {
      rawDataObj = JSON.parse(env.payloadRaw);
    } catch {
      throw new Error('Nội dung payloadRaw không phải JSON hợp lệ');
    }
  } else {
    // Nhánh tương thích ngược cho file v2.0 cũ dạng `{ app, schemaVersion: 2, data }`
    const legacyEnv = LegacyDataEnvelopeSchema.parse(parsedOuter);
    exportedAt = legacyEnv.exportedAt;

    if (legacyEnv.checksumSha256 && !wasEncrypted) {
      const recomputed = await computeSha256Hex(JSON.stringify(legacyEnv.data));
      if (recomputed !== legacyEnv.checksumSha256) {
        throw new Error(
          'Mã băm SHA-256 không khớp — File sao lưu đã bị hỏng hoặc chỉnh sửa ngoài!'
        );
      }
      checksumVerified = true;
    }
    rawDataObj = legacyEnv.data;
  }

  // Chỉ sau khi xác thực mật mã/SHA-256 thành công 100% mới chạy Zod schema validation!
  const parsedData = BackupDataSchema.parse(rawDataObj);

  // Kiểm tra bất biến kế toán kép (sum postings === 0) cho 100% bản ghi nhập vào
  for (const entry of parsedData.entries) {
    assertLedgerEntryInvariant(entry as LedgerEntry);
  }

  const existingIds = new Set(params.existingEntries.map((e) => e.id));
  let newOnMerge = 0;
  let updatedOnMerge = 0;
  for (const inc of parsedData.entries) {
    if (existingIds.has(inc.id)) updatedOnMerge += 1;
    else newOnMerge += 1;
  }

  return {
    exportedAt,
    checksumVerified,
    wasEncrypted,
    incomingAccounts: parsedData.accounts.length,
    incomingEntries: parsedData.entries.filter((e) => e.deletedAt === null).length,
    existingEntries: params.existingEntries.filter((e) => e.deletedAt === null)
      .length,
    newEntriesOnMerge: newOnMerge,
    updatedEntriesOnMerge: updatedOnMerge,
    data: {
      accounts: parsedData.accounts as LedgerAccount[],
      entries: parsedData.entries as LedgerEntry[],
      recurringBills: parsedData.recurringBills as RecurringBill[],
      quickTemplates: parsedData.quickTemplates as QuickTemplate[],
      nlpMemory: parsedData.nlpMemory as NlpMemoryRecord[],
      settings: parsedData.settings as Partial<UserSettings> | undefined,
    },
  };
}

/**
 * Giai đoạn 2 của Atomic Staging Import:
 * 1. Lưu snapshot dự phòng `pre_import_rollback`
 * 2. Thực thi Merge (gộp theo UUID) hoặc Replace All trong ĐÚNG 1 db.transaction('rw', ...)
 *    (nếu có bất kỳ lỗi nào giữa chừng, IndexedDB tự động rollback 100% ACID!)
 */
export async function commitStagedImport(params: {
  tenant: DbTenant;
  staged: StagedImportPreview;
  mode: 'merge' | 'replace';
  /** Hook kiểm thử tùy chọn để mô phỏng lỗi giữa transaction và xác minh ACID rollback */
  onBeforeCommitHook?: () => void;
}): Promise<void> {
  const { tenant, staged, mode, onBeforeCommitHook } = params;
  const db = getTenantDb(tenant);

  await db.transaction(
    'rw',
    [
      db.accounts,
      db.entries,
      db.recurringBills,
      db.quickTemplates,
      db.nlpMemory,
      db.settings,
      db.snapshots,
    ],
    async () => {
      const [
        prevAccounts,
        prevEntries,
        prevBills,
        prevTemplates,
        prevMemory,
        prevSettings,
      ] = await Promise.all([
        db.accounts.toArray(),
        db.entries.toArray(),
        db.recurringBills.toArray(),
        db.quickTemplates.toArray(),
        db.nlpMemory.toArray(),
        db.settings.get('default'),
      ]);

      await db.snapshots.put({
        id: 'pre_import_rollback',
        createdAt: Date.now(),
        reason: `Before ${mode} import (${staged.incomingEntries} entries)`,
        payloadJson: JSON.stringify({
          accounts: prevAccounts,
          entries: prevEntries,
          recurringBills: prevBills,
          quickTemplates: prevTemplates,
          nlpMemory: prevMemory,
          settings: prevSettings,
        }),
      });

      if (mode === 'replace') {
        await Promise.all([
          db.accounts.clear(),
          db.entries.clear(),
          db.recurringBills.clear(),
          db.quickTemplates.clear(),
          db.nlpMemory.clear(),
        ]);
      }

      await db.accounts.bulkPut(staged.data.accounts);
      await db.entries.bulkPut(staged.data.entries);
      if (staged.data.recurringBills.length > 0) {
        await db.recurringBills.bulkPut(staged.data.recurringBills);
      }
      if (staged.data.quickTemplates.length > 0) {
        await db.quickTemplates.bulkPut(staged.data.quickTemplates);
      }
      if (staged.data.nlpMemory.length > 0) {
        await db.nlpMemory.bulkPut(staged.data.nlpMemory);
      }

      if (mode === 'replace' && staged.data.settings && prevSettings) {
        await db.settings.put({
          ...prevSettings,
          ...staged.data.settings,
          id: 'default',
          geminiApiKey: prevSettings.geminiApiKey,
        });
      }

      onBeforeCommitHook?.();
    }
  );
}
