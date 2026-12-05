import { useEffect, useRef } from 'react';
import { ArrowsClockwise, X } from '@phosphor-icons/react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Tự động kiểm tra & cập nhật PWA tức thì trên iPhone 13 Safari / Standalone PWA:
 * - Gọi `registration.update()` ngay khi mở app, quay lại từ nền (`visibilitychange`),
 *   `pageshow`, `online` và định kỳ mỗi 60 giây khi đang dùng.
 * - Kết hợp `registerType: 'autoUpdate'` + `skipWaiting` + `clientsClaim` trong vite.config.ts:
 *   ngay khi Service Worker mới sẵn sàng (`controllerchange`), tự reload mượt 1 lần duy nhất
 *   để điện thoại luôn hiển thị phiên bản mới nhất ngay khi vừa deploy.
 */
export function PwaUpdateBanner() {
  const reloadingRef = useRef(false);
  const regRef = useRef<ServiceWorkerRegistration | null>(null);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      regRef.current = registration;
      void registration.update().catch(() => {});
    },
  });

  // Chủ động kích hoạt kiểm tra bản mới mỗi khi người dùng mở lại app trên iPhone
  useEffect(() => {
    const checkForUpdate = () => {
      if (navigator.onLine === false) return;
      void regRef.current?.update().catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };

    // Chỉ tự reload khi ĐÃ có Service Worker cũ đang kiểm soát trang (tránh reload thừa ở lần mở đầu tiên)
    const hadController = Boolean(
      typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        navigator.serviceWorker.controller
    );

    const handleControllerChange = () => {
      if (!hadController || reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', checkForUpdate);
    window.addEventListener('pageshow', checkForUpdate);
    window.addEventListener('online', checkForUpdate);

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        handleControllerChange
      );
    }

    const intervalId = window.setInterval(checkForUpdate, 60_000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', checkForUpdate);
      window.removeEventListener('pageshow', checkForUpdate);
      window.removeEventListener('online', checkForUpdate);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener(
          'controllerchange',
          handleControllerChange
        );
      }
      window.clearInterval(intervalId);
    };
  }, []);

  // Nếu vẫn nhận tín hiệu needRefresh từ trình duyệt cũ, kích hoạt cập nhật tự động
  useEffect(() => {
    if (!needRefresh) return;
    void updateServiceWorker(true);
  }, [needRefresh, updateServiceWorker]);

  if (!needRefresh) return null;

  return (
    <div className="mx-4 mb-3 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 p-3 flex items-center justify-between gap-2">
      <div className="text-xs text-text-main">
        <strong className="text-tone-emerald">Đang cập nhật phiên bản mới...</strong>
        <p className="text-[11px] text-text-sub">
          Bấm Cập nhật nếu app chưa tự tải lại.
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void updateServiceWorker(true)}
          className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 text-zinc-950 px-3 py-1.5 text-xs font-extrabold cursor-pointer"
        >
          <ArrowsClockwise size={14} weight="bold" />
          Cập nhật
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Để sau"
          className="p-1.5 text-text-sub cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
