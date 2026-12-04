export type TransactionType = 'expense' | 'income' | 'transfer';

export type WalletType = 'cash' | 'bank' | 'ewallet' | 'credit';

export interface Wallet {
  id: string;
  name: string;               // VD: "MB Bank", "Tiền mặt", "MoMo"
  type: WalletType;
  bankCode?: string;          // VD: "MB", "VCB", "TCB" (dùng cho VietQR & màu thương hiệu)
  balance: number;            // Số dư hiện tại (VND integer, có thể âm với ví trả sau/credit)
  initialBalance: number;     // Số dư gốc khi khởi tạo ví (VND integer)
  creditLimit?: number;       // Hạn mức tín dụng nếu là Ví trả sau / SPayLater
  statementDay?: number;      // Ngày đến hạn/sao kê hằng tháng (1-31)
  color: string;
  icon: string;
  isExcludedFromTotal?: boolean;
  sortOrder?: number;
  createdAt: number;
}

export interface Category {
  id: string;
  name: string;               // VD: "Ăn uống", "Trà sữa & Cafe", "Tiền trọ"
  type: 'expense' | 'income';
  icon: string;               // Emoji sinh động chuẩn iOS / Fluent key
  color: string;
  keywords: string[];         // Từ khóa phục vụ bộ NLP offline
  monthlyBudget?: number;     // Hạn mức riêng cho từng danh mục (VND integer)
  isSystem?: boolean;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;             // VND integer > 0
  walletId: string;
  toWalletId?: string;        // Chỉ có khi type === 'transfer'
  categoryId?: string;        // Không bắt buộc khi type === 'transfer'
  note: string;
  tags?: string[];            // VD: ["#cuoiky", "#dichoi", "#anvat"]
  date: number;               // Timestamp milliseconds
  isFixedExpense?: boolean;   // Đánh dấu chi phí cố định (tiền trọ, học phí)
  isBalanceAdjustment?: boolean; // Đánh dấu giao dịch "Chênh lệch kiểm kê" khi khớp số dư
  isDebtSettlement?: boolean; // Đánh dấu khoản ứng hộ / thu nợ để không làm sai lệch báo cáo ăn tiêu
  relatedDebtId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DebtRecord {
  id: string;
  personName: string;
  type: 'lent' | 'borrowed';  // 'lent' = bạn nợ mình | 'borrowed' = mình nợ bạn
  amount: number;             // VND integer > 0
  paidAmount: number;         // VND integer >= 0
  note: string;
  walletId?: string;
  dueDate?: number;
  status: 'unpaid' | 'partial' | 'paid';
  createdAt: number;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;       // VND integer > 0
  currentAmount: number;      // VND integer >= 0
  deadline?: number;
  icon: string;
  color: string;
  createdAt: number;
}

export interface RecurringBill {
  id: string;
  name: string;
  amount: number;             // VND integer > 0
  categoryId: string;
  walletId: string;
  dayOfMonth: number;         // Ngày đóng tiền hằng tháng (1-31)
  lastPaidMonth?: string;     // Format "YYYY-MM"
  isActive: boolean;
}

export interface VietQrConfig {
  bankId: string;             // VD: "MB", "VCB", "TCB"
  accountNo: string;
  accountName: string;
}

export interface UserSettings {
  id: 'default';
  userName: string;
  monthlyBudget: number;      // Tổng ngân sách chi tiêu mục tiêu tháng (VND integer)
  privacyMode: boolean;
  theme: 'dark' | 'light' | 'system';
  pinHash?: string;
  biometricEnabled?: boolean;
  vietQrConfig?: VietQrConfig;
  geminiApiKey?: string;      // Tùy chọn BYOK, lưu cục bộ trong thiết bị
  isDemoDataLoaded?: boolean;
  lastBackupAt?: number;
}
