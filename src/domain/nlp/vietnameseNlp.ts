import { subDays } from 'date-fns';
import {
  CATEGORY_DEFAULT_BEHAVIOR,
  VIETNAM_BANK_REGISTRY,
} from '@/db/v2/presets';
import type {
  CashflowBehavior,
  EntryKind,
  LedgerAccount,
  NlpMemoryRecord,
} from '@/domain/ledger/types';
import { scorePersonalMemory } from './personalLearner';

export type FieldProvenance = 'default' | 'nlp' | 'history' | 'user';

export interface ProvenanceField<T> {
  value: T;
  source: FieldProvenance;
}

export interface ParsedNlpResult {
  kind: EntryKind;
  behavior: CashflowBehavior;
  amount: number | null;
  categoryAccountId?: string;
  walletAccountId?: string;
  toWalletAccountId?: string;
  note: string;
  tags: string[];
  dateOffsetDays: number;
  occurredAt: number;
  confidence: 'high' | 'medium' | 'low';
  matchedByMemory?: boolean;
}

/**
 * Chuẩn hóa Unicode NFC (tránh lỗi tổ hợp dấu NFD của bộ gõ tiếng Việt iOS!)
 * và tạo bản bỏ dấu ASCII dùng cho track dự phòng (trọng số 0.6).
 */
export function normalizeUnicodeNfc(str: string): string {
  return str.normalize('NFC');
}

