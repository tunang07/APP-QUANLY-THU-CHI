import { useEffect, useState, type ReactNode } from 'react';
import {
  BatteryHigh,
  CellSignalFull,
  DeviceMobileCamera,
  Monitor,
  WifiHigh,
} from '@phosphor-icons/react';
import { format } from 'date-fns';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface IphoneSimulatorProps {
  children: ReactNode;
}

/**
 * Trên iPhone thật (< 640px hoặc Standalone PWA): Render 100% native full-bleed (100dvh).
 * Trên máy tính (>= 640px): Render khung mô phỏng iPhone 13 OLED Super Retina XDR chuẩn 390×844pt
 * kèm Notch tai thỏ, thanh trạng thái trực tiếp và Home Indicator (có nút bật/tắt khung).
 */
export function IphoneSimulator({ children }: IphoneSimulatorProps) {
  const { desktopFrameEnabled, toggleDesktopFrame } = useUIStore();
  const [clock, setClock] = useState(() => format(new Date(), 'HH:mm'));
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const update = () => setIsDesktopViewport(mq.matches);
    update();
    mq.addEventListener('change', update);

    const timer = window.setInterval(() => {
      setClock(format(new Date(), 'HH:mm'));
    }, 15_000);

    return () => {
      mq.removeEventListener('change', update);
      window.clearInterval(timer);
    };
  }, []);

  if (!isDesktopViewport || !desktopFrameEnabled) {
    return (
      <div className="relative min-h-dvh w-full bg-app-bg text-text-main">
        {isDesktopViewport && (
          <button
            type="button"
            onClick={toggleDesktopFrame}
            className="fixed top-4 right-4 z-50 inline-flex items-center gap-2 rounded-full bg-zinc-900/90 text-zinc-100 border border-white/15 px-3.5 py-2 text-xs font-medium shadow-xl backdrop-blur-md hover:bg-zinc-800 cursor-pointer"
          >
            <DeviceMobileCamera size={16} weight="duotone" className="text-emerald-400" />
            Bật khung iPhone 13 (390×844)
          </button>
        )}
        <div className={cn(isDesktopViewport && 'max-w-[430px] mx-auto min-h-dvh border-x border-subtle-border')}>
          {children}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh w-full bg-[#06070A] bg-[radial-gradient(ellipse_80%_50%_at_50%_-15%,rgba(16,185,129,0.14),transparent)] flex flex-col items-center justify-center py-6 px-4 select-none">
      {/* Thanh công cụ Preview trên máy tính */}
      <div className="mb-4 flex items-center gap-3 rounded-full bg-zinc-900/90 border border-white/10 px-4 py-1.5 text-xs text-zinc-300 shadow-lg backdrop-blur-xl">
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          iPhone 13 Super Retina XDR
        </span>
        <span className="text-zinc-600">•</span>
        <span className="tabular-money text-zinc-400">390 × 844 pt</span>
        <button
          type="button"
          onClick={toggleDesktopFrame}
          className="ml-2 inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white transition cursor-pointer"
        >
          <Monitor size={13} />
          Mở rộng
        </button>
      </div>

      {/* Khung thép/nhôm Midnight của iPhone 13 */}
      <div className="relative w-[414px] h-[868px] rounded-[56px] p-[12px] bg-gradient-to-b from-zinc-700 via-zinc-900 to-zinc-800 shadow-[0_30px_90px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.12)_inset]">
        {/* Nút cứng cạnh trái & phải */}
        <div className="absolute -left-[3px] top-[148px] w-[3px] h-8 bg-zinc-700 rounded-l-sm" />
        <div className="absolute -left-[3px] top-[202px] w-[3px] h-14 bg-zinc-700 rounded-l-sm" />
        <div className="absolute -left-[3px] top-[270px] w-[3px] h-14 bg-zinc-700 rounded-l-sm" />
        <div className="absolute -right-[3px] top-[220px] w-[3px] h-20 bg-zinc-700 rounded-r-sm" />

        {/* Màn hình OLED 390×844pt thực tế */}
        <div
          style={
            {
              '--safe-top': '44px',
              '--safe-bottom': '24px',
            } as React.CSSProperties
          }
          className="relative w-[390px] h-[844px] rounded-[45px] overflow-hidden bg-app-bg text-text-main flex flex-col ring-1 ring-black"
        >
          {/* iOS Status Bar + Tai thỏ Notch chuẩn iPhone 13 (thu gọn 20% so với iPhone 12) */}
          <div className="pointer-events-none absolute top-0 inset-x-0 z-50 h-[44px] flex items-center justify-between px-7 text-[13px] font-semibold text-text-main">
            <span className="tabular-money tracking-tight w-14">{clock}</span>

            {/* Tai thỏ Notch trung tâm */}
            <div className="w-[152px] h-[29px] -mt-3 bg-black rounded-b-[18px] flex items-center justify-center gap-2.5 shadow-sm">
              <div className="w-10 h-1 rounded-full bg-zinc-800" />
              <div className="w-2.5 h-2.5 rounded-full bg-[#0e1628] ring-1 ring-zinc-800" />
            </div>

            <div className="flex items-center justify-end gap-1.5 w-14">
              <CellSignalFull size={14} weight="fill" />
              <WifiHigh size={14} weight="bold" />
              <BatteryHigh size={17} weight="fill" className="text-emerald-500" />
            </div>
          </div>

          {/* Vùng App chính */}
          <div className="relative flex-1 w-full h-full overflow-hidden">
            {children}
          </div>

          {/* Thanh Home Indicator chuẩn iPhone 13 */}
          <div className="pointer-events-none absolute bottom-2 inset-x-0 z-50 flex justify-center">
            <div className="w-[134px] h-[5px] rounded-full bg-zinc-900/35 dark:bg-white/35" />
          </div>
        </div>
      </div>
    </div>
  );
}
