import { ArrowsClockwise, X } from '@phosphor-icons/react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Thông báo cập nhật PWA theo chế độ `registerType: 'prompt'` (trị lỗi mất form đang gõ dở!)
 */
export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div className="mx-4 mb-3 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 p-3 flex items-center justify-between gap-2">
      <div className="text-xs text-text-main">
        <strong className="text-tone-emerald">Có phiên bản VibeVí mới!</strong>
        <p className="text-[11px] text-text-sub">
          Cập nhật khi bạn đã lưu xong giao dịch hiện tại.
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
