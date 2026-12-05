import { useState } from 'react';
import { Sparkle } from '@phosphor-icons/react';
import { format, startOfDay } from 'date-fns';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { SafeNoteText } from '@/components/shared/SafeNoteText';
import { Card } from '@/components/ui/card';
import {
  getEntryCategoryAmounts,
  type CycleHeatmapCell,
} from '@/domain/finance/cycleAnalytics';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import { useMoney } from '@/hooks/useMoney';
import { formatTimeShort } from '@/lib/finance/dateUtils';
import { cn } from '@/lib/utils';

interface SpendingHeatmapCardProps {
  leadingEmptyCells: number;
  cells: CycleHeatmapCell[];
  cycleEntries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  excludeFixed: boolean;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * Lịch Nhiệt Chi Tiêu chuẩn WCAG AA (trị P1-1, P1-2 & Light Mode contrast!)
 */
export function SpendingHeatmapCard({
  leadingEmptyCells,
  cells,
  cycleEntries,
  accountMap,
  excludeFixed,
}: SpendingHeatmapCardProps) {
  const [selectedDateMs, setSelectedDateMs] = useState<number | null>(null);
  const { formatMoney, privacyMode } = useMoney();

  const dayEntries =
    selectedDateMs !== null
      ? cycleEntries.filter((e) => {
          if (excludeFixed && e.behavior === 'fixed') return false;
          const isSameDay =
            startOfDay(new Date(e.occurredAt)).getTime() === selectedDateMs;
          if (!isSameDay) return false;
          return getEntryCategoryAmounts(e, accountMap).some(
            (c) => c.type === 'expense' && c.signedAmount > 0
          );
        })
      : [];

  const zeroDaysCount = cells.filter((c) => c.isZeroSpend).length;

  return (
    <Card className="p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Lịch nhiệt chi tiêu {excludeFixed ? '(Đã ẩn cố định)' : ''}
          </h2>
          <p className="text-[11px] text-text-dim">
            Chỉ đếm Ngày 0đ từ ngày bắt đầu ghi sổ thực tế
          </p>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-[11px] font-extrabold text-tone-amber shrink-0">
          <Sparkle size={11} weight="fill" />
          {zeroDaysCount} ngày 0đ
        </span>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center">
        {WEEKDAY_HEADERS.map((d) => (
          <span key={d} className="text-[11px] font-bold text-text-dim">
            {d}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
          <div key={`empty_${idx}`} className="aspect-square" />
        ))}

        {cells.map((cell) => {
          const isSelected = selectedDateMs === cell.dateMs;

          return (
            <button
              key={cell.dateMs}
              type="button"
              disabled={cell.isFuture || cell.isBeforeEpoch}
              onClick={() =>
                setSelectedDateMs((prev) =>
                  prev === cell.dateMs ? null : cell.dateMs
                )
              }
              className={cn(
                'relative aspect-square rounded-xl flex flex-col items-center justify-center text-xs font-bold tabular-money transition border cursor-pointer disabled:opacity-30 disabled:cursor-default',
                cell.isZeroSpend &&
                  'bg-amber-500/15 border-amber-500/60 text-tone-amber',
                !cell.isZeroSpend &&
                  cell.intensity === 0 &&
                  'bg-elevated-bg border-subtle-border text-text-sub',
                cell.intensity === 1 &&
                  'bg-emerald-500/20 border-emerald-500/40 text-tone-emerald',
                cell.intensity === 2 &&
                  'bg-teal-500/25 border-teal-500/45 text-text-main',
                cell.intensity === 3 &&
                  'bg-orange-500/28 border-orange-500/50 text-text-main',
                cell.intensity === 4 &&
                  'bg-rose-500/35 border-rose-500/60 text-text-main',
                isSelected && 'ring-2 ring-text-main scale-105 z-10'
              )}
            >
              <span>{cell.dayOfMonth}</span>
              {cell.isZeroSpend && (
                <span className="text-[9px] leading-none mt-0.5 font-extrabold">
                  0đ
                </span>
              )}
              {!cell.isZeroSpend && cell.amount > 0 && !privacyMode && (
                <span className="text-[9px] leading-none opacity-85 mt-0.5">
                  {formatMoney(cell.amount, { compact: true })}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {selectedDateMs !== null && (
        <div className="pt-2.5 border-t border-subtle-border space-y-2">
          <div className="flex items-center justify-between text-xs">
            <strong className="text-text-main">
              Chi tiết ngày {format(new Date(selectedDateMs), 'dd/MM/yyyy')}
            </strong>
            <span className="font-bold tabular-money text-tone-rose">
              {dayEntries.length === 0 ? (
                '✨ Ngày 0 đồng!'
              ) : (
                <MoneyDisplay
                  amount={dayEntries.reduce(
                    (s, e) =>
                      s +
                      getEntryCategoryAmounts(e, accountMap)
                        .filter((c) => c.type === 'expense')
                        .reduce((a, b) => a + b.signedAmount, 0),
                    0
                  )}
                />
              )}
            </span>
          </div>

          {dayEntries.map((entry) => {
            const cat = entry.metadata?.primaryCategoryId
              ? accountMap.get(entry.metadata.primaryCategoryId)
              : undefined;
            const amt = getEntryCategoryAmounts(entry, accountMap)
              .filter((c) => c.type === 'expense')
              .reduce((a, b) => a + b.signedAmount, 0);
            return (
              <div
                key={entry.id}
                className="px-3 py-2 rounded-xl bg-elevated-bg flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span>{cat?.icon ?? '💸'}</span>
                  <span className="font-medium text-text-main truncate">
                    <SafeNoteText text={entry.note} />
                  </span>
                  <span className="text-[11px] text-text-dim tabular-money">
                    {formatTimeShort(entry.occurredAt)}
                  </span>
                </div>
                <MoneyDisplay
                  amount={amt}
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
