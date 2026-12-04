import { subDays } from 'date-fns';
import { VIETNAM_BANK_PRESETS } from '@/db/defaults';
import type { Category, TransactionType, Wallet } from '@/db/schema';

export interface ParsedVietnameseEntry {
  type: TransactionType;
  amount: number | null;
  categoryId?: string;
  walletId?: string;
  toWalletId?: string;
  note: string;
  tags: string[];
  dateOffsetDays: number; // 0 = hôm nay, -1 = hôm qua, -2 = hôm kia
  dateTimestamp: number;
  confidence: 'high' | 'medium' | 'low';
}

/**
 * Chuẩn hóa chuỗi tiếng Việt bỏ dấu để hỗ trợ cả gõ tắt không dấu
 * VD: "an pho bo 45k tien mat" -> khớp chính xác với "Ăn uống" & "Tiền mặt"
 */
export function stripVietnameseAccents(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

const INCOME_TRIGGER_WORDS = [
  'mẹ gửi', 'bố gửi', 'ba mẹ', 'gia đình gửi', 'nhà gửi', 'trợ cấp',
  'lương', 'gia sư', 'part-time', 'parttime', 'làm thêm', 'thưởng',
  'học bổng', 'pass đồ', 'bán lại', 'thanh lý', 'hoàn tiền', 'cashback',
  'lì xì', 'được cho', 'thu nhập', 'nhận tiền',
];

const TRANSFER_TRIGGER_WORDS = [
  'chuyển khoản sang', 'chuyển sang', 'chuyển từ', 'nạp vào',
  'nạp ví', 'rút tiền', 'rút atm',
];

/**
 * Zero-API Offline Vietnamese NLP Parser (0ms latency, 100% trên trình duyệt):
 * Ví dụ:
 * - "ăn phở bò 45k momo" -> expense | 45.000đ | Ăn uống | MoMo | "Ăn phở bò"
 * - "đổ xăng 70k tiền mặt" -> expense | 70.000đ | Di chuyển | Tiền mặt | "Đổ xăng"
 * - "mẹ gửi 3tr vcb" -> income | 3.000.000đ | Gia đình chu cấp | Vietcombank | "Mẹ gửi"
 * - "lương gia sư 1tr5 mb hôm qua" -> income | 1.500.000đ | Lương Gia sư | MB Bank | hôm qua
 * - "nạp ví 500k từ vcb sang momo" -> transfer | 500.000đ | VCB -> MoMo
 */
export function parseVietnameseQuickInput(
  rawInput: string,
  wallets: Wallet[],
  categories: Category[],
  now = new Date()
): ParsedVietnameseEntry {
  let working = rawInput.trim();
  if (!working) {
    return {
      type: 'expense',
      amount: null,
      note: '',
      tags: [],
      dateOffsetDays: 0,
      dateTimestamp: now.getTime(),
      confidence: 'low',
    };
  }

  // 1. Tách #hashtags (VD: #anvat, #hocnhom)
  const tags: string[] = [];
  working = working.replace(/#([\p{L}\p{N}_-]+)/gu, (full) => {
    tags.push(full.toLowerCase());
    return ' ';
  });

  // 2. Bắt mốc thời gian tương đối ("hôm qua", "tối qua", "hôm kia")
  let dateOffsetDays = 0;
  const normalizedFull = stripVietnameseAccents(working);
  if (/\b(hom kia)\b/.test(normalizedFull)) {
    dateOffsetDays = -2;
    working = working.replace(/\b(hôm kia|hom kia)\b/gi, ' ');
  } else if (/\b(hom qua|toi qua|trua qua|sang qua)\b/.test(normalizedFull)) {
    dateOffsetDays = -1;
    working = working.replace(
      /\b(hôm qua|hom qua|tối qua|toi qua|trưa qua|trua qua|sáng qua|sang qua)\b/gi,
      ' '
    );
  } else if (/\b(hom nay|sang nay|trua nay|toi nay)\b/.test(normalizedFull)) {
    dateOffsetDays = 0;
    working = working.replace(
      /\b(hôm nay|hom nay|sáng nay|sang nay|trưa nay|trua nay|tối nay|toi nay)\b/gi,
      ' '
    );
  }

  // 3. Trích xuất Số tiền Tiếng Việt (1tr5, 3,5tr, 45k, 70 nghìn, 150.000đ, 50000...)
  let amount: number | null = null;
  let matchedAmountToken = '';

  const amountPatterns: Array<{
    regex: RegExp;
    compute: (m: RegExpExecArray) => number;
  }> = [
    // Dạng "1tr5", "2tr250", "1m5"
    {
      regex: /(?:^|\s)(\d+)\s*(?:tr|triệu|trieu|m|củ|cu)\s*(\d{1,6})(?=\s|$)/i,
      compute: (m) => {
        const millions = Number(m[1]) * 1_000_000;
        const frac = Number(m[2].padEnd(6, '0').slice(0, 6));
        return millions + frac;
      },
    },
    // Dạng "3tr", "1.5tr", "1,5 triệu", "2 củ"
    {
      regex: /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:tr|triệu|trieu|m|củ|cu)(?=\s|$)/i,
      compute: (m) =>
        Math.round(Number(m[1].replace(',', '.')) * 1_000_000),
    },
    // Dạng "45k", "70k", "35 nghìn", "35 ngàn", "35ng"
    {
      regex: /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:k|nghìn|nghin|ngàn|ngan|ng|cành|canh)(?=\s|$)/i,
      compute: (m) => Math.round(Number(m[1].replace(',', '.')) * 1_000),
    },
    // Dạng có dấu chấm phân cách hàng nghìn chuẩn VN: "45.000", "1.500.000đ"
    {
      regex: /(?:^|\s)(\d{1,3}(?:\.\d{3})+)\s*(?:đ|d|vnd|vnđ)?(?=\s|$)/i,
      compute: (m) => Number(m[1].replace(/\./g, '')),
    },
    // Số nguyên >= 1000 (VD: "45000", "120000đ")
    {
      regex: /(?:^|\s)(\d{4,9})\s*(?:đ|d|vnd|vnđ)?(?=\s|$)/i,
      compute: (m) => Number(m[1]),
    },
    // Số ngắn 1-3 chữ số ở cuối hoặc giữa câu (VD: "cơm tấm 35 momo" -> 35.000đ, tránh nhầm "4G" hoặc "lớp 9")
    {
      regex: /(?:^|\s)(\d{2,3})(?=\s|$)/,
      compute: (m) => Number(m[1]) * 1_000,
    },
  ];

  for (const pat of amountPatterns) {
    const match = pat.regex.exec(working);
    if (match) {
      const val = pat.compute(match);
      if (val > 0) {
        amount = val;
        matchedAmountToken = match[0].trim();
        working =
          working.slice(0, match.index) +
          ' ' +
          working.slice(match.index + match[0].length);
        break;
      }
    }
  }

  // 4. Nhận diện Ví nguồn & Ví đích (hỗ trợ cả chuyển khoản "từ X sang Y")
  const walletAliasEntries: Array<{
    walletId: string;
    alias: string;
    aliasNorm: string;
  }> = [];

  for (const w of wallets) {
    const preset = VIETNAM_BANK_PRESETS.find((p) => p.code === w.bankCode);
    const aliases = new Set<string>([
      w.name.toLowerCase(),
      ...(w.bankCode ? [w.bankCode.toLowerCase()] : []),
      ...(preset ? preset.nlpAliases : []),
    ]);

    for (const a of aliases) {
      if (a.trim()) {
        walletAliasEntries.push({
          walletId: w.id,
          alias: a.toLowerCase(),
          aliasNorm: stripVietnameseAccents(a),
        });
      }
    }
  }
  // Ưu tiên cụm từ dài trước (VD: "ví trả sau" khớp trước "ví")
  walletAliasEntries.sort((a, b) => b.aliasNorm.length - a.aliasNorm.length);

  let walletId: string | undefined;
  let toWalletId: string | undefined;

  const normWorkingForTransfer = stripVietnameseAccents(working);
  const isTransferIntent = TRANSFER_TRIGGER_WORDS.some((kw) =>
    normWorkingForTransfer.includes(stripVietnameseAccents(kw))
  );

  // Tìm tối đa 2 ví xuất hiện trong câu theo thứ tự vị trí
  const foundWallets: Array<{ walletId: string; index: number; rawLen: number }> = [];
  const tempNorm = stripVietnameseAccents(working);

  for (const entry of walletAliasEntries) {
    const escaped = entry.aliasNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|\\s)(${escaped})(?=\\s|$)`, 'i');
    const m = regex.exec(tempNorm);
    if (m && !foundWallets.some((fw) => fw.walletId === entry.walletId)) {
      const startIdx = m.index + (m[0].startsWith(' ') ? 1 : 0);
      // Không trùng vùng ký tự đã khớp của cụm dài hơn
      const overlaps = foundWallets.some(
        (fw) =>
          startIdx < fw.index + fw.rawLen &&
          startIdx + m[1].length > fw.index
      );
      if (!overlaps) {
        foundWallets.push({
          walletId: entry.walletId,
          index: startIdx,
          rawLen: m[1].length,
        });
      }
    }
  }

  foundWallets.sort((a, b) => a.index - b.index);

  if (foundWallets.length >= 2) {
    walletId = foundWallets[0].walletId;
    toWalletId = foundWallets[1].walletId;
  } else if (foundWallets.length === 1) {
    walletId = foundWallets[0].walletId;
  }

  // Xóa tên ví ở cuối câu để ghi chú sạch đẹp (VD: "ăn phở bò momo" -> "Ăn phở bò")
  let cleanNote = working;
  for (const entry of walletAliasEntries) {
    const escapedRaw = entry.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedNorm = entry.aliasNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleanNote = cleanNote.replace(
      new RegExp(`\\s+(?:bằng|qua|ví|tk)?\\s*(?:${escapedRaw}|${escapedNorm})\\s*$`, 'i'),
      ''
    );
  }

  // 5. Xác định Loại giao dịch (transfer / income / expense)
  let type: TransactionType = 'expense';
  const normOriginal = stripVietnameseAccents(rawInput);

  if (isTransferIntent && foundWallets.length >= 1) {
    type = 'transfer';
  } else if (
    INCOME_TRIGGER_WORDS.some((w) =>
      normOriginal.includes(stripVietnameseAccents(w))
    )
  ) {
    type = 'income';
  }

  // 6. Khớp Danh mục thông minh theo từ khóa dài nhất
  let categoryId: string | undefined;
  if (type !== 'transfer') {
    let bestLen = 0;
    const candidateCategories = categories.filter((c) => c.type === type);

    for (const cat of candidateCategories) {
      for (const kw of cat.keywords) {
        const kwNorm = stripVietnameseAccents(kw);
        if (normOriginal.includes(kwNorm) && kwNorm.length > bestLen) {
          bestLen = kwNorm.length;
          categoryId = cat.id;
        }
      }
    }

    // Nếu không khớp danh mục expense nhưng lại khớp mạnh danh mục income -> tự chuyển sang income
    if (!categoryId && type === 'expense') {
      for (const cat of categories.filter((c) => c.type === 'income')) {
        for (const kw of cat.keywords) {
          const kwNorm = stripVietnameseAccents(kw);
          if (normOriginal.includes(kwNorm) && kwNorm.length > bestLen) {
            bestLen = kwNorm.length;
            categoryId = cat.id;
            type = 'income';
          }
        }
      }
    }
  }

  // Làm sạch câu ghi chú cuối cùng
  cleanNote = cleanNote.replace(/\s+/g, ' ').trim();
  if (cleanNote) {
    cleanNote = cleanNote.charAt(0).toUpperCase() + cleanNote.slice(1);
  } else if (matchedAmountToken) {
    const cat = categories.find((c) => c.id === categoryId);
    cleanNote = cat?.name ?? (type === 'transfer' ? 'Chuyển tiền nội bộ' : '');
  }

  const targetDate =
    dateOffsetDays === 0 ? now : subDays(now, Math.abs(dateOffsetDays));

  const confidence: ParsedVietnameseEntry['confidence'] =
    amount !== null && (categoryId !== undefined || type === 'transfer')
      ? 'high'
      : amount !== null
        ? 'medium'
        : 'low';

  return {
    type,
    amount,
    categoryId,
    walletId,
    toWalletId,
    note: cleanNote,
    tags,
    dateOffsetDays,
    dateTimestamp: targetDate.getTime(),
    confidence,
  };
}
