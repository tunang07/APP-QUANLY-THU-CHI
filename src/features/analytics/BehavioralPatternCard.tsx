import { useState } from 'react';
import { Clock, Coffee } from '@phosphor-icons/react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Card } from '@/components/ui/card';
import type {
  TimeOfDayStat,
  WeekdayStat,
} from '@/domain/finance/cycleAnalytics';
import { useMoney } from '@/hooks/useMoney';
import { cn } from '@/lib/utils';

interface BehavioralPatternCardProps {
  weekdays: WeekdayStat[];
  peakDay: WeekdayStat | null;
  timeOfDay: TimeOfDayStat[];
  smallTxCount: number;
  smallTxTotal: number;
}

/**
 * Phân tích Hành vi chuẩn thống kê (100% Privacy-Safe — không rò rỉ dữ liệu ngoài MoneyDisplay/useMoney):
 * - So sánh Trung bình mỗi ngày đã qua (Average) & Trung vị (Median).
 * - Phân bổ 5 Khung giờ trong ngày (Sáng / Trưa / Chiều / Tối / Đêm khuya).
 */
export function BehavioralPatternCard({
  weekdays,
  peakDay,
  timeOfDay,
  smallTxCount,
  smallTxTotal,
}: BehavioralPatternCardProps) {
  const [statMetric, setStatMetric] = useState<'averageAmount' | 'medianAmount'>(
    'averageAmount'
  );
  const { formatMoney } = useMoney();

  const peakTimeSlot = timeOfDay.reduce<TimeOfDayStat | null>(
    (best, cur) => (!best || cur.amount > best.amount ? cur : best),
    null
  );
  const maxTimeAmt = Math.max(1, ...timeOfDay.map((t) => t.amount));
  const avgSmallTx =
    smallTxCount > 0 ? Math.round(smallTxTotal / smallTxCount) : 0;

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Hành vi chi tiêu theo Thứ (TB / Trung vị)
          </h2>
          <p className="text-[11px] text-text-dim">
            {peakDay
              ? `Đỉnh chi TB rơi vào ${peakDay.label === 'CN' ? 'Chủ Nhật' : `Thứ ${peakDay.label.slice(1)}`} (chia theo số ngày đã qua)`
              : 'Chưa đủ dữ liệu hành vi'}
          </p>
        </div>

        <div className="flex gap-1 bg-elevated-bg p-0.5 rounded-xl border border-subtle-border shrink-0">
          <button
            type="button"
            onClick={() => setStatMetric('averageAmount')}
            className={cn(
              'px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer',
              statMetric === 'averageAmount'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-text-sub'
            )}
          >
            TB
          </button>
          <button
            type="button"
            onClick={() => setStatMetric('medianAmount')}
            className={cn(
              'px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer',
              statMetric === 'medianAmount'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-text-sub'
            )}
          >
            Trung vị
          </button>
        </div>
      </div>

      <div className="h-[145px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={weekdays}
            margin={{ top: 6, right: 4, left: 4, bottom: 0 }}
          >
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#71717A', fontWeight: 700 }}
            />
            <Tooltip
              cursor={{ fill: 'rgba(128,128,128,0.08)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0]?.payload as WeekdayStat | undefined;
                if (!d) return null;
                return (
                  <div className="rounded-xl bg-zinc-900 border border-white/15 px-3 py-2 text-xs text-white shadow-lg space-y-0.5">
                    <p className="font-bold">
                      {d.label} ({d.occurrencesInCycle} ngày đã qua)
                    </p>
                    <p className="text-emerald-400 tabular-money">
                      TB/ngày: {formatMoney(d.averageAmount)}
                    </p>
                    <p className="text-indigo-300 tabular-money">
                      Trung vị: {formatMoney(d.medianAmount)}
                    </p>
                  </div>
                );
              }}
            />
            <Bar dataKey={statMetric} radius={[8, 8, 4, 4]} barSize={26}>
              {weekdays.map((entry) => {
                const isPeak = peakDay?.dayIndex === entry.dayIndex;
                return (
                  <Cell
                    key={entry.label}
                    fill={isPeak ? '#F43F5E' : '#10B981'}
                    fillOpacity={isPeak ? 0.95 : 0.5}
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Phân tích 5 Khung giờ trong ngày */}
      <div className="pt-2 border-t border-subtle-border space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-text-main flex items-center gap-1.5">
            <Clock size={15} weight="duotone" className="text-tone-indigo" />
            Phân bổ theo Khung giờ trong ngày
          </span>
          {peakTimeSlot && peakTimeSlot.amount > 0 && (
            <span className="text-[11px] font-bold text-tone-indigo">
              Cao nhất: {peakTimeSlot.slot}
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          {timeOfDay.map((slot) => (
            <div
              key={slot.slot}
              className="grid grid-cols-[74px_1fr_56px] items-center gap-2 text-xs"
            >
              <span className="text-[11px] font-semibold text-text-sub truncate">
                {slot.slot}
              </span>
              <div className="h-2 rounded-full bg-elevated-bg overflow-hidden">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                  style={{
                    width: `${Math.round((slot.amount / maxTimeAmt) * 100)}%`,
                  }}
                />
              </div>
              <MoneyDisplay
                amount={slot.amount}
                compact
                className="text-[11px] font-bold text-text-main text-right"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Latte Factor (100% Privacy-Safe qua <MoneyDisplay />) */}
      <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-tone-amber shrink-0">
          <Coffee size={20} weight="duotone" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-text-main">
            Latte Factor (Các khoản nhỏ ≤ 50k)
          </p>
          <p className="text-[11px] text-text-sub leading-snug">
            {smallTxCount} khoản nhỏ tích tiểu thành{' '}
            <MoneyDisplay
              amount={smallTxTotal}
              className="font-extrabold text-tone-amber"
            />
            {smallTxCount > 0 && (
              <>
                {' '}
                (TB <MoneyDisplay amount={avgSmallTx} compact />
                /lần).
              </>
            )}
          </p>
        </div>
      </div>
    </Card>
  );
}
