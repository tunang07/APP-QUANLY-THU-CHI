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
import type { SixMonthPoint } from '@/lib/finance/analyticsEngine';
import { formatVND } from '@/lib/finance/formatVND';

interface SixMonthCashflowChartProps {
  data: SixMonthPoint[];
  privacyMode: boolean;
}

/**
 * Biểu đồ Cột Kép Thu/Chi 6 Tháng + Đường Tỉ Lệ Tiết Kiệm (%)
 */
export function SixMonthCashflowChart({
  data,
  privacyMode,
}: SixMonthCashflowChartProps) {
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Dòng tiền 6 tháng &amp; Tỉ lệ tiết kiệm
          </h2>
          <p className="text-[11px] text-text-dim">
            Cột Thu (Xanh) • Chi (Hồng) • Đường % Tiết kiệm (Tím)
          </p>
        </div>
      </div>

      <div className="h-[205px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 10, right: -12, left: -20, bottom: 0 }}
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
              tick={{ fontSize: 10, fill: '#71717A' }}
              tickFormatter={(v: number) =>
                privacyMode ? '•••' : formatVND(v, { compact: true })
              }
            />
            <YAxis
              yAxisId="pct"
              orientation="right"
              domain={[-50, 100]}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: '#818CF8' }}
              tickFormatter={(v: number) => `${v}%`}
            />

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as SixMonthPoint | undefined;
                if (!row) return null;
                return (
                  <div className="rounded-xl bg-zinc-900 border border-white/15 px-3 py-2 text-[11px] text-white shadow-xl space-y-0.5">
                    <p className="font-bold text-zinc-300">{row.monthKey}</p>
                    <p className="text-emerald-400 tabular-money">
                      Thu: {privacyMode ? '•••' : formatVND(row.income)}
                    </p>
                    <p className="text-rose-400 tabular-money">
                      Chi: {privacyMode ? '•••' : formatVND(row.expense)}
                    </p>
                    <p className="text-indigo-400 font-bold tabular-money">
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
