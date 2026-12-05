import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Sector } from 'recharts';
import { CategoryBadge } from '@/components/shared/CategoryBadge';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { SafeNoteText } from '@/components/shared/SafeNoteText';
import { Card } from '@/components/ui/card';
import {
  getEntryCategoryAmounts,
  type CycleCategorySlice,
} from '@/domain/finance/cycleAnalytics';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import { useMoney } from '@/hooks/useMoney';
import {
  formatTimeShort,
  formatTransactionGroupHeader,
} from '@/lib/finance/dateUtils';
import { cn } from '@/lib/utils';

interface CategoryDonutCardProps {
  slices: CycleCategorySlice[];
  totalExpense: number;
  cycleEntries: LedgerEntry[];
  accountMap: Map<string, LedgerAccount>;
  timeProgressRatio: number; // Vạch chỉ báo tốc độ tiêu so với tiến độ chu kỳ!
}

function renderActiveShape(props: {
  cx?: number;
  cy?: number;
  innerRadius?: number;
  outerRadius?: number;
  startAngle?: number;
  endAngle?: number;
  fill?: string;
}) {
  const { cx, cy, innerRadius = 60, outerRadius = 86, startAngle, endAngle, fill } = props;
  return (
    <g>
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius - 2}
        outerRadius={outerRadius + 7}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
        cornerRadius={6}
      />
    </g>
  );
}

/**
 * Donut Tương tác + Thanh Ngân sách từng Danh mục có Vạch Pacing Velocity (P1-10!) + Drill-down
 */
