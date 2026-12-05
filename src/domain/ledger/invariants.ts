import {
  isQuickAddEntryKind,
  type AccountType,
  type EntryKind,
  type LedgerAccount,
  type LedgerEntry,
  type Posting,
} from './types';

export interface DerivedLedgerState {
  accountBalances: Map<string, number>;      // Số dư trực tiếp của mọi tài khoản
  walletBankTotals: Map<string, number>;     // Số dư thực trên App ngân hàng = Ví + Tổng Hũ con
  walletAvailableTotals: Map<string, number>;// Số dư khả dụng tự do tiêu = Balance(Ví)
  liquidUnallocatedCash: number;             // Tiền mặt / Ngân hàng / Ví ĐT khả dụng thực tế (không tính thẻ tín dụng âm & hũ đã khoanh)
  creditCardObligationReserve: number;       // Tổng nghĩa vụ dư nợ thẻ tín dụng / ví trả sau cần thanh toán (>= 0)
  totalWalletAssets: number;                 // Tổng các ví (đã trừ nợ trả sau âm)
  totalEnvelopes: number;                    // Tổng các hũ tích lũy
  totalReceivables: number;                  // Tổng bạn bè đang nợ mình (>= 0)
  totalPayables: number;                     // Tổng mình đang nợ bạn bè (>= 0, hiển thị dương)
  netWorth: number;                          // Tài sản ròng = Ví + Hũ + Phải thu - Phải trả
  accountingBalanceCheck: number;            // Phải LUÔN === 0 (Bất biến kế toán kép)
}

/**
 * Lỗi vi phạm ranh giới nhóm kế toán khi cập nhật bút toán (Phòng thủ Lớp 2 — Runtime Hard Guard)
 */
export class LedgerKindMutationError extends Error {
  readonly prevKind: EntryKind;
  readonly nextKind: EntryKind;

  constructor(prevKind: EntryKind, nextKind: EntryKind, detail?: string) {
    super(
      detail ??
        `Không thể đổi trực tiếp loại giao dịch (${prevKind} → ${nextKind}). Hãy xóa và tạo mới ở đúng mục.`
    );
    this.name = 'LedgerKindMutationError';
    this.prevKind = prevKind;
    this.nextKind = nextKind;
  }
}

/**
 * Rào chắn Domain Repository (mức `kind`): cấm tuyệt đối đột biến `kind` vượt ranh giới nhóm kế toán
 */
export function assertValidKindTransition(
  prevKind: EntryKind,
  nextKind: EntryKind
): void {
  if (prevKind === nextKind) return;

  const prevIsQuick = isQuickAddEntryKind(prevKind);
  const nextIsQuick = isQuickAddEntryKind(nextKind);

  if (prevIsQuick !== nextIsQuick) {
    throw new LedgerKindMutationError(prevKind, nextKind);
  }

  if (!prevIsQuick) {
    throw new LedgerKindMutationError(prevKind, nextKind);
  }
}

function hasEnvelopePosting(
  entry: LedgerEntry,
  accountMap?: ReadonlyMap<string, LedgerAccount>
): boolean {
  if (entry.metadata?.isEnvelopeTransfer) return true;
  if (!accountMap) {
    return entry.postings.some((p) => p.accountId.startsWith('env_'));
  }
  return entry.postings.some(
    (p) => accountMap.get(p.accountId)?.type === 'asset_envelope'
  );
}

/**
 * Rào chắn Domain Repository toàn diện khi cập nhật bút toán (Chặn triệt để P0-01 & đột biến cấu trúc):
 * - Cấm đổi kind vượt ranh giới kế toán
 * - Cấm đổi bút toán Phân bổ lương đa dòng (Payday Allocation) sang loại khác (expense/transfer/refund)
 * - Cấm đổi bút toán Nạp/Rút Hũ (asset_envelope <-> asset_wallet) thành chuyển khoản ví thường (wallet <-> wallet) và ngược lại
 * - Cấm đổi bút toán Tất toán thẻ tín dụng sang loại khác
 */
