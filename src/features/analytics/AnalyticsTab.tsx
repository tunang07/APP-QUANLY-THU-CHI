import { useMemo, useState } from 'react';
import { Funnel, PlayCircle, Plus } from '@phosphor-icons/react';
import { EmptyState } from '@/components/shared/EmptyState';
import { WidgetErrorBoundary } from '@/components/shared/ErrorBoundaries';
import { Button } from '@/components/ui/button';
import {
  buildBehaviorAndTimeOfDay,
  buildCycleBurnRate,
  buildCycleCategoryBreakdown,
  buildCycleSankey,
  buildCycleZeroSpendAndHeatmap,
  buildSixCycleCashflow,
} from '@/domain/finance/cycleAnalytics';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';
import { BehavioralPatternCard } from './BehavioralPatternCard';
import { CategoryDonutCard } from './CategoryDonutCard';
import { CumulativeBurnChart } from './CumulativeBurnChart';
import { SankeyCashflowCard } from './SankeyCashflowCard';
import { SixMonthCashflowChart } from './SixMonthCashflowChart';
import { SpendingHeatmapCard } from './SpendingHeatmapCard';

interface AnalyticsTabProps {
  vm: CycleViewModel;
}

type AnalyticsSection = 'all' | 'burn' | 'flow' | 'habit';

