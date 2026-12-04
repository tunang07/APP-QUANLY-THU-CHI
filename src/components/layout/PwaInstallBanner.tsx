import { useState } from 'react';
import { Export, X } from '@phosphor-icons/react';

/**
 * Hiển thị hướng dẫn thêm ra Màn hình chính khi mở bằng trình duyệt Safari trên iPhone thật
 * (Tự ẩn nếu đã chạy ở chế độ Standalone PWA hoặc trên Desktop).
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
    <div className="mx-4 mb-3 rounded-2xl bg-indigo-500/12 border border-indigo-500/25 p-3 flex items-start justify-between gap-2.5">
      <div className="text-xs leading-relaxed text-text-main">
        <span className="font-bold text-indigo-400">Mẹo iPhone 13: </span>
        Bấm nút Chia sẻ{' '}
        <Export size={14} weight="bold" className="inline -mt-0.5 text-indigo-400" />{' '}
        trên Safari rồi chọn <strong>&ldquo;Thêm vào MH chính&rdquo;</strong> để chạy toàn màn hình OLED và khóa bộ nhớ offline vĩnh viễn.
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Đóng gợi ý"
        className="p-1 text-text-sub hover:text-text-main cursor-pointer"
      >
        <X size={15} />
      </button>
    </div>
  );
}
