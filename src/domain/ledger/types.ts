/**
 * ============================================================================
 * ĐẶC TẢ LÕI SỔ CÁI KÉP (DOUBLE-ENTRY SHADOW LEDGER) — VIBEVÍ V2.1
 * ============================================================================
 * Bất biến toán học tuyệt đối:
 * Mọi LedgerEntry có postings thỏa mãn: postings.reduce((s, p) => s + p.amount, 0) === 0
 * Quy ước dấu chuẩn kế toán (Debit +, Credit -):
 * - asset_wallet / asset_envelope / receivable: Số dư dương = tài sản / tiền bạn nợ mình
 * - payable: Số dư âm = khoản mình đang nợ người khác (hiển thị giá trị tuyệt đối)
 * - expense: Số dư dương = tổng chi ròng (hoàn tiền refund ghi âm vào đây để trừ chi ròng!)
 * - income: Số dư âm = tổng thu nhập (hiển thị -balance)
 * - equity: Tài khoản đối ứng cho số dư đầu kỳ & bút toán kiểm kê đối soát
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
  bankCode?: string;               // VD: "VTB", "AGB", "VCB", "MB", "MOMO"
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
  archivedAt: number | null;       // Soft-Archive: ẩn khỏi form nhập nhưng giữ trọn lịch sử
}

export interface Posting {
  id: string;
  accountId: string;
  amount: number; // Số nguyên VND (Number.isSafeInteger). Dương = Nợ (Debit), Âm = Có (Credit)
}

export interface LedgerEntry {
  id: string;                      // UUIDv7 sắp xếp tự nhiên theo thời gian
  kind: EntryKind;
  behavior?: CashflowBehavior;     // Bắt buộc khi kind là expense / income / refund
  occurredAt: number;              // Epoch ms: thời điểm tiền thực dịch chuyển (Cash basis)
  budgetCycle: string;             // VD: "2026-12" — kỳ ngân sách hạch toán (Accrual basis)
  note: string;
  tags?: string[];
  postings: Posting[];             // INVARIANT: sum(amount) === 0, length >= 2
  metadata?: {
    counterpartyName?: string;
    debtGroupId?: string;
    recurringBillId?: string;
    primaryWalletId?: string;
    primaryCategoryId?: string;
    isPaydayAllocation?: boolean;
    isSplitExpense?: boolean;
  };
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;        // Soft-delete bảo toàn lịch sử & Command Undo
}

export type QuickAddLedgerEntry = LedgerEntry & { kind: QuickAddEntryKind };
export type SystemManagedLedgerEntry = LedgerEntry & { kind: SystemManagedEntryKind };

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
 * Xác định bút toán có an toàn để mở bằng QuickAddSheet hay phải mở LedgerAuditDetailSheet:
 * - Bút toán debt_issue, debt_settle, adjustment -> LUÔN mở Audit Detail Sheet
 * - Bút toán Phân bổ lương đa ví/hũ (income postings > 2) -> LUÔN mở Audit Detail Sheet để bảo toàn toàn bộ postings[]
 * - Bút toán expense (kể cả tách nhiều danh mục), refund, transfer, income đơn -> Mở QuickAddSheet
 */
export function isQuickAddEditableEntry(
  entry: LedgerEntry
): entry is QuickAddLedgerEntry {
  if (!isQuickAddEntryKind(entry.kind)) return false;
  if (entry.kind === 'income' && entry.postings.length > 2) return false;
  if (entry.kind === 'transfer' && entry.postings.length > 2) return false;
  if (entry.kind === 'refund' && entry.postings.length > 2) return false;
  return true;
}

export interface RecurringBill {
  id: string;
  name: string;
  amount: number;                  // VND integer > 0
  categoryAccountId: string;
  walletAccountId: string;
  behavior: CashflowBehavior;
  dayOfMonth: number;              // 1-31
  lastPaidCycle?: string;          // VD: "2026-12"
  isActive: boolean;
  archivedAt: number | null;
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

export interface EventBudget {
  id: string;
  tag: string;                     // VD: "#dulich", "#tet2027" (chuẩn hóa lowercase bắt đầu bằng #)
  name: string;
  targetBudget: number;            // VND > 0
  icon: string;
  color: string;
  createdAt: number;
  archivedAt: number | null;
}

export type BudgetCycleMode = 'fixed_day' | 'payday_event';

export interface VietQrConfig {
  bankId: string;                  // Mã ngân hàng chuẩn Napas/VietQR
  bankBin?: string;                // Mã BIN 6 chữ số
  accountNo: string;
  accountName: string;
  isDemoMode?: boolean;            // True = chỉ minh họa có watermark rõ ràng
}

export interface UserSettings {
  id: 'default';
  userName: string;
  monthlyBudget: number;
  budgetCycleMode: BudgetCycleMode;
  cycleAnchorDay: number;          // Ngày bắt đầu chu kỳ lương (1-28)
  privacyMode: boolean;
  redactNotesInPrivacyMode?: boolean; // Che số tiền trong ghi chú tự do khi bật Privacy Mode
  theme: 'dark' | 'light' | 'system';
  pinHash?: string;
  pinLockTimeoutMinutes?: number;  // Tự khóa khi app ẩn nền (0 = ngay lập tức, 1, 5)
  biometricEnabled?: boolean;
  vietQrConfig: VietQrConfig | null; // Mặc định null (Fail-Closed), hỗ trợ chế độ Demo có watermark
  geminiApiKeyEncrypted?: string;  // Đã mã hóa AES-GCM nếu có passphrase
  geminiApiKey?: string;           // Lưu cục bộ (không xuất vào file sao lưu)
  lastBackupAt?: number;
  ledgerEpoch?: number;            // Ngày bắt đầu dùng sổ thật để tính chính xác Ngày 0đ
  eventBudgets?: EventBudget[];    // Ngân sách Sự kiện theo #Tag (Du lịch, Tết, Mua sắm...)
}

export type DbTenant = 'prod' | 'demo';

export const SYSTEM_EQUITY_OPENING_ID = 'equity_opening';
export const SYSTEM_EQUITY_ADJUSTMENT_ID = 'equity_adjustment';
