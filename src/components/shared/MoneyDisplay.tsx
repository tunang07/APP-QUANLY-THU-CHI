import { useEffect, useRef, useState } from 'react';
import { formatVND, type FormatVNDOptions } from '@/lib/finance/formatVND';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { cn } from '@/lib/utils';

interface MoneyDisplayProps extends Omit<FormatVNDOptions, 'masked'> {
  amount: number;
  animate?: boolean;
  className?: string;
  allowDoubleTapToggle?: boolean;
}

/**
 * Component hiển thị tiền tệ duy nhất chuẩn tabular-nums, tích hợp tự động Privacy Mode
 * từ `deviceConfig.privacyMode` (không bao giờ cần truyền thủ công prop privacyMode -> 0% quên!).
 */
export function MoneyDisplay({
  amount,
  animate = true,
  compact,
  showSign,
  hideSymbol,
  className,
  allowDoubleTapToggle = false,
}: MoneyDisplayProps) {
  const privacyMode = useLedgerStore((s) => s.deviceConfig.privacyMode);
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);

  const [displayValue, setDisplayValue] = useState(amount);
  const prevValueRef = useRef(amount);
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (!animate || privacyMode) {
      setDisplayValue(amount);
      prevValueRef.current = amount;
      return;
    }

    const startVal = prevValueRef.current;
    const endVal = amount;
    if (startVal === endVal) return;

    const duration = 320;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startVal + (endVal - startVal) * eased));

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevValueRef.current = endVal;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [amount, animate, privacyMode]);

  const handleClick = () => {
    if (!allowDoubleTapToggle) return;
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      void updateDeviceConfig({ privacyMode: !privacyMode });
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <span
      onClick={handleClick}
      aria-label={privacyMode ? 'Số tiền đang ẩn' : undefined}
      className={cn(
        'tabular-money inline-block transition-all duration-200',
        privacyMode && 'tracking-wider select-none',
        allowDoubleTapToggle && 'cursor-pointer',
        className
      )}
      title={allowDoubleTapToggle ? 'Chạm 2 lần để ẩn/hiện số tiền' : undefined}
    >
      {formatVND(displayValue, {
        compact,
        showSign,
        hideSymbol,
        masked: privacyMode,
      })}
    </span>
  );
}
