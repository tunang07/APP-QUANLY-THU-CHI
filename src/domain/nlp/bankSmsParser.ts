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
 * Kiểm tra xem văn bản Clipboard có mang chữ ký `[VIBEVÍ]` từ iOS Shortcut không (P0-1 Offline)
 */
export function extractSignedShortcutText(clipboardText: string): string | null {
  const nfc = normalizeUnicodeNfc(clipboardText).trim();
  if (nfc.toUpperCase().startsWith(SHORTCUT_CLIPBOARD_PREFIX)) {
    return nfc.slice(SHORTCUT_CLIPBOARD_PREFIX.length).trim();
  }
  return null;
}

/**
 * Regex Parser 0ms cho Thông báo Biến động Số dư Ngân hàng & Ví điện tử Việt Nam:
 * Hỗ trợ: Vietcombank, MB Bank, Techcombank, BIDV, TPBank, MoMo.
 * Ví dụ:
 * - "SD TK 1029384756 -45,000VND luc 12:30. ND: HIGHLANDS COFFEE"
 * - "TK 098xxx|GD: +2,200,000VND 05/12|ND: LUONG GIA SU"
 * - "Bạn vừa thanh toán 35.000đ cho Cơm Tấm Phúc Lộc Thọ qua MoMo"
 */
export function parseVietnameseBankNotification(
  rawText: string,
  accounts: LedgerAccount[]
): ParsedBankNotification | null {
  const text = normalizeUnicodeNfc(rawText).trim();
  if (text.length < 10) return null;

  const wallets = accounts.filter(
    (a) => a.type === 'asset_wallet' && a.archivedAt === null
  );

  // Nhận diện ngân hàng theo đặc trưng thông báo
  let bankCode: string | undefined;
  let bankLabel = 'Ngân hàng';

  if (/\b(?:vcb|vietcombank|sd tk)\b/i.test(text)) {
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

  // Bắt số tiền có dấu +/- hoặc từ khóa thanh toán / nhận tiền
  const signedAmountMatch = /([+-])\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,9})\s*(?:vnd|vnđ|đ|d)?/i.exec(
    text
  );
  const momoAmountMatch =
    /(?:thanh toán|chuyển|trả|nhận được|nhận)\s+(\d{1,3}(?:[.,]\d{3})+|\d{4,9})\s*(?:vnd|vnđ|đ|d)/i.exec(
      text
    );

  let amount = 0;
  let kind: EntryKind = 'expense';

  if (signedAmountMatch) {
    kind = signedAmountMatch[1] === '+' ? 'income' : 'expense';
    amount = Number(signedAmountMatch[2].replace(/[.,]/g, ''));
  } else if (momoAmountMatch) {
    kind = /nhận/i.test(momoAmountMatch[0]) ? 'income' : 'expense';
    amount = Number(momoAmountMatch[1].replace(/[.,]/g, ''));
  } else {
    return null;
  }

  if (!Number.isSafeInteger(amount) || amount <= 0) return null;

  // Tách nội dung giao dịch (ND: ... / Noi dung: ... / cho ...)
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

  // Chạy qua NLP để đoán danh mục từ nội dung ND (VD: "HIGHLANDS COFFEE" -> Trà sữa & Cà phê!)
  const nlpHint = parseVietnameseLedgerInput({
    rawInput: extractedNote || text,
    accounts,
  });

  const walletAccountId =
    wallets.find((w) => w.bankCode === bankCode)?.id ?? wallets[0]?.id;

  return {
    matched: true,
    bankLabel,
    kind: nlpHint.kind === 'refund' ? 'refund' : kind,
    amount,
    walletAccountId,
    categoryAccountId: nlpHint.categoryAccountId,
    note: extractedNote || `${bankLabel} (${kind === 'income' ? 'Nhận tiền' : 'Thanh toán'})`,
  };
}
