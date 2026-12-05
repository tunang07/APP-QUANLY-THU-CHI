import type { EntryKind, LedgerAccount } from '@/domain/ledger/types';
import { normalizeUnicodeNfc, parseVietnameseLedgerInput } from './vietnameseNlp';

export interface ParsedBankNotification {
  matched: boolean;
  bankLabel: string;
  kind: EntryKind;
  amount: number;
  walletAccountId?: string;
  categoryAccountId?: string;
  note: string;
}

export const SHORTCUT_CLIPBOARD_PREFIX = '[VIBEVÍ]';

/**
 * Kiểm tra xem văn bản Clipboard có mang chữ ký `[VIBEVÍ]` từ iOS Shortcut không
 */
export function extractSignedShortcutText(clipboardText: string): string | null {
  const nfc = normalizeUnicodeNfc(clipboardText).trim();
  if (nfc.toUpperCase().startsWith(SHORTCUT_CLIPBOARD_PREFIX)) {
    return nfc.slice(SHORTCUT_CLIPBOARD_PREFIX.length).trim();
  }
  return null;
}

const ACTIVE_TRANSFER_SYNTAX =
  /(?:^|\s)(?:chuyển|chuyen|ck|rút|rut|nạp|nap)\b.*(?:từ|tu|sang|qua|về|ve|vào|vao|ra|->|→)/i;

const BANK_SMS_SIGNATURE =
  /(?:\b(?:SD|TK|GD|ND|Ref|Content)\s*[:|]|\b(?:So tien GD|Noi dung|Nội dung|SD TK|VietinBank iPay|Agribank Plus|SmartBanking)\b|(?:bạn vừa|ban vua)\s+(?:thanh toán|nhan duoc|nhận được)|[+-]\s*\d{1,3}(?:[.,]\d{3})+)/i;

/**
 * Stage 0 — Channel Routing (Trị triệt để P1-03!):
 * Chỉ kích hoạt bộ tách SMS ngân hàng khi:
 * - Người dùng bấm nút "Dán" (fromPaste = true) HOẶC
 * - Chuỗi dài >= 28 ký tự có chữ ký thông báo ngân hàng thật (`SD:`, `TK`, `GD:`, `ND:`, `+/- số có dấu phân cách`)
 * - VÀ TUYỆT ĐỐI KHÔNG khớp cú pháp chuyển khoản chủ động (`chuyển 3.000.000đ từ vietinbank sang agribank`).
 */
export function looksLikeBankSmsNotification(
  rawText: string,
  fromPaste = false
): boolean {
  const text = normalizeUnicodeNfc(rawText).trim();
  if (text.length < 10) return false;
  if (ACTIVE_TRANSFER_SYNTAX.test(text) && !BANK_SMS_SIGNATURE.test(text)) {
    return false;
  }
  if (fromPaste) {
    return !ACTIVE_TRANSFER_SYNTAX.test(text);
  }
  if (text.length < 28) return false;
  return BANK_SMS_SIGNATURE.test(text) && !ACTIVE_TRANSFER_SYNTAX.test(text);
}

/**
 * Regex Parser 0ms cho Thông báo Biến động Số dư 8 Ngân hàng & Ví điện tử Việt Nam:
 * Hỗ trợ: VietinBank (iPay), Agribank (Agribank Plus), Vietcombank, MB Bank, Techcombank, BIDV, TPBank, MoMo.
 */