export function stripVietnameseAccents(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

interface WordToken {
  raw: string;
  nfcLower: string;
  ascii: string;
  start: number;
  end: number;
}

function tokenizeWithSpans(input: string): WordToken[] {
  const nfc = normalizeUnicodeNfc(input);
  const tokens: WordToken[] = [];
  const regex = /[\p{L}\p{N}_.-]+/gu;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(nfc)) !== null) {
    tokens.push({
      raw: m[0],
      nfcLower: m[0].toLowerCase(),
      ascii: stripVietnameseAccents(m[0]),
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return tokens;
}

function isRangeConsumed(consumed: boolean[], start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    if (consumed[i]) return true;
  }
  return false;
}

function markConsumed(consumed: boolean[], start: number, end: number): void {
  for (let i = Math.max(0, start); i < Math.min(consumed.length, end); i++) {
    consumed[i] = true;
  }
}

/**
 * Từ khóa ngữ cảnh phủ định (Negative Context Window — trị P1-13):
 * Số trần 2-3 chữ số đứng sát các từ này TUYỆT ĐỐI không được hiểu thành nghìn đồng!
 */
const NEGATIVE_NUMBER_CONTEXT = new Set([
  'lop', 'lớp', 'quan', 'quận', 'phuong', 'phường', 'tang', 'tầng', 'phong', 'phòng',
  'ngay', 'ngày', 'thang', 'tháng', 'nam', 'năm', 'gio', 'giờ', 'phut', 'phút',
  'giay', 'giây', 'cai', 'cái', 'ly', 'coc', 'cốc', 'nguoi', 'người', 'dua', 'đứa',
  'buoi', 'buổi', 'suat', 'suất', 'cay', 'cây', 'km', 'gb', 'mb', 'tap', 'tập',
  'ban', 'bàn', 'so', 'số', 'k67', 'k68', 'k69', 'k70', 'nha', 'nhà', 'ngo', 'ngõ',
]);

// Bí danh chung chung BỊ CẤM dùng để bắt ví (trị P1-12!)
const BANNED_GENERIC_WALLET_ALIASES = new Set([
  'ví', 'vi', 'tiền', 'tien', 'thẻ', 'the', 'tk', 'tài khoản', 'tai khoan',
]);

const REFUND_PHRASES = [
  'hoàn tiền', 'hoan tien', 'refund', 'hoàn trả', 'hoan tra', 'trả hàng hoàn tiền',
];

const INCOME_PHRASES = [
  'nhận lương', 'nhan luong', 'lương tháng', 'luong thang', 'lương gia sư',
  'luong gia su', 'lương', 'luong', 'mẹ gửi', 'me gui', 'bố gửi', 'bo gui',
  'ba mẹ gửi', 'gia đình gửi', 'nhà gửi', 'trợ cấp', 'tro cap', 'học bổng',
  'hoc bong', 'tiền thưởng', 'tien thuong', 'thưởng', 'thuong', 'pass đồ',
  'pass do', 'bán đồ', 'ban do', 'thanh lý', 'thanh ly', 'lì xì', 'li xi',
  'freelance', 'thu nhập', 'thu nhap',
];

/**
 * PIPELINE NLP TIẾNG VIỆT 5 TẦNG (HYBRID DETERMINISTIC + PERSONAL LEARNING, < 2ms):
 * - Tầng 1: Unicode NFC + Dual-Track Word-Boundary Tokenization (có dấu 1.0, không dấu 0.6)
 * - Tầng 2: Span Consumption Grammar (Chuyển khoản -> Thời gian -> Số tiền + Negative Context)
 * - Tầng 3: Longest-Match Phrase Matcher (cụm dài tiêu thụ trước cụm ngắn: "nước ép" > "nước")
 * - Tầng 4: Online Personal Learner (bộ nhớ quán quen suy giảm theo thời gian)
 * - Tầng 5: Field Provenance Lock (tích hợp trên QuickAddSheet)
 */
export function parseVietnameseLedgerInput(params: {
  rawInput: string;
  accounts: LedgerAccount[];
  memory?: NlpMemoryRecord[];
  now?: Date;
}): ParsedNlpResult {
  const { rawInput, accounts, memory = [], now = new Date() } = params;
  const nfcInput = normalizeUnicodeNfc(rawInput).trim();

  if (!nfcInput) {
    return {
      kind: 'expense',
      behavior: 'discretionary',
      amount: null,
      note: '',
      tags: [],
      dateOffsetDays: 0,
      occurredAt: now.getTime(),
      confidence: 'low',
    };
  }

  const consumed = new Array<boolean>(nfcInput.length).fill(false);

  // 0. Trích #hashtags và tiêu thụ khoảng vị trí
  const tags: string[] = [];
  const tagRegex = /#([\p{L}\p{N}_-]+)/gu;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRegex.exec(nfcInput)) !== null) {
    tags.push(tagMatch[0].toLowerCase());
    markConsumed(consumed, tagMatch.index, tagMatch.index + tagMatch[0].length);
  }

  const activeWallets = accounts.filter(
    (a) => a.type === 'asset_wallet' && a.archivedAt === null
  );
  const activeCategories = accounts.filter(
    (a) => (a.type === 'expense' || a.type === 'income') && a.archivedAt === null
  );

  // Xây danh sách bí danh Ví (ĐÃ LOẠI BỎ "ví", "tiền", "thẻ"!)
  interface AliasDef {
    accountId: string;
    wordsNfc: string[];
    wordsAscii: string[];
    length: number;
  }

  const walletAliases: AliasDef[] = [];
  for (const w of activeWallets) {
    const preset = VIETNAM_BANK_REGISTRY.find((p) => p.code === w.bankCode);
    const rawSet = new Set<string>([
      w.name,
      ...(w.bankCode ? [w.bankCode] : []),
      ...(preset ? preset.nlpAliases : []),
    ]);

    for (const alias of rawSet) {
      const cleanNfc = normalizeUnicodeNfc(alias).toLowerCase().trim();
      const cleanAscii = stripVietnameseAccents(cleanNfc);
      if (
        !cleanNfc ||
        BANNED_GENERIC_WALLET_ALIASES.has(cleanNfc) ||
        BANNED_GENERIC_WALLET_ALIASES.has(cleanAscii)
      ) {
        continue;
      }
      const wordsNfc = cleanNfc.split(/\s+/);
      const wordsAscii = cleanAscii.split(/\s+/);
      walletAliases.push({
        accountId: w.id,
        wordsNfc,
        wordsAscii,
        length: wordsNfc.length * 100 + cleanNfc.length,
      });
    }
  }
  walletAliases.sort((a, b) => b.length - a.length);

  const tokens = tokenizeWithSpans(nfcInput);

  // Hàm khớp chuỗi từ chính xác theo ranh giới từ (Word-Boundary Phrase Match)
  function findPhraseMatch(
    targetWordsNfc: string[],
    targetWordsAscii: string[],
    allowConsumed = false
  ): {
    tokenStartIdx: number;
    tokenEndIdx: number;
    charStart: number;
    charEnd: number;
    weight: number;
  } | null {
    const len = targetWordsNfc.length;
    if (len === 0 || tokens.length < len) return null;

    let best: {
      tokenStartIdx: number;
      tokenEndIdx: number;
      charStart: number;
      charEnd: number;
      weight: number;
    } | null = null;

    for (let i = 0; i <= tokens.length - len; i++) {
      const charStart = tokens[i].start;
      const charEnd = tokens[i + len - 1].end;
      if (!allowConsumed && isRangeConsumed(consumed, charStart, charEnd)) {
        continue;
      }

      let exactNfc = true;
      let exactAscii = true;
      for (let j = 0; j < len; j++) {
        if (tokens[i + j].nfcLower !== targetWordsNfc[j]) exactNfc = false;
        if (tokens[i + j].ascii !== targetWordsAscii[j]) exactAscii = false;
        if (!exactNfc && !exactAscii) break;
      }

      if (exactNfc) {
        return {
          tokenStartIdx: i,
          tokenEndIdx: i + len - 1,
          charStart,
          charEnd,
          weight: 1.0,
        };
      }
      if (exactAscii && !best) {
        best = {
          tokenStartIdx: i,
          tokenEndIdx: i + len - 1,
          charStart,
          charEnd,
          weight: 0.6,
        };
      }
    }

    return best;
  }

  // ===========================================================================
  // TẦNG 2 — ƯU TIÊN 1: CHUYỂN KHOẢN (từ <VíA> sang/qua/về/-> <VíB>) & HOÀN TIỀN
  // ===========================================================================
  let kind: EntryKind = 'expense';
  let walletAccountId: string | undefined;
  let toWalletAccountId: string | undefined;

  const foundWallets: Array<{
    accountId: string;
    tokenStartIdx: number;
    tokenEndIdx: number;
    charStart: number;
    charEnd: number;
  }> = [];

  for (const wa of walletAliases) {
    const hit = findPhraseMatch(wa.wordsNfc, wa.wordsAscii, false);
    if (hit && !foundWallets.some((f) => f.accountId === wa.accountId)) {
      foundWallets.push({
        accountId: wa.accountId,
        tokenStartIdx: hit.tokenStartIdx,
        tokenEndIdx: hit.tokenEndIdx,
        charStart: hit.charStart,
        charEnd: hit.charEnd,
      });
      markConsumed(consumed, hit.charStart, hit.charEnd);
    }
  }
  foundWallets.sort((a, b) => a.tokenStartIdx - b.tokenStartIdx);

  // Kiểm tra ngữ pháp chuyển khoản rõ ràng: có từ nối sang/qua/về/vào/-> giữa 2 ví
  const transferConnectorRegex =
    /(?:^|\s)(từ|tu|chuyển|chuyen|rút|rut|nạp|nap|sang|qua|vào|vao|về|ve|->|→)(?=\s|$)/i;
  const hasTransferBridge =
    foundWallets.length >= 2 && transferConnectorRegex.test(nfcInput);

  if (hasTransferBridge) {
    kind = 'transfer';
    walletAccountId = foundWallets[0].accountId;
    toWalletAccountId = foundWallets[1].accountId;

    // Mở rộng Span Consumption Tầng 2 (trị P2-2 mà KHÔNG ăn nhầm "Mua sách từ điển"!):
    // Tiêu thụ trọn giới từ cầu nối "từ" đứng ngay trước <VíA> và "sang|qua|về|vào|->" nằm giữa <VíA> và <VíB>
    const w0 = foundWallets[0];
    const w1 = foundWallets[1];
    const prevBeforeW0 = tokens[w0.tokenStartIdx - 1];
    if (prevBeforeW0 && (prevBeforeW0.ascii === 'tu' || prevBeforeW0.ascii === 'bang')) {
      markConsumed(consumed, prevBeforeW0.start, prevBeforeW0.end);
    }
    const bridgeSet = new Set(['sang', 'qua', 've', 'vao', 'den', 'toi', '->', '→']);
    for (let idx = w0.tokenEndIdx + 1; idx < w1.tokenStartIdx; idx++) {
      if (bridgeSet.has(tokens[idx].ascii) || bridgeSet.has(tokens[idx].raw)) {
        markConsumed(consumed, tokens[idx].start, tokens[idx].end);
      }
    }
  } else if (foundWallets.length >= 1) {
    walletAccountId = foundWallets[0].accountId;
    const prevBeforeW0 = tokens[foundWallets[0].tokenStartIdx - 1];
    if (
      prevBeforeW0 &&
      (prevBeforeW0.ascii === 'bang' || prevBeforeW0.ascii === 'qua')
    ) {
      markConsumed(consumed, prevBeforeW0.start, prevBeforeW0.end);
    }
  }

  // Kiểm tra Hoàn tiền (Refund)
  if (kind !== 'transfer') {
    for (const phrase of REFUND_PHRASES) {
      const wn = normalizeUnicodeNfc(phrase).toLowerCase().split(' ');
      const wa = stripVietnameseAccents(phrase).split(' ');
      if (findPhraseMatch(wn, wa, true)) {
        kind = 'refund';
        break;
      }
    }
  }

  // Kiểm tra Thu nhập / Lương / Chu cấp
  if (kind === 'expense') {
    for (const phrase of INCOME_PHRASES) {
      const wn = normalizeUnicodeNfc(phrase).toLowerCase().split(' ');
      const wa = stripVietnameseAccents(phrase).split(' ');
      if (findPhraseMatch(wn, wa, true)) {
        kind = 'income';
        break;
      }
    }
  }

  // ===========================================================================
  // TẦNG 2 — ƯU TIÊN 2: TIÊU THỤ THỜI GIAN TRƯỚC KHI TÌM SỐ TIỀN (TRỊ P1-13!)
  // ===========================================================================
  let dateOffsetDays = 0;

  const timePatterns: Array<{ regex: RegExp; offset?: number }> = [
    { regex: /\b(hôm kia|hom kia)\b/gi, offset: -2 },
    {
      regex: /\b(hôm qua|hom qua|tối qua|toi qua|trưa qua|trua qua|sáng qua|sang qua)\b/gi,
      offset: -1,
    },
    {
      regex: /\b(hôm nay|hom nay|sáng nay|sang nay|trưa nay|trua nay|tối nay|toi nay)\b/gi,
      offset: 0,
    },
    // Tiêu thụ giờ giấc & khoảng thời gian để "15 phút" / "lúc 12:30" không bao giờ thành tiền!
    { regex: /\b(?:lúc|luc)?\s*\d{1,2}\s*(?::|h|giờ|gio)\s*\d{0,2}\b/gi },
    { regex: /\b\d{1,3}\s*(?:phút|phut|giây|giay|ngày|ngay|tuần|tuan|tháng|thang|năm|nam)\b/gi },
    { regex: /\b(?:ngày|ngay)?\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/gi },
  ];

  for (const tp of timePatterns) {
    let m: RegExpExecArray | null;
    while ((m = tp.regex.exec(nfcInput)) !== null) {
      if (!isRangeConsumed(consumed, m.index, m.index + m[0].length)) {
        markConsumed(consumed, m.index, m.index + m[0].length);
        if (tp.offset !== undefined) {
          dateOffsetDays = tp.offset;
        }
      }
    }
  }

  // ===========================================================================
  // TẦNG 2 — ƯU TIÊN 3: TRÍCH XUẤT SỐ TIỀN CÓ NGỮ CẢNH & NEGATIVE CONTEXT WINDOW
  // ===========================================================================
  let amount: number | null = null;
  let amountConfidence: 'high' | 'medium' | 'none' = 'none';

  const explicitAmountPatterns: Array<{
    regex: RegExp;
    compute: (m: RegExpExecArray) => number;
  }> = [
    // "1tr5", "2tr250", "1m5"
    {
      regex: /(?:^|\s)(\d+)\s*(?:tr|triệu|trieu|m|củ|cu)\s*(\d{1,6})(?=\s|$)/gi,
      compute: (m) =>
        Number(m[1]) * 1_000_000 + Number(m[2].padEnd(6, '0').slice(0, 6)),
    },
    // "3tr", "1.5tr", "2,5 triệu", "2 củ"
    {
      regex: /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:tr|triệu|trieu|m|củ|cu)(?=\s|$)/gi,
      compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 1_000_000),
    },
    // "2 lít", "1.5 lit" (tiếng lóng Việt Nam = 100k)
    {
      regex: /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:lít|lit|xị|xi)(?=\s|$)/gi,
      compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 100_000),
    },
    // "45k", "70 nghìn", "35 ngàn", "35ng", "50 cành"
    {
      regex: /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:k|nghìn|nghin|ngàn|ngan|ng|cành|canh)(?=\s|$)/gi,
      compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 1_000),
    },
    // Dạng dấu chấm hàng nghìn chuẩn VN: "45.000", "1.500.000đ"
    {
      regex: /(?:^|\s)(\d{1,3}(?:\.\d{3})+)\s*(?:đ|d|vnd|vnđ)?(?=\s|$)/gi,
      compute: (m) => Number(m[1].replace(/\./g, '')),
    },
    // Số nguyên >= 1000: "45000", "120000đ"
    {
      regex: /(?:^|\s)(\d{4,9})\s*(?:đ|d|vnd|vnđ)?(?=\s|$)/gi,
      compute: (m) => Number(m[1]),
    },
  ];

  for (const pat of explicitAmountPatterns) {
    let m: RegExpExecArray | null;
    while ((m = pat.regex.exec(nfcInput)) !== null) {
      const start = m.index + (m[0].startsWith(' ') ? 1 : 0);
      const end = m.index + m[0].length;
      if (isRangeConsumed(consumed, start, end)) continue;
      const val = pat.compute(m);
      if (val > 0) {
        amount = val;
        amountConfidence = 'high';
        markConsumed(consumed, start, end);
        break;
      }
    }
    if (amount !== null) break;
  }

  // ===========================================================================
  // TẦNG 3 — LONGEST-MATCH PHRASE MATCHER (CỤM DÀI TIÊU THỤ TRƯỚC CỤM NGẮN — P1-11!)
  // ===========================================================================
  let categoryAccountId: string | undefined;
  let bestCatScore = 0;

  if (kind !== 'transfer') {
    const targetAccountType = kind === 'income' ? 'income' : 'expense';
    const candidatePhrases: Array<{
      accountId: string;
      accountType: 'income' | 'expense';
      wordsNfc: string[];
      wordsAscii: string[];
      phraseWeight: number;
    }> = [];

    for (const cat of activeCategories) {
      if (cat.type !== 'income' && cat.type !== 'expense') continue;
      for (const kw of cat.keywords ?? []) {
        const cleanNfc = normalizeUnicodeNfc(kw).toLowerCase().trim();
        const wordsNfc = cleanNfc.split(/\s+/);
        const wordsAscii = stripVietnameseAccents(cleanNfc).split(/\s+/);
        candidatePhrases.push({
          accountId: cat.id,
          accountType: cat.type,
          wordsNfc,
          wordsAscii,
          // Cụm dài hơn luôn có trọng số lớn hơn vượt trội ("nước ép" > "nước")
          phraseWeight: wordsNfc.length * 10 + cleanNfc.length * 0.25,
        });
      }
    }

    // Sắp xếp dài trước ngắn sau!
    candidatePhrases.sort((a, b) => b.phraseWeight - a.phraseWeight);

    for (const cp of candidatePhrases) {
      if (kind === 'refund' && cp.accountType !== 'expense') continue;
      const hit = findPhraseMatch(cp.wordsNfc, cp.wordsAscii, false);
      if (!hit) continue;

      const typeAffinity = cp.accountType === targetAccountType ? 1.25 : 0.85;
      const totalScore = cp.phraseWeight * hit.weight * typeAffinity;

      if (totalScore > bestCatScore) {
        bestCatScore = totalScore;
        categoryAccountId = cp.accountId;
        if (kind === 'expense' && cp.accountType === 'income') {
          kind = 'income';
        }
      }
    }
  }

  // ===========================================================================
  // TẦNG 4 — BỘ NHỚ CÁ NHÂN THÍCH NGHI (ONLINE PERSONAL LEARNER — P1-14!)
  // ===========================================================================
  let matchedByMemory = false;
  if (kind !== 'transfer') {
    const learned = scorePersonalMemory({
      inputText: nfcInput,
      memory,
      nowMs: now.getTime(),
    });
    if (learned.bestCategoryId && learned.score >= 0.8) {
      const learnedAcc = activeCategories.find(
        (c) => c.id === learned.bestCategoryId
      );
      if (learnedAcc) {
        // Nếu từ điển tĩnh chưa khớp chắc hoặc bộ nhớ cá nhân mạnh -> ưu tiên thói quen cá nhân!
        if (!categoryAccountId || learned.score >= 2.2) {
          categoryAccountId = learnedAcc.id;
          matchedByMemory = true;
          if (!walletAccountId && learned.suggestedWalletId) {
            walletAccountId = learned.suggestedWalletId;
          }
        }
      }
    }
  }

  // Fallback số trần 2–3 chữ số (CHỈ khi đã qua Negative Context Window VÀ có ngữ cảnh mua bán!)
  if (amount === null && (walletAccountId || categoryAccountId)) {
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (isRangeConsumed(consumed, tok.start, tok.end)) continue;
      if (!/^\d{2,3}$/.test(tok.raw)) continue;

      const prevAscii = tokens[i - 1]?.ascii ?? '';
      const nextAscii = tokens[i + 1]?.ascii ?? '';
      if (
        NEGATIVE_NUMBER_CONTEXT.has(prevAscii) ||
        NEGATIVE_NUMBER_CONTEXT.has(nextAscii)
      ) {
        continue;
      }

      const val = Number(tok.raw) * 1_000;
      if (val >= 10_000 && val <= 999_000) {
        amount = val;
        amountConfidence = 'medium';
        markConsumed(consumed, tok.start, tok.end);
        break;
      }
    }
  }

  // Dựng ghi chú sạch từ các phần chưa bị tiêu thụ (giữ nguyên dấu tiếng Việt, KHÔNG dùng regex cắt giới từ hậu kỳ!)
  const noteParts: string[] = [];
  for (const tok of tokens) {
    if (!isRangeConsumed(consumed, tok.start, tok.end)) {
      noteParts.push(tok.raw);
    }
  }
  let cleanNote = noteParts.join(' ').replace(/\s+/g, ' ').trim();

  if (
    kind === 'transfer' &&
    (!cleanNote || /^(?:chuyển|chuyen|chuyển tiền|chuyen tien)$/i.test(cleanNote))
  ) {
    const fromName = activeWallets.find((w) => w.id === walletAccountId)?.name;
    const toName = activeWallets.find((w) => w.id === toWalletAccountId)?.name;
    cleanNote =
      fromName && toName ? `Chuyển ${fromName} → ${toName}` : 'Chuyển tiền nội bộ';
  } else if (cleanNote) {
    cleanNote = cleanNote.charAt(0).toUpperCase() + cleanNote.slice(1);
  } else if (categoryAccountId) {
    cleanNote =
      activeCategories.find((c) => c.id === categoryAccountId)?.name ?? '';
  }

  const behavior: CashflowBehavior = categoryAccountId
    ? CATEGORY_DEFAULT_BEHAVIOR[categoryAccountId] ?? 'discretionary'
    : 'discretionary';

  const occurredAt =
    dateOffsetDays === 0
      ? now.getTime()
      : subDays(now, Math.abs(dateOffsetDays)).getTime();

  const confidence: ParsedNlpResult['confidence'] =
    amount !== null && amountConfidence === 'high' && (categoryAccountId || kind === 'transfer')
      ? 'high'
      : amount !== null
        ? 'medium'
        : 'low';

  return {
    kind,
    behavior,
    amount,
    categoryAccountId,
    walletAccountId,
    toWalletAccountId,
    note: cleanNote,
    tags,
    dateOffsetDays,
    occurredAt,
    confidence,
    matchedByMemory,
  };
}
