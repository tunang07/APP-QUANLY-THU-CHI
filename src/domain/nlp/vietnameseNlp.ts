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

export interface SuggestedSplitItem {
  note: string;
  amount: number;
  categoryAccountId?: string;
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
  /** Gợi ý tách nhiều danh mục khi gặp câu liệt kê nhiều món (VD: "ăn trưa 45k, trà đá 5k") */
  suggestedSplits?: SuggestedSplitItem[];
}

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
 * Từ khóa ngữ cảnh phủ định (Negative Context Window):
 * Số trần 2-3 chữ số đứng sát các từ này TUYỆT ĐỐI không được hiểu thành nghìn đồng!
 */
const NEGATIVE_NUMBER_CONTEXT = new Set([
  'lop', 'lớp', 'quan', 'quận', 'phuong', 'phường', 'tang', 'tầng', 'phong', 'phòng',
  'ngay', 'ngày', 'thang', 'tháng', 'nam', 'năm', 'gio', 'giờ', 'phut', 'phút',
  'giay', 'giây', 'cai', 'cái', 'ly', 'coc', 'cốc', 'nguoi', 'người', 'dua', 'đứa',
  'buoi', 'buổi', 'suat', 'suất', 'cay', 'cây', 'km', 'gb', 'mb', 'tap', 'tập',
  'ban', 'bàn', 'so', 'số', 'nha', 'nhà', 'ngo', 'ngõ', 'lan', 'lần', 'quy', 'quý',
]);

// Bí danh chung chung BỊ CẤM dùng để bắt ví
const BANNED_GENERIC_WALLET_ALIASES = new Set([
  'ví', 'vi', 'tiền', 'tien', 'thẻ', 'the', 'tk', 'tài khoản', 'tai khoan',
]);

/**
 * Stage 1 — Protected Compound Masking (Trị False Positive P1-03):
 * Các cụm chi tiêu chứa từ dễ nhầm với thu nhập ("lương khô", "thưởng thức")
 * được bảo vệ nguyên khối trước khi xét quy tắc thu nhập!
 */
const PROTECTED_EXPENSE_COMPOUNDS = [
  'lương khô',
  'luong kho',
  'thưởng thức',
  'thuong thuc',
  'lương thực',
  'luong thuc',
];

const REFUND_PHRASES = [
  'hoàn tiền', 'hoan tien', 'refund', 'hoàn trả', 'hoan tra', 'trả hàng hoàn tiền',
];

/**
 * Cụm thu nhập có ngữ cảnh rõ ràng (KHÔNG chứa từ đơn 'lương' hay 'thưởng' trần gây bắt nhầm "lương khô" / "thưởng thức"!)
 */
const CONTEXTUAL_INCOME_PHRASES = [
  'nhận lương', 'nhan luong', 'lương tháng', 'luong thang', 'trả lương', 'tra luong',
  'lương công ty', 'luong cong ty', 'lương chính', 'luong chinh', 'tiền lương', 'tien luong',
  'nhận thưởng', 'nhan thuong', 'tiền thưởng', 'tien thuong', 'thưởng tết', 'thuong tet',
  'thưởng dự án', 'thuong du an', 'thưởng kpi', 'thuong kpi', 'thưởng quý', 'thuong quy',
  'phụ cấp', 'phu cap', 'hoa hồng', 'hoa hong',
  'pass đồ', 'pass do', 'bán đồ', 'ban do', 'thanh lý', 'thanh ly',
  'lì xì', 'li xi', 'freelance', 'thu nhập', 'thu nhap', 'cổ tức', 'co tuc',
  'lãi tiết kiệm', 'lai tiet kiem', 'hoàn thuế', 'hoan thue',
];

const AMOUNT_END_BOUNDARY = '(?=\\s|[.,;!?)]|$)';

