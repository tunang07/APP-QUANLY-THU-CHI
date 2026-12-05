export interface FormatVNDOptions {
  compact?: boolean;
  showSign?: boolean;
  hideSymbol?: boolean;
  masked?: boolean;
}

const vnIntegerFormatter = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 0,
});

/**
 * Định dạng tiền tệ Việt Nam chuẩn dấu chấm phân cách hàng nghìn (VD: 150.000đ)
 * hoặc dạng rút gọn cho trục biểu đồ & thẻ nhỏ (VD: 45k, 1,5tr, 12,8tr).
 *
 * LƯU Ý BẢO MẬT: Cấm import hàm này trực tiếp trong UI (`src/components`, `src/features`) —
 * chỉ được dùng thông qua `useMoney()` hoặc `<MoneyDisplay />` (được khóa cứng bởi ESLint).
 */
export function formatVND(
  amount: number,
  options: FormatVNDOptions = {}
): string {
  const {
    compact = false,
    showSign = false,
    hideSymbol = false,
    masked = false,
  } = options;

  if (masked) {
    return hideSymbol ? '•••.•••' : '•••.•••đ';
  }

  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const absVal = Math.abs(rounded);
  const signPrefix =
    rounded < 0 ? '-' : showSign && rounded > 0 ? '+' : '';
  const suffix = hideSymbol ? '' : 'đ';

  if (compact) {
    if (absVal >= 1_000_000_000) {
      const val = (absVal / 1_000_000_000)
        .toFixed(1)
        .replace(/\.0$/, '')
        .replace('.', ',');
      return `${signPrefix}${val}tỷ`;
    }
    if (absVal >= 1_000_000) {
      const val = (absVal / 1_000_000)
        .toFixed(1)
        .replace(/\.0$/, '')
        .replace('.', ',');
      return `${signPrefix}${val}tr`;
    }
    if (absVal >= 1_000) {
      const val = Math.round(absVal / 1_000);
      return `${signPrefix}${val}k`;
    }
    return `${signPrefix}${absVal}${suffix}`;
  }

  return `${signPrefix}${vnIntegerFormatter.format(absVal)}${suffix}`;
}
