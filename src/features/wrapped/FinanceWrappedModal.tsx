import { useEffect, useMemo, useState } from 'react';
import { ShareNetwork, Sparkle, X } from '@phosphor-icons/react';
import { format } from 'date-fns';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { buildCycleCategoryBreakdown } from '@/domain/finance/cycleAnalytics';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useMoney } from '@/hooks/useMoney';
import { shareOrDownloadFileSafe } from '@/lib/backup/atomicBackup';
import { useUIStore } from '@/stores/useUIStore';

interface FinanceWrappedModalProps {
  vm: CycleViewModel;
}

/**
 * Finance Wrapped Story 5 Slides:
 * - 100% tuân thủ Privacy Mode (ẩn toàn bộ số tiền trên cả giao diện lẫn ảnh PNG xuất ra).
 * - Giải phóng triệt để bộ nhớ Canvas (`width = 0; height = 0`) sau khi `toBlob` hoàn tất.
 * - Dựng sẵn File PNG ngay khi mở Modal để bấm Chia sẻ gọi `navigator.share` ĐỒNG BỘ tick-1!
 */
export function FinanceWrappedModal({ vm }: FinanceWrappedModalProps) {
  const { wrappedModalOpen, setWrappedModalOpen } = useUIStore();
  const [slide, setSlide] = useState(0);
  const [readyPngFile, setReadyPngFile] = useState<File | null>(null);
  const { formatMoney, privacyMode } = useMoney();

  const {
    allActiveEntries,
    accountMap,
    cycleWindow,
    prevCycleKey,
    totals,
    zeroSpendDays,
    longestZeroStreak,
    peakDiscretionaryDay,
    activeEnvelopes,
    derived,
    excludedEventTags,
  } = vm;

  const topDiscretionary = useMemo(
    () =>
      buildCycleCategoryBreakdown({
        entries: allActiveEntries,
        accountMap,
        cycleKey: cycleWindow.cycleKey,
        prevCycleKey,
        excludeFixed: true,
        excludedEventTags,
      }).slice(0, 3),
    [
      allActiveEntries,
      accountMap,
      cycleWindow.cycleKey,
      prevCycleKey,
      excludedEventTags,
    ]
  );

  const persona = useMemo(() => {
    const boba = topDiscretionary.find((c) => c.categoryId === 'cat_drink');
    const shop = topDiscretionary.find((c) => c.categoryId === 'cat_shopping');
    if (totals.savingsRate >= 30) {
      return {
        badge: '🏆 Bậc Thầy Tích Lũy',
        tagline:
          'Tỉ lệ giữ lại thu nhập vượt mốc 30% — phong độ quản lý tài chính cực vững!',
      };
    }
    if (boba && boba.amount >= 300_000) {
      return {
        badge: '☕ Tín Đồ Cà Phê Công Sở',
        tagline:
          'Năng lượng làm việc mỗi ngày khởi động bằng những ly cà phê & trà chất lượng!',
      };
    }
    if (shop && shop.amount >= 500_000) {
      return {
        badge: '🛍️ Tay Săn Deal Tinh Anh',
        tagline:
          'Nhịp mua sắm linh hoạt sôi động — nhớ kiểm tra What-If trước khi chốt đơn lớn nhé!',
      };
    }
    if (zeroSpendDays >= 5) {
      return {
        badge: '✨ Kỷ Luật Tối Giản',
        tagline:
          'Bản lĩnh thép với chuỗi ngày 0 đồng không phát sinh chi tiêu linh hoạt!',
      };
    }
    return {
      badge: '🍽️ Người Thưởng Thức Ẩm Thực',
      tagline:
        'Đầu tư xứng đáng cho sức khỏe và những bữa ăn ngon sau giờ làm việc!',
    };
  }, [topDiscretionary, totals.savingsRate, zeroSpendDays]);

  useEffect(() => {
    if (!wrappedModalOpen) return;
    let cancelled = false;

    const canvas = document.createElement('canvas');
    canvas.width = 780;
    canvas.height = 1120;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 780, 1120);
    grad.addColorStop(0, '#071512');
    grad.addColorStop(0.5, '#0B0F19');
    grad.addColorStop(1, '#16112E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 780, 1120);

    ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, 708, 1048);

    ctx.fillStyle = '#34D399';
    ctx.font = 'bold 24px "Be Vietnam Pro", sans-serif';
    ctx.fillText(
      `VIBEVÍ WRAPPED • ${cycleWindow.label.toUpperCase()}`,
      76,
      110,
      628
    );

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 44px "Be Vietnam Pro", sans-serif';
    ctx.fillText(persona.badge, 76, 195, 628);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '500 23px "Be Vietnam Pro", sans-serif';
    ctx.fillText(
      `Tỉ lệ tiết kiệm: ${totals.savingsRate}%  •  ${zeroSpendDays} Ngày 0đ`,
      76,
      250,
      628
    );

    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(76, 300, 628, 180);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 22px "Be Vietnam Pro", sans-serif';
    ctx.fillText('TỔNG THU KỲ', 110, 355, 280);
    ctx.fillText('TỔNG CHI RÒNG', 420, 355, 260);

    ctx.fillStyle = '#10B981';
    ctx.font = '800 34px "Be Vietnam Pro", sans-serif';
    ctx.fillText(formatMoney(totals.totalIncome), 110, 420, 290);

    ctx.fillStyle = '#F43F5E';
    ctx.fillText(formatMoney(totals.totalExpense), 420, 420, 260);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 24px "Be Vietnam Pro", sans-serif';
    ctx.fillText('TOP CHI LINH HOẠT (ĐÃ TÁCH CHI CỐ ĐỊNH)', 76, 560, 628);

    topDiscretionary.forEach((cat, idx) => {
      const y = 630 + idx * 95;
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(76, y - 45, 628, 74);
      ctx.fillStyle = '#FAFAFA';
      ctx.font = '700 23px "Be Vietnam Pro", sans-serif';
      ctx.fillText(`#${idx + 1}  ${cat.icon} ${cat.name}`, 102, y, 360);
      ctx.fillStyle = '#34D399';
      ctx.textAlign = 'right';
      ctx.fillText(formatMoney(cat.amount), 676, y, 200);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#818CF8';
    ctx.font = '600 22px "Be Vietnam Pro", sans-serif';
    ctx.fillText(
      `Quỹ tích lũy: ${formatMoney(derived.totalEnvelopes)}`,
      76,
      970,
      628
    );

    ctx.fillStyle = '#71717A';
    ctx.font = '500 19px "Be Vietnam Pro", sans-serif';
    ctx.fillText(
      'VibeVí Double-Entry Shadow Ledger • iPhone 13 PWA',
      76,
      1035,
      628
    );

    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (!cancelled && blob) {
        setReadyPngFile(
          new File([blob], `VibeVi-Wrapped-${cycleWindow.cycleKey}.png`, {
            type: 'image/png',
          })
        );
      }
    }, 'image/png');

    return () => {
      cancelled = true;
    };
  }, [
    wrappedModalOpen,
    cycleWindow,
    persona,
    totals,
    zeroSpendDays,
    topDiscretionary,
    derived.totalEnvelopes,
    formatMoney,
    privacyMode,
  ]);

  if (!wrappedModalOpen) return null;

  const handleShareCard = () => {
    if (!readyPngFile) {
      toast.info('Đang dựng ảnh kỷ niệm, thử lại sau 1 giây');
      return;
    }
    void shareOrDownloadFileSafe(
      readyPngFile,
      `VibeVí Wrapped ${cycleWindow.label}`
    ).then((mode) => {
      toast.success(
        mode === 'shared'
          ? 'Đã mở Share Sheet iOS để lưu vào Ảnh / gửi Story!'
          : 'Đã tải thẻ ảnh Finance Wrapped (.PNG)!'
      );
    });
  };

  const SLIDE_BG = [
    'from-emerald-950 via-zinc-950 to-black',
    'from-rose-950 via-zinc-950 to-black',
    'from-amber-950 via-zinc-950 to-black',
    'from-indigo-950 via-zinc-950 to-black',
    'from-teal-950 via-indigo-950 to-black',
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md">
      <div
        className={`relative w-full max-w-[390px] h-full sm:max-h-[844px] sm:rounded-[42px] overflow-hidden bg-gradient-to-b ${SLIDE_BG[slide]} text-white flex flex-col justify-between p-6 select-none`}
      >
        <div className="space-y-3 pt-[var(--safe-top)] relative z-20">
          <div className="grid grid-cols-5 gap-1.5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-1 rounded-full bg-white/20 overflow-hidden"
              >
                <div
                  className="h-full bg-white transition-all duration-200"
                  style={{ width: idx <= slide ? '100%' : '0%' }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-400">
              <Sparkle size={14} weight="fill" />
              Wrapped • {cycleWindow.label}
            </span>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => {
                setWrappedModalOpen(false);
                setSlide(0);
              }}
              className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>
        </div>

        <div className="absolute inset-x-0 top-24 bottom-24 z-10 grid grid-cols-3">
          <div
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
            className="cursor-pointer"
          />
          <div
            onClick={() => setSlide((s) => Math.min(4, s + 1))}
            className="col-span-2 cursor-pointer"
          />
        </div>

        <div className="relative z-20 my-auto pointer-events-none">
          <motion.div
            key={`wrapped-slide-${slide}`}
            initial={{ opacity: 0.4, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {slide === 0 && (
              <div className="space-y-5 text-center">
                <p className="text-xs font-bold uppercase tracking-widest text-emerald-300">
                  Tổng kết {cycleWindow.label}
                </p>
                <h2 className="text-3xl font-extrabold">{persona.badge}</h2>
                <p className="text-sm text-zinc-300 leading-relaxed px-2">
                  {persona.tagline}
                </p>
                <div className="rounded-3xl bg-white/10 border border-white/15 p-5 space-y-2">
                  <p className="text-xs text-zinc-300">
                    Tổng chi ròng (đã trừ hoàn tiền)
                  </p>
                  <MoneyDisplay
                    amount={totals.totalExpense}
                    className="text-3xl font-extrabold text-rose-400"
                  />
                  <p className="text-xs text-emerald-400">
                    Thu: <MoneyDisplay amount={totals.totalIncome} />
                  </p>
                </div>
              </div>
            )}

            {slide === 1 && (
              <div className="space-y-4">
                <p className="text-xs font-bold uppercase tracking-widest text-rose-300">
                  Top 3 Chi Linh Hoạt (Đã tách Chi cố định)
                </p>
                <h2 className="text-2xl font-extrabold">
                  Chi tiêu linh hoạt đi đâu nhiều nhất?
                </h2>
                {topDiscretionary.length === 0 ? (
                  <div className="rounded-2xl bg-white/10 border border-white/12 p-5 text-center text-sm text-zinc-300">
                    Chưa có khoản chi linh hoạt nào trong kỳ này.
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    {topDiscretionary.map((c, idx) => (
                      <div
                        key={c.categoryId}
                        className="rounded-2xl bg-white/10 border border-white/12 p-4 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">{c.icon}</span>
                          <div>
                            <p className="text-sm font-extrabold">
                              #{idx + 1} {c.name}
                            </p>
                            <p className="text-xs text-zinc-300">
                              Chiếm {c.sharePct.toFixed(0)}% chi linh hoạt ({c.txCount} bút toán)
                            </p>
                          </div>
                        </div>
                        <MoneyDisplay
                          amount={c.amount}
                          compact
                          className="text-sm font-extrabold text-rose-300"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {slide === 2 && (
              <div className="space-y-5 text-center">
                <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                  Cực đại &amp; Kỷ luật (Không tính Chi cố định)
                </p>
                <div className="rounded-3xl bg-white/10 border border-white/15 p-5 space-y-1">
                  <p className="text-xs text-zinc-300">
                    Ngày chi linh hoạt cao nhất
                  </p>
                  <p className="text-2xl font-extrabold text-rose-400">
                    {peakDiscretionaryDay
                      ? format(new Date(peakDiscretionaryDay.dateMs), 'dd/MM')
                      : 'Chưa phát sinh'}
                  </p>
                  <MoneyDisplay
                    amount={peakDiscretionaryDay?.amount ?? 0}
                    className="text-lg font-bold"
                  />
                </div>

                <div className="rounded-3xl bg-amber-500/15 border border-amber-400/35 p-5 space-y-1">
                  <p className="text-xs text-amber-300 font-bold">
                    ✨ Huy hiệu Ngày 0 Đồng
                  </p>
                  <p className="text-3xl font-extrabold text-amber-300 tabular-money">
                    {zeroSpendDays} ngày
                  </p>
                  <p className="text-xs text-zinc-200">
                    Chuỗi dài nhất: {longestZeroStreak} ngày liên tiếp!
                  </p>
                </div>
              </div>
            )}

            {slide === 3 && (
              <div className="space-y-4 text-center">
                <p className="text-xs font-bold uppercase tracking-widest text-indigo-300">
                  Hành trình Tích lũy
                </p>
                <h2 className="text-4xl font-extrabold text-emerald-400 tabular-money">
                  {totals.savingsRate}%
                </h2>
                <p className="text-sm text-zinc-200">
                  tỉ lệ thu nhập ròng bạn giữ lại được kỳ này.
                </p>

                {activeEnvelopes.length === 0 ? (
                  <div className="rounded-2xl bg-white/10 border border-white/12 p-4 text-xs text-zinc-300">
                    Bạn chưa tạo Hũ tích lũy nào — có thể mở Hũ gắn với VietinBank / Agribank trong tab Tiện ích.
                  </div>
                ) : (
                  <div className="space-y-2.5 text-left pt-2">
                    {activeEnvelopes.slice(0, 3).map((env) => {
                      const cur = derived.accountBalances.get(env.id) ?? 0;
                      const pct = Math.min(
                        100,
                        Math.round((cur / (env.targetAmount ?? 1)) * 100)
                      );
                      return (
                        <div
                          key={env.id}
                          className="rounded-2xl bg-white/10 border border-white/12 p-3"
                        >
                          <div className="flex justify-between text-xs font-bold mb-1">
                            <span>
                              {env.icon} {env.name}
                            </span>
                            <span className="text-indigo-300">{pct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                            <div
                              className="h-full bg-indigo-400 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {slide === 4 && (
              <div className="rounded-[28px] bg-white/10 border border-emerald-400/40 p-5 space-y-4 shadow-2xl pointer-events-auto">
                <div className="text-center space-y-1">
                  <span className="text-[11px] font-extrabold uppercase tracking-widest text-emerald-300">
                    Thẻ Tổng Kết {cycleWindow.label}
                  </span>
                  <h3 className="text-xl font-extrabold">{persona.badge}</h3>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-2xl bg-black/35 p-3">
                    <span className="text-[11px] text-zinc-300 block">
                      Đã thu
                    </span>
                    <MoneyDisplay
                      amount={totals.totalIncome}
                      compact
                      className="text-sm font-extrabold text-emerald-400"
                    />
                  </div>
                  <div className="rounded-2xl bg-black/35 p-3">
                    <span className="text-[11px] text-zinc-300 block">
                      Đã chi
                    </span>
                    <MoneyDisplay
                      amount={totals.totalExpense}
                      compact
                      className="text-sm font-extrabold text-rose-400"
                    />
                  </div>
                </div>

                <Button size="lg" className="w-full" onClick={handleShareCard}>
                  <ShareNetwork size={18} weight="bold" />
                  Lưu ảnh / Chia sẻ (.PNG)
                </Button>
              </div>
            )}
          </motion.div>
        </div>

        <div className="relative z-20 flex items-center justify-between text-xs text-zinc-300 pb-[var(--safe-bottom)]">
          <button
            type="button"
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
            disabled={slide === 0}
            className="px-3 py-1.5 rounded-full bg-white/10 disabled:opacity-30 cursor-pointer"
          >
            ← Trước
          </button>
          <span>Slide {slide + 1} / 5</span>
          <button
            type="button"
            onClick={() =>
              slide < 4 ? setSlide((s) => s + 1) : setWrappedModalOpen(false)
            }
            className="px-3 py-1.5 rounded-full bg-white/15 text-white font-bold cursor-pointer"
          >
            {slide < 4 ? 'Tiếp →' : 'Đóng'}
          </button>
        </div>
      </div>
    </div>
  );
}
