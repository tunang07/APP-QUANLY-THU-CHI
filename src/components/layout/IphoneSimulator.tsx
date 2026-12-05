import { useEffect, useState, type ReactNode } from 'react';
import {
  BatteryHigh,
  CellSignalFull,
  DeviceMobileCamera,
  Monitor,
  WifiHigh,
} from '@phosphor-icons/react';
import { format } from 'date-fns';
import { Toaster } from 'sonner';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';
import { PortalContainerContext } from './PortalContext';

interface IphoneSimulatorProps {
  children: ReactNode;
}

/**
 * Chuẩn hóa UX Giả lập iPhone 13 (trị P1-17 & P1-19):
 * - CHỈ bật khung giả lập khi có chuột thật `(hover: hover) and (pointer: fine)` VÀ không phải Standalone PWA!
 *   (iPhone 13 xoay ngang 844px sẽ KHÔNG bao giờ kích hoạt nhầm khung giả lập!)
 * - Dùng Safe-area thật của iPhone 13: 47pt trên / 34pt dưới.
 * - Truyền `portalContainer` ref cho mọi Vaul Sheet & đặt Toaster bên trong khung màn hình.
 */
export function IphoneSimulator({ children }: IphoneSimulatorProps) {
  const { desktopFrameEnabled, toggleDesktopFrame } = useUIStore();
  const [clock, setClock] = useState(() => format(new Date(), 'HH:mm'));
  const [isDesktopPointer, setIsDesktopPointer] = useState(false);
  const [screenEl, setScreenEl] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const isStandalone =
      window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;

    const mq = window.matchMedia(
      '(min-width: 640px) and (hover: hover) and (pointer: fine)'
    );
    const update = () => setIsDesktopPointer(!isStandalone && mq.matches);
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

  if (!isDesktopPointer || !desktopFrameEnabled) {
    return (
      <PortalContainerContext.Provider value={null}>
        <div className="relative h-dvh w-full bg-app-bg text-text-main overflow-hidden">
          {isDesktopPointer && (
            <button
              type="button"
              onClick={toggleDesktopFrame}
              className="fixed top-3 right-3 z-50 inline-flex items-center gap-2 rounded-full bg-zinc-900/90 text-zinc-100 border border-white/15 px-3.5 py-2 text-xs font-semibold shadow-xl backdrop-blur-md hover:bg-zinc-800 cursor-pointer"
            >
              <DeviceMobileCamera size={16} weight="duotone" className="text-emerald-400" />
              Khung iPhone 13
            </button>
          )}
          <div
            className={cn(
              'h-dvh w-full overflow-hidden',
              isDesktopPointer && 'max-w-[430px] mx-auto border-x border-subtle-border'
            )}
          >
            {children}
          </div>
          <Toaster
            position="top-center"
            offset="56px"
            toastOptions={{
              className:
                '!rounded-2xl !bg-zinc-900 !text-zinc-100 !border !border-white/12 !text-xs !font-medium !shadow-2xl',
            }}
          />
        </div>
      </PortalContainerContext.Provider>
    );
  }

  return (
    <div className="h-dvh w-full overflow-hidden bg-[#06070A] bg-[radial-gradient(ellipse_80%_50%_at_50%_-15%,rgba(16,185,129,0.14),transparent)] flex flex-col items-center justify-center py-3 px-4 select-none">
      {/* Thanh công cụ Preview trên máy tính */}
      <div className="mb-2.5 flex items-center gap-3 rounded-full bg-zinc-900/90 border border-white/10 px-4 py-1.5 text-xs text-zinc-300 shadow-lg backdrop-blur-xl shrink-0">
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          iPhone 13 Super Retina XDR
        </span>
        <span className="text-zinc-600">•</span>
        <span className="tabular-money text-zinc-400">390 × 844 pt (47/34pt)</span>
        <button
          type="button"
          onClick={toggleDesktopFrame}
          className="ml-1 inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white transition cursor-pointer"
        >
          <Monitor size={13} />
          Mở rộng
        </button>
      </div>

      {/* Khung nhôm Midnight iPhone 13 — co giãn thuần CSS để luôn trọn khung trên laptop 1024×768 / 1280×800! */}
      <div
        className="flex items-center justify-center"
        style={{
          height: 'min(868px, calc(100dvh - 80px))',
        }}
      >
        <div
          style={{
            transform: 'scale(min(1, calc((100dvh - 80px) / 868px)))',
            transformOrigin: 'center center',
          }}
          className="relative w-[414px] h-[868px] shrink-0 rounded-[56px] p-[12px] bg-gradient-to-b from-zinc-700 via-zinc-900 to-zinc-800 shadow-[0_30px_90px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.12)_inset]"
        >
        <div className="absolute -left-[3px] top-[148px] w-[3px] h-8 bg-zinc-700 rounded-l-sm" />
        <div className="absolute -left-[3px] top-[202px] w-[3px] h-14 bg-zinc-700 rounded-l-sm" />
        <div className="absolute -left-[3px] top-[270px] w-[3px] h-14 bg-zinc-700 rounded-l-sm" />
        <div className="absolute -right-[3px] top-[220px] w-[3px] h-20 bg-zinc-700 rounded-r-sm" />

        {/* Màn hình OLED 390×844pt — LÀ PORTAL CONTAINER cho mọi Sheet & Toast! */}
        <div
          ref={setScreenEl}
          style={
            {
              '--safe-top': '47px',
              '--safe-bottom': '34px',
              transform: 'translateZ(0)', // Tạo containing block cho position:fixed bên trong khung!
            } as React.CSSProperties
          }
          className="relative w-[390px] h-[844px] rounded-[45px] overflow-hidden bg-app-bg text-text-main flex flex-col ring-1 ring-black"
        >
          {/* iOS Status Bar + Tai thỏ Notch chuẩn iPhone 13 (47pt) */}
          <div className="pointer-events-none absolute top-0 inset-x-0 z-50 h-[47px] flex items-center justify-between px-7 text-[13px] font-semibold text-text-main">
            <span className="tabular-money tracking-tight w-14">{clock}</span>
            <div className="w-[152px] h-[30px] -mt-3 bg-black rounded-b-[18px] flex items-center justify-center gap-2.5 shadow-sm">
              <div className="w-10 h-1 rounded-full bg-zinc-800" />
              <div className="w-2.5 h-2.5 rounded-full bg-[#0e1628] ring-1 ring-zinc-800" />
            </div>
            <div className="flex items-center justify-end gap-1.5 w-14">
              <CellSignalFull size={14} weight="fill" />
              <WifiHigh size={14} weight="bold" />
              <BatteryHigh size={17} weight="fill" className="text-emerald-500" />
            </div>
          </div>

          <PortalContainerContext.Provider value={screenEl}>
            <div className="relative flex-1 w-full h-full overflow-hidden">
              {children}
            </div>
          </PortalContainerContext.Provider>

          {/* Toaster nằm gọn BÊN TRONG khung iPhone 13 */}
          <Toaster
            position="top-center"
            offset="52px"
            toastOptions={{
              className:
                '!rounded-2xl !bg-zinc-900 !text-zinc-100 !border !border-white/15 !text-xs !font-medium !shadow-2xl !max-w-[358px]',
            }}
          />

          {/* Home Indicator 34pt */}
          <div className="pointer-events-none absolute bottom-2 inset-x-0 z-50 flex justify-center">
            <div className="w-[134px] h-[5px] rounded-full bg-zinc-900/35 dark:bg-white/35" />
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