const EXPLICIT_AMOUNT_PATTERNS: Array<{
  regexFactory: () => RegExp;
  compute: (m: RegExpExecArray) => number;
}> = [
  // "1tr5", "2tr250", "1 củ 5" (BỎ chữ đơn 'm' tránh nhầm "2m vải" -> 2.000.000đ!)
  {
    regexFactory: () =>
      new RegExp(
        `(?:^|[\\s,(])(\\d+)\\s*(?:tr|triệu|trieu|củ|cu)\\s*(\\d{1,6})${AMOUNT_END_BOUNDARY}`,
        'giu'
      ),
    compute: (m) =>
      Number(m[1]) * 1_000_000 + Number(m[2].padEnd(6, '0').slice(0, 6)),
  },
  // "22tr", "1.5tr", "2,5 triệu", "5 củ"
  {
    regexFactory: () =>
      new RegExp(
        `(?:^|[\\s,(])(\\d+(?:[.,]\\d+)?)\\s*(?:tr|triệu|trieu|củ|cu)${AMOUNT_END_BOUNDARY}`,
        'giu'
      ),
    compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 1_000_000),
  },
  // "2 lít", "1.5 xị" (= 100k)
  {
    regexFactory: () =>
      new RegExp(
        `(?:^|[\\s,(])(\\d+(?:[.,]\\d+)?)\\s*(?:lít|lit|xị|xi)${AMOUNT_END_BOUNDARY}`,
        'giu'
      ),
    compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 100_000),
  },
  // "45k", "850k,", "70 nghìn", "35 ngàn", "50 cành"
  {
    regexFactory: () =>
      new RegExp(
        `(?:^|[\\s,(])(\\d+(?:[.,]\\d+)?)\\s*(?:k|nghìn|nghin|ngàn|ngan|ng|cành|canh)${AMOUNT_END_BOUNDARY}`,
        'giu'
      ),
    compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 1_000),
  },
  // Dạng dấu chấm hàng nghìn chuẩn VN: "45.000", "3.000.000đ"
  {
    regexFactory: () =>
      new RegExp(
        `(?:^|[\\s,(])(\\d{1,3}(?:\\.\\d{3})+)\\s*(?:vnđ|vnd|đ|d)?${AMOUNT_END_BOUNDARY}`,
        'giu'
      ),
    compute: (m) => Number(m[1].replace(/\./g, '')),
  },
  // Số nguyên >= 1000: "45000", "120000đ"
  {
    regexFactory: () =>
      new RegExp(
        `(?:^|[\\s,(])(\\d{4,9})\\s*(?:vnđ|vnd|đ|d)?${AMOUNT_END_BOUNDARY}`,
        'giu'
      ),
    compute: (m) => Number(m[1]),
  },
];

/**
 * PIPELINE NLP TIẾNG VIỆT 5 TẦNG TÁI THIẾT KẾ (Trụ cột C — < 2ms):
 * - Stage 1: Unicode NFC + Protected Compound Masking ("lương khô", "thưởng thức") + Dấu câu tự nhiên ("45k,")
 * - Stage 2: Transfer & Wallet Extraction (ưu tiên VietinBank/Agribank + bridgeSet mở rộng có 'ra')
 * - Stage 3: Competitive Longest-Match Scoring giữa Income có ngữ cảnh & Expense
 * - Stage 4: Type-Safe Personal Learner (khóa cứng learnedAcc.type === targetAccountType)
 * - Hỗ trợ gợi ý tách nhiều mục khi nhập câu liệt kê dấu phẩy ("ăn trưa 45k, trà đá 5k")
 */
