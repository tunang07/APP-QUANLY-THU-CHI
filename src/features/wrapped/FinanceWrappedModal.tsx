import { useMemo, useState } from 'react';
import { DownloadSimple, Sparkle, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { useFinanceSummary } from '@/hooks/useFinanceSummary';
import { buildCategoryBreakdown } from '@/lib/finance/analyticsEngine';
import { formatMonthTitle } from '@/lib/finance/dateUtils';
import { formatVND, toPhoBowls } from '@/lib/finance/formatVND';
import { useUIStore } from '@/stores/useUIStore';

type SummaryData = NonNullable<ReturnType<typeof useFinanceSummary>>;

interface FinanceWrappedModalProps {
  data: SummaryData;
}

/**
 * Spotify Wrapped-style 5-Slide Story Cuối Tháng + Xuất ảnh PNG độ phân giải cao bằng Canvas 2D
 */
export function FinanceWrappedModal({ data }: FinanceWrappedModalProps) {
  const { wrappedModalOpen, setWrappedModalOpen, selectedMonth } = useUIStore();
  const [slide, setSlide] = useState(0);

  const {
    monthTransactions,
    prevMonthTransactions,
    categoryMap,
    monthlyIncome,
    monthlyExpense,
    zeroSpendDays,
    longestZeroStreak,
    savingsGoals,
    totalSavings,
  } = data;

  const topCategories = useMemo(
    () =>
      buildCategoryBreakdown({
        monthTransactions,
        prevMonthTransactions,
        categoryMap,
      }).slice(0, 3),
    [monthTransactions, prevMonthTransactions, categoryMap]
  );

  // Tìm ngày "cháy ví" nhất tháng
  const peakSpendDay = useMemo(() => {
    const byDay = new Map<number, number>();
    for (const tx of monthTransactions) {
      if (tx.type === 'expense' && !tx.isBalanceAdjustment && !tx.isDebtSettlement) {
        const d = new Date(tx.date).getDate();
        byDay.set(d, (byDay.get(d) ?? 0) + tx.amount);
      }
    }
    let maxDay = 1;
    let maxAmt = 0;
    for (const [d, amt] of byDay.entries()) {
      if (amt > maxAmt) {
        maxAmt = amt;
        maxDay = d;
      }
    }
    return { day: maxDay, amount: maxAmt };
  }, [monthTransactions]);

  const savingsRate =
    monthlyIncome > 0
      ? Math.round(((monthlyIncome - monthlyExpense) / monthlyIncome) * 100)
      : 0;

  // Trao danh hiệu tài chính vui nhộn cho sinh viên
  const persona = useMemo(() => {
    const bobaAmt =
      monthTransactions
        .filter((t) => t.categoryId === 'cat_drink')
        .reduce((s, t) => s + t.amount, 0) || 0;
    const shopAmt =
      monthTransactions
        .filter((t) => t.categoryId === 'cat_shopping')
        .reduce((s, t) => s + t.amount, 0) || 0;

    if (savingsRate >= 30) {
      return {
        badge: '🏆 Bậc Thầy Tích Cóp',
        tagline: 'Cuối tháng bạn bè ăn mì tôm, riêng bạn vẫn ung dung tự tại!',
      };
    }
    if (bobaAmt >= 200_000) {
      return {
        badge: '🧋 Đại Gia Trà Sữa',
        tagline: 'Máu chảy về tim một nửa là nhiệt huyết, một nửa là trân châu đường đen!',
      };
    }
    if (shopAmt >= 250_000) {
      return {
        badge: '🛍️ Chiến Thần Săn Sale',
        tagline: 'Không một khung giờ Flash Sale 0h nào lọt khỏi tầm ngắm của bạn!',
      };
    }
    if (zeroSpendDays >= 5) {
      return {
        badge: '✨ Thánh Sống Tối Giản',
        tagline: 'Chuỗi ngày 0 đồng chứng minh bản lĩnh thép trước mọi lời rủ rê!',
      };
    }
    return {
      badge: '🍜 Nhà Tài Trợ Căn Tin',
      tagline: 'Có thực mới vực được đạo — đầu tư cho chiếc bụng no để học code đỉnh cao!',
    };
  }, [monthTransactions, savingsRate, zeroSpendDays]);

  if (!wrappedModalOpen) return null;

  const monthLabel = formatMonthTitle(selectedMonth);

  // Vẽ trực tiếp Thẻ Kỷ Niệm lên HTML5 Canvas để tải file PNG không cần thư viện ngoài
  const handleDownloadSummaryCard = () => {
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
    ctx.font = 'bold 26px "Be Vietnam Pro", sans-serif';
    ctx.fillText(`VIBEVÍ FINANCE WRAPPED • ${monthLabel.toUpperCase()}`, 76, 110);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 50px "Be Vietnam Pro", sans-serif';
    ctx.fillText(persona.badge, 76, 195);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '500 24px "Be Vietnam Pro", sans-serif';
    ctx.fillText(`Tỉ lệ tiết kiệm: ${savingsRate}%  •  ${zeroSpendDays} Ngày "0 đồng"`, 76, 250);

    // Khối Thu / Chi
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(76, 300, 628, 180);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 22px "Be Vietnam Pro", sans-serif';
    ctx.fillText('TỔNG THU THÁNG', 110, 355);
    ctx.fillText('TỔNG CHI THÁNG', 420, 355);

    ctx.fillStyle = '#10B981';
    ctx.font = '800 38px "Be Vietnam Pro", sans-serif';
    ctx.fillText(formatVND(monthlyIncome), 110, 420);

    ctx.fillStyle = '#F43F5E';
    ctx.fillText(formatVND(monthlyExpense), 420, 420);

    // Top 3 danh mục
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px "Be Vietnam Pro", sans-serif';
    ctx.fillText('TOP DANH MỤC NGỐN TIỀN NHẤT', 76, 560);

    topCategories.forEach((cat, idx) => {
      const y = 630 + idx * 95;
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(76, y - 45, 628, 74);
      ctx.fillStyle = '#FAFAFA';
      ctx.font = '700 26px "Be Vietnam Pro", sans-serif';
      ctx.fillText(`#${idx + 1}  ${cat.icon} ${cat.name}`, 102, y);
      ctx.fillStyle = '#34D399';
      ctx.textAlign = 'right';
      ctx.fillText(formatVND(cat.amount), 676, y);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#818CF8';
    ctx.font = '600 23px "Be Vietnam Pro", sans-serif';
    ctx.fillText(
      `Tổng quỹ tiết kiệm hiện có: ${formatVND(totalSavings)}`,
      76,
      970
    );

    ctx.fillStyle = '#52525B';
    ctx.font = '500 20px "Be Vietnam Pro", sans-serif';
    ctx.fillText('VibeVí Local-First iOS PWA • Phiên bản Sinh viên Việt Nam', 76, 1035);

    const link = document.createElement('a');
    link.download = `VibeVi-Wrapped-${selectedMonth}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    toast.success('Đã xuất thẻ ảnh kỷ niệm Finance Wrapped (.PNG)!');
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
        className={`relative w-full max-w-[390px] h-dvh sm:h-[844px] sm:rounded-[42px] overflow-hidden bg-gradient-to-b ${SLIDE_BG[slide]} text-white flex flex-col justify-between p-6 select-none`}
      >
        {/* 5 Thanh Story Progress ở đỉnh */}
        <div className="space-y-3 pt-[env(safe-area-inset-top,12px)] relative z-20">
          <div className="grid grid-cols-5 gap-1.5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-1 rounded-full bg-white/20 overflow-hidden"
              >
                <div
                  className="h-full bg-white transition-all duration-300"
                  style={{ width: idx <= slide ? '100%' : '0%' }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider uppercase text-emerald-400">
              <Sparkle size={14} weight="fill" />
              Finance Wrapped • {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => {
                setWrappedModalOpen(false);
                setSlide(0);
              }}
              className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>
        </div>

        {/* Vùng chạm trái/phải chuyển Slide chuẩn Instagram/Spotify Story */}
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

        {/* Nội dung từng Slide */}
        <div className="relative z-20 my-auto pointer-events-none">
          <AnimatePresence mode="wait">
            {slide === 0 && (
              <motion.div
                key="w-0"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-5 text-center"
              >
                <p className="text-xs font-bold uppercase tracking-widest text-emerald-300">
                  Hành trình sống sót {monthLabel}
                </p>
                <h2 className="text-3xl font-extrabold leading-tight">
                  {persona.badge}
                </h2>
                <p className="text-sm text-zinc-300 leading-relaxed px-2">
                  {persona.tagline}
                </p>
                <div className="rounded-3xl bg-white/8 border border-white/15 p-5 space-y-2">
                  <p className="text-xs text-zinc-400">Tổng chi tiêu tháng</p>
                  <p className="text-3xl font-extrabold text-rose-400 tabular-money">
                    {formatVND(monthlyExpense)}
                  </p>
                  <p className="text-xs text-emerald-400 tabular-money">
                    Tổng thu: {formatVND(monthlyIncome)}
                  </p>
                </div>
              </motion.div>
            )}

            {slide === 1 && (
              <motion.div
                key="w-1"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <p className="text-xs font-bold uppercase tracking-widest text-rose-300">
                  Top 3 &ldquo;Thủ phạm&rdquo; ngốn ví
                </p>
                <h2 className="text-2xl font-extrabold">
                  Tiền của bạn đã đi đâu?
                </h2>

                <div className="space-y-3 pt-2">
                  {topCategories.map((c, idx) => (
                    <div
                      key={c.categoryId}
                      className="rounded-2xl bg-white/8 border border-white/12 p-4 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{c.icon}</span>
                        <div>
                          <p className="text-sm font-extrabold">
                            #{idx + 1} {c.name}
                          </p>
                          <p className="text-xs text-zinc-400">
                            ~{toPhoBowls(c.amount)} bát phở ({c.sharePct.toFixed(0)}%)
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-extrabold tabular-money text-rose-300">
                        {formatVND(c.amount, { compact: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {slide === 2 && (
              <motion.div
                key="w-2"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-5 text-center"
              >
                <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                  Cực đại &amp; Kỷ luật
                </p>
                <div className="rounded-3xl bg-white/8 border border-white/12 p-5 space-y-1">
                  <p className="text-xs text-zinc-400">Ngày &ldquo;cháy ví&rdquo; nhất</p>
                  <p className="text-2xl font-extrabold text-rose-400">
                    Ngày {peakSpendDay.day}
                  </p>
                  <p className="text-lg font-bold tabular-money">
                    {formatVND(peakSpendDay.amount)}
                  </p>
                </div>

                <div className="rounded-3xl bg-amber-500/15 border border-amber-400/35 p-5 space-y-1">
                  <p className="text-xs text-amber-300 font-bold">
                    ✨ Huy hiệu Ngày 0 Đồng
                  </p>
                  <p className="text-3xl font-extrabold text-amber-300 tabular-money">
                    {zeroSpendDays} ngày
                  </p>
                  <p className="text-xs text-zinc-300">
                    Chuỗi dài nhất: {longestZeroStreak} ngày liên tiếp không tiêu vặt!
                  </p>
                </div>
              </motion.div>
            )}

            {slide === 3 && (
              <motion.div
                key="w-3"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4 text-center"
              >
                <p className="text-xs font-bold uppercase tracking-widest text-indigo-300">
                  Tương lai tài chính
                </p>
                <h2 className="text-4xl font-extrabold text-emerald-400 tabular-money">
                  {savingsRate}%
                </h2>
                <p className="text-sm text-zinc-300">
                  là tỉ lệ thu nhập bạn giữ lại được trong tháng này.
                </p>

                <div className="space-y-2.5 text-left pt-2">
                  {savingsGoals.slice(0, 3).map((g) => {
                    const pct = Math.min(
                      100,
                      Math.round((g.currentAmount / g.targetAmount) * 100)
                    );
                    return (
                      <div
                        key={g.id}
                        className="rounded-2xl bg-white/8 border border-white/10 p-3"
                      >
                        <div className="flex justify-between text-xs font-bold mb-1">
                          <span>
                            {g.icon} {g.name}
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
              </motion.div>
            )}

            {slide === 4 && (
              <motion.div
                key="w-4"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-[28px] bg-white/10 border border-emerald-400/40 p-5 space-y-4 shadow-2xl pointer-events-auto"
              >
                <div className="text-center space-y-1">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300">
                    Thẻ Tổng Kết {monthLabel}
                  </span>
                  <h3 className="text-xl font-extrabold">{persona.badge}</h3>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-2xl bg-black/35 p-3">
                    <span className="text-[10px] text-zinc-400 block">Đã thu</span>
                    <strong className="text-sm text-emerald-400 tabular-money">
                      {formatVND(monthlyIncome, { compact: true })}
                    </strong>
                  </div>
                  <div className="rounded-2xl bg-black/35 p-3">
                    <span className="text-[10px] text-zinc-400 block">Đã chi</span>
                    <strong className="text-sm text-rose-400 tabular-money">
                      {formatVND(monthlyExpense, { compact: true })}
                    </strong>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  {topCategories.map((c, i) => (
                    <div key={c.categoryId} className="flex justify-between">
                      <span className="text-zinc-300">
                        #{i + 1} {c.icon} {c.name.split(' & ')[0]}
                      </span>
                      <strong className="tabular-money">
                        {formatVND(c.amount, { compact: true })}
                      </strong>
                    </div>
                  ))}
                </div>

                <Button
                  size="lg"
                  className="w-full"
                  onClick={handleDownloadSummaryCard}
                >
                  <DownloadSimple size={18} weight="bold" />
                  Lưu ảnh kỷ niệm (.PNG)
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Điều hướng dưới chân Story */}
        <div className="relative z-20 flex items-center justify-between text-xs text-zinc-400 pb-[env(safe-area-inset-bottom,8px)]">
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
