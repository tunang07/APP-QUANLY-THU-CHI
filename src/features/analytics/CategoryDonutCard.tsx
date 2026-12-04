import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Sector } from 'recharts';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { CategoryBadge } from '@/components/shared/CategoryBadge';
import { Card } from '@/components/ui/card';
import type { Transaction } from '@/db/schema';
import type { CategorySliceItem } from '@/lib/finance/analyticsEngine';
import { formatTimeShort, formatTransactionGroupHeader } from '@/lib/finance/dateUtils';
import { formatVND } from '@/lib/finance/formatVND';
import { cn } from '@/lib/utils';

interface CategoryDonutCardProps {
  slices: CategorySliceItem[];
  totalExpense: number;
  monthTransactions: Transaction[];
  privacyMode: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderActiveShape(props: any) {
  const {
    cx,
    cy,
    innerRadius,
    outerRadius,
    startAngle,
    endAngle,
    fill,
  } = props;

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
 * Biểu đồ Donut Cơ cấu Danh mục Tương tác + Drill-down danh sách giao dịch bên dưới
 */
export function CategoryDonutCard({
  slices,
  totalExpense,
  monthTransactions,
  privacyMode,
}: CategoryDonutCardProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const selectedSlice =
    activeIndex !== null && slices[activeIndex] ? slices[activeIndex] : null;

  const drilldownTransactions = selectedSlice
    ? monthTransactions
        .filter(
          (tx) =>
            tx.type === 'expense' &&
            !tx.isBalanceAdjustment &&
            tx.categoryId === selectedSlice.categoryId
        )
        .slice(0, 6)
    : [];

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Cơ cấu danh mục (Chạm lát cắt để lọc)
          </h2>
          <p className="text-[11px] text-text-dim">
            Chạm lần 2 vào lát cắt để bỏ lọc
          </p>
        </div>
        {selectedSlice && (
          <button
            type="button"
            onClick={() => setActiveIndex(null)}
            className="text-xs font-bold text-emerald-500 cursor-pointer"
          >
            Xem tất cả
          </button>
        )}
      </div>

      {/* Vòng tròn Donut tương tác */}
      <div className="relative h-[205px] w-full flex items-center justify-center">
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
              onClick={(_data, idx) => {
                setActiveIndex((prev) => (prev === idx ? null : idx));
              }}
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

        {/* Tâm vòng tròn hiển thị động */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          {selectedSlice ? (
            <>
              <span className="text-lg leading-none">{selectedSlice.icon}</span>
              <span className="text-[11px] font-bold text-text-sub truncate max-w-[110px] mt-1">
                {selectedSlice.name.split(' & ')[0]}
              </span>
              <span className="text-sm font-extrabold tabular-money text-text-main">
                {privacyMode
                  ? '•••đ'
                  : formatVND(selectedSlice.amount, { compact: true })}
              </span>
              <span
                className={cn(
                  'text-[10px] font-bold tabular-money',
                  selectedSlice.changePct !== null && selectedSlice.changePct > 0
                    ? 'text-rose-500'
                    : 'text-emerald-500'
                )}
              >
                {selectedSlice.changePct !== null
                  ? `${selectedSlice.changePct > 0 ? '+' : ''}${selectedSlice.changePct}% vs T.trước`
                  : `${selectedSlice.sharePct.toFixed(0)}% tổng chi`}
              </span>
            </>
          ) : (
            <>
              <span className="text-[11px] font-semibold text-text-dim">
                Tổng chi tháng
              </span>
              <span className="text-base font-extrabold tabular-money text-text-main mt-0.5">
                {privacyMode
                  ? '•••.•••đ'
                  : formatVND(totalExpense, { compact: true })}
              </span>
              <span className="text-[10px] text-emerald-500 font-semibold">
                {slices.length} nhóm chi
              </span>
            </>
          )}
        </div>
      </div>

      {/* Danh sách % các lát cắt */}
      <div className="space-y-2">
        {slices.slice(0, 6).map((item, idx) => {
          const isSelected = activeIndex === idx;
          return (
            <button
              key={item.categoryId}
              type="button"
              onClick={() =>
                setActiveIndex((prev) => (prev === idx ? null : idx))
              }
              className={cn(
                'w-full p-2.5 rounded-2xl border flex items-center justify-between gap-2 transition text-left cursor-pointer',
                isSelected
                  ? 'bg-elevated-bg border-emerald-500/50'
                  : 'bg-transparent border-subtle-border hover:bg-elevated-bg/50'
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CategoryBadge size="sm" icon={item.icon} color={item.color} />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-text-main truncate">
                    {item.name}
                  </p>
                  <p className="text-[10px] text-text-dim tabular-money">
                    {item.txCount} khoản • {item.sharePct.toFixed(1)}%
                  </p>
                </div>
              </div>

              <AmountDisplay
                amount={item.amount}
                privacyMode={privacyMode}
                className="text-xs font-extrabold text-text-main shrink-0"
              />
            </button>
          );
        })}
      </div>

      {/* DRILL-DOWN: Giao dịch của danh mục đang chọn */}
      {selectedSlice && drilldownTransactions.length > 0 && (
        <div className="pt-2 border-t border-subtle-border space-y-2">
          <p className="text-xs font-bold text-emerald-500">
            Chi tiết khoản chi &ldquo;{selectedSlice.name}&rdquo; ({selectedSlice.txCount})
          </p>
          <div className="space-y-1.5">
            {drilldownTransactions.map((tx) => (
              <div
                key={tx.id}
                className="px-3 py-2 rounded-xl bg-elevated-bg flex items-center justify-between text-xs"
              >
                <div className="min-w-0 pr-2">
                  <p className="font-semibold text-text-main truncate">
                    {tx.note}
                  </p>
                  <p className="text-[10px] text-text-dim">
                    {formatTransactionGroupHeader(tx.date)} • {formatTimeShort(tx.date)}
                  </p>
                </div>
                <AmountDisplay
                  amount={tx.amount}
                  privacyMode={privacyMode}
                  className="font-bold text-rose-500 shrink-0"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
