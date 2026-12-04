/**
 * ============================================================================
 * ĐẶC TẢ LÕI SỔ CÁI KÉP (DOUBLE-ENTRY SHADOW LEDGER) — VIBEVÍ V2.0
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

export type EntryKind =
  | 'income'      // Nhận lương, chu cấp gia đình, thưởng, lãi tiết kiệm
  | 'expense'     // Chi tiêu thực tế
  | 'refund'      // Hoàn tiền (ghi âm vào danh mục chi, KHÔNG tính là thu nhập)
  | 'transfer'    // Chuyển giữa các ví hoặc nạp/rút hũ tiết kiệm (tổng tài sản đổi = 0)
  | 'debt_issue'  // Cho vay, đi vay, hoặc chia hóa đơn trả hộ nhóm
  | 'debt_settle' // Thu nợ hoặc trả nợ (hỗ trợ trả từng phần vô hạn lần)
  | 'adjustment'; // Số dư đầu kỳ hoặc đối soát chênh lệch thực tế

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
  bankCode?: string;               // VD: "MB", "VCB", "MOMO"
  creditLimit?: number;            // Hạn mức Ví Trả Sau / Tín dụng
  statementDay?: number;           // Ngày chốt sao kê (1-31)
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
  };
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;        // Soft-delete bảo toàn lịch sử & Command Undo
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

export type BudgetCycleMode = 'fixed_day' | 'payday_event';

export interface VietQrConfig {
  bankId: string;                  // Mã ngân hàng chuẩn Napas/VietQR
  bankBin?: string;                // Mã BIN 6 chữ số (VD: 970422 cho MB)
  accountNo: string;
  accountName: string;
  isDemoMode?: boolean;            // True = chỉ minh họa có watermark rõ ràng
}

export interface UserSettings {
  id: 'default';
  userName: string;
  monthlyBudget: number;
  budgetCycleMode: BudgetCycleMode;
  cycleAnchorDay: number;          // Ngày bắt đầu chu kỳ lương/trợ cấp (1-28)
  privacyMode: boolean;
  theme: 'dark' | 'light' | 'system';
  pinHash?: string;
  pinLockTimeoutMinutes?: number;  // Tự khóa khi app ẩn nền (0 = ngay lập tức, 1, 5)
  biometricEnabled?: boolean;
  vietQrConfig: VietQrConfig | null; // Mặc định null (Fail-Closed), hỗ trợ chế độ Demo có watermark
  geminiApiKeyEncrypted?: string;  // Đã mã hóa AES-GCM nếu có passphrase
  geminiApiKey?: string;           // Lưu cục bộ (khuyến nghị đặt passphrase mã hóa)
  lastBackupAt?: number;
  ledgerEpoch?: number;            // Ngày bắt đầu dùng sổ thật để tính chính xác Ngày 0đ
}

export type DbTenant = 'prod' | 'demo';

export const SYSTEM_EQUITY_OPENING_ID = 'equity_opening';
export const SYSTEM_EQUITY_ADJUSTMENT_ID = 'equity_adjustment';
