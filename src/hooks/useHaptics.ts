import { useCallback } from 'react';

/**
 * Phản hồi xúc giác nhẹ (trên thiết bị hỗ trợ Vibration API + chuẩn bị hook cho Micro-interactions)
 */
export function useHaptics() {
  const triggerLight = useCallback(() => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(8);
      } catch {
        // Safari iOS bỏ qua navigator.vibrate một cách an toàn
      }
    }
  }, []);

  const triggerSuccess = useCallback(() => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([10, 30, 15]);
      } catch {
        // Ignore
      }
    }
  }, []);

  return { triggerLight, triggerSuccess };
}
