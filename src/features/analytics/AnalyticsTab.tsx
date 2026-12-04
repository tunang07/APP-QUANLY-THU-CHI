import { useMemo, useState } from 'react';
import { PlayCircle, Plus } from '@phosphor-icons/react';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import type { useFinanceSummary } from '@/hooks/useFinanceSummary';
import {
  buildBehavioralPattern,
  buildCalendarHeatmap,
  buildCategoryBreakdown,
  buildCumulativeBurnData,
  buildSankeyCashflow,
  buildSixMonthCashflow,
} from '@/lib/finance/analyticsEngine';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';
import { BehavioralPatternCard } from './BehavioralPatternCard';
import { CategoryDonutCard } from './CategoryDonutCard';
import { CumulativeBurnChart } from './CumulativeBurnChart';
import { SankeyCashflowCard } from './SankeyCashflowCard';
import { SixMonthCashflowChart } from './SixMonthCashflowChart';
import { SpendingHeatmapCard } from './SpendingHeatmapCard';

type SummaryData = NonNullable<ReturnType<typeof useFinanceSummary>>;

interface AnalyticsTabProps {
  data: SummaryData;
}

type AnalyticsSection = 'all' | 'burn' | 'flow' | 'habit';

export function AnalyticsTab({ data }: AnalyticsTabProps) {
  const [section, setSection] = useState<AnalyticsSection>('all');
  const { selectedMonth, openQuickAdd, setWrappedModalOpen } = useUIStore();

  const {
    settings,
    monthTransactions,
    prevMonthTransactions,
    sixMonthTransactions,
    categoryMap,
    monthlyExpense,
  } = data;

  const privacy = settings.privacyMode;

  const burnData = useMemo(
    () =>
      buildCumulativeBurnData({
        monthKey: selectedMonth,
        monthTransactions,
        prevMonthTransactions,
        monthlyBudget: settings.monthlyBudget,
      }),
    [
      selectedMonth,
      monthTransactions,
      prevMonthTransactions,
      settings.monthlyBudget,
    ]
  );

  const categorySlices = useMemo(
    () =>
      buildCategoryBreakdown({
        monthTransactions,
        prevMonthTransactions,
        categoryMap,
      }),
    [monthTransactions, prevMonthTransactions, categoryMap]
  );

  const heatmap = useMemo(
    () =>
      buildCalendarHeatmap({
        monthKey: selectedMonth,
        monthTransactions,
      }),
    [selectedMonth, monthTransactions]
  );

  const sixMonthData = useMemo(
    () =>
      buildSixMonthCashflow({
        monthKey: selectedMonth,
        sixMonthTransactions,
      }),
    [selectedMonth, sixMonthTransactions]
  );

  const sankeyData = useMemo(
    () =>
      buildSankeyCashflow({
        monthTransactions,
        categoryMap,
      }),
    [monthTransactions, categoryMap]
  );

  const behavior = useMemo(
    () => buildBehavioralPattern(monthTransactions),
    [monthTransactions]
  );

  if (monthTransactions.length === 0 && sixMonthTransactions.length === 0) {
    return (
      <div className="px-4 pb-safe-dock">
        <EmptyState
          emoji="📈"
          title="Chưa có dữ liệu biểu đồ"
          description="Nạp dữ liệu mẫu 2 tháng ở tab Tổng quan hoặc ghi vài giao dịch để kích hoạt 6 biểu đồ phân tích chuyên sâu."
          action={
            <Button size="sm" onClick={() => openQuickAdd()}>
              <Plus size={15} weight="bold" />
              Ghi giao dịch ngay
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="px-4 space-y-4 pb-safe-dock">
      {/* Thanh chuyển góc nhìn biểu đồ + Nút mở Finance Wrapped */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'Tất cả (6)' },
              { id: 'burn', label: 'Đốt tiền' },
              { id: 'flow', label: 'Dòng chảy' },
              { id: 'habit', label: 'Lịch & Hành vi' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={cn(
                'min-h-[34px] px-3 rounded-full text-xs font-bold shrink-0 transition cursor-pointer',
                section === item.id
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'bg-card-bg border border-subtle-border text-text-sub'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setWrappedModalOpen(true)}
          className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1.5 text-[11px] font-bold text-indigo-400 shrink-0 cursor-pointer"
        >
          <PlayCircle size={14} weight="fill" />
          Wrapped
        </button>
      </div>

      {/* 1. Cumulative Burn Rate */}
      {(section === 'all' || section === 'burn') && (
        <CumulativeBurnChart
          data={burnData}
          monthlyBudget={settings.monthlyBudget}
          privacyMode={privacy}
        />
      )}

      {/* 2. Interactive Category Donut + Drill-down */}
      {(section === 'all' || section === 'burn') &&
        categorySlices.length > 0 && (
          <CategoryDonutCard
            slices={categorySlices}
            totalExpense={monthlyExpense}
            monthTransactions={monthTransactions}
            privacyMode={privacy}
          />
        )}

      {/* 3. GitHub-Style Spending Calendar Heatmap */}
      {(section === 'all' || section === 'habit') && (
        <SpendingHeatmapCard
          leadingEmptyCells={heatmap.leadingEmptyCells}
          cells={heatmap.cells}
          monthTransactions={monthTransactions}
          categoryMap={categoryMap}
          privacyMode={privacy}
        />
      )}

      {/* 4. Sankey Cashflow Diagram */}
      {(section === 'all' || section === 'flow') && (
        <SankeyCashflowCard graph={sankeyData} privacyMode={privacy} />
      )}

      {/* 5. 6-Month Cashflow + Savings Rate */}
      {(section === 'all' || section === 'flow') && (
        <SixMonthCashflowChart data={sixMonthData} privacyMode={privacy} />
      )}

      {/* 6. Behavioral Day-of-Week & Latte Factor */}
      {(section === 'all' || section === 'habit') && (
        <BehavioralPatternCard
          weekdays={behavior.weekdays}
          peakDay={behavior.peakDay}
          smallTxCount={behavior.smallTxCount}
          smallTxTotal={behavior.smallTxTotal}
          privacyMode={privacy}
        />
      )}
    </div>
  );
}
