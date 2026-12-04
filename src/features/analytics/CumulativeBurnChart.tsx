import { useState } from 'react';
import { Flame } from '@phosphor-icons/react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '@/components/ui/card';
import type { BurnRatePoint } from '@/lib/finance/analyticsEngine';
import { formatVND } from '@/lib/finance/formatVND';
import { cn } from '@/lib/utils';

interface CumulativeBurnChartProps {
  data: BurnRatePoint[];
  monthlyBudget: number;
  privacyMode: boolean;
}

/**
 * Biểu đồ Đường Chi Tiêu Lũy Kế kiểu Copilot Money & Apple Stocks:
 * Đặt ngón tay rê ngang (Touch Scrubbing) để so sánh chính xác ngày thứ N tháng này vs tháng trước.
 */
export function CumulativeBurnChart({
  data,
  monthlyBudget,
  privacyMode,
}: CumulativeBurnChartProps) {
  const latestActivePoint =
    [...data].reverse().find((p) => p.thisMonth !== null) ?? data[0];

  const [scrubPoint, setScrubPoint] = useState<BurnRatePoint | null>(null);
  const active = scrubPoint ?? latestActivePoint;

  const currVal = active?.thisMonth ?? active?.prevMonth ?? 0;
  const prevVal = active?.prevMonth ?? 0;
  const diff = (active?.thisMonth ?? prevVal) - prevVal;

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-sub">
            <Flame size={15} weight="fill" className="text-rose-500" />
            <span>Tốc độ đốt tiền lũy kế (Ngày {active?.day ?? 1})</span>
          </div>
          <p className="text-xl font-extrabold tabular-money text-text-main mt-0.5">
            {privacyMode
              ? '•••.•••đ'
              : active?.thisMonth !== null
                ? formatVND(currVal)
                : `Dự phóng • Tháng trước: ${formatVND(prevVal, { compact: true })}`}
          </p>
        </div>

        {active?.thisMonth !== null && (
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-[10px] font-extrabold tabular-money border',
              diff <= 0
                ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-500'
                : 'bg-rose-500/12 border-rose-500/30 text-rose-500'
            )}
          >
            {privacyMode
              ? '•••'
              : diff <= 0
                ? `Ít hơn tháng trước ${formatVND(Math.abs(diff), { compact: true })}`
                : `Cao hơn tháng trước ${formatVND(diff, { compact: true })}`}
          </span>
        )}
      </div>

      {/* Vùng chạm trượt Touch Scrubbing */}
      <div
        className="h-[195px] w-full select-none touch-pan-y"
        onMouseLeave={() => setScrubPoint(null)}
        onTouchEnd={() => setScrubPoint(null)}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 8, right: 6, left: -20, bottom: 0 }}
            onMouseMove={(state) => {
              const payload = state?.activePayload?.[0]?.payload as
                | BurnRatePoint
                | undefined;
              if (payload) setScrubPoint(payload);
            }}
          >
            <defs>
              <linearGradient id="burnFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity={0.38} />
                <stop offset="100%" stopColor="#10B981" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: '#71717A' }}
              interval={4}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: '#71717A' }}
              tickFormatter={(val: number) =>
                privacyMode ? '•••' : formatVND(val, { compact: true })
              }
            />

            <Tooltip
              cursor={{
                stroke: '#10B981',
                strokeWidth: 1.5,
                strokeDasharray: '3 3',
              }}
              content={() => null}
            />

            <ReferenceLine
              y={monthlyBudget}
              stroke="#F43F5E"
              strokeDasharray="4 4"
              strokeOpacity={0.65}
            />

            {/* Đường nét đứt mờ: Tháng trước */}
            <Area
              type="monotone"
              dataKey="prevMonth"
              stroke="#71717A"
              strokeWidth={1.75}
              strokeDasharray="4 4"
              fill="none"
              isAnimationActive={false}
            />

            {/* Đường liền nét phát sáng: Tháng này */}
            <Area
              type="monotone"
              dataKey="thisMonth"
              stroke="#10B981"
              strokeWidth={3}
              fill="url(#burnFill)"
              connectNulls={false}
              activeDot={{
                r: 5,
                fill: '#10B981',
                stroke: '#FFFFFF',
                strokeWidth: 2,
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="flex items-center justify-between text-[10px] text-text-dim pt-1 border-t border-subtle-border">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-1 rounded-full bg-emerald-500" />
            Tháng này
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 border-t border-dashed border-zinc-400" />
            Tháng trước
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 border-t border-dashed border-rose-500" />
            Trần ngân sách
          </span>
        </div>
        <span>Rê ngón tay để soi từng ngày</span>
      </div>
    </Card>
  );
}