export function assertValidLedgerMutation(
  prevEntry: LedgerEntry,
  nextEntry: LedgerEntry,
  accountMap?: ReadonlyMap<string, LedgerAccount>
): void {
  assertValidKindTransition(prevEntry.kind, nextEntry.kind);

  const prevIsPayday =
    Boolean(prevEntry.metadata?.isPaydayAllocation) ||
    (prevEntry.kind === 'income' && prevEntry.postings.length > 2);
  if (prevIsPayday && nextEntry.kind !== 'income') {
    throw new LedgerKindMutationError(
      prevEntry.kind,
      nextEntry.kind,
      'Không thể đổi giao dịch phân bổ lương sang loại giao dịch khác.'
    );
  }

  if (prevEntry.metadata?.isCreditSettlement && nextEntry.kind !== 'transfer') {
    throw new LedgerKindMutationError(
      prevEntry.kind,
      nextEntry.kind,
      'Không thể đổi giao dịch thanh toán thẻ tín dụng sang loại khác.'
    );
  }

  const prevHasEnv = hasEnvelopePosting(prevEntry, accountMap);
  const nextHasEnv = hasEnvelopePosting(nextEntry, accountMap);
  if (prevEntry.kind === 'transfer' && prevHasEnv !== nextHasEnv) {
    throw new LedgerKindMutationError(
      prevEntry.kind,
      nextEntry.kind,
      'Không thể đổi giao dịch nạp/rút quỹ tiết kiệm thành chuyển ví thông thường.'
    );
  }
}

/**
 * Kiểm tra bất biến cốt lõi của Sổ cái Kép trước khi ghi xuống DB:
 * 1. Tối thiểu 2 postings và tối thiểu 2 tài khoản phân biệt (chặn tự chuyển cùng ví)
 * 2. Mọi posting.amount là số nguyên VND khác 0 (Number.isSafeInteger && !== 0)
 * 3. Tổng postings === 0 tuyệt đối
 * 4. (Khi có accountMap) Mọi accountId tồn tại & loại tài khoản khớp với entry.kind
 */
export function assertLedgerEntryInvariant(
  entry: LedgerEntry,
  accountMap?: ReadonlyMap<string, LedgerAccount>
): void {
  if (!entry.id) {
    throw new Error('Giao dịch thiếu mã định danh');
  }
  if (!Array.isArray(entry.postings) || entry.postings.length < 2) {
    throw new Error(`Giao dịch ${entry.id} cần tối thiểu 2 dòng đối ứng`);
  }

  let sum = 0;
  const distinctAccounts = new Set<string>();

  for (const p of entry.postings) {
    if (!p.accountId) {
      throw new Error(`Thiếu tài khoản trong giao dịch ${entry.id}`);
    }
    if (!Number.isSafeInteger(p.amount)) {
      throw new Error(`Số tiền phải là số nguyên VND (${p.amount})`);
    }
    if (p.amount === 0) {
      throw new Error('Số tiền trong giao dịch phải khác 0đ');
    }
    distinctAccounts.add(p.accountId);
    sum += p.amount;
  }

  if (distinctAccounts.size < 2) {
    throw new Error(
      `Giao dịch ${entry.id} chỉ có 1 tài khoản duy nhất (không thể chuyển sang cùng một ví)`
    );
  }

  if (sum !== 0) {
    throw new Error(
      `Giao dịch ${entry.id} chưa cân đối dòng tiền (chênh lệch ${sum}đ)`
    );
  }

  if (
    (entry.kind === 'expense' ||
      entry.kind === 'income' ||
      entry.kind === 'refund') &&
    !entry.behavior
  ) {
    throw new Error(
      `Giao dịch ${entry.id} loại ${entry.kind} cần có phân nhóm chi tiêu`
    );
  }

  // Kiểm tra tương thích khóa ngoại & loại tài khoản
  if (accountMap) {
    const types: AccountType[] = [];
    for (const p of entry.postings) {
      const acc = accountMap.get(p.accountId);
      if (!acc) {
        throw new Error(
          `Giao dịch ${entry.id} tham chiếu tài khoản không tồn tại: ${p.accountId}`
        );
      }
      types.push(acc.type);
    }

    if (entry.kind === 'expense') {
      if (!types.includes('expense')) {
        throw new Error(`Giao dịch chi tiêu ${entry.id} thiếu danh mục chi`);
      }
      if (types.includes('income')) {
        throw new Error(`Giao dịch chi tiêu ${entry.id} không thể chứa danh mục thu`);
      }
    } else if (entry.kind === 'income') {
      if (!types.includes('income')) {
        throw new Error(`Giao dịch thu nhập ${entry.id} thiếu danh mục thu`);
      }
      if (types.includes('expense')) {
        throw new Error(`Giao dịch thu nhập ${entry.id} không thể chứa danh mục chi`);
      }
    } else if (entry.kind === 'refund') {
      if (!types.includes('expense')) {
        throw new Error(`Giao dịch hoàn tiền ${entry.id} cần gắn với một danh mục chi`);
      }
    } else if (entry.kind === 'transfer') {
      const invalidTransferType = types.some(
        (t) => t !== 'asset_wallet' && t !== 'asset_envelope'
      );
      if (invalidTransferType) {
        throw new Error(
          `Giao dịch chuyển tiền ${entry.id} chỉ thực hiện giữa Ví và Quỹ tiết kiệm`
        );
      }
    }
  }
}

