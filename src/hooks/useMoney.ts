import { useCallback } from 'react';
import { formatVND } from '@/lib/finance/formatVND';
import { useLedgerStore } from '@/stores/useLedgerStore';

const MONEY_NOTE_REGEX =
  /\b\d+(?:[.,]\d+)*\s*(?:tr\d*|triệu|trieu|củ|cu|lít|lit|k|nghìn|nghin|ngàn|ngan|vnđ|vnd|đ)\b/gi;

/**
 * Che các chuỗi tiền tệ xuất hiện trong ghi chú tự do khi bật Privacy Mode
 * (VD: "Trả trước 50k tiền lẩu" -> "Trả trước ••• tiền lẩu")
 */
export function redactMoneyTokensInText(text: string): string {
  return text.replace(MONEY_NOTE_REGEX, '•••');
}

/**
 * Hook trung tâm bảo vệ Privacy Mode toàn ứng dụng (100% hiển thị tiền & ghi chú có số đều đi qua đây)
 */
export function useMoney() {
  const privacyMode = useLedgerStore((s) => s.settings.privacyMode);
  const redactNotes = useLedgerStore(
    (s) => s.settings.redactNotesInPrivacyMode ?? true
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