export function AnalyticsTab({ vm }: AnalyticsTabProps) {
  const [section, setSection] = useState<AnalyticsSection>('all');
  // Mặc định TÁCH CHI CỐ ĐỊNH & NGÂN SÁCH SỰ KIỆN (#tag) ra khỏi các biểu đồ hành vi để không bị nhiễu!
  const [excludeFixed, setExcludeFixed] = useState(true);
  const { openQuickAdd, setWrappedModalOpen } = useUIStore();

  const {
    settings,
    allActiveEntries,
    cycleEntries,
    accountMap,
    cycleWindow,
    prevCycleWindow,
    prevCycleKey,
    totals,
    excludedEventTags,
  } = vm;

  const activeExcludedEvents = excludeFixed ? excludedEventTags : undefined;

  const burnData = useMemo(
    () =>
      buildCycleBurnRate({
        entries: allActiveEntries,
        accountMap,
        cycleWindow,
        prevCycleWindow,
        monthlyBudget: settings.monthlyBudget,
        plannedFixedBudget: vm.plannedFixedBudget,
        excludeFixed,
        excludedEventTags: activeExcludedEvents,
      }),
    [
      allActiveEntries,
      accountMap,
      cycleWindow,
      prevCycleWindow,
      settings.monthlyBudget,
      vm.plannedFixedBudget,
      excludeFixed,
      activeExcludedEvents,
    ]
  );

  const categorySlices = useMemo(
    () =>
      buildCycleCategoryBreakdown({
        entries: allActiveEntries,
        accountMap,
        cycleKey: cycleWindow.cycleKey,
        prevCycleKey,
        excludeFixed,
        excludedEventTags: activeExcludedEvents,
      }),
    [
      allActiveEntries,
      accountMap,
      cycleWindow.cycleKey,
      prevCycleKey,
      excludeFixed,
      activeExcludedEvents,
    ]
  );

  const heatmap = useMemo(
    () =>
      buildCycleZeroSpendAndHeatmap({
        entries: allActiveEntries,
        accountMap,
        cycleWindow,
        excludeFixed,
        excludedEventTags: activeExcludedEvents,
        ledgerEpoch: settings.ledgerEpoch,
      }),
    [
      allActiveEntries,
      accountMap,
      cycleWindow,
      excludeFixed,
      activeExcludedEvents,
      settings.ledgerEpoch,
    ]
  );

  const sixCycleData = useMemo(
    () =>
      buildSixCycleCashflow({
        cycleKey: cycleWindow.cycleKey,
        entries: allActiveEntries,
        accountMap,
      }),
    [cycleWindow.cycleKey, allActiveEntries, accountMap]
  );

  const sankeyData = useMemo(
    () =>
      buildCycleSankey({
        entries: allActiveEntries,
        accountMap,
        cycleKey: cycleWindow.cycleKey,
      }),
    [allActiveEntries, accountMap, cycleWindow.cycleKey]
  );

  const behavior = useMemo(
    () =>
      buildBehaviorAndTimeOfDay({
        entries: allActiveEntries,
        accountMap,
        cycleWindow,
        excludeFixed,
        excludedEventTags: activeExcludedEvents,
        ledgerEpoch: settings.ledgerEpoch,
      }),
    [
      allActiveEntries,
      accountMap,
      cycleWindow,
      excludeFixed,
      activeExcludedEvents,
      settings.ledgerEpoch,
    ]
  );

  if (allActiveEntries.length === 0) {
    return (
      <div className="px-4 pb-safe-dock">
        <EmptyState
          emoji="📈"
          title="Chưa có dữ liệu biểu đồ"
          description="Mở Sandbox Minh họa ở Tổng quan hoặc ghi vài bút toán để xem trọn bộ 6 biểu đồ phân tích."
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

  const displayedTotalExpense = excludeFixed
    ? categorySlices.reduce((s, c) => s + c.amount, 0)
    : totals.totalExpense;

  const hasExcludedEvents = excludedEventTags.size > 0;

  return (
    <div className="px-4 space-y-4 pb-safe-dock">
      {/* Bộ lọc Chi cố định & Sự kiện #tag + Chuyển góc nhìn */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExcludeFixed((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition cursor-pointer',
              excludeFixed
                ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                : 'bg-card-bg border-subtle-border text-text-sub'
            )}
          >
            <Funnel size={14} weight="fill" />
            {excludeFixed
              ? hasExcludedEvents
                ? 'Đang ẩn Chi cố định & Sự kiện'
                : 'Đang ẩn Chi cố định (Tiền nhà/HĐ)'
              : 'Đang gộp toàn bộ chi tiêu'}
          </button>

          <button
            type="button"
            onClick={() => setWrappedModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/35 px-3 py-1.5 text-xs font-bold text-tone-indigo shrink-0 cursor-pointer"
          >
            <PlayCircle size={14} weight="fill" />
            Wrapped
          </button>
        </div>

        <div className="relative">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pr-6">
            {(
              [
                { id: 'all', label: 'Tất cả (6)' },
                { id: 'burn', label: 'Đốt tiền & Ngân sách' },
                { id: 'flow', label: 'Sankey & 6 Kỳ' },
                { id: 'habit', label: 'Lịch & Khung giờ' },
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
          <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-app-bg to-transparent" />
        </div>
      </div>

      {(section === 'all' || section === 'burn') && (
        <WidgetErrorBoundary name="Biểu đồ Đốt tiền Lũy kế">
          <CumulativeBurnChart
            data={burnData}
            monthlyBudget={settings.monthlyBudget}
            plannedFixedBudget={vm.plannedFixedBudget}
            excludeFixed={excludeFixed}
          />
        </WidgetErrorBoundary>
      )}

      {(section === 'all' || section === 'burn') && categorySlices.length > 0 && (
        <WidgetErrorBoundary name="Donut & Ngân sách Danh mục">
          <CategoryDonutCard
            slices={categorySlices}
            totalExpense={displayedTotalExpense}
            cycleEntries={cycleEntries}
            accountMap={accountMap}
            timeProgressRatio={cycleWindow.timeProgressRatio}
          />
        </WidgetErrorBoundary>
      )}

      {(section === 'all' || section === 'habit') && (
        <WidgetErrorBoundary name="Lịch nhiệt Chi tiêu">
          <SpendingHeatmapCard
            leadingEmptyCells={heatmap.leadingEmptyCells}
            cells={heatmap.cells}
            cycleEntries={cycleEntries}
            accountMap={accountMap}
            excludeFixed={excludeFixed}
          />
        </WidgetErrorBoundary>
      )}

      {(section === 'all' || section === 'flow') && (
        <WidgetErrorBoundary name="Sơ đồ Dòng chảy Sankey">
          <SankeyCashflowCard graph={sankeyData} />
        </WidgetErrorBoundary>
      )}

      {(section === 'all' || section === 'flow') && (
        <WidgetErrorBoundary name="Dòng tiền 6 Chu kỳ">
          <SixMonthCashflowChart data={sixCycleData} />
        </WidgetErrorBoundary>
      )}

      {(section === 'all' || section === 'habit') && (
        <WidgetErrorBoundary name="Phân tích Hành vi & Khung giờ">
          <BehavioralPatternCard
            weekdays={behavior.weekdays}
            peakDay={behavior.peakDay}
            timeOfDay={behavior.timeOfDay}
            smallTxCount={behavior.smallTxCount}
            smallTxTotal={behavior.smallTxTotal}
          />
        </WidgetErrorBoundary>
      )}
    </div>
  );
}