export function parseVietnameseLedgerInput(params: {
  rawInput: string;
  accounts: LedgerAccount[];
  memory?: NlpMemoryRecord[];
  now?: Date;
  _disableSplitDetect?: boolean;
}): ParsedNlpResult {
  const {
    rawInput,
    accounts,
    memory = [],
    now = new Date(),
    _disableSplitDetect = false,
  } = params;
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

  function findPhraseMatch(
    targetWordsNfc: string[],
    targetWordsAscii: string[],
    allowConsumed = false,
    blockedMask?: boolean[]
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
      if (blockedMask && isRangeConsumed(blockedMask, charStart, charEnd)) {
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
  // STAGE 1: PROTECTED COMPOUND MASKING ("lương khô", "thưởng thức")
  // ===========================================================================
  const protectedExpenseMask = new Array<boolean>(nfcInput.length).fill(false);
  let hasProtectedExpenseCompound = false;
  for (const compound of PROTECTED_EXPENSE_COMPOUNDS) {
    const wn = normalizeUnicodeNfc(compound).toLowerCase().split(' ');
    const wa = stripVietnameseAccents(compound).split(' ');
    const hit = findPhraseMatch(wn, wa, true);
    if (hit) {
      markConsumed(protectedExpenseMask, hit.charStart, hit.charEnd);
      hasProtectedExpenseCompound = true;
    }
  }

  // ===========================================================================
  // STAGE 2: CHUYỂN KHOẢN (từ <VíA> sang/qua/về/ra/-> <VíB>) & HOÀN TIỀN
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

  const transferConnectorRegex =
    /(?:^|\s)(từ|tu|chuyển|chuyen|ck|rút|rut|nạp|nap|sang|qua|vào|vao|về|ve|ra|->|→)(?=\s|$)/i;
  const hasTransferBridge =
    foundWallets.length >= 2 && transferConnectorRegex.test(nfcInput);

  if (hasTransferBridge) {
    kind = 'transfer';
    walletAccountId = foundWallets[0].accountId;
    toWalletAccountId = foundWallets[1].accountId;

    const w0 = foundWallets[0];
    const w1 = foundWallets[1];
    const prevBeforeW0 = tokens[w0.tokenStartIdx - 1];
    if (
      prevBeforeW0 &&
      (prevBeforeW0.ascii === 'tu' || prevBeforeW0.ascii === 'bang')
    ) {
      markConsumed(consumed, prevBeforeW0.start, prevBeforeW0.end);
    }
    // Mở rộng bridgeSet thêm 'ra', 'xuong', 'len' (trị lỗi "rút 500k từ vietinbank ra tiền mặt"!)
    const bridgeSet = new Set([
      'sang', 'qua', 've', 'vao', 'den', 'toi', 'ra', 'xuong', 'len', '->', '→',
    ]);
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

  // Kiểm tra Thu nhập có ngữ cảnh (bỏ qua vùng đã bị Protected Expense Compound che!)
  let hasContextualIncomeSignal = false;
  if (kind === 'expense') {
    for (const phrase of CONTEXTUAL_INCOME_PHRASES) {
      const wn = normalizeUnicodeNfc(phrase).toLowerCase().split(' ');
      const wa = stripVietnameseAccents(phrase).split(' ');
      if (findPhraseMatch(wn, wa, true, protectedExpenseMask)) {
        hasContextualIncomeSignal = true;
        break;
      }
    }
  }

  // ===========================================================================
  // TIÊU THỤ THỜI GIAN TRƯỚC KHI TÌM SỐ TIỀN
  // ===========================================================================
  let dateOffsetDays = 0;

  const timePatterns: Array<{ regex: RegExp; offset?: number }> = [
    { regex: /(?<![\p{L}\p{N}])(hôm kia|hom kia)(?![\p{L}\p{N}])/giu, offset: -2 },
    {
      regex:
        /(?<![\p{L}\p{N}])(hôm qua|hom qua|tối qua|toi qua|trưa qua|trua qua|sáng qua|sang qua)(?![\p{L}\p{N}])/giu,
      offset: -1,
    },
    {
      regex:
        /(?<![\p{L}\p{N}])(hôm nay|hom nay|sáng nay|sang nay|trưa nay|trua nay|tối nay|toi nay)(?![\p{L}\p{N}])/giu,
      offset: 0,
    },
    {
      regex:
        /(?<![\p{L}\p{N}])(?:lúc|luc)?\s*\d{1,2}\s*(?::|h|giờ|gio)\s*\d{0,2}(?![\p{L}\p{N}])/giu,
    },
    {
      regex:
        /(?<![\p{L}\p{N}])\d{1,3}\s*(?:phút|phut|giây|giay|ngày|ngay|tuần|tuan|tháng|thang|năm|nam)(?![\p{L}\p{N}])/giu,
    },
    {
      regex:
        /(?<![\p{L}\p{N}])(?:ngày|ngay)?\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?![\p{L}\p{N}])/giu,
    },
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
  // TRÍCH XUẤT SỐ TIỀN CÓ NGỮ CẢNH & DẤU CÂU TỰ NHIÊN
  // ===========================================================================
  let amount: number | null = null;
  let amountConfidence: 'high' | 'medium' | 'none' = 'none';

  for (const pat of EXPLICIT_AMOUNT_PATTERNS) {
    const rx = pat.regexFactory();
    let m: RegExpExecArray | null;
    while ((m = rx.exec(nfcInput)) !== null) {
      const leadOffset = /^[\s,(]/.test(m[0]) ? 1 : 0;
      const start = m.index + leadOffset;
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
  // STAGE 3 — COMPETITIVE LONGEST-MATCH SCORING (KHÔNG ÉP CỨNG INCOME BẰNG TỪ ĐƠN!)
  // ===========================================================================
  let categoryAccountId: string | undefined;
  let bestCatScore = 0;
  let winningAccountType: 'income' | 'expense' | undefined;

  if (kind !== 'transfer') {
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
          phraseWeight: wordsNfc.length * 10 + cleanNfc.length * 0.25,
        });
      }
    }

    candidatePhrases.sort((a, b) => b.phraseWeight - a.phraseWeight);

    for (const cp of candidatePhrases) {
      if (kind === 'refund' && cp.accountType !== 'expense') continue;

      // Chặn khớp danh mục income bên trong cụm chi tiêu được bảo vệ ("lương khô", "thưởng thức")
      const maskForCandidate =
        cp.accountType === 'income' ? protectedExpenseMask : undefined;
      const hit = findPhraseMatch(
        cp.wordsNfc,
        cp.wordsAscii,
        false,
        maskForCandidate
      );
      if (!hit) continue;

      let affinity = 1.0;
      if (hasContextualIncomeSignal && !hasProtectedExpenseCompound) {
        affinity = cp.accountType === 'income' ? 1.35 : 0.85;
      } else if (hasProtectedExpenseCompound) {
        affinity = cp.accountType === 'expense' ? 1.4 : 0.6;
      } else {
        affinity = cp.accountType === 'expense' ? 1.05 : 1.0;
      }

      const totalScore = cp.phraseWeight * hit.weight * affinity;
      if (totalScore > bestCatScore) {
        bestCatScore = totalScore;
        categoryAccountId = cp.accountId;
        winningAccountType = cp.accountType;
      }
    }

    // Chốt kind nhất quán tuyệt đối với danh mục thắng điểm!
    if (kind !== 'refund') {
      if (winningAccountType === 'income') {
        kind = 'income';
      } else if (winningAccountType === 'expense') {
        kind = 'expense';
      } else if (hasContextualIncomeSignal) {
        kind = 'income';
      }
    }
  }

  // ===========================================================================
  // STAGE 4 — TYPE-SAFE PERSONAL LEARNER (KHÓA CỨNG learnedAcc.type === targetAccountType!)
  // ===========================================================================
  let matchedByMemory = false;
  if (kind !== 'transfer') {
    const targetAccountType = kind === 'income' ? 'income' : 'expense';
    const learned = scorePersonalMemory({
      inputText: nfcInput,
      memory,
      nowMs: now.getTime(),
    });
    if (learned.bestCategoryId && learned.score >= 0.8) {
      const learnedAcc = activeCategories.find(
        (c) => c.id === learned.bestCategoryId && c.type === targetAccountType
      );
      if (learnedAcc) {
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

  // Phát hiện câu liệt kê nhiều món ngăn bằng dấu phẩy / "+" (VD: "ăn trưa 45k, trà đá 5k") để gợi ý Tách danh mục!
  let suggestedSplits: SuggestedSplitItem[] | undefined;
  if (!_disableSplitDetect && kind === 'expense' && /[,;+]/.test(nfcInput)) {
    const rawSegments = nfcInput
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3);
    if (rawSegments.length >= 2) {
      const parsedSegs: SuggestedSplitItem[] = [];
      for (const seg of rawSegments) {
        const sub = parseVietnameseLedgerInput({
          rawInput: seg,
          accounts,
          memory,
          now,
          _disableSplitDetect: true,
        });
        if (sub.amount && sub.amount > 0) {
          parsedSegs.push({
            note: sub.note,
            amount: sub.amount,
            categoryAccountId: sub.categoryAccountId,
          });
        }
      }
      if (parsedSegs.length >= 2) {
        suggestedSplits = parsedSegs;
      }
    }
  }

  // Dựng ghi chú sạch từ các phần chưa bị tiêu thụ
  const noteParts: string[] = [];
  for (const tok of tokens) {
    if (!isRangeConsumed(consumed, tok.start, tok.end)) {
      noteParts.push(tok.raw);
    }
  }
  let cleanNote = noteParts.join(' ').replace(/\s+/g, ' ').trim();

  if (
    kind === 'transfer' &&
    (!cleanNote ||
      /^(?:chuyển|chuyen|ck|chuyển tiền|chuyen tien|rút|rut|rút tiền|rut tien)$/i.test(
        cleanNote
      ))
  ) {
    const fromName = activeWallets.find((w) => w.id === walletAccountId)?.name;
    const toName = activeWallets.find((w) => w.id === toWalletAccountId)?.name;
    const verb = /^(?:rút|rut)/i.test(cleanNote) ? 'Rút tiền' : 'Chuyển';
    cleanNote =
      fromName && toName
        ? `${verb} ${fromName} → ${toName}`
        : 'Chuyển tiền nội bộ';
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
    amount !== null &&
    amountConfidence === 'high' &&
    (categoryAccountId || kind === 'transfer')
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
    suggestedSplits,
  };
}