export function CategoryDonutCard({
  slices,
  totalExpense,
  cycleEntries,
  accountMap,
  timeProgressRatio,
}: CategoryDonutCardProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const { formatMoney } = useMoney();

  const selectedSlice =
    activeIndex !== null && slices[activeIndex] ? slices[activeIndex] : null;

  const drilldownEntries = selectedSlice
    ? cycleEntries
        .filter((e) =>
          getEntryCategoryAmounts(e, accountMap).some(
            (c) => c.categoryId === selectedSlice.categoryId && c.signedAmount > 0
          )
        )
        .slice(0, 6)
    : [];

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Cơ cấu &amp; Ngân sách từng danh mục
          </h2>
          <p className="text-[11px] text-text-dim">
            Vạch dọc là tiến độ thời gian chu kỳ ({Math.round(timeProgressRatio * 100)}%)
          </p>
        </div>
        {selectedSlice && (
          <button
            type="button"
            onClick={() => setActiveIndex(null)}
            className="text-xs font-bold text-tone-emerald cursor-pointer shrink-0"
          >
            Xem tất cả
          </button>
        )}
      </div>

      <div className="relative h-[200px] w-full flex items-center justify-center">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="amount"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={62}
              outerRadius={86}
              paddingAngle={3}
              cornerRadius={6}
              activeIndex={activeIndex ?? undefined}
              activeShape={renderActiveShape}
              onClick={(_d, idx) =>
                setActiveIndex((prev) => (prev === idx ? null : idx))
              }
            >
              {slices.map((entry) => (
                <Cell
                  key={entry.categoryId}
                  fill={entry.color}
                  stroke="transparent"
                  className="cursor-pointer outline-none"
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          {selectedSlice ? (
            <>
              <span className="text-lg leading-none">{selectedSlice.icon}</span>
              <span className="text-[11px] font-bold text-text-sub truncate max-w-[115px] mt-1">
                {selectedSlice.name.split(' & ')[0]}
              </span>
              <span className="text-sm font-extrabold tabular-money text-text-main">
                {formatMoney(selectedSlice.amount, { compact: true })}
              </span>
              <span
                className={cn(
                  'text-[11px] font-bold tabular-money',
                  selectedSlice.changePct !== null && selectedSlice.changePct > 0
                    ? 'text-tone-rose'
                    : 'text-tone-emerald'
                )}
              >
                {selectedSlice.changePct !== null
                  ? `${selectedSlice.changePct > 0 ? '+' : ''}${selectedSlice.changePct}% vs kỳ trước`
                  : `${selectedSlice.sharePct.toFixed(0)}% tổng chi`}
              </span>
            </>
          ) : (
            <>
              <span className="text-[11px] font-semibold text-text-dim">
                Tổng chi hiển thị
              </span>
              <span className="text-base font-extrabold tabular-money text-text-main mt-0.5">
                {formatMoney(totalExpense, { compact: true })}
              </span>
              <span className="text-[11px] text-tone-emerald font-semibold">
                {slices.length} danh mục
              </span>
            </>
          )}
        </div>
      </div>

      {/* Danh sách Danh mục + Thanh tiến độ ngân sách & Vạch Pacing Velocity (P1-10!) */}
      <div className="space-y-2.5">
        {slices.slice(0, 7).map((item, idx) => {
          const isSelected = activeIndex === idx;
          const usedPct = item.budgetUsedPct ?? Math.round(item.sharePct);
          const overBudget = (item.budgetUsedPct ?? 0) >= 100;
          const warnBudget = (item.budgetUsedPct ?? 0) >= 80;

          return (
            <button
              key={item.categoryId}
              type="button"
              onClick={() =>
                setActiveIndex((prev) => (prev === idx ? null : idx))
              }
              className={cn(
                'w-full p-2.5 rounded-2xl border space-y-2 transition text-left cursor-pointer',
                isSelected
                  ? 'bg-elevated-bg border-emerald-500/50'
                  : 'bg-transparent border-subtle-border hover:bg-elevated-bg/50'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CategoryBadge size="sm" icon={item.icon} color={item.color} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-text-main truncate">
                      {item.name}
                    </p>
                    <p className="text-[11px] text-text-dim tabular-money">
                      {item.txCount} bút toán
                      {item.monthlyBudget
                        ? ` • ${usedPct}% hạn mức ${formatMoney(item.monthlyBudget, { compact: true })}`
                        : ` • ${item.sharePct.toFixed(1)}%`}
                    </p>
                  </div>
                </div>

                <MoneyDisplay
                  amount={item.amount}
                  className={cn(
                    'text-xs font-extrabold shrink-0',
                    overBudget
                      ? 'text-tone-rose'
                      : warnBudget
                        ? 'text-tone-amber'
                        : 'text-text-main'
                  )}
                />
              </div>

              {/* Thanh tiến độ ngân sách có vạch Pacing thời gian chu kỳ */}
              {item.monthlyBudget && item.monthlyBudget > 0 && (
                <div className="relative h-2 w-full rounded-full bg-elevated-bg overflow-visible">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, usedPct)}%`,
                      backgroundColor: overBudget
                        ? '#F43F5E'
                        : warnBudget
                          ? '#F59E0B'
                          : item.color,
                    }}
                  />
                  {/* Vạch đứng Pacing thời gian chu kỳ */}
                  <div
                    style={{ left: `${Math.min(98, Math.max(2, timeProgressRatio * 100))}%` }}
                    title={`Đã qua ${Math.round(timeProgressRatio * 100)}% chu kỳ`}
                    className="absolute -top-0.5 -bottom-0.5 w-[2px] rounded-full bg-text-main/80"
                  />
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Drill-down các bút toán của danh mục đang chọn */}
      {selectedSlice && drilldownEntries.length > 0 && (
        <div className="pt-2 border-t border-subtle-border space-y-2">
          <p className="text-xs font-bold text-tone-emerald">
            Chi tiết &ldquo;{selectedSlice.name}&rdquo; ({selectedSlice.txCount})
          </p>
          <div className="space-y-1.5">
            {drilldownEntries.map((entry) => {
              const catAmt = getEntryCategoryAmounts(entry, accountMap)
                .filter((c) => c.categoryId === selectedSlice.categoryId)
                .reduce((s, c) => s + c.signedAmount, 0);
              return (
                <div
                  key={entry.id}
                  className="px-3 py-2 rounded-xl bg-elevated-bg flex items-center justify-between text-xs"
                >
                  <div className="min-w-0 pr-2">
                    <p className="font-semibold text-text-main truncate">
                      <SafeNoteText text={entry.note} />
                    </p>
                    <p className="text-[11px] text-text-dim">
                      {formatTransactionGroupHeader(entry.occurredAt)} •{' '}
                      {formatTimeShort(entry.occurredAt)}
                    </p>
                  </div>
                  <MoneyDisplay
                    amount={catAmt}
                    className="font-bold text-tone-rose shrink-0"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