export function isBalancedPostings(postings: Posting[]): boolean {
  if (postings.length < 2) return false;
  let sum = 0;
  const accounts = new Set<string>();
  for (const p of postings) {
    if (!Number.isSafeInteger(p.amount) || p.amount === 0) return false;
    accounts.add(p.accountId);
    sum += p.amount;
  }
  return sum === 0 && accounts.size >= 2;
}

/**
 * Tính toán toàn bộ số dư, dự phòng nghĩa vụ thẻ tín dụng & tài sản ròng trực tiếp trong RAM
 * (< 1ms cho 5.000+ bút toán). Tuyệt đối KHÔNG dùng Delta Balance (0% trôi số dư).
 */
export function deriveLedgerBalances(
  accounts: LedgerAccount[],
  entries: LedgerEntry[]
): DerivedLedgerState {
  const accountBalances = new Map<string, number>();

  for (const acc of accounts) {
    accountBalances.set(acc.id, 0);
  }

  let globalPostingChecksum = 0;

  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    for (const p of entry.postings) {
      globalPostingChecksum += p.amount;
      accountBalances.set(
        p.accountId,
        (accountBalances.get(p.accountId) ?? 0) + p.amount
      );
    }
  }

  const envelopeSumByParent = new Map<string, number>();
  let totalWalletAssets = 0;
  let liquidUnallocatedCash = 0;
  let creditCardObligationReserve = 0;
  let totalEnvelopes = 0;
  let totalReceivables = 0;
  let totalPayables = 0;

  for (const acc of accounts) {
    const bal = accountBalances.get(acc.id) ?? 0;

    if (acc.type === 'asset_envelope') {
      if (!acc.isExcludedFromTotal) totalEnvelopes += bal;
      if (acc.parentWalletId) {
        envelopeSumByParent.set(
          acc.parentWalletId,
          (envelopeSumByParent.get(acc.parentWalletId) ?? 0) + bal
        );
      }
    } else if (acc.type === 'asset_wallet') {
      if (!acc.isExcludedFromTotal) {
        totalWalletAssets += bal;
        if (acc.walletSubType === 'credit') {
          if (bal < 0) {
            creditCardObligationReserve += Math.abs(bal);
          }
        } else {
          liquidUnallocatedCash += bal;
        }
      }
    } else if (acc.type === 'receivable') {
      if (bal > 0) totalReceivables += bal;
      else if (bal < 0) totalPayables += Math.abs(bal);
    } else if (acc.type === 'payable') {
      if (bal < 0) totalPayables += Math.abs(bal);
      else if (bal > 0) totalReceivables += bal;
    }
  }

  const walletAvailableTotals = new Map<string, number>();
  const walletBankTotals = new Map<string, number>();

  for (const acc of accounts) {
    if (acc.type !== 'asset_wallet') continue;
    const freeBal = accountBalances.get(acc.id) ?? 0;
    const lockedInEnvelopes = envelopeSumByParent.get(acc.id) ?? 0;
    walletAvailableTotals.set(acc.id, freeBal);
    walletBankTotals.set(acc.id, freeBal + lockedInEnvelopes);
  }

  const netWorth =
    totalWalletAssets + totalEnvelopes + totalReceivables - totalPayables;

  return {
    accountBalances,
    walletBankTotals,
    walletAvailableTotals,
    liquidUnallocatedCash,
    creditCardObligationReserve,
    totalWalletAssets,
    totalEnvelopes,
    totalReceivables,
    totalPayables,
    netWorth,
    accountingBalanceCheck: globalPostingChecksum,
  };
}
