import { useEffect, useRef, useState } from 'react';
import { formatVND, type FormatVNDOptions } from '@/lib/finance/formatVND';
import { cn } from '@/lib/utils';

interface AmountDisplayProps extends FormatVNDOptions {
  amount: number;
  privacyMode?: boolean;
  animate?: boolean;
  className?: string;
  onDoubleTap?: () => void;
}

/**
 * Hiển thị số tiền VND chuẩn tabular-nums kèm hiệu ứng đếm số mượt 60fps
 * và hỗ trợ chạm đúp để bật/tắt nhanh chế độ Ẩn số dư (Privacy Blur Mode).
 */
export function AmountDisplay({
  amount,
  privacyMode = false,
  animate = true,
  compact,
  showSign,
  hideSymbol,
  className,
  onDoubleTap,
}: AmountDisplayProps) {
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

    const duration = 360;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Cubic ease-out chuẩn iOS
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startVal + (endVal - startVal) * eased);
      setDisplayValue(current);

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
    if (!onDoubleTap) return;
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      onDoubleTap();
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <span
      onClick={handleClick}
      className={cn(
        'tabular-money inline-block transition-all duration-200',
        privacyMode && 'tracking-wider select-none',
        onDoubleTap && 'cursor-pointer',
        className
      )}
      title={onDoubleTap ? 'Chạm 2 lần để ẩn/hiện số dư' : undefined}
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
