import {
  CaretLeft,
  CaretRight,
  Eye,
  EyeSlash,
  MoonStars,
  SunDim,
} from '@phosphor-icons/react';
import { db } from '@/db';
import type { UserSettings } from '@/db/schema';
import { formatMonthTitle, shiftMonthKey } from '@/lib/finance/dateUtils';
import { useUIStore } from '@/stores/useUIStore';
import { useHaptics } from '@/hooks/useHaptics';
import { cn } from '@/lib/utils';

interface LargeHeaderProps {
  title: string;
  subtitle?: string;
  scrolled: boolean;
  settings: UserSettings;
  showMonthPicker?: boolean;
}

/**
 * Tiêu đề lớn chuẩn iOS (Large Title) tự thu gọn mượt thành thanh kính mờ khi cuộn trang.
 */
export function LargeHeader({
  title,
  subtitle,
  scrolled,
  settings,
  showMonthPicker = true,
}: LargeHeaderProps) {
  const { selectedMonth, setSelectedMonth } = useUIStore();
  const { triggerLight } = useHaptics();

  const togglePrivacy = async () => {
    triggerLight();
    await db.settings.update('default', {
      privacyMode: !settings.privacyMode,
    });
  };

  const toggleTheme = async () => {
    triggerLight();
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    await db.settings.update('default', { theme: nextTheme });
  };

  return (
    <header className="sticky top-0 z-30 w-full">
      {/* Thanh Top Bar kính mờ cố định */}
      <div
        style={{ paddingTop: 'calc(var(--safe-top) + 6px)' }}
        className={cn(
          'px-4 pb-2.5 flex items-center justify-between transition-all duration-200 border-b',
          scrolled
            ? 'ios-glass border-subtle-border'
            : 'bg-app-bg/90 backdrop-blur-md border-transparent'
        )}
      >
        {/* Bộ chọn tháng nhỏ gọn */}
        {showMonthPicker ? (
          <div className="inline-flex items-center rounded-full bg-card-bg border border-subtle-border p-0.5">
            <button
              type="button"
              onClick={() => {
                triggerLight();
                setSelectedMonth(shiftMonthKey(selectedMonth, -1));
              }}
              aria-label="Tháng trước"
              className="w-8 h-8 rounded-full flex items-center justify-center text-text-sub hover:text-text-main active:scale-90 transition cursor-pointer"
            >
              <CaretLeft size={15} weight="bold" />
            </button>
            <span className="px-2 text-xs font-bold text-text-main tabular-money">
              {formatMonthTitle(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => {
                triggerLight();
                setSelectedMonth(shiftMonthKey(selectedMonth, 1));
              }}
              aria-label="Tháng sau"
              className="w-8 h-8 rounded-full flex items-center justify-center text-text-sub hover:text-text-main active:scale-90 transition cursor-pointer"
            >
              <CaretRight size={15} weight="bold" />
            </button>
          </div>
        ) : (
          <div className="text-xs font-semibold text-emerald-500 tracking-wide uppercase">
            Local-First PWA
          </div>
        )}

        {/* Tiêu đề thu gọn ở giữa khi cuộn xuống */}
        <div
          className={cn(
            'text-sm font-bold text-text-main transition-all duration-200 pointer-events-none',
            scrolled ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 hidden'
          )}
        >
          {title}
        </div>

        {/* Cụm nút Ẩn số dư & Chuyển Sáng/Tối (Tối thiểu 44px vùng chạm) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={togglePrivacy}
            aria-label={settings.privacyMode ? 'Hiện số tiền' : 'Ẩn số tiền'}
            className={cn(
              'w-10 h-10 rounded-full flex items-center justify-center border transition active:scale-90 cursor-pointer',
              settings.privacyMode
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                : 'bg-card-bg border-subtle-border text-text-sub hover:text-text-main'
            )}
          >
            {settings.privacyMode ? (
              <EyeSlash size={19} weight="duotone" />
            ) : (
              <Eye size={19} weight="duotone" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Đổi chế độ màu OLED Dark / Crisp Light"
            className="w-10 h-10 rounded-full flex items-center justify-center bg-card-bg border border-subtle-border text-text-sub hover:text-text-main transition active:scale-90 cursor-pointer"
          >
            {settings.theme === 'light' ? (
              <MoonStars size={19} weight="duotone" className="text-indigo-500" />
            ) : (
              <SunDim size={19} weight="duotone" className="text-amber-400" />
            )}
          </button>
        </div>
      </div>

      {/* Khối Large Title đặc trưng của iOS (Ẩn mượt khi đã cuộn) */}
      <div
        className={cn(
          'px-4 overflow-hidden transition-all duration-200 bg-app-bg',
          scrolled ? 'max-h-0 opacity-0 pt-0 pb-0' : 'max-h-24 opacity-100 pt-1.5 pb-3'
        )}
      >
        {subtitle && (
          <p className="text-xs font-medium text-text-sub mb-0.5">{subtitle}</p>
        )}
        <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-text-main">
          {title}
        </h1>
      </div>
    </header>
  );
}
