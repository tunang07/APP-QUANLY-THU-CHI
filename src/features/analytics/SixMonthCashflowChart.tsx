import { useMemo } from 'react';
import {
  Bar,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '@/components/ui/card';
import type { SixCycleCashflowPoint } from '@/domain/finance/cycleAnalytics';
import { useMoney } from '@/hooks/useMoney';

interface SixMonthCashflowChartProps {
  data: SixCycleCashflowPoint[];
}

/**
 * Sinh trục mốc phần trăm đẹp động theo min/max thực tế (trị P2-6):
 * Không hardcode [-50, 0, 50, 100] vì tháng mua sắm lớn có thể tụt xuống -75% / -100%!
 */
export function generateNicePercentTicks(
  minVal: number,
  maxVal: number
): { domain: [number, number]; ticks: number[] } {
  const step = minVal < -50 ? 50 : 25;
  const low = Math.max(-100, Math.floor(Math.min(0, minVal) / step) * step);
  const high = Math.min(100, Math.max(50, Math.ceil(Math.max(50, maxVal) / step) * step));

  // Giữ khoảng 4–5 mốc chẵn đẹp (bội số 50 nếu dải rộng > 125)
  const finalStep = high - low > 125 ? 50 : step;
  const ticks: number[] = [];
  for (let t = low; t <= high; t += finalStep) {
    ticks.push(t);
  }
  if (ticks[ticks.length - 1] !== high) ticks.push(high);

  return { domain: [low, high], ticks };
}

export function SixMonthCashflowChart({ data }: SixMonthCashflowChartProps) {
  const { formatMoney } = useMoney();

  const pctAxis = useMemo(() => {
    const rates = data.map((d) => d.savingsRate);
    const minRate = rates.length > 0 ? Math.min(...rates, 0) : 0;
    const maxRate = rates.length > 0 ? Math.max(...rates, 50) : 100;
    return generateNicePercentTicks(minRate, maxRate);
  }, [data]);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-text-main">
          Thu chi 6 kỳ gần nhất
        </h2>
        <div className="flex items-center gap-2 text-[11px] text-text-dim">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Thu
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            Chi
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            Tiết kiệm
          </span>
        </div>
      </div>

      <div className="h-[205px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
          >
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: 'var(--text-muted)', fontWeight: 600 }}
            />
            <YAxis
              yAxisId="money"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              tickFormatter={(v: number) => formatMoney(v, { compact: true })}
            />
            <YAxis
              yAxisId="pct"
              orientation="right"
              domain={pctAxis.domain}
              ticks={pctAxis.ticks}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10.5, fill: 'var(--tone-indigo)' }}
              tickFormatter={(v: number) => `${v}%`}
            />

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as SixCycleCashflowPoint | undefined;
                if (!row) return null;
                return (
                  <div className="rounded-xl bg-zinc-900 border border-white/15 px-3 py-2 text-xs text-white shadow-xl space-y-0.5">
                    <p className="font-bold text-zinc-300">Kỳ {row.cycleKey}</p>
                    <p className="text-emerald-400 tabular-money">
                      Thu: {formatMoney(row.income)}
                    </p>
                    <p className="text-rose-400 tabular-money">
                      Chi: {formatMoney(row.expense)}
                    </p>
                    <p className="text-indigo-300 font-bold tabular-money">
                      Tiết kiệm: {row.savingsRate}%
                    </p>
                  </div>
                );
              }}
            />

            <Bar
              yAxisId="money"
              dataKey="income"
              fill="#10B981"
              radius={[6, 6, 0, 0]}
              barSize={14}
            />
            <Bar
              yAxisId="money"
              dataKey="expense"
              fill="#F43F5E"
              radius={[6, 6, 0, 0]}
              barSize={14}
            />
            <Line
              yAxisId="pct"
              type="monotone"
              dataKey="savingsRate"
              stroke="#6366F1"
              strokeWidth={2.5}
              dot={{ r: 3.5, fill: '#6366F1', strokeWidth: 0 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
