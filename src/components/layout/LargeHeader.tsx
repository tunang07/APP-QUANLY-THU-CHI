import {
  ArrowUUpLeft,
  ArrowUUpRight,
  CaretLeft,
  CaretRight,
  Eye,
  EyeSlash,
  MoonStars,
  SunDim,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { shiftCycleKey } from '@/domain/finance/budgetCycle';
import { useHaptics } from '@/hooks/useHaptics';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface LargeHeaderProps {
  title: string;
  cycleLabel: string;
  collapsed: boolean;
  showCyclePicker?: boolean;
}

/**
 * Sticky Top Bar siêu ổn định (trị triệt để P2-01 — 0px layout shift!):
 * - Chiều cao cố định 100% ở mọi trạng thái cuộn (Large Title nằm trong scroll body qua <LargePageTitle />
 *   và được theo dõi bằng IntersectionObserver).
 * - Rút gọn thông minh cả nhãn chu kỳ dương lịch ("Tháng 05/2026" -> "T05/26")
 *   lẫn chu kỳ lương tùy chỉnh ("25/11 – 24/12" -> "25/11–24/12") khi thu gọn.
 */
export function LargeHeader({
  title,
  cycleLabel,
  collapsed,
  showCyclePicker = true,
}: LargeHeaderProps) {
  const { selectedCycle, setSelectedCycle } = useUIStore();
  const deviceConfig = useLedgerStore((s) => s.deviceConfig);
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);
  const undoStackLen = useLedgerStore((s) => s.undoStack.length);
  const redoStackLen = useLedgerStore((s) => s.redoStack.length);
  const undoLast = useLedgerStore((s) => s.undoLast);
  const redoLast = useLedgerStore((s) => s.redoLast);
  const tenant = useLedgerStore((s) => s.tenant);
  const switchTenant = useLedgerStore((s) => s.switchTenant);
  const { triggerLight } = useHaptics();

  const togglePrivacy = async () => {
    triggerLight();
    await updateDeviceConfig({ privacyMode: !deviceConfig.privacyMode });
  };

  const toggleTheme = async () => {
    triggerLight();
    const nextTheme = deviceConfig.theme === 'dark' ? 'light' : 'dark';
    await updateDeviceConfig({ theme: nextTheme });
  };

  const handleGlobalUndo = async () => {
    triggerLight();
    const label = await undoLast();
    if (label) toast.success(label);
  };

  const handleGlobalRedo = async () => {
    triggerLight();
    const label = await redoLast();
    if (label) toast.success(label);
  };

  const compactCycleLabel = collapsed
    ? cycleLabel
        .replace(/^Tháng\s+(\d{2})\/20(\d{2})$/, 'T$1/$2')
        .replace(/\s*[–-]\s*/g, '–')
    : cycleLabel;

  return (
    <header className="sticky top-0 z-30 w-full">
      {/* Banner cố định không thể bỏ lỡ khi đang dùng Sandbox Demo (vibevidb_demo) */}
      {tenant === 'demo' && (
        <div
          style={{ paddingTop: 'calc(var(--safe-top) + 4px)' }}
          className="px-4 pb-2 bg-rose-600 text-white flex items-center justify-between gap-2 text-[11px] font-bold"
        >
          <span className="truncate">🧪 CHẾ ĐỘ MINH HỌA (Sổ thật an toàn)</span>
          <button
            type="button"
            onClick={() => void switchTenant('prod')}
            className="rounded-lg bg-white/20 hover:bg-white/30 px-2.5 py-1 text-[11px] font-extrabold shrink-0 cursor-pointer"
          >
            Về sổ thật
          </button>
        </div>
      )}

      {/* Thanh Top Bar kính mờ chiều cao cố định (ZERO scroll jump!) */}
      <div
        style={{
          paddingTop:
            tenant === 'demo' ? '8px' : 'calc(var(--safe-top) + 6px)',
        }}
        className={cn(
          'px-3.5 pb-2.5 flex items-center justify-between gap-1.5 transition-colors duration-200 border-b',
          collapsed
            ? 'ios-glass border-subtle-border'
            : 'bg-app-bg/95 backdrop-blur-md border-transparent'
        )}
      >
        {showCyclePicker ? (
          <div className="inline-flex items-center rounded-full bg-card-bg border border-subtle-border p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerLight();
                setSelectedCycle(shiftCycleKey(selectedCycle, -1));
              }}
              aria-label="Chu kỳ trước"
              className="w-7 h-7 rounded-full flex items-center justify-center text-text-sub hover:text-text-main active:scale-90 transition cursor-pointer"
            >
              <CaretLeft size={14} weight="bold" />
            </button>
            <span className="px-1.5 text-[11.5px] font-bold text-text-main tabular-money whitespace-nowrap">
              {compactCycleLabel}
            </span>
            <button
              type="button"
              onClick={() => {
                triggerLight();
                setSelectedCycle(shiftCycleKey(selectedCycle, 1));
              }}
              aria-label="Chu kỳ sau"
              className="w-7 h-7 rounded-full flex items-center justify-center text-text-sub hover:text-text-main active:scale-90 transition cursor-pointer"
            >
              <CaretRight size={14} weight="bold" />
            </button>
          </div>
        ) : (
          <div className="text-xs font-extrabold text-tone-emerald tracking-wide uppercase shrink-0">
            VibeVí
          </div>
        )}

        {/* Tiêu đề thu gọn bằng transform/opacity thuần (0 layout shift) */}
        <span
          className={cn(
            'text-[13px] font-extrabold text-text-main transition-all duration-200 pointer-events-none whitespace-nowrap text-center flex-1 min-w-0 truncate',
            collapsed
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-1.5'
          )}
        >
          {title}
        </span>

        {/* Cụm Undo / Redo + Privacy + Theme */}
        <div className="flex items-center gap-1 shrink-0">
          {undoStackLen > 0 && (
            <button
              type="button"
              onClick={() => void handleGlobalUndo()}
              aria-label="Hoàn tác thao tác gần nhất"
              title="Hoàn tác thao tác vừa rồi"
              className="w-8 h-8 rounded-full flex items-center justify-center bg-card-bg border border-subtle-border text-tone-indigo active:scale-90 transition cursor-pointer"
            >
              <ArrowUUpLeft size={15} weight="bold" />
            </button>
          )}
          {redoStackLen > 0 && undoStackLen === 0 && (
            <button
              type="button"
              onClick={() => void handleGlobalRedo()}
              aria-label="Làm lại thao tác vừa hoàn tác"
              title="Làm lại thao tác"
              className="w-8 h-8 rounded-full flex items-center justify-center bg-card-bg border border-subtle-border text-tone-emerald active:scale-90 transition cursor-pointer"
            >
              <ArrowUUpRight size={15} weight="bold" />
            </button>
          )}

          <button
            type="button"
            onClick={togglePrivacy}
            aria-label={deviceConfig.privacyMode ? 'Hiện số tiền' : 'Ẩn số tiền'}
            className={cn(
              'w-8 h-8 rounded-full flex items-center justify-center border transition active:scale-90 cursor-pointer',
              deviceConfig.privacyMode
                ? 'bg-amber-500/15 border-amber-500/40 text-tone-amber'
                : 'bg-card-bg border-subtle-border text-text-sub hover:text-text-main'
            )}
          >
            {deviceConfig.privacyMode ? (
              <EyeSlash size={17} weight="duotone" />
            ) : (
              <Eye size={17} weight="duotone" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Đổi chế độ màu Sáng/Tối"
            className="w-8 h-8 rounded-full flex items-center justify-center bg-card-bg border border-subtle-border text-text-sub hover:text-text-main transition active:scale-90 cursor-pointer"
          >
            {deviceConfig.theme === 'light' ? (
              <MoonStars size={17} weight="duotone" className="text-tone-indigo" />
            ) : (
              <SunDim size={17} weight="duotone" className="text-tone-amber" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

/**
 * Large Title nằm trực tiếp trong luồng cuộn (ngoài `<header sticky>`):
 * Cuộn mượt tự nhiên 60fps trên Safari WebKit và hoàn toàn không bao giờ gây nhảy scrollTop!
 */
export function LargePageTitle({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="px-4 pt-2 pb-2.5 bg-app-bg">
      {subtitle && (
        <p className="text-xs font-medium text-text-sub mb-0.5">{subtitle}</p>
      )}
      <h1 className="text-[26px] leading-tight font-extrabold tracking-tight text-text-main">
        {title}
      </h1>
    </div>
  );
}
