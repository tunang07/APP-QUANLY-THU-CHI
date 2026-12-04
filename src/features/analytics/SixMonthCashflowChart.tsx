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

export function SixMonthCashflowChart({ data }: SixMonthCashflowChartProps) {
  const { formatMoney } = useMoney();

  return (
    <Card className="p-4 space-y-3">
      <div>
        <h2 className="text-sm font-bold text-text-main">
          Dòng tiền 6 chu kỳ &amp; Tỉ lệ tiết kiệm
        </h2>
        <p className="text-[11px] text-text-dim">
          Thu (Xanh) • Chi ròng (Hồng) • % Tiết kiệm (Tím)
        </p>
      </div>

      <div className="h-[205px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 10, right: -12, left: -18, bottom: 0 }}
          >
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#71717A', fontWeight: 600 }}
            />
            <YAxis
              yAxisId="money"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#71717A' }}
              tickFormatter={(v: number) => formatMoney(v, { compact: true })}
            />
            <YAxis
              yAxisId="pct"
              orientation="right"
              domain={[-50, 100]}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#818CF8' }}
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
