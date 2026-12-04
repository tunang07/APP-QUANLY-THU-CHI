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
      const val = (absVal / 1_000_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
      return `${signPrefix}${val}tỷ`;
    }
    if (absVal >= 1_000_000) {
      const val = (absVal / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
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

/**
 * Quy đổi vui sang đơn vị sinh viên (bát phở 35k / ly trà sữa 35k)
 */
export function toPhoBowls(amount: number, pricePerBowl = 35_000): number {
  if (amount <= 0 || pricePerBowl <= 0) return 0;
  return Math.max(1, Math.round(amount / pricePerBowl));
}
