import { format } from 'date-fns';
import { z } from 'zod';
import { getTenantDb } from '@/db/v2/database';
import { compareHlc, receiveHlc } from '@/domain/ledger/hlc';
import { assertLedgerEntryInvariant } from '@/domain/ledger/invariants';
import type {
  DbTenant,
  EventBudget,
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
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  sha256HexSync,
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
    updatedAt: z.number().optional(),
    archivedAt: z.number().nullable(),
    hlc: z.string().optional(),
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
        isEnvelopeTransfer: z.boolean().optional(),
        isCreditSettlement: z.boolean().optional(),
        clientRequestId: z.string().optional(),
      })
      .passthrough()
      .optional(),
    createdAt: z.number(),
    updatedAt: z.number(),
    deletedAt: z.number().nullable(),
    hlc: z.string().optional(),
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
    createdAt: z.number().optional(),
    updatedAt: z.number().optional(),
    archivedAt: z.number().nullable(),
    deletedAt: z.number().nullable().optional(),
    hlc: z.string().optional(),
  })
  .passthrough();

const EventBudgetSchema = z
  .object({
    id: z.string().min(1),
    tag: z.string().min(1),
    name: z.string().min(1),
    targetBudget: z.number().int().positive(),
    icon: z.string(),
    color: z.string(),
    excludeFromMonthlyAnalytics: z.boolean().optional(),
    createdAt: z.number(),
    updatedAt: z.number().optional(),
    archivedAt: z.number().nullable(),
    deletedAt: z.number().nullable().optional(),
    hlc: z.string().optional(),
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
    eventBudgets: z.array(EventBudgetSchema).default([]),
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
  iterations: z.number().int().min(MIN_PBKDF2_ITERATIONS).max(MAX_PBKDF2_ITERATIONS),
  salt: z.string().min(8),
  iv: z.string().min(8),
  ciphertext: z.string().min(8),
});

