import { useRef, useState } from 'react';
import { Flame } from '@phosphor-icons/react';
import {
  Area,
  AreaChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Card } from '@/components/ui/card';
import type { CycleBurnPoint } from '@/domain/finance/cycleAnalytics';
import { useMoney } from '@/hooks/useMoney';
import { cn } from '@/lib/utils';

interface CumulativeBurnChartProps {
  data: CycleBurnPoint[];
  monthlyBudget: number;
  plannedFixedBudget: number;
  excludeFixed: boolean;
}

/**
 * Biểu đồ Đường Chi Tiêu Lũy Kế chuẩn Apple Stocks (v2.1):
 * - Cố định trần ngân sách theo kế hoạch (totalMonthlyBudget - plannedFixedTotal), KHÔNG nhảy múa khi vừa đóng tiền nhà!
 * - Luôn vẽ đường chéo Ideal Linear Burn Pace + vạch trần ngân sách ở cả 2 chế độ.
 * - Margin phải rộng (24px) đảm bảo nhãn ngày cuối "31/12" KHÔNG bao giờ bị cắt!
 */
export function CumulativeBurnChart({
  data,
  monthlyBudget,
  plannedFixedBudget,
  excludeFixed,
}: CumulativeBurnChartProps) {
  const { formatMoney } = useMoney();
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerStartRef = useRef<{ x: number; y: number; locked: boolean } | null>(
    null
  );

  const latestPoint =
    [...data].reverse().find((p) => p.thisCycle !== null) ?? data[0];
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

  const active =
    scrubIndex !== null && data[scrubIndex] ? data[scrubIndex] : latestPoint;

  const updateIndexFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el || data.length === 0) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const idx = Math.min(
      data.length - 1,
      Math.max(0, Math.round(ratio * (data.length - 1)))
    );
    setScrubIndex(idx);
  };

  const currVal = active?.thisCycle ?? active?.prevCycle ?? 0;
  const prevVal = active?.prevCycle ?? 0;
  const diff = (active?.thisCycle ?? prevVal) - prevVal;

  const stableBudgetCeiling = excludeFixed
    ? Math.max(0, monthlyBudget - plannedFixedBudget)
    : monthlyBudget;

  return (
    <Card className="p-4 space-y-3" data-testid="burn-chart-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-sub">
            <Flame size={15} weight="fill" className="text-tone-rose" />
            <span>
              Đốt tiền lũy kế {excludeFixed ? '(Linh hoạt)' : '(Toàn bộ)'} •{' '}
              {active?.label ?? ''}
            </span>
          </div>
          <p className="text-xl font-extrabold tabular-money text-text-main mt-0.5">
            {active?.thisCycle !== null ? (
              <MoneyDisplay amount={currVal} />
            ) : (
              <span className="text-sm text-text-sub">
                Kỳ trước: <MoneyDisplay amount={prevVal} compact />
              </span>
            )}
          </p>
          {stableBudgetCeiling > 0 && (
            <p className="text-[11px] text-text-dim tabular-money">
              {excludeFixed ? 'Trần linh hoạt dự kiến: ' : 'Ngân sách kỳ: '}
              <MoneyDisplay
                amount={stableBudgetCeiling}
                compact
                className="font-bold text-text-sub"
              />
            </p>
          )}
        </div>

        {active?.thisCycle !== null && (
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular-money border shrink-0',
              diff <= 0
                ? 'bg-emerald-500/12 border-emerald-500/30 text-tone-emerald'
                : 'bg-rose-500/12 border-rose-500/30 text-tone-rose'
            )}
          >
            {diff <= 0
              ? `Ít hơn ${formatMoney(Math.abs(diff), { compact: true })}`
              : `Nhiều hơn ${formatMoney(diff, { compact: true })}`}
          </span>
        )}
      </div>

      {/* Lớp Touch Scrubbing chuẩn Pointer-Capture góc ngang */}
      <div
        ref={containerRef}
        style={{ touchAction: 'pan-y' }}
        className="relative h-[205px] w-full select-none"
        onPointerDown={(e) => {
          pointerStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            locked: false,
          };
          updateIndexFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          const st = pointerStartRef.current;
          if (!st) {
            if (e.pointerType === 'mouse') updateIndexFromClientX(e.clientX);
            return;
          }
          const dx = Math.abs(e.clientX - st.x);
          const dy = Math.abs(e.clientY - st.y);
          if (!st.locked && dx > 8 && dx > 1.5 * dy) {
            st.locked = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (st.locked || e.pointerType === 'mouse') {
            updateIndexFromClientX(e.clientX);
          }
        }}
        onPointerUp={(e) => {
          if (pointerStartRef.current?.locked) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          pointerStartRef.current = null;
          setScrubIndex(null);
        }}
        onPointerCancel={() => {
          pointerStartRef.current = null;
          setScrubIndex(null);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setScrubIndex(null);
        }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 12, right: 24, left: -14, bottom: 2 }}
          >
            <defs>
              <linearGradient id="burnFillV2" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#10B981" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              padding={{ left: 2, right: 6 }}
              tick={{ fontSize: 10.5, fill: 'var(--text-muted)' }}
              interval="preserveStartEnd"
              minTickGap={26}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10.5, fill: 'var(--text-muted)' }}
              tickFormatter={(val: number) =>
                formatMoney(val, { compact: true })
              }
            />

            {stableBudgetCeiling > 0 && (
              <ReferenceLine
                y={stableBudgetCeiling}
                stroke="#F43F5E"
                strokeDasharray="4 4"
                strokeOpacity={0.75}
                ifOverflow="extendDomain"
              />
            )}

            {scrubIndex !== null && data[scrubIndex] && (
              <ReferenceLine
                x={data[scrubIndex].label}
                stroke="#10B981"
                strokeWidth={1.5}
                strokeDasharray="3 3"
              />
            )}

            {/* Đường chéo Ideal Linear Burn Pace (nhịp tiêu lý tưởng đều hằng ngày) */}
            {stableBudgetCeiling > 0 && (
              <Line
                type="linear"
                dataKey="budgetPace"
                stroke="#F59E0B"
                strokeWidth={1.5}
                strokeDasharray="3 4"
                dot={false}
                isAnimationActive={false}
              />
            )}

            <Area
              type="monotone"
              dataKey="prevCycle"
              stroke="#71717A"
              strokeWidth={1.75}
              strokeDasharray="4 4"
              fill="none"
              isAnimationActive={false}
            />

            <Area
              type="monotone"
              dataKey="thisCycle"
              stroke="#10B981"
              strokeWidth={3}
              fill="url(#burnFillV2)"
              connectNulls={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] text-text-dim pt-1 border-t border-subtle-border">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-1 rounded-full bg-emerald-500" />
            Kỳ này
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 border-t border-dashed border-amber-500" />
            Nhịp lý tưởng
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 border-t border-dashed border-rose-500" />
            Trần
          </span>
        </div>
        <span>Trượt ngang để soi ngày</span>
      </div>
    </Card>
  );
}
