import { useEffect, useState } from 'react';

export interface VisualViewportState {
  height: number | null;
  keyboardInset: number;
}

/**
 * Theo dõi `window.visualViewport` trên iOS Safari / Standalone PWA:
 * Khi bàn phím ảo bật lên trong Drawer/Sheet, tự trả về chiều cao khả dụng thực tế
 * để nút "Lưu" và ô nhập không bao giờ bị bàn phím che khuất.
 */
export function useVisualViewport(active = true): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    height: null,
    keyboardInset: 0,
  });

  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) {
      setState({ height: null, keyboardInset: 0 });
      return;
    }

    const vv = window.visualViewport;
    const sync = () => {
      const keyboardInset = Math.max(
        0,
        Math.round(window.innerHeight - vv.height - vv.offsetTop)
      );
      setState({
        height: Math.round(vv.height),
        keyboardInset: keyboardInset > 60 ? keyboardInset : 0,
      });
    };

    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
    };
  }, [active]);

  return state;
}
