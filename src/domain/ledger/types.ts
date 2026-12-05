/**
 * ============================================================================
 * ĐẶC TẢ LÕI SỔ CÁI KÉP (DOUBLE-ENTRY SHADOW LEDGER) — VIBEVÍ V3.0
 * ============================================================================
 * Bất biến toán học tuyệt đối:
 * 1. Mọi LedgerEntry có postings.length >= 2, mọi p.amount là số nguyên khác 0,
 *    tối thiểu 2 accountId phân biệt, và postings.reduce((s, p) => s + p.amount, 0) === 0.
 * 2. Tách biệt 3 vòng đời dữ liệu:
 *    - DeviceLocalConfig: cấu hình bảo mật/UI theo từng thiết bị (KHÔNG BAO GIỜ xuất/sync)
 *    - UserSettings: cấu hình cấu trúc Sổ cái (chu kỳ lương, ngân sách, khuôn mẫu lương)
 *    - Normalized Collections: accounts, entries, recurringBills, eventBudgets, quickTemplates, nlpMemory
 */

/** Nhóm bút toán giao dịch thường ngày được phép sửa trong QuickAddSheet (Phòng thủ Lớp 1) */
export type QuickAddEntryKind = 'income' | 'expense' | 'refund' | 'transfer';

/** Nhóm bút toán kế toán đặc biệt: Sổ nợ & Đối soát — CHỈ mở qua LedgerAuditDetailSheet */
export type SystemManagedEntryKind = 'debt_issue' | 'debt_settle' | 'adjustment';

export type EntryKind = QuickAddEntryKind | SystemManagedEntryKind;

export type CashflowBehavior = 'fixed' | 'discretionary' | 'irregular';

export type AccountType =
  | 'asset_wallet'
  | 'asset_envelope'
  | 'receivable'
  | 'payable'
  | 'income'
  | 'expense'
  | 'equity';

export type WalletSubType = 'cash' | 'bank' | 'ewallet' | 'credit';

export interface LedgerAccount {
  id: string;
  name: string;
  type: AccountType;
  walletSubType?: WalletSubType;   // Chỉ dành cho asset_wallet
  parentWalletId?: string;         // Dành cho asset_envelope (gắn chặt vào ví mẹ!)
  bankCode?: string;               // VD: "VTB", "AGB", "CASH", "MOMO"
  creditLimit?: number;            // Hạn mức Thẻ tín dụng / Ví Trả Sau
  statementDay?: number;           // Ngày chốt sao kê (1-31)
  statementBalance?: number;       // Dư nợ sao kê đến hạn cần thanh toán (VND >= 0)
  targetAmount?: number;           // Số tiền mục tiêu cho asset_envelope (Hũ tích lũy)
  deadline?: number;               // Ngày mục tiêu của hũ
  monthlyBudget?: number;          // Hạn mức ngân sách từng danh mục chi
  color: string;
  icon: string;
  keywords?: string[];             // Từ khóa cho bộ NLP Tiếng Việt
  isSystem?: boolean;
  isExcludedFromTotal?: boolean;
  sortOrder?: number;
  createdAt: number;
  updatedAt?: number;
  archivedAt: number | null;       // Soft-Archive: ẩn khỏi form nhập nhưng giữ trọn lịch sử
  hlc?: string;
}

export interface Posting {
  id: string;
  accountId: string;
  amount: number; // Số nguyên VND khác 0 (Number.isSafeInteger). Dương = Nợ (Debit), Âm = Có (Credit)
}

export interface LedgerEntryMetadata {
  counterpartyName?: string;
  debtGroupId?: string;
  recurringBillId?: string;
  primaryWalletId?: string;
  primaryCategoryId?: string;
  isPaydayAllocation?: boolean;
  isSplitExpense?: boolean;
  isEnvelopeTransfer?: boolean;
  isCreditSettlement?: boolean;
  clientRequestId?: string; // Idempotency Key chống chạm đúp nút Lưu
}

export interface LedgerEntry {
  id: string;                      // UUIDv7 sắp xếp tự nhiên theo thời gian
  kind: EntryKind;
  behavior?: CashflowBehavior;     // Bắt buộc khi kind là expense / income / refund
  occurredAt: number;              // Epoch ms: thời điểm tiền thực dịch chuyển (Cash basis)
  budgetCycle: string;             // VD: "2026-12" — kỳ ngân sách hạch toán (Accrual basis)
  note: string;
  tags?: string[];
  postings: Posting[];             // INVARIANT: sum(amount) === 0, length >= 2, mọi amount !== 0
  metadata?: LedgerEntryMetadata;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;        // Soft-delete bảo toàn lịch sử & Command Undo
  hlc?: string;                    // Hybrid Logical Clock chống clock skew khi gộp đa thiết bị
}