export function parseVietnameseBankNotification(
  rawText: string,
  accounts: LedgerAccount[],
  options: { fromPaste?: boolean } = {}
): ParsedBankNotification | null {
  const text = normalizeUnicodeNfc(rawText).trim();
  if (!looksLikeBankSmsNotification(text, options.fromPaste)) {
    return null;
  }

  const wallets = accounts.filter(
    (a) => a.type === 'asset_wallet' && a.archivedAt === null
  );

  let bankCode: string | undefined;
  let bankLabel = 'Ngân hàng';

  if (/\b(?:vietinbank|viettinbank|ipay|vietin|vtb)\b/i.test(text)) {
    bankCode = 'VTB';
    bankLabel = 'VietinBank';
  } else if (/\b(?:agribank|agri|agb)\b/i.test(text)) {
    bankCode = 'AGB';
    bankLabel = 'Agribank';
  } else if (/\b(?:vcb|vietcombank|sd tk)\b/i.test(text)) {
    bankCode = 'VCB';
    bankLabel = 'Vietcombank';
  } else if (/(?:\bmb\s*bank\b|\bmbbank\b|\btk\s+\d+x*\s*\|\s*gd:)/i.test(text)) {
    bankCode = 'MB';
    bankLabel = 'MB Bank';
  } else if (/\b(?:techcombank|tcb|so tien gd)\b/i.test(text)) {
    bankCode = 'TCB';
    bankLabel = 'Techcombank';
  } else if (/\b(?:bidv|smartbanking)\b/i.test(text)) {
    bankCode = 'BIDV';
    bankLabel = 'BIDV';
  } else if (/\b(?:tpbank|tpb)\b/i.test(text)) {
    bankCode = 'TPB';
    bankLabel = 'TPBank';
  } else if (/\bmomo\b/i.test(text)) {
    bankCode = 'MOMO';
    bankLabel = 'MoMo';
  }

  // Nếu không phải từ nút Dán, bắt buộc phải nhận diện được tên ngân hàng/ví!
  if (!bankCode && !options.fromPaste) {
    return null;
  }

  const signedAmountMatch =
    /([+-])\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,9})\s*(?:vnd|vnđ|đ|d)?/i.exec(text);
  const momoAmountMatch =
    /(?:thanh toán|chuyển|trả|nhận được|nhận)\s+(\d{1,3}(?:[.,]\d{3})+|\d{4,9})\s*(?:vnd|vnđ|đ|d)/i.exec(
      text
    );

  let amount = 0;
  let kind: EntryKind = 'expense';

  if (signedAmountMatch) {
    kind = signedAmountMatch[1] === '+' ? 'income' : 'expense';
    amount = Number(signedAmountMatch[2].replace(/[.,]/g, ''));
  } else if (momoAmountMatch && bankCode) {
    kind = /nhận/i.test(momoAmountMatch[0]) ? 'income' : 'expense';
    amount = Number(momoAmountMatch[1].replace(/[.,]/g, ''));
  } else {
    return null;
  }

  if (!Number.isSafeInteger(amount) || amount <= 0) return null;

  let extractedNote = '';
  const ndMatch =
    /(?:ND|Nội dung|Noi dung|Ref|Content)\s*[:\-]\s*([^|\n]+)/i.exec(text) ??
    /(?:cho|tại|tai)\s+([^.,\n]{3,50})/i.exec(text);

  if (ndMatch?.[1]) {
    extractedNote = ndMatch[1]
      .replace(/SD\s*[:\s]*[\d.,]+\s*(?:vnd|đ)?/gi, '')
      .trim()
      .slice(0, 60);
  }

  const nlpHint = parseVietnameseLedgerInput({
    rawInput: extractedNote || text,
    accounts,
  });

  const resolvedKind: EntryKind = nlpHint.kind === 'refund' ? 'refund' : kind;
  const targetCatType = resolvedKind === 'income' ? 'income' : 'expense';
  const matchedCat = accounts.find(
    (a) => a.id === nlpHint.categoryAccountId && a.type === targetCatType
  );

  const walletAccountId =
    wallets.find((w) => w.bankCode === bankCode)?.id ?? wallets[0]?.id;

  return {
    matched: true,
    bankLabel,
    kind: resolvedKind,
    amount,
    walletAccountId,
    categoryAccountId: matchedCat?.id,
    note:
      extractedNote ||
      `${bankLabel} (${kind === 'income' ? 'Nhận tiền' : 'Thanh toán'})`,
  };
}
