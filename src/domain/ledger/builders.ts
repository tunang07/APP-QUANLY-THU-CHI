import { assertLedgerEntryInvariant } from './invariants';
import {
  SYSTEM_EQUITY_ADJUSTMENT_ID,
  SYSTEM_EQUITY_OPENING_ID,
  type CashflowBehavior,
  type LedgerEntry,
  type PaydayAllocationRule,
  type Posting,
} from './types';
import { uuidv7 } from './uuidv7';

function mkPosting(accountId: string, amount: number): Posting {
  const rounded = Math.round(amount);
  if (!Number.isSafeInteger(rounded) || rounded === 0) {
    throw new Error(`Số tiền giao dịch không hợp lệ (${amount})`);
  }
  return {
    id: uuidv7(),
    accountId,
    amount: rounded,
  };
}

function normalizePositiveInt(amount: number): number {
  const val = Math.round(Math.abs(amount));
  if (!Number.isSafeInteger(val) || val <= 0) {
    throw new Error('Số tiền phải là số nguyên dương VND (> 0)');
  }
  return val;
}

/**
 * Quy đổi danh sách quy tắc phân bổ lương (cố định VND hoặc %) sang số nguyên VND tuyệt đối,
 * bảo đảm phần dư làm tròn tự động dồn về ví chính (Remainder Allocation -> Σ postings ≡ 0).
 */
export function resolvePaydayRuleAmounts(
  totalSalary: number,
  rules: PaydayAllocationRule[]
): Array<{ targetAccountId: string; amount: number }> {
  const salary = Math.max(0, Math.round(totalSalary));
  return rules
    .map((rule) => {
      const amount =
        rule.mode === 'percent'
          ? Math.floor((salary * Math.max(0, rule.value)) / 100)
          : Math.max(0, Math.round(rule.value));
      return { targetAccountId: rule.targetAccountId, amount };
    })
    .filter((r) => r.amount > 0);
}