export type QuickAddLedgerEntry = LedgerEntry & { kind: QuickAddEntryKind };
export type SystemManagedLedgerEntry = LedgerEntry & { kind: SystemManagedEntryKind };

/** Máy trạng thái định tuyến Sửa bút toán (Triệt tiêu hoàn toàn P0-01!) */
export type AuditReadonlyReason =
  | 'envelope_transfer'
  | 'credit_settlement'
  | 'reconciliation'
  | 'debt'
  | 'archived_wallet'
  | 'multi_posting';

export type EntryEditRoute =
  | { target: 'quick_add'; mode: 'expense' | 'income' | 'refund' | 'wallet_transfer' }
  | { target: 'payday_wizard'; entryId: string }
  | { target: 'audit_readonly_postings'; reason: AuditReadonlyReason };

const QUICK_ADD_KINDS = new Set<EntryKind>([
  'income',
  'expense',
  'refund',
  'transfer',
]);

export function isQuickAddEntryKind(kind: EntryKind): kind is QuickAddEntryKind {
  return QUICK_ADD_KINDS.has(kind);
}

/**
 * Định tuyến chính xác màn hình sửa cho mọi bút toán Sổ cái Kép:
 * - Bút toán dính tài khoản đã ẩn mềm (archived) hoặc thiếu tài khoản -> Audit Detail
 * - Bút toán Sổ nợ (`debt_issue`, `debt_settle`) -> Audit Detail
 * - Bút toán Đối soát (`adjustment`) hoặc Tất toán thẻ tín dụng -> Audit Detail
 * - Bút toán Phân bổ lương đa ví/hũ (`isPaydayAllocation` hoặc `income` > 2 postings) -> Payday Wizard (sửa nguyên vẹn đa nhánh!)
 * - Bút toán Nạp/Rút Hũ (`asset_envelope` hoặc `isEnvelopeTransfer`) -> Audit Detail (KHÔNG BAO GIỜ lọt vào QuickAddSheet!)
 * - Bút toán `transfer`/`refund` đa dòng (> 2 postings) -> Audit Detail
 * - Bút toán chi/thu/hoàn/chuyển ví thường ngày -> QuickAddSheet
 */
export function resolveEntryEditRoute(
  entry: LedgerEntry,
  accountMap?: ReadonlyMap<string, LedgerAccount>
): EntryEditRoute {
  if (entry.kind === 'debt_issue' || entry.kind === 'debt_settle') {
    return { target: 'audit_readonly_postings', reason: 'debt' };
  }
  if (entry.kind === 'adjustment') {
    return { target: 'audit_readonly_postings', reason: 'reconciliation' };
  }
  if (entry.metadata?.isCreditSettlement) {
    return { target: 'audit_readonly_postings', reason: 'credit_settlement' };
  }

  if (accountMap) {
    const resolvedAccounts = entry.postings.map((p) => accountMap.get(p.accountId));
    if (resolvedAccounts.some((a) => !a || a.archivedAt !== null)) {
      return { target: 'audit_readonly_postings', reason: 'archived_wallet' };
    }
    if (
      entry.metadata?.isPaydayAllocation ||
      (entry.kind === 'income' && entry.postings.length > 2)
    ) {
      return { target: 'payday_wizard', entryId: entry.id };
    }
    if (
      entry.metadata?.isEnvelopeTransfer ||
      resolvedAccounts.some((a) => a?.type === 'asset_envelope')
    ) {
      return { target: 'audit_readonly_postings', reason: 'envelope_transfer' };
    }
  } else {
    if (
      entry.metadata?.isPaydayAllocation ||
      (entry.kind === 'income' && entry.postings.length > 2)
    ) {
      return { target: 'payday_wizard', entryId: entry.id };
    }
    if (
      entry.metadata?.isEnvelopeTransfer ||
      entry.postings.some((p) => p.accountId.startsWith('env_'))
    ) {
      return { target: 'audit_readonly_postings', reason: 'envelope_transfer' };
    }
  }

  if (entry.kind === 'transfer' && entry.postings.length > 2) {
    return { target: 'audit_readonly_postings', reason: 'multi_posting' };
  }
  if (entry.kind === 'refund' && entry.postings.length > 2) {
    return { target: 'audit_readonly_postings', reason: 'multi_posting' };
  }

  return {
    target: 'quick_add',
    mode: entry.kind === 'transfer' ? 'wallet_transfer' : entry.kind,
  };
}

export function isQuickAddEditableEntry(
  entry: LedgerEntry,
  accountMap?: ReadonlyMap<string, LedgerAccount>
): entry is QuickAddLedgerEntry {
  return resolveEntryEditRoute(entry, accountMap).target === 'quick_add';
}

