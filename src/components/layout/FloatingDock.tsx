import {
  ChartPieSlice,
  House,
  Plus,
  Receipt,
  Sparkle,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useHaptics } from '@/hooks/useHaptics';
import { useUIStore, type AppTabId } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

const LEFT_TABS: Array<{ id: AppTabId; label: string; Icon: typeof House }> = [
  { id: 'overview', label: 'Tổng quan', Icon: House },
  { id: 'ledger', label: 'Sổ GD', Icon: Receipt },
];

const RIGHT_TABS: Array<{ id: AppTabId; label: string; Icon: typeof House }> = [
  { id: 'analytics', label: 'Phân tích', Icon: ChartPieSlice },
  { id: 'hub', label: 'Tiện ích', Icon: Sparkle },
];

const IOS_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 30,
};

/**
 * Floating Glass Bottom Dock chuẩn công thái học 1 tay (Thumb-zone) trên iPhone 13.
 * Nút (+) lớn nằm ngay trung tâm giúp mở Sheet nhập liệu dưới 0.3 giây.
 */
export function FloatingDock() {
  const { activeTab, setActiveTab, openQuickAdd } = useUIStore();
  const { triggerLight } = useHaptics();

  const renderTabButton = ({
    id,
    label,
    Icon,
  }: {
    id: AppTabId;
    label: string;
    Icon: typeof House;
  }) => {
    const isActive = activeTab === id;

    return (
      <button
        key={id}
        type="button"
        onClick={() => {
          triggerLight();
          setActiveTab(id);
        }}
        className={cn(
          'relative flex-1 min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors cursor-pointer',
          isActive ? 'text-emerald-500' : 'text-text-dim hover:text-text-sub'
        )}
      >
        {isActive && (
          <motion.div
            layoutId="active-dock-pill"
            transition={IOS_SPRING}
            className="absolute inset-x-1.5 inset-y-1 rounded-2xl bg-emerald-500/12 border border-emerald-500/20"
          />
        )}
        <Icon
          size={22}
          weight={isActive ? 'fill' : 'duotone'}
          className="relative z-10"
        />
        <span className="relative z-10 text-[10px] font-semibold tracking-tight">
          {label}
        </span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Điều hướng chính"
      style={{ paddingBottom: 'calc(var(--safe-bottom) + 6px)' }}
      className="pointer-events-none absolute bottom-0 inset-x-0 z-40 px-3 pt-2 bg-gradient-to-t from-app-bg via-app-bg/80 to-transparent"
    >
      <div className="pointer-events-auto ios-glass border rounded-[26px] px-2 py-1.5 flex items-center justify-between gap-1 shadow-[0_12px_40px_rgba(0,0,0,0.32)]">
        {LEFT_TABS.map(renderTabButton)}

        {/* Nút (+) Trung tâm Siêu tốc */}
        <div className="px-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            transition={IOS_SPRING}
            onClick={() => {
              triggerLight();
              openQuickAdd();
            }}
            aria-label="Ghi nhanh giao dịch"
            className="w-[52px] h-[52px] rounded-[20px] bg-gradient-to-tr from-emerald-600 via-emerald-500 to-teal-400 text-zinc-950 flex items-center justify-center shadow-[0_8px_24px_rgba(16,185,129,0.5)] ring-2 ring-white/20 cursor-pointer"
          >
            <Plus size={26} weight="bold" />
          </motion.button>
        </div>

        {RIGHT_TABS.map(renderTabButton)}
      </div>
    </nav>
  );
}