const RawPayloadEnvelopeSchema = z.object({
  app: z.literal('vibevi-shadow-ledger'),
  schemaVersion: z.union([z.literal(2), z.literal(3)]),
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
  eventBudgets?: EventBudget[];
  quickTemplates: QuickTemplate[];
  nlpMemory: NlpMemoryRecord[];
  settings?: Partial<UserSettings>;
}

export type ConflictChoice = 'hlc_auto' | 'keep_local' | 'use_incoming';

export interface EntryImportConflict {
  entryId: string;
  local: LedgerEntry;
  incoming: LedgerEntry;
  recommended: 'keep_local' | 'use_incoming';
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
  conflicts: EntryImportConflict[];
  data: LedgerSnapshotData;
}

/**
 * Lọc tuyệt đối các trường bảo mật/giao diện cục bộ thiết bị trước khi xuất sao lưu:
 * KHÔNG BAO GIỜ xuất `pinHash`, `biometricEnabled`, `geminiApiKey`, `theme`, `privacyMode`!
 */
function sanitizeStructuralSettings(
  settings?: Record<string, unknown>
): Partial<UserSettings> | undefined {
  if (!settings) return undefined;
  const out: Partial<UserSettings> = {
    id: 'default',
  };
  if (typeof settings.userName === 'string') out.userName = settings.userName;
  if (typeof settings.monthlyBudget === 'number')
    out.monthlyBudget = settings.monthlyBudget;
  if (
    settings.budgetCycleMode === 'fixed_day' ||
    settings.budgetCycleMode === 'payday_event'
  ) {
    out.budgetCycleMode = settings.budgetCycleMode;
  }
  if (typeof settings.cycleAnchorDay === 'number')
    out.cycleAnchorDay = settings.cycleAnchorDay;
  if (typeof settings.ledgerEpoch === 'number')
    out.ledgerEpoch = settings.ledgerEpoch;
  if (typeof settings.onboardingCompleted === 'boolean')
    out.onboardingCompleted = settings.onboardingCompleted;
  if (typeof settings.lastHlc === 'string') out.lastHlc = settings.lastHlc;
  if (typeof settings.updatedAt === 'number') out.updatedAt = settings.updatedAt;
  if (settings.paydayTemplate && typeof settings.paydayTemplate === 'object') {
    out.paydayTemplate = settings.paydayTemplate as UserSettings['paydayTemplate'];
  }
  return out;
}

function buildSanitizedDataPayload(snapshot: LedgerSnapshotData): LedgerSnapshotData {
  const safeSettings = sanitizeStructuralSettings(
    snapshot.settings as Record<string, unknown> | undefined
  );
  return {
    accounts: snapshot.accounts,
    entries: snapshot.entries,
    recurringBills: snapshot.recurringBills,
    eventBudgets: snapshot.eventBudgets ?? [],
    quickTemplates: snapshot.quickTemplates,
    nlpMemory: snapshot.nlpMemory,
    settings: safeSettings,
  };
}

/**
 * Tạo chuỗi JSON sao lưu ĐỒNG BỘ đã ký sẵn SHA-256 chuẩn FIPS 180-4 (format Verify-Then-Parse)
 * ngay trong tick đầu tiên từ In-Memory Read Model — KHÔNG await -> giữ nguyên Transient User Activation trên Safari iOS!
 */
export function serializeLedgerBackupSync(
  snapshot: LedgerSnapshotData,
  checksumSha256?: string
): {
  filename: string;
  json: string;
  payloadRaw: string;
  checksumSha256: string;
  file: File;
} {
  const now = Date.now();
  const payloadRaw = JSON.stringify(buildSanitizedDataPayload(snapshot));
  const resolvedChecksum = checksumSha256 ?? sha256HexSync(payloadRaw);

  const doc = {
    app: 'vibevi-shadow-ledger' as const,
    schemaVersion: 3 as const,
    formatVersion: 2 as const,
    exportedAt: now,
    payloadRaw,
    checksumSha256: resolvedChecksum,
  };

  const json = JSON.stringify(doc, null, 2);
  const filename = `VibeVi-Ledger-v3-${format(now, 'yyyy-MM-dd-HHmm')}.json`;
  const file = new File([json], filename, { type: 'application/json' });
  return { filename, json, payloadRaw, checksumSha256: resolvedChecksum, file };
}

/**
 * Tạo File JSON đã ký SHA-256 trên raw UTF-8 payloadRaw (và tùy chọn mã hóa AES-GCM 256-bit + AAD)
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
    schemaVersion: 3 as const,
    formatVersion: 2 as const,
    exportedAt: now,
    payloadRaw,
    checksumSha256,
  };

  const json = JSON.stringify(doc, null, 2);
  const filename = `VibeVi-Ledger-v3-${format(now, 'yyyy-MM-dd-HHmm')}.json`;

  if (passphrase && passphrase.trim().length >= 4) {
    const encrypted = await encryptWithPassphrase(json, passphrase.trim());
    const encName = filename.replace(/\.json$/, '.enc.json');
    return new File([JSON.stringify(encrypted, null, 2)], encName, {
      type: 'application/json',
    });
  }

  return new File([json], filename, { type: 'application/json' });
}

/**
 * Escape ô CSV chuẩn RFC 4180 + chống CSV Formula Injection (Excel DDE `= + - @ \t \r`)
 * nhưng vẫn giữ nguyên số âm hợp lệ (VD: `-35000`) cho cột số tiền!
 */
export function escapeCsvCell(val: string | number): string {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '0';
  }
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Tạo File CSV chuẩn UTF-8 BOM (\uFEFF) ĐỒNG BỘ từ In-Memory Read Model (0 await -> share mượt trên Safari!)
 * Giữ chính xác dấu âm cho `adjustment` âm và chống CSV Formula Injection.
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

    let signedCsvAmount = primaryAmount;
    if (entry.kind === 'expense') {
      signedCsvAmount = -primaryAmount;
    } else if (entry.kind === 'adjustment') {
      const walletPosting = entry.postings.find((p) => {
        const t = accMap.get(p.accountId)?.type;
        return t === 'asset_wallet' || t === 'asset_envelope';
      });
      signedCsvAmount = walletPosting ? walletPosting.amount : primaryAmount;
    }

    return [
      format(d, 'dd/MM/yyyy'),
      format(d, 'HH:mm'),
      entry.budgetCycle,
      entry.kind,
      entry.behavior ?? '',
      signedCsvAmount,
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
 * - Tự động fallback tải `<a download>` nếu `navigator.share` ném lỗi!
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

function areEntriesSemanticallyEqual(a: LedgerEntry, b: LedgerEntry): boolean {
  if (
    a.kind !== b.kind ||
    a.behavior !== b.behavior ||
    a.occurredAt !== b.occurredAt ||
    a.budgetCycle !== b.budgetCycle ||
    a.note !== b.note ||
    a.deletedAt !== b.deletedAt
  ) {
    return false;
  }
  if (a.postings.length !== b.postings.length) return false;
  for (let i = 0; i < a.postings.length; i++) {
    if (
      a.postings[i].accountId !== b.postings[i].accountId ||
      a.postings[i].amount !== b.postings[i].amount
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Giai đoạn 1 của Atomic Staging Import — Chuẩn Verify-Then-Parse + Kiểm tra Khóa Ngoại + Phát hiện Xung đột HLC:
 * Trình tự bất biến: Verify/Decrypt (AEAD + AAD / Raw SHA-256) -> JSON.parse -> Zod.parse -> FK & Invariant Check -> HLC Diff!
 */
export async function stageBackupImport(params: {
  rawText: string;
  passphrase?: string;
  existingEntries: LedgerEntry[];
  existingAccounts?: LedgerAccount[];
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

  const parsedData = BackupDataSchema.parse(rawDataObj);

  // Gom eventBudgets từ cả collection v3 mới lẫn settings.eventBudgets của file v2.1 cũ
  const legacyEmbeddedEvents = Array.isArray(parsedData.settings?.eventBudgets)
    ? (parsedData.settings?.eventBudgets as EventBudget[])
    : [];
  const mergedIncomingEvents =
    parsedData.eventBudgets.length > 0
      ? (parsedData.eventBudgets as EventBudget[])
      : legacyEmbeddedEvents;

  // KIỂM TRA KHÓA NGOẠI (Referential Integrity):
  // Mọi posting.accountId phải tồn tại trong danh sách tài khoản của file backup (hoặc DB đang có)
  const validAccountMap = new Map<string, LedgerAccount>();
  for (const acc of params.existingAccounts ?? []) {
    validAccountMap.set(acc.id, acc);
  }
  for (const acc of parsedData.accounts as LedgerAccount[]) {
    validAccountMap.set(acc.id, acc);
  }

  for (const entry of parsedData.entries) {
    assertLedgerEntryInvariant(entry as LedgerEntry, validAccountMap);
  }

  const existingById = new Map(params.existingEntries.map((e) => [e.id, e]));
  let newOnMerge = 0;
  let updatedOnMerge = 0;
  const conflicts: EntryImportConflict[] = [];

  for (const incRaw of parsedData.entries) {
    const inc = incRaw as LedgerEntry;
    const local = existingById.get(inc.id);
    if (!local) {
      newOnMerge += 1;
    } else {
      updatedOnMerge += 1;
      if (!areEntriesSemanticallyEqual(local, inc)) {
        const cmp = compareHlc(inc.hlc, local.hlc, inc.updatedAt, local.updatedAt);
        conflicts.push({
          entryId: inc.id,
          local,
          incoming: inc,
          recommended: cmp >= 0 ? 'use_incoming' : 'keep_local',
        });
      }
    }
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
    conflicts,
    data: {
      accounts: parsedData.accounts as LedgerAccount[],
      entries: parsedData.entries as LedgerEntry[],
      recurringBills: parsedData.recurringBills as RecurringBill[],
      eventBudgets: mergedIncomingEvents,
      quickTemplates: parsedData.quickTemplates as QuickTemplate[],
      nlpMemory: parsedData.nlpMemory as NlpMemoryRecord[],
      settings: sanitizeStructuralSettings(parsedData.settings),
    },
  };
}

/**
 * Giai đoạn 2 của Atomic Staging Import (HLC Merge + Conflict Resolution + Zero DeviceConfig Overwrite):
 * 1. Lưu snapshot dự phòng `pre_import_rollback`
 * 2. Thực thi Merge theo HLC (có tôn trọng lựa chọn xung đột của user) hoặc Replace All trong ĐÚNG 1 Dexie `rw` transaction
 * 3. TUYỆT ĐỐI KHÔNG ghi đè `db.deviceConfig` (`pinHash`, `biometricEnabled`, `theme`, `privacyMode`, `geminiApiKey`)!
 */
export async function commitStagedImport(params: {
  tenant: DbTenant;
  staged: StagedImportPreview;
  mode: 'merge' | 'replace';
  conflictResolutions?: Record<string, ConflictChoice>;
  onBeforeCommitHook?: () => void;
}): Promise<void> {
  const { tenant, staged, mode, conflictResolutions = {}, onBeforeCommitHook } =
    params;
  const db = getTenantDb(tenant);

  await db.transaction(
    'rw',
    [
      db.accounts,
      db.entries,
      db.recurringBills,
      db.eventBudgets,
      db.quickTemplates,
      db.nlpMemory,
      db.settings,
      db.deviceConfig,
      db.snapshots,
    ],
    async () => {
      const [
        prevAccounts,
        prevEntries,
        prevBills,
        prevEvents,
        prevTemplates,
        prevMemory,
        prevSettings,
        deviceCfg,
      ] = await Promise.all([
        db.accounts.toArray(),
        db.entries.toArray(),
        db.recurringBills.toArray(),
        db.eventBudgets.toArray(),
        db.quickTemplates.toArray(),
        db.nlpMemory.toArray(),
        db.settings.get('default'),
        db.deviceConfig.get('device'),
      ]);

      await db.snapshots.put({
        id: 'pre_import_rollback',
        createdAt: Date.now(),
        reason: `Before ${mode} import (${staged.incomingEntries} entries)`,
        payloadJson: JSON.stringify({
          accounts: prevAccounts,
          entries: prevEntries,
          recurringBills: prevBills,
          eventBudgets: prevEvents,
          quickTemplates: prevTemplates,
          nlpMemory: prevMemory,
          settings: prevSettings,
        }),
      });

      const deviceId = deviceCfg?.deviceId ?? 'local';
      let mergedLastHlc = prevSettings?.lastHlc;

      if (mode === 'replace') {
        await Promise.all([
          db.accounts.clear(),
          db.entries.clear(),
          db.recurringBills.clear(),
          db.eventBudgets.clear(),
          db.quickTemplates.clear(),
          db.nlpMemory.clear(),
        ]);

        await db.accounts.bulkPut(staged.data.accounts);
        await db.entries.bulkPut(staged.data.entries);
        if (staged.data.recurringBills.length > 0) {
          await db.recurringBills.bulkPut(staged.data.recurringBills);
        }
        if ((staged.data.eventBudgets ?? []).length > 0) {
          await db.eventBudgets.bulkPut(staged.data.eventBudgets ?? []);
        }
        if (staged.data.quickTemplates.length > 0) {
          await db.quickTemplates.bulkPut(staged.data.quickTemplates);
        }
        if (staged.data.nlpMemory.length > 0) {
          await db.nlpMemory.bulkPut(staged.data.nlpMemory);
        }

        const activeImported = staged.data.entries.filter((e) => e.deletedAt === null);
        const computedEpoch =
          activeImported.length > 0
            ? activeImported.reduce(
                (min, e) => (e.occurredAt < min ? e.occurredAt : min),
                Number.POSITIVE_INFINITY
              )
            : undefined;

        if (prevSettings) {
          mergedLastHlc = receiveHlc(
            mergedLastHlc,
            staged.data.settings?.lastHlc,
            deviceId
          );
          await db.settings.put({
            ...prevSettings,
            ...(staged.data.settings ?? {}),
            id: 'default',
            ledgerEpoch: staged.data.settings?.ledgerEpoch ?? computedEpoch,
            lastHlc: mergedLastHlc,
            updatedAt: Date.now(),
          });
        }
      } else {
        // === CHẾ ĐỘ MERGE THEO HLC + GIẢI QUYẾT XUNG ĐỘT TƯỜNG MINH ===
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        const accountsToPut: LedgerAccount[] = [];
        for (const incAcc of staged.data.accounts) {
          const curAcc = prevAccMap.get(incAcc.id);
          if (
            !curAcc ||
            compareHlc(
              incAcc.hlc,
              curAcc.hlc,
              incAcc.updatedAt ?? incAcc.createdAt,
              curAcc.updatedAt ?? curAcc.createdAt
            ) >= 0
          ) {
            accountsToPut.push(incAcc);
          }
        }
        if (accountsToPut.length > 0) {
          await db.accounts.bulkPut(accountsToPut);
        }

        const prevEntryMap = new Map(prevEntries.map((e) => [e.id, e]));
        const entriesToPut: LedgerEntry[] = [];
        for (const incEntry of staged.data.entries) {
          if (incEntry.hlc) {
            mergedLastHlc = receiveHlc(mergedLastHlc, incEntry.hlc, deviceId);
          }
          const curEntry = prevEntryMap.get(incEntry.id);
          if (!curEntry) {
            entriesToPut.push(incEntry);
            continue;
          }
          const choice = conflictResolutions[incEntry.id] ?? 'hlc_auto';
          if (choice === 'keep_local') continue;
          if (choice === 'use_incoming') {
            entriesToPut.push(incEntry);
            continue;
          }
          const cmp = compareHlc(
            incEntry.hlc,
            curEntry.hlc,
            incEntry.updatedAt,
            curEntry.updatedAt
          );
          if (cmp > 0) {
            entriesToPut.push(incEntry);
          }
        }
        if (entriesToPut.length > 0) {
          await db.entries.bulkPut(entriesToPut);
        }

        // Gộp RecurringBills theo HLC / updatedAt
        const prevBillMap = new Map(prevBills.map((b) => [b.id, b]));
        const billsToPut: RecurringBill[] = [];
        for (const incBill of staged.data.recurringBills) {
          const cur = prevBillMap.get(incBill.id);
          if (
            !cur ||
            compareHlc(
              incBill.hlc,
              cur.hlc,
              incBill.updatedAt ?? 0,
              cur.updatedAt ?? 0
            ) >= 0
          ) {
            billsToPut.push(incBill);
          }
        }
        if (billsToPut.length > 0) {
          await db.recurringBills.bulkPut(billsToPut);
        }

        // Gộp EventBudgets (Normalized Collection) theo HLC / updatedAt
        const prevEvtMap = new Map(prevEvents.map((ev) => [ev.id, ev]));
        const eventsToPut: EventBudget[] = [];
        for (const incEv of staged.data.eventBudgets ?? []) {
          const cur = prevEvtMap.get(incEv.id);
          if (
            !cur ||
            compareHlc(
              incEv.hlc,
              cur.hlc,
              incEv.updatedAt ?? incEv.createdAt,
              cur.updatedAt ?? cur.createdAt
            ) >= 0
          ) {
            eventsToPut.push({
              ...incEv,
              excludeFromMonthlyAnalytics:
                incEv.excludeFromMonthlyAnalytics ?? true,
              deletedAt: incEv.deletedAt ?? null,
            });
          }
        }
        if (eventsToPut.length > 0) {
          await db.eventBudgets.bulkPut(eventsToPut);
        }

        if (staged.data.quickTemplates.length > 0) {
          await db.quickTemplates.bulkPut(staged.data.quickTemplates);
        }
        if (staged.data.nlpMemory.length > 0) {
          await db.nlpMemory.bulkPut(staged.data.nlpMemory);
        }

        // Cập nhật lại ledgerEpoch = min(epoch cũ, giao dịch mới nhất) & đồng bộ HLC
        const allMergedEntries = await db.entries.toArray();
        const activeMerged = allMergedEntries.filter((e) => e.deletedAt === null);
        const minOccurred =
          activeMerged.length > 0
            ? activeMerged.reduce(
                (min, e) => (e.occurredAt < min ? e.occurredAt : min),
                Number.POSITIVE_INFINITY
              )
            : undefined;

        if (prevSettings) {
          const nextEpoch =
            prevSettings.ledgerEpoch !== undefined && minOccurred !== undefined
              ? Math.min(prevSettings.ledgerEpoch, minOccurred)
              : (prevSettings.ledgerEpoch ?? minOccurred);

          mergedLastHlc = receiveHlc(
            mergedLastHlc,
            staged.data.settings?.lastHlc,
            deviceId
          );
          await db.settings.put({
            ...prevSettings,
            ledgerEpoch: nextEpoch,
            paydayTemplate:
              prevSettings.paydayTemplate ??
              staged.data.settings?.paydayTemplate,
            lastHlc: mergedLastHlc,
            updatedAt: Date.now(),
          });
        }
      }

      onBeforeCommitHook?.();
    }
  );
}
