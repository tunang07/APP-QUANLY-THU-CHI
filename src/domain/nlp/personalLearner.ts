import type { NlpMemoryRecord } from '@/domain/ledger/types';

const LAMBDA_DECAY = 0.015; // Nửa đời ~46 ngày: ln(2) / 0.015 ≈ 46.2 ngày
const MAX_OCCURRENCES_PER_TOKEN = 20;

const STOP_WORDS = new Set([
  'đi', 'mua', 'tiền', 'trả', 'của', 'cho', 'với', 'tại', 'ở', 'và', 'hoặc',
  'một', 'hai', 'ba', 'bốn', 'năm', 'cái', 'chiếc', 'phần', 'món', 'khoản',
  'hôm', 'nay', 'qua', 'tháng', 'tuần', 'ngày', 'từ', 'sang', 'về', 'vào',
]);

export function extractMemoryTokens(note: string): string[] {
  const nfc = note
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!nfc) return [];
  const words = nfc
    .split(' ')
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !STOP_WORDS.has(w));

  const tokens = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    tokens.add(words[i]);
    if (i + 1 < words.length) {
      tokens.add(`${words[i]} ${words[i + 1]}`);
    }
  }
  return Array.from(tokens).slice(0, 8);
}

/**
 * Tầng 4 — Cập nhật bộ nhớ cá nhân thích nghi khi người dùng bấm Lưu giao dịch
 */
export function recordNlpPersonalMemory(params: {
  existing: NlpMemoryRecord[];
  note: string;
  categoryAccountId: string;
  walletAccountId?: string;
  amount?: number;
  timestamp?: number;
}): NlpMemoryRecord[] {
  const {
    existing,
    note,
    categoryAccountId,
    walletAccountId,
    amount,
    timestamp = Date.now(),
  } = params;

  const tokens = extractMemoryTokens(note);
  if (tokens.length === 0) return existing;

  const map = new Map<string, NlpMemoryRecord>(existing.map((r) => [r.id, r]));

  for (const token of tokens) {
    const id = `${token}::${categoryAccountId}`;
    const prev = map.get(id);
    const occurrences = [...(prev?.occurrences ?? []), timestamp].slice(
      -MAX_OCCURRENCES_PER_TOKEN
    );
    map.set(id, {
      id,
      token,
      categoryAccountId,
      walletAccountId: walletAccountId ?? prev?.walletAccountId,
      lastAmount: amount ?? prev?.lastAmount,
      occurrences,
    });
  }

  return Array.from(map.values());
}

/**
 * Tính điểm suy giảm theo thời gian:
 * Score(c | token) = sum( exp(-0.015 * deltaDays) )
 */
export function scorePersonalMemory(params: {
  inputText: string;
  memory: NlpMemoryRecord[];
  nowMs?: number;
}): {
  bestCategoryId?: string;
  suggestedWalletId?: string;
  suggestedAmount?: number;
  score: number;
} {
  const { inputText, memory, nowMs = Date.now() } = params;
  if (memory.length === 0) return { score: 0 };

  const tokens = new Set(extractMemoryTokens(inputText));
  if (tokens.size === 0) return { score: 0 };

  const catScores = new Map<
    string,
    { score: number; walletId?: string; lastAmount?: number }
  >();

  for (const rec of memory) {
    if (!tokens.has(rec.token)) continue;
    const phraseBoost = rec.token.includes(' ') ? 1.5 : 1.0;

    let recScore = 0;
    for (const ts of rec.occurrences) {
      const deltaDays = Math.max(0, (nowMs - ts) / 86_400_000);
      recScore += Math.exp(-LAMBDA_DECAY * deltaDays) * phraseBoost;
    }

    const prev = catScores.get(rec.categoryAccountId);
    catScores.set(rec.categoryAccountId, {
      score: (prev?.score ?? 0) + recScore,
      walletId: rec.walletAccountId ?? prev?.walletId,
      lastAmount: rec.lastAmount ?? prev?.lastAmount,
    });
  }

  let bestCategoryId: string | undefined;
  let bestScore = 0;
  let suggestedWalletId: string | undefined;
  let suggestedAmount: number | undefined;

  for (const [catId, data] of catScores.entries()) {
    if (data.score > bestScore) {
      bestScore = data.score;
      bestCategoryId = catId;
      suggestedWalletId = data.walletId;
      suggestedAmount = data.lastAmount;
    }
  }

  return {
    bestCategoryId,
    suggestedWalletId,
    suggestedAmount,
    score: bestScore,
  };
}
