import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  EyeSlash,
  PiggyBank,
  Sparkle,
  Wallet as WalletIcon,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { Card } from '@/components/ui/card';
import { useHaptics } from '@/hooks/useHaptics';
import { cn } from '@/lib/utils';

interface BalanceCarouselProps {
  netWorth: number;
  monthlyIncome: number;
  monthlyExpense: number;
  totalSavings: number;
  totalSavingsTarget: number;
  walletCount: number;
  privacyMode: boolean;
  onTogglePrivacy: () => void;
}

/**
 * Apple Wallet Inspired 3-View Carousel Card:
 * Vuốt ngang mượt mà giữa: (0) Tổng tài sản ròng, (1) Dòng tiền tháng, (2) Quỹ tiết kiệm.
 */
export function BalanceCarousel({
  netWorth,
  monthlyIncome,
  monthlyExpense,
  totalSavings,
  totalSavingsTarget,
  walletCount,
  privacyMode,
  onTogglePrivacy,
}: BalanceCarouselProps) {
  const [slide, setSlide] = useState(0);
  const { triggerLight } = useHaptics();

  const netCashflow = monthlyIncome - monthlyExpense;
  const savingsPct =
    totalSavingsTarget > 0
      ? Math.min(100, Math.round((totalSavings / totalSavingsTarget) * 100))
      : 0;

  const goSlide = (idx: number) => {
    triggerLight();
    setSlide((idx + 3) % 3);
  };

  return (
    <Card className="relative overflow-hidden p-5 bg-gradient-to-br from-[#121824] via-[#0D1118] to-[#080B10] text-white border-white/10 select-none">
      {/* Glow ánh sáng nền tinh tế */}
      <div
        className={cn(
          'pointer-events-none absolute -top-16 -right-12 w-52 h-52 rounded-full blur-3xl transition-colors duration-500',
          slide === 0 && 'bg-emerald-500/22',
          slide === 1 && 'bg-sky-500/22',
          slide === 2 && 'bg-indigo-500/25'
        )}
      />
      <div className="pointer-events-none absolute -bottom-16 -left-12 w-44 h-44 rounded-full bg-indigo-500/15 blur-3xl" />

      {/* Thanh tiêu đề thẻ + Nút mắt Privacy */}
      <div className="relative z-10 flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          {slide === 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <WalletIcon size={14} weight="fill" />
              Tổng tài sản ròng
            </span>
          )}
          {slide === 1 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
              <Sparkle size={14} weight="fill" />
              Dòng tiền tháng này
            </span>
          )}
          {slide === 2 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-400">
              <PiggyBank size={14} weight="fill" />
              Tổng hũ tiết kiệm
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onTogglePrivacy}
          aria-label="Ẩn/Hiện số dư"
          className="inline-flex items-center gap-1 rounded-full bg-white/8 hover:bg-white/15 border border-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-300 cursor-pointer"
        >
          {privacyMode ? <EyeSlash size={13} /> : <Eye size={13} />}
          <span>{privacyMode ? 'Đang ẩn' : 'Chạm ẩn'}</span>
        </button>
      </div>

      {/* Vùng vuốt ngang 3 góc nhìn */}
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={(_e, info) => {
          if (info.offset.x < -42) goSlide(slide + 1);
          else if (info.offset.x > 42) goSlide(slide - 1);
        }}
        className="relative z-10 min-h-[108px] cursor-grab active:cursor-grabbing"
      >
        <AnimatePresence mode="wait" initial={false}>
          {slide === 0 && (
            <motion.div
              key="slide-networth"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="space-y-3"
            >
              <div>
                <AmountDisplay
                  amount={netWorth}
                  privacyMode={privacyMode}
                  onDoubleTap={onTogglePrivacy}
                  className="text-[32px] leading-none font-extrabold tracking-tight text-white"
                />
                <p className="mt-1.5 text-[11px] text-zinc-400">
                  Tổng hợp từ {walletCount} ví (Đã khấu trừ dư nợ ví trả sau)
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-zinc-400">
                    <ArrowDownLeft size={12} weight="bold" className="text-emerald-400" />
                    Tổng thu tháng
                  </span>
                  <AmountDisplay
                    amount={monthlyIncome}
                    compact
                    privacyMode={privacyMode}
                    className="text-sm font-bold text-emerald-400 mt-0.5"
                  />
                </div>
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-zinc-400">
                    <ArrowUpRight size={12} weight="bold" className="text-rose-400" />
                    Tổng chi tháng
                  </span>
                  <AmountDisplay
                    amount={monthlyExpense}
                    compact
                    privacyMode={privacyMode}
                    className="text-sm font-bold text-rose-400 mt-0.5"
                  />
                </div>
              </div>
            </motion.div>
          )}

          {slide === 1 && (
            <motion.div
              key="slide-cashflow"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="space-y-3"
            >
              <div>
                <AmountDisplay
                  amount={netCashflow}
                  showSign
                  privacyMode={privacyMode}
                  onDoubleTap={onTogglePrivacy}
                  className={cn(
                    'text-[32px] leading-none font-extrabold tracking-tight',
                    netCashflow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  )}
                />
                <p className="mt-1.5 text-[11px] text-zinc-400">
                  Chênh lệch Thu - Chi thực tế trong tháng đang chọn
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-500"
                    style={{
                      width: `${
                        monthlyIncome + monthlyExpense > 0
                          ? (monthlyIncome / (monthlyIncome + monthlyExpense)) * 100
                          : 50
                      }%`,
                    }}
                  />
                  <div className="h-full flex-1 bg-rose-500" />
                </div>
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>
                    Thu:{' '}
                    <AmountDisplay
                      amount={monthlyIncome}
                      compact
                      privacyMode={privacyMode}
                      className="text-emerald-300 font-bold"
                    />
                  </span>
                  <span>
                    Chi:{' '}
                    <AmountDisplay
                      amount={monthlyExpense}
                      compact
                      privacyMode={privacyMode}
                      className="text-rose-300 font-bold"
                    />
                  </span>
                </div>
              </div>
            </motion.div>
          )}

          {slide === 2 && (
            <motion.div
              key="slide-savings"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="space-y-3"
            >
              <div>
                <AmountDisplay
                  amount={totalSavings}
                  privacyMode={privacyMode}
                  onDoubleTap={onTogglePrivacy}
                  className="text-[32px] leading-none font-extrabold tracking-tight text-indigo-300"
                />
                <p className="mt-1.5 text-[11px] text-zinc-400">
                  Đã tích lũy {savingsPct}% tổng mục tiêu các hũ tiết kiệm
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-500"
                    style={{ width: `${savingsPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Đang giữ trong hũ</span>
                  <span>
                    Đích:{' '}
                    <AmountDisplay
                      amount={totalSavingsTarget}
                      compact
                      privacyMode={privacyMode}
                      className="text-white font-bold"
                    />
                  </span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Chấm chuyển slide */}
      <div className="relative z-10 mt-3 flex items-center justify-center gap-1.5">
        {[
          { idx: 0, label: 'Tài sản' },
          { idx: 1, label: 'Dòng tiền' },
          { idx: 2, label: 'Tiết kiệm' },
        ].map((dot) => (
          <button
            key={dot.idx}
            type="button"
            onClick={() => goSlide(dot.idx)}
            className={cn(
              'h-1.5 rounded-full transition-all cursor-pointer',
              slide === dot.idx
                ? 'w-6 bg-emerald-400'
                : 'w-2 bg-white/25 hover:bg-white/40'
            )}
            aria-label={dot.label}
          />
        ))}
      </div>
    </Card>
  );
}
