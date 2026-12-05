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
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Card } from '@/components/ui/card';
import { useHaptics } from '@/hooks/useHaptics';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { cn } from '@/lib/utils';

interface BalanceCarouselProps {
  netWorth: number;
  totalReceivables: number;
  totalPayables: number;
  cycleIncome: number;
  cycleExpense: number;
  fixedExpense: number;
  discretionaryExpense: number;
  totalRefunds: number;
  totalEnvelopes: number;
  totalEnvelopeTarget: number;
  walletCount: number;
}

export function BalanceCarousel({
  netWorth,
  totalReceivables,
  totalPayables,
  cycleIncome,
  cycleExpense,
  fixedExpense,
  discretionaryExpense,
  totalRefunds,
  totalEnvelopes,
  totalEnvelopeTarget,
  walletCount,
}: BalanceCarouselProps) {
  const [slide, setSlide] = useState(0);
  const privacyMode = useLedgerStore((s) => s.deviceConfig.privacyMode);
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);
  const { triggerLight } = useHaptics();

  const netCashflow = cycleIncome - cycleExpense;
  const envelopePct =
    totalEnvelopeTarget > 0
      ? Math.min(100, Math.round((totalEnvelopes / totalEnvelopeTarget) * 100))
      : 0;

  const goSlide = (idx: number) => {
    triggerLight();
    setSlide((idx + 3) % 3);
  };

  return (
    <Card className="relative overflow-hidden p-5 bg-gradient-to-br from-[#121824] via-[#0D1118] to-[#080B10] text-white border-white/10 select-none">
      <div
        className={cn(
          'pointer-events-none absolute -top-16 -right-12 w-52 h-52 rounded-full blur-3xl transition-colors duration-500',
          slide === 0 && 'bg-emerald-500/22',
          slide === 1 && 'bg-sky-500/22',
          slide === 2 && 'bg-indigo-500/25'
        )}
      />

      <div className="relative z-10 flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          {slide === 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <WalletIcon size={14} weight="fill" />
              Tài sản ròng toàn diện
            </span>
          )}
          {slide === 1 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
              <Sparkle size={14} weight="fill" />
              Dòng tiền ròng kỳ này
            </span>
          )}
          {slide === 2 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-400">
              <PiggyBank size={14} weight="fill" />
              Quỹ tích lũy (Envelopes)
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void updateDeviceConfig({ privacyMode: !privacyMode })}
          aria-label="Ẩn/Hiện số dư"
          className="inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 cursor-pointer"
        >
          {privacyMode ? <EyeSlash size={13} /> : <Eye size={13} />}
          <span>{privacyMode ? 'Đang ẩn' : 'Ẩn số'}</span>
        </button>
      </div>

      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={(_e, info) => {
          if (info.offset.x < -42) goSlide(slide + 1);
          else if (info.offset.x > 42) goSlide(slide - 1);
        }}
        className="relative z-10 min-h-[114px] cursor-grab active:cursor-grabbing"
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
                <MoneyDisplay
                  amount={netWorth}
                  allowDoubleTapToggle
                  className="text-[32px] leading-none font-extrabold tracking-tight text-white"
                />
                <p className="mt-1.5 text-[11px] text-zinc-300">
                  {walletCount} ví + Hũ + Phải thu (
                  <MoneyDisplay
                    amount={totalReceivables}
                    compact
                    className="text-emerald-300 font-bold"
                  />
                  ) − Phải trả (
                  <MoneyDisplay
                    amount={totalPayables}
                    compact
                    className="text-rose-300 font-bold"
                  />
                  )
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-zinc-300">
                    <ArrowDownLeft
                      size={12}
                      weight="bold"
                      className="text-emerald-400"
                    />
                    Tổng thu kỳ
                  </span>
                  <MoneyDisplay
                    amount={cycleIncome}
                    compact
                    className="text-sm font-bold text-emerald-400 mt-0.5"
                  />
                </div>
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-zinc-300">
                    <ArrowUpRight
                      size={12}
                      weight="bold"
                      className="text-rose-400"
                    />
                    Tổng chi ròng
                  </span>
                  <MoneyDisplay
                    amount={cycleExpense}
                    compact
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
              className="space-y-2.5"
            >
              <div>
                <MoneyDisplay
                  amount={netCashflow}
                  showSign
                  allowDoubleTapToggle
                  className={cn(
                    'text-[32px] leading-none font-extrabold tracking-tight',
                    netCashflow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  )}
                />
                <p className="mt-1.5 text-[11px] text-zinc-300">
                  Cố định:{' '}
                  <MoneyDisplay
                    amount={fixedExpense}
                    compact
                    className="font-bold text-white"
                  />{' '}
                  • Linh hoạt:{' '}
                  <MoneyDisplay
                    amount={discretionaryExpense}
                    compact
                    className="font-bold text-rose-300"
                  />
                  {totalRefunds > 0 && (
                    <>
                      {' '}
                      • Hoàn:{' '}
                      <MoneyDisplay
                        amount={totalRefunds}
                        compact
                        className="font-bold text-emerald-300"
                      />
                    </>
                  )}
                </p>
              </div>

              <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden flex">
                <div
                  className="h-full bg-emerald-400 transition-all duration-500"
                  style={{
                    width: `${
                      cycleIncome + cycleExpense > 0
                        ? (cycleIncome / (cycleIncome + cycleExpense)) * 100
                        : 50
                    }%`,
                  }}
                />
                <div className="h-full flex-1 bg-rose-500" />
              </div>
            </motion.div>
          )}

          {slide === 2 && (
            <motion.div
              key="slide-envelopes"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="space-y-3"
            >
              <div>
                <MoneyDisplay
                  amount={totalEnvelopes}
                  allowDoubleTapToggle
                  className="text-[32px] leading-none font-extrabold tracking-tight text-indigo-300"
                />
                <p className="mt-1.5 text-[11px] text-zinc-300">
                  Đang khoanh vùng trong ví mẹ • Đạt {envelopePct}% mục tiêu
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-500"
                    style={{ width: `${envelopePct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-zinc-300">
                  <span>0% đếm trùng tài sản</span>
                  <span>
                    Đích:{' '}
                    <MoneyDisplay
                      amount={totalEnvelopeTarget}
                      compact
                      className="text-white font-bold"
                    />
                  </span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <div className="relative z-10 mt-3 flex items-center justify-center gap-1.5">
        {[0, 1, 2].map((idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => goSlide(idx)}
            className={cn(
              'h-1.5 rounded-full transition-all cursor-pointer',
              slide === idx ? 'w-6 bg-emerald-400' : 'w-2 bg-white/30'
            )}
            aria-label={`Slide ${idx + 1}`}
          />
        ))}
      </div>
    </Card>
  );
}
