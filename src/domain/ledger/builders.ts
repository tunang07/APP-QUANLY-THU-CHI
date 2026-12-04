import { assertLedgerEntryInvariant } from './invariants';
import {
  SYSTEM_EQUITY_ADJUSTMENT_ID,
  SYSTEM_EQUITY_OPENING_ID,
  type CashflowBehavior,
  type LedgerEntry,
  type Posting,
} from './types';
import { uuidv7 } from './uuidv7';

function mkPosting(accountId: string, amount: number): Posting {
  return {
    id: uuidv7(),
    accountId,
    amount: Math.round(amount),
  };
}

function normalizePositiveInt(amount: number): number {
  const val = Math.round(Math.abs(amount));
  if (!Number.isSafeInteger(val) || val <= 0) {
    throw new Error('Số tiền phải là số nguyên dương VND (> 0)');
  }
  return val;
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
}): LedgerEntry {
  if (params.fromAccountId === params.toAccountId) {
    throw new Error('Tài khoản nguồn và đích không được trùng nhau');
  }
  const amt = normalizePositiveInt(params.amount);
  const now = Date.now();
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
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Ghi nợ 1-1 (Cho vay hoặc Đi vay) — Triệt tiêu hoàn toàn P0-3!
 * - direction = 'lent': Ví giảm -amt, PhảiThu (receivable) tăng +amt
 * - direction = 'borrowed': Ví tăng +amt, PhảiTrả (payable) ghi -amt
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
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Chia hóa đơn nhóm trong ĐÚNG 1 LedgerEntry đa bút toán (Triệt tiêu P1-7!):
 * Ví giảm -tổngBill, Danh mục tự chọn ghi +phầnMình, mỗi tài khoản PhảiThu:Bạn ghi +phầnBạn!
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
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}

/**
 * Thu nợ hoặc Trả nợ — hỗ trợ trả từng phần vô hạn lần (Triệt tiêu P0-3 & P1-7!)
 * - direction = 'collect' (Bạn trả mình): Ví tăng +amt, PhảiThu giảm -amt
 * - direction = 'repay' (Mình trả bạn): Ví giảm -amt, PhảiTrả tăng +amt (tiến về 0)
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
  deltaAmount: number; // Dương nếu thực tế > sổ, Âm nếu thực tế < sổ
  isOpening?: boolean;
  occurredAt: number;
  budgetCycle: string;
  note: string;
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
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  assertLedgerEntryInvariant(entry);
  return entry;
}