export interface RecurringBill {
  id: string;
  name: string;
  amount: number;                  // VND integer > 0
  categoryAccountId: string;
  walletAccountId: string;
  behavior: CashflowBehavior;
  dayOfMonth: number;              // 1-31
  /** @deprecated Chỉ giữ để tương thích đọc ngược backup cũ; trạng thái đóng thực tế suy từ entries SSOT! */
  lastPaidCycle?: string;
  isActive: boolean;
  createdAt?: number;
  updatedAt?: number;
  archivedAt: number | null;
  deletedAt?: number | null;
  hlc?: string;
}

export interface QuickTemplate {
  id: string;
  label: string;
  kind: 'expense' | 'income';
  behavior: CashflowBehavior;
  amount: number;
  walletAccountId: string;
  categoryAccountId: string;
  note: string;
  usageCount: number;
  pinned?: boolean;
  lastUsedAt: number;
}

export interface NlpMemoryRecord {
  id: string;                      // Composite key: `${token}::${categoryId}`
  token: string;                   // 1-gram hoặc 2-gram chuẩn hóa NFC
  categoryAccountId: string;
  walletAccountId?: string;
  lastAmount?: number;
  occurrences: number[];           // Danh sách epoch ms (giới hạn 20 mốc gần nhất cho suy giảm thời gian)
}

/** Collection chuẩn hóa: Ngân sách Sự kiện theo #Tag (bảng độc lập db.eventBudgets) */
export interface EventBudget {
  id: string;
  tag: string;                     // VD: "#dulich", "#tet2027" (chuẩn hóa lowercase bắt đầu bằng #)
  name: string;
  targetBudget: number;            // VND > 0
  icon: string;
  color: string;
  excludeFromMonthlyAnalytics?: boolean; // Mặc định true: tách khỏi Burn Rate & Safe-to-Spend tháng!
  createdAt: number;
  updatedAt?: number;
  archivedAt: number | null;
  deletedAt?: number | null;
  hlc?: string;
}

export type BudgetCycleMode = 'fixed_day' | 'payday_event';

export interface PaydayAllocationRule {
  targetAccountId: string;
  mode: 'fixed' | 'percent';
  value: number; // Số tiền VND (khi fixed) hoặc % 1..100 (khi percent)
}

export interface PaydayTemplate {
  primaryWalletId: string;
  incomeCategoryAccountId: string;
  allocations: PaydayAllocationRule[];
  defaultNote?: string;
}

/**
 * (b) LEDGER STRUCTURAL CONFIG — Gắn với Sổ cái, được xuất/khôi phục trong bản sao lưu
 * (Tách bạch 100% khỏi cấu hình bảo mật/giao diện của từng thiết bị!)
 */
export interface UserSettings {
  id: 'default';
  userName: string;
  monthlyBudget: number;
  budgetCycleMode: BudgetCycleMode;
  cycleAnchorDay: number;          // Ngày bắt đầu chu kỳ lương (1-28)
  lastBackupAt?: number;
  ledgerEpoch?: number;            // Ngày bắt đầu dùng sổ thật để tính chính xác Ngày 0đ
  paydayTemplate?: PaydayTemplate; // Khuôn mẫu phân bổ lương ghi nhớ cho các tháng sau
  onboardingCompleted?: boolean;
  lastHlc?: string;
  updatedAt?: number;
  /** @deprecated Chỉ đọc khi migrate từ bản v2.0/v2.1 cũ sang bảng db.eventBudgets */
  eventBudgets?: EventBudget[];
}

/**
 * (a) DEVICE-LOCAL SECURITY & UI CONFIG — Lưu riêng trên thiết bị (db.deviceConfig),
 * TUYỆT ĐỐI KHÔNG xuất vào file sao lưu hay bị ghi đè khi khôi phục!
 */
export interface DeviceLocalConfig {
  id: 'device';
  deviceId: string;                // Định danh 6 ký tự ổn định cho HLC
  theme: 'dark' | 'light' | 'system';
  privacyMode: boolean;
  redactNotesInPrivacyMode: boolean;
  pinHash?: string;
  pinLockTimeoutMinutes: number;   // 0 = ngay lập tức, 1, 5, -1 = chỉ khóa khi mở lại / khóa tay
  lampAuthEnabled?: boolean;       // Màn hình đăng nhập Đèn bàn + Face-First mặc định bật
  biometricEnabled?: boolean;
  geminiApiKey?: string;
  aiCloudOptIn?: boolean;          // Bắt buộc opt-in tường minh trước khi gửi số liệu ẩn danh lên Cloud LLM
}

export type EphemeralDraftFormType =
  | 'quick_add'
  | 'payday'
  | 'month_end_close';

export interface EphemeralDraftRecord {
  id: EphemeralDraftFormType;
  payloadJson: string;
  updatedAt: number;
}

export type DbTenant = 'prod' | 'demo';

export const SYSTEM_EQUITY_OPENING_ID = 'equity_opening';
export const SYSTEM_EQUITY_ADJUSTMENT_ID = 'equity_adjustment';
