import { useState } from 'react';
import { Sparkle } from '@phosphor-icons/react';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { Card } from '@/components/ui/card';
import type { Category, Transaction } from '@/db/schema';
import type { HeatmapDayCell } from '@/lib/finance/analyticsEngine';
import { formatTimeShort } from '@/lib/finance/dateUtils';
import { formatVND } from '@/lib/finance/formatVND';
import { cn } from '@/lib/utils';

interface SpendingHeatmapCardProps {
  leadingEmptyCells: number;
  cells: HeatmapDayCell[];
  monthTransactions: Transaction[];
  categoryMap: Map<string, Category>;
  privacyMode: boolean;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * Lịch Nhiệt Chi Tiêu kiểu GitHub (Spending Calendar Heatmap)
 * Kèm huy hiệu viền vàng lấp lánh cho "Ngày 0 đồng" & chạm xem chi tiết ngày.
 */
export function SpendingHeatmapCard({
  leadingEmptyCells,
  cells,
  monthTransactions,
  categoryMap,
  privacyMode,
}: SpendingHeatmapCardProps) {
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const dayTxs =
    selectedDay !== null
      ? monthTransactions.filter(
          (tx) =>
            tx.type === 'expense' &&
            !tx.isBalanceAdjustment &&
            new Date(tx.date).getDate() === selectedDay
        )
      : [];

  const zeroDaysCount = cells.filter((c) => c.isZeroSpend).length;

  return (
    <Card className="p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Lịch nhiệt chi tiêu tháng
          </h2>
          <p className="text-[11px] text-text-dim">
            Chạm vào ô ngày bất kỳ để soi khoản đã tiêu
          </p>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[10px] font-extrabold text-amber-500">
          <Sparkle size={11} weight="fill" />
          {zeroDaysCount} ngày 0đ
        </span>
      </div>

      {/* Header Thứ 2 -> Chủ Nhật */}
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {WEEKDAY_HEADERS.map((d) => (
          <span key={d} className="text-[10px] font-bold text-text-dim">
            {d}
          </span>
        ))}
      </div>

      {/* Lưới ô ngày */}
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
          <div key={`empty_${idx}`} className="aspect-square" />
        ))}

        {cells.map((cell) => {
          const isSelected = selectedDay === cell.day;

          return (
            <button
              key={cell.day}
              type="button"
              disabled={cell.isFuture}
              onClick={() =>
                setSelectedDay((prev) => (prev === cell.day ? null : cell.day))
              }
              className={cn(
                'relative aspect-square rounded-xl flex flex-col items-center justify-center text-xs font-bold tabular-money transition border cursor-pointer disabled:opacity-30 disabled:cursor-default',
                cell.isZeroSpend &&
                  'bg-amber-500/12 border-amber-400/60 text-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.18)]',
                !cell.isZeroSpend &&
                  cell.intensity === 0 &&
                  'bg-elevated-bg border-subtle-border text-text-sub',
                cell.intensity === 1 &&
                  'bg-emerald-500/18 border-emerald-500/35 text-emerald-400',
                cell.intensity === 2 &&
                  'bg-teal-500/25 border-teal-500/40 text-teal-300',
                cell.intensity === 3 &&
                  'bg-orange-500/28 border-orange-500/45 text-orange-300',
                cell.intensity === 4 &&
                  'bg-rose-500/35 border-rose-500/60 text-rose-200',
                isSelected && 'ring-2 ring-white scale-105 z-10'
              )}
            >
              <span>{cell.day}</span>
              {cell.isZeroSpend && (
                <span className="text-[8px] leading-none mt-0.5">✨0đ</span>
              )}
              {!cell.isZeroSpend && cell.amount > 0 && !privacyMode && (
                <span className="text-[8px] leading-none opacity-80 mt-0.5">
                  {formatVND(cell.amount, { compact: true })}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Chú giải mức nhiệt */}
      <div className="flex items-center justify-between text-[10px] text-text-dim pt-1">
        <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
          ✨ Huy hiệu Ngày 0đ
        </span>
        <div className="flex items-center gap-1">
          <span>Ít</span>
          <span className="w-3 h-3 rounded bg-emerald-500/25" />
          <span className="w-3 h-3 rounded bg-teal-500/35" />
          <span className="w-3 h-3 rounded bg-orange-500/40" />
          <span className="w-3 h-3 rounded bg-rose-500/55" />
          <span>Nhiều</span>
        </div>
      </div>

      {/* Chi tiết ngày đang chọn */}
      {selectedDay !== null && (
        <div className="pt-2.5 border-t border-subtle-border space-y-2">
          <div className="flex items-center justify-between text-xs">
            <strong className="text-text-main">
              Chi tiết Ngày {selectedDay}
            </strong>
            <span className="font-bold tabular-money text-rose-500">
              {dayTxs.length === 0
                ? '✨ Ngày 0 đồng tuyệt vời!'
                : privacyMode
                  ? '•••.•••đ'
                  : formatVND(dayTxs.reduce((s, t) => s + t.amount, 0))}
            </span>
          </div>

          {dayTxs.map((tx) => {
            const cat = tx.categoryId
              ? categoryMap.get(tx.categoryId)
              : undefined;
            return (
              <div
                key={tx.id}
                className="px-3 py-2 rounded-xl bg-elevated-bg flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span>{cat?.icon ?? '💸'}</span>
                  <span className="font-medium text-text-main truncate">
                    {tx.note || cat?.name}
                  </span>
                  <span className="text-[10px] text-text-dim tabular-money">
                    {formatTimeShort(tx.date)}
                  </span>
                </div>
                <AmountDisplay
                  amount={tx.amount}
                  privacyMode={privacyMode}
                  className="font-bold text-text-main shrink-0"
                />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