export function buildIncomeEntry(params: {
  id?: string;
  amount: number;
  walletAccountId: string;
  categoryAccountId: string;
  behavior?: CashflowBehavior;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  tags?: string[];
  clientRequestId?: string;
}): LedgerEntry {
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'income',
    behavior: params.behavior ?? 'fixed',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.tags,
    postings: [
      mkPosting(params.walletAccountId, +amt),
      mkPosting(params.categoryAccountId, -amt),
    ],
    metadata: {
      primaryWalletId: params.walletAccountId,
      primaryCategoryId: params.categoryAccountId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

export function buildExpenseEntry(params: {
  id?: string;
  amount: number;
  walletAccountId: string;
  categoryAccountId: string;
  behavior?: CashflowBehavior;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  tags?: string[];
  recurringBillId?: string;
  clientRequestId?: string;
}): LedgerEntry {
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'expense',
    behavior: params.behavior ?? 'discretionary',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.tags,
    postings: [
      mkPosting(params.walletAccountId, -amt),
      mkPosting(params.categoryAccountId, +amt),
    ],
    metadata: {
      primaryWalletId: params.walletAccountId,
      primaryCategoryId: params.categoryAccountId,
      recurringBillId: params.recurringBillId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Hoàn tiền (Refund): Tiền về ví (+amt), ghi âm vào đúng danh mục chi (-amt)
 * -> Giảm tổng chi ròng của danh mục đó, KHÔNG làm phồng giả Tổng Thu Nhập!
 */
export function buildRefundEntry(params: {
  id?: string;
  amount: number;
  walletAccountId: string;
  categoryAccountId: string;
  behavior?: CashflowBehavior;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  tags?: string[];
  clientRequestId?: string;
}): LedgerEntry {
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'refund',
    behavior: params.behavior ?? 'discretionary',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.tags,
    postings: [
      mkPosting(params.walletAccountId, +amt),
      mkPosting(params.categoryAccountId, -amt),
    ],
    metadata: {
      primaryWalletId: params.walletAccountId,
      primaryCategoryId: params.categoryAccountId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Chuyển tiền giữa 2 ví HOẶC Nạp/Rút Hũ tiết kiệm (asset_wallet <-> asset_envelope)
 */
export function buildTransferEntry(params: {
  id?: string;
  amount: number;
  fromAccountId: string;
  toAccountId: string;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  tags?: string[];
  isEnvelopeTransfer?: boolean;
  isCreditSettlement?: boolean;
  clientRequestId?: string;
}): LedgerEntry {
  if (params.fromAccountId === params.toAccountId) {
    throw new Error('Tài khoản nguồn và đích không được trùng nhau');
  }
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
  const autoEnvelope =
    params.isEnvelopeTransfer ??
    (params.fromAccountId.startsWith('env_') || params.toAccountId.startsWith('env_'));

  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'transfer',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.tags,
    postings: [
      mkPosting(params.fromAccountId, -amt),
      mkPosting(params.toAccountId, +amt),
    ],
    metadata: {
      primaryWalletId: params.fromAccountId,
      isEnvelopeTransfer: autoEnvelope || undefined,
      isCreditSettlement: params.isCreditSettlement || undefined,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Tất toán dư nợ Thẻ tín dụng / Ví Trả Sau từ tài khoản ngân hàng
 */
export function buildCreditSettlementEntry(params: {
  id?: string;
  amount: number;
  sourceWalletAccountId: string;
  creditWalletAccountId: string;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  clientRequestId?: string;
}): LedgerEntry {
  return buildTransferEntry({
    id: params.id,
    amount: params.amount,
    fromAccountId: params.sourceWalletAccountId,
    toAccountId: params.creditWalletAccountId,
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note,
    tags: ['#tattoanthe'],
    isEnvelopeTransfer: false,
    isCreditSettlement: true,
    clientRequestId: params.clientRequestId,
  });
}

/**
 * Ghi nợ 1-1 (Cho vay hoặc Đi vay)
 */
export function buildDebtIssueEntry(params: {
  id?: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  walletAccountId: string;
  counterpartyAccountId: string;
  counterpartyName: string;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  clientRequestId?: string;
}): LedgerEntry {
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
  const postings =
    params.direction === 'lent'
      ? [
          mkPosting(params.walletAccountId, -amt),
          mkPosting(params.counterpartyAccountId, +amt),
        ]
      : [
          mkPosting(params.walletAccountId, +amt),
          mkPosting(params.counterpartyAccountId, -amt),
        ];

  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'debt_issue',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    postings,
    metadata: {
      counterpartyName: params.counterpartyName,
      primaryWalletId: params.walletAccountId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Chia hóa đơn nhóm trong ĐÚNG 1 LedgerEntry đa bút toán
 */
export function buildSplitBillEntry(params: {
  id?: string;
  walletAccountId: string;
  categoryAccountId: string;
  behavior?: CashflowBehavior;
  myShare: number;
  friendShares: Array<{
    counterpartyAccountId: string;
    counterpartyName: string;
    amount: number;
  }>;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  clientRequestId?: string;
}): LedgerEntry {
  const myAmt = Math.max(0, Math.round(params.myShare));
  const friendsTotal = params.friendShares.reduce(
    (s, f) => s + normalizePositiveInt(f.amount),
    0
  );
  const totalBill = myAmt + friendsTotal;
  if (totalBill <= 0 || params.friendShares.length === 0) {
    throw new Error('Hóa đơn chia nhóm cần ít nhất 1 người bạn và tổng > 0');
  }

  const postings: Posting[] = [mkPosting(params.walletAccountId, -totalBill)];
  if (myAmt > 0) {
    postings.push(mkPosting(params.categoryAccountId, +myAmt));
  }
  for (const f of params.friendShares) {
    postings.push(
      mkPosting(f.counterpartyAccountId, +normalizePositiveInt(f.amount))
    );
  }

  const now = Date.now();
  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'debt_issue',
    behavior: params.behavior ?? 'discretionary',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: ['#chiatien'],
    postings,
    metadata: {
      debtGroupId: uuidv7(),
      primaryWalletId: params.walletAccountId,
      primaryCategoryId: params.categoryAccountId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Thu nợ hoặc Trả nợ — hỗ trợ trả từng phần vô hạn lần
 */
export function buildDebtSettleEntry(params: {
  id?: string;
  direction: 'collect' | 'repay';
  amount: number;
  walletAccountId: string;
  counterpartyAccountId: string;
  counterpartyName: string;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  clientRequestId?: string;
}): LedgerEntry {
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
  const postings =
    params.direction === 'collect'
      ? [
          mkPosting(params.walletAccountId, +amt),
          mkPosting(params.counterpartyAccountId, -amt),
        ]
      : [
          mkPosting(params.walletAccountId, -amt),
          mkPosting(params.counterpartyAccountId, +amt),
        ];

  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'debt_settle',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    postings,
    metadata: {
      counterpartyName: params.counterpartyName,
      primaryWalletId: params.walletAccountId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Bút toán Số dư đầu kỳ hoặc Đối soát chênh lệch thực tế (Reconciliation)
 */
export function buildAdjustmentEntry(params: {
  id?: string;
  walletAccountId: string;
  deltaAmount: number;
  isOpening?: boolean;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  clientRequestId?: string;
}): LedgerEntry {
  const delta = Math.round(params.deltaAmount);
  if (!Number.isSafeInteger(delta) || delta === 0) {
    throw new Error('Số tiền chênh lệch đối soát phải khác 0');
  }
  const equityId = params.isOpening
    ? SYSTEM_EQUITY_OPENING_ID
    : SYSTEM_EQUITY_ADJUSTMENT_ID;
  const now = Date.now();
  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'adjustment',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.isOpening ? ['#sodudauky'] : ['#doisoat'],
    postings: [
      mkPosting(params.walletAccountId, delta),
      mkPosting(equityId, -delta),
    ],
    metadata: {
      primaryWalletId: params.walletAccountId,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Giao dịch Chi tiêu Tách Nhiều Danh Mục (Split Transaction UI)
 */
export function buildMultiCategoryExpenseEntry(params: {
  id?: string;
  walletAccountId: string;
  splits: Array<{ categoryAccountId: string; amount: number }>;
  behavior?: CashflowBehavior;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  tags?: string[];
  clientRequestId?: string;
}): LedgerEntry {
  const mergedCats = new Map<string, number>();
  for (const s of params.splits) {
    const amt = normalizePositiveInt(s.amount);
    mergedCats.set(
      s.categoryAccountId,
      (mergedCats.get(s.categoryAccountId) ?? 0) + amt
    );
  }
  const validSplits = Array.from(mergedCats.entries()).map(
    ([categoryAccountId, amount]) => ({ categoryAccountId, amount })
  );

  if (validSplits.length < 2) {
    throw new Error('Giao dịch tách nhiều danh mục cần ít nhất 2 danh mục khác nhau > 0đ');
  }

  const totalAmount = validSplits.reduce((sum, s) => sum + s.amount, 0);
  const now = Date.now();
  const postings: Posting[] = [
    mkPosting(params.walletAccountId, -totalAmount),
    ...validSplits.map((s) => mkPosting(s.categoryAccountId, +s.amount)),
  ];

  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'expense',
    behavior: params.behavior ?? 'discretionary',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.tags,
    postings,
    metadata: {
      primaryWalletId: params.walletAccountId,
      primaryCategoryId: validSplits[0].categoryAccountId,
      isSplitExpense: true,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Trình Phân bổ Lương 1 chạm (Payday Allocation Wizard):
 * Ghi nhận lương + phân bổ ngay sang Hũ tiết kiệm & Ví phụ trong ĐÚNG 1 LedgerEntry cân bằng!
 * Toàn bộ phần dư làm tròn (remainder) dồn thẳng về ví chính -> Σ postings ≡ 0 tuyệt đối.
 */
export function buildPaydayAllocationEntry(params: {
  id?: string;
  totalSalary: number;
  incomeCategoryAccountId: string;
  primaryWalletAccountId: string;
  allocations: Array<{ targetAccountId: string; amount: number }>;
  occurredAt: number;
  budgetCycle: string;
  note: string;
  tags?: string[];
  clientRequestId?: string;
}): LedgerEntry {
  const salary = normalizePositiveInt(params.totalSalary);
  const mergedTargets = new Map<string, number>();

  for (const item of params.allocations) {
    const val = Math.round(item.amount);
    if (val <= 0) continue;
    mergedTargets.set(
      item.targetAccountId,
      (mergedTargets.get(item.targetAccountId) ?? 0) + val
    );
  }

  const allocatedSum = Array.from(mergedTargets.values()).reduce(
    (s, v) => s + v,
    0
  );
  if (allocatedSum > salary) {
    throw new Error('Tổng số tiền phân bổ vượt quá tổng lương thực nhận');
  }

  const remainder = salary - allocatedSum;
  if (remainder > 0) {
    mergedTargets.set(
      params.primaryWalletAccountId,
      (mergedTargets.get(params.primaryWalletAccountId) ?? 0) + remainder
    );
  }

  const postings: Posting[] = [
    mkPosting(params.incomeCategoryAccountId, -salary),
    ...Array.from(mergedTargets.entries()).map(([accountId, amt]) =>
      mkPosting(accountId, +amt)
    ),
  ];

  const now = Date.now();
  const entry: LedgerEntry = {
    id: params.id ?? uuidv7(params.occurredAt),
    kind: 'income',
    behavior: 'fixed',
    occurredAt: params.occurredAt,
    budgetCycle: params.budgetCycle,
    note: params.note.trim(),
    tags: params.tags ?? ['#luong'],
    postings,
    metadata: {
      primaryWalletId: params.primaryWalletAccountId,
      primaryCategoryId: params.incomeCategoryAccountId,
      isPaydayAllocation: true,
      clientRequestId: params.clientRequestId,
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}
