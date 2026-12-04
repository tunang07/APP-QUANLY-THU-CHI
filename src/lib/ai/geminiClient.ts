import type { Category } from '@/db/schema';

export interface ScannedReceiptResult {
  amount: number;
  categoryId: string;
  note: string;
}

const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];

/**
 * Thu nhỏ ảnh hóa đơn ngay trên trình duyệt (< 1024px) để tiết kiệm 4G & phản hồi nhanh
 */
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
        const base64 = dataUrl.split(',')[1] ?? '';
        resolve({ mimeType: 'image/jpeg', base64 });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function callGeminiGenerate(
  apiKey: string,
  contents: unknown[],
  jsonMode = false
): Promise<string> {
  let lastError = 'Không thể kết nối Gemini API';

  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        generationConfig: jsonMode
          ? { responseMimeType: 'application/json', temperature: 0.2 }
          : { temperature: 0.85 },
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      if (text) return text;
    } else {
      const errBody = await res.text();
      lastError = `Lỗi Gemini (${res.status}): ${errBody.slice(0, 120)}`;
    }
  }

  throw new Error(lastError);
}

/**
 * (a) Quét ảnh hóa đơn siêu thị / quán cà phê / quán ăn bằng Gemini Flash miễn phí
 */
export async function scanReceiptImageWithGemini(params: {
  apiKey: string;
  file: File;
  categories: Category[];
}): Promise<ScannedReceiptResult> {
  const { apiKey, file, categories } = params;
  const { mimeType, base64 } = await compressImageToBase64(file);

  const expenseCats = categories
    .filter((c) => c.type === 'expense')
    .map((c) => `${c.id}: ${c.name}`)
    .join('\n');

  const prompt = `Bạn là trợ lý kế toán cho sinh viên Việt Nam. Hãy đọc ảnh hóa đơn/chuyển khoản này và trả về đúng JSON theo cấu trúc:
{
  "amount": <số nguyên dương VND tổng thanh toán, VD: 45000>,
  "categoryId": "<chọn 1 mã khớp nhất từ danh sách dưới đây>",
  "note": "<tên quán + tóm tắt ngắn gọn dưới 40 ký tự tiếng Việt>"
}
Danh sách mã danh mục:
${expenseCats}`;

  const rawText = await callGeminiGenerate(
    apiKey,
    [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64 } },
        ],
      },
    ],
    true
  );

  const parsed = JSON.parse(rawText) as Partial<ScannedReceiptResult>;
  return {
    amount: Math.max(0, Math.round(Number(parsed.amount) || 0)),
    categoryId: parsed.categoryId || 'cat_food',
    note: parsed.note || 'Hóa đơn quét AI',
  };
}

/**
 * (b) Nhận xét & "Roast" tài chính cuối tháng hài hước chuẩn sinh viên Việt Nam
 * Chỉ gửi số liệu tổng hợp ẩn danh 100%, không gửi tên hay số tài khoản!
 */
export async function generateStudentFinanceRoast(params: {
  apiKey: string;
  monthLabel: string;
  monthlyIncome: number;
  monthlyExpense: number;
  monthlyBudget: number;
  zeroSpendDays: number;
  topCategories: Array<{ name: string; amount: number }>;
}): Promise<string> {
  const {
    apiKey,
    monthLabel,
    monthlyIncome,
    monthlyExpense,
    monthlyBudget,
    zeroSpendDays,
    topCategories,
  } = params;

  const anonymizedSummary = {
    month: monthLabel,
    incomeVND: monthlyIncome,
    expenseVND: monthlyExpense,
    budgetVND: monthlyBudget,
    zeroSpendDays,
    topExpenses: topCategories,
  };

  const prompt = `Đóng vai một người anh khóa trên thông thái, hài hước kiểu Gen Z sinh viên đại học Việt Nam.
Dựa trên bảng tóm tắt thu chi ẩn danh sau đây:
${JSON.stringify(anonymizedSummary, null, 2)}

Hãy viết:
1. Một đoạn "Roast" (cà khịa vui vẻ nhưng cực thấm, 3-4 câu) về tình hình ví tiền tháng này.
2. Đúng 3 lời khuyên thực tế, dễ áp dụng ngay trong tuần tới cho sinh viên để giữ tiền tốt hơn.
Viết ngắn gọn, súc tích bằng tiếng Việt, không dùng tiêu đề rườm rà.`;

  return callGeminiGenerate(apiKey, [{ parts: [{ text: prompt }] }], false);
}
