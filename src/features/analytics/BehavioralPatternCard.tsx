import { Coffee } from '@phosphor-icons/react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';
import { Card } from '@/components/ui/card';
import type { DayOfWeekStat } from '@/lib/finance/analyticsEngine';
import { formatVND, toPhoBowls } from '@/lib/finance/formatVND';

interface BehavioralPatternCardProps {
  weekdays: DayOfWeekStat[];
  peakDay: DayOfWeekStat | null;
  smallTxCount: number;
  smallTxTotal: number;
  privacyMode: boolean;
}

/**
 * Phân tích Hành vi theo Thứ trong tuần & Hiệu ứng Latte Factor (Tích tiểu thành đại <= 50k)
 */
export function BehavioralPatternCard({
  weekdays,
  peakDay,
  smallTxCount,
  smallTxTotal,
  privacyMode,
}: BehavioralPatternCardProps) {
  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Thói quen vung tay theo thứ
          </h2>
          <p className="text-[11px] text-text-dim">
            {peakDay
              ? `Bạn chi mạnh nhất vào ${peakDay.label === 'CN' ? 'Chủ Nhật' : `Thứ ${peakDay.label.slice(1)}`}`
              : 'Chưa có mẫu hành vi trong tháng'}
          </p>
        </div>

        {peakDay && (
          <span className="rounded-full bg-rose-500/12 border border-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-500 tabular-money">
            Đỉnh: {privacyMode ? '•••' : formatVND(peakDay.amount, { compact: true })}
          </span>
        )}
      </div>

      <div className="h-[145px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={weekdays} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#71717A', fontWeight: 700 }}
            />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0]?.payload as DayOfWeekStat | undefined;
                if (!d) return null;
                return (
                  <div className="rounded-xl bg-zinc-900 border border-white/15 px-3 py-1.5 text-[11px] text-white shadow-lg">
                    <p className="font-bold">
                      {d.label} ({d.count} giao dịch)
                    </p>
                    <p className="text-emerald-400 tabular-money">
                      {privacyMode ? '•••' : formatVND(d.amount)}
                    </p>
                  </div>
                );
              }}
            />
            <Bar dataKey="amount" radius={[8, 8, 4, 4]} barSize={26}>
              {weekdays.map((entry) => {
                const isPeak = peakDay?.dayIndex === entry.dayIndex;
                return (
                  <Cell
                    key={entry.label}
                    fill={isPeak ? '#F43F5E' : '#10B981'}
                    fillOpacity={isPeak ? 0.95 : 0.45}
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Thẻ Latte Factor: Khoản chi nhỏ lẻ <= 50.000đ */}
      <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
          <Coffee size={20} weight="duotone" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-text-main">
            Hiệu ứng &ldquo;Tích tiểu thành đại&rdquo; (≤ 50k)
          </p>
          <p className="text-[11px] text-text-sub leading-snug">
            {smallTxCount} món vặt cộng dồn thành{' '}
            <strong className="text-amber-500 tabular-money">
              {privacyMode ? '•••.•••đ' : formatVND(smallTxTotal)}
            </strong>{' '}
            (~{toPhoBowls(smallTxTotal)} bát phở).
          </p>
        </div>
      </div>
    </Card>
  );
}
