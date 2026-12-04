import { useCallback } from 'react';
import { formatVND, type FormatVNDOptions } from '@/lib/finance/formatVND';
import { useLedgerStore } from '@/stores/useLedgerStore';

/**
 * Cổng duy nhất hợp lệ để format tiền trong UI (được khóa chặt bằng ESLint `no-restricted-imports` — P1-24!).
 * Đảm bảo 100% vị trí (Toast, Wrapped, Insights, Ví, Sổ nợ, AI) tuân thủ tuyệt đối Privacy Blur Mode.
 */
export function useMoney() {
  const privacyMode = useLedgerStore((s) => s.settings.privacyMode);

  const formatMoney = useCallback(
    (amount: number, options?: Omit<FormatVNDOptions, 'masked'>) => {
      return formatVND(amount, { ...options, masked: privacyMode });
    },
    [privacyMode]
  );

  return { privacyMode, formatMoney };
}
