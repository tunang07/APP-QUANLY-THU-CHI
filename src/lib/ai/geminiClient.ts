import type { LedgerAccount } from '@/domain/ledger/types';
import type { LocalQueryFactSheet } from './localQueryExecutor';

export interface ScannedReceiptResult {
  amount: number;
  categoryAccountId: string;
  note: string;
}

const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];
const GEMINI_TIMEOUT_MS = 15_000;

async function compressImageToBase64(
  file: File
): Promise<{ mimeType: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được ảnh'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Định dạng ảnh không hỗ trợ'));
      img.onload = () => {
        const maxDim = 1024;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Lỗi khởi tạo Canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        canvas.width = 0;
        canvas.height = 0;
        resolve({ mimeType: 'image/jpeg', base64: dataUrl.split(',')[1] ?? '' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

async function callGeminiGenerate(
  apiKey: string,
  contents: unknown[],
  jsonMode = false
): Promise<string> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Chưa nhập Gemini API Key');
  }

  let lastError = 'Không thể kết nối Gemini API';
  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          // Gửi qua header thay vì URL query string ?key= để tránh lộ key qua network/proxy log!
          'x-goog-api-key': trimmedKey,
        },
        body: JSON.stringify({
          contents,
          generationConfig: jsonMode
            ? { responseMimeType: 'application/json', temperature: 0.2 }
            : { temperature: 0.7 },
        }),
      });

      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        if (text) return text;
      } else {
        const errBody = await res.text();
        lastError = `Lỗi Gemini (${res.status}): ${errBody.slice(0, 120)}`;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = 'Quá thời gian phản hồi Gemini (15 giây), hãy thử lại.';
      } else {
        lastError =
          err instanceof Error ? err.message : 'Lỗi kết nối mạng tới Gemini';
      }
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw new Error(lastError);
}

export async function scanReceiptImageWithGemini(params: {
  apiKey: string;
  file: File;
  categories: LedgerAccount[];
}): Promise<ScannedReceiptResult> {
  const { apiKey, file, categories } = params;
  const { mimeType, base64 } = await compressImageToBase64(file);

  const expenseCats = categories
    .filter((c) => c.type === 'expense' && c.archivedAt === null)
    .map((c) => `${c.id}: ${c.name}`)
    .join('\n');

  const prompt = `Bạn là trợ lý kế toán cá nhân tại Việt Nam. Đọc ảnh hóa đơn này và trả về đúng JSON:
{
  "amount": <số nguyên dương VND tổng thanh toán>,
  "categoryAccountId": "<chọn 1 mã khớp nhất từ danh sách>",
  "note": "<tên quán + tóm tắt ngắn dưới 40 ký tự tiếng Việt>"
}
Danh sách danh mục:
${expenseCats}`;

  const rawText = await callGeminiGenerate(
    apiKey,
    [{ parts: [{ text: prompt }, { inlineData: { mimeType, data: base64 } }] }],
    true
  );

  let parsed: Partial<ScannedReceiptResult>;
  try {
    parsed = JSON.parse(stripJsonFence(rawText)) as Partial<ScannedReceiptResult>;
  } catch {
    throw new Error('Gemini trả về định dạng JSON hóa đơn không hợp lệ.');
  }

  return {
    amount: Math.max(0, Math.round(Number(parsed.amount) || 0)),
    categoryAccountId: parsed.categoryAccountId || 'cat_food',
    note: parsed.note || 'Hóa đơn đã quét',
  };
}

/**
 * Tầng 6 — Ranh giới an toàn AI (Text-to-Query Plan Interpreter):
 * Chỉ gửi bản tổng hợp số liệu đã tính CHÍNH XÁC 100% bởi TypeScript cục bộ — KHÔNG BAO GIỜ gửi lịch sử giao dịch thô hay ghi chú nhạy cảm!
 */
export async function explainLocalFinanceQueryWithGemini(params: {
  apiKey: string;
  question: string;
  factSheet: LocalQueryFactSheet;
}): Promise<string> {
  const prompt = `Bạn là cố vấn tài chính cá nhân thông minh, ngắn gọn, thân thiện tại Việt Nam.
Người dùng hỏi: "${params.question}"

Dưới đây là SỐ LIỆU ĐÃ ĐƯỢC HỆ THỐNG KẾ TOÁN KÉP TÍNH TOÁN CHÍNH XÁC CỤC BỘ (tuyệt đối không bịa thêm số liệu ngoài bảng này):
${JSON.stringify(params.factSheet, null, 2)}

Hãy trả lời trực tiếp câu hỏi bằng tiếng Việt rõ ràng trong 3–5 câu, kèm 1–2 gợi ý hành động thực tế. Định dạng tiền có dấu chấm phân cách (VD: 450.000đ).`;

  return callGeminiGenerate(params.apiKey, [{ parts: [{ text: prompt }] }], false);
}
