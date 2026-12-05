import { useCallback } from 'react';
import { formatVND } from '@/lib/finance/formatVND';
import { useLedgerStore } from '@/stores/useLedgerStore';

/**
 * Regex Unicode (/giu) chuẩn hóa ranh giới bằng lookaround `(?<![\p{L}\p{N}])` và `(?![\p{L}\p{N}])`:
 * Khắc phục 100% lỗi `\b` gặp ký tự có dấu tiếng Việt (`đ`, `vnđ`, `củ`),
 * đồng thời che cả số tiền định dạng dấu chấm hàng nghìn không đơn vị (VD: `3.500.000`).
 */
const MONEY_NOTE_REGEX =
  /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)*\s*(?:tr\d*|triệu|trieu|củ|cu|lít|lit|k|nghìn|nghin|ngàn|ngan|vnđ|vnd|đ)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\d{1,3}(?:[.,]\d{3})+(?![\p{L}\p{N}])/giu;

/**
 * Che các chuỗi tiền tệ xuất hiện trong ghi chú tự do khi bật Privacy Mode
 * (VD: "Trả 500.000đ tiền nhà" -> "Trả ••• tiền nhà", "Lương 22 củ" -> "Lương •••")
 */
export function redactMoneyTokensInText(text: string): string {
  return text.replace(MONEY_NOTE_REGEX, '•••');
}

/**
 * Hook trung tâm bảo vệ Privacy Mode toàn ứng dụng (100% hiển thị tiền & ghi chú có số đều đi qua đây)
 */
export function useMoney() {
  const privacyMode = useLedgerStore((s) => s.deviceConfig.privacyMode);
  const redactNotes = useLedgerStore(
    (s) => s.deviceConfig.redactNotesInPrivacyMode
  );

  const formatMoney = useCallback(
    (
      amount: number,
      options?: { compact?: boolean; showSign?: boolean }
    ): string => {
      if (privacyMode) {
        return options?.compact ? '•••' : '••••••';
      }
      return formatVND(amount, options);
    },
    [privacyMode]
  );

  const maskNote = useCallback(
    (note: string): string => {
      if (!privacyMode || !redactNotes) return note;
      return redactMoneyTokensInText(note);
    },
    [privacyMode, redactNotes]
  );

  return {
    privacyMode,
    redactNotes,
    formatMoney,
    maskNote,
  };
}
