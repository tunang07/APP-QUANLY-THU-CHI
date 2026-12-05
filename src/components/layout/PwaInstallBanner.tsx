import { useState } from 'react';
import { Export, WarningCircle, X } from '@phosphor-icons/react';

/**
 * Cảnh báo iOS Safari 7-day ITP Storage Eviction & hướng dẫn cài ra Màn hình chính
 * khi mở bằng trình duyệt Safari trên iPhone (Tự ẩn khi đã ở chế độ Standalone PWA hoặc trên Desktop).
 */
export function PwaInstallBanner() {
  const [dismissed, setDismissed] = useState(false);

  if (typeof window === 'undefined' || dismissed) return null;

  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isStandalone =
    window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;

  if (!isIOS || isStandalone) return null;

  return (
    <div className="mx-4 mb-3 rounded-2xl bg-indigo-500/12 border border-indigo-500/30 p-3 flex items-start justify-between gap-2.5">
      <div className="text-xs leading-relaxed text-text-main space-y-1">
        <div className="flex items-center gap-1.5 font-bold text-tone-indigo">
          <WarningCircle size={15} weight="duotone" className="shrink-0" />
          <span>Cài ra Màn hình chính để chống xóa dữ liệu 7 ngày trên Safari</span>
        </div>
        <p className="text-[11.5px] text-text-sub">
          Safari iOS có thể tự dọn bộ nhớ tab nếu không mở quá 7 ngày. Hãy bấm Chia sẻ{' '}
          <Export size={13} weight="bold" className="inline -mt-0.5 text-tone-indigo" />{' '}
          rồi chọn <strong className="text-text-main">&ldquo;Thêm vào MH chính&rdquo;</strong> để chạy PWA độc lập và khóa bộ nhớ bền vững.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Đóng gợi ý cài PWA"
        className="p-1 text-text-sub hover:text-text-main cursor-pointer shrink-0"
      >
        <X size={15} />
      </button>
    </div>
  );
}
