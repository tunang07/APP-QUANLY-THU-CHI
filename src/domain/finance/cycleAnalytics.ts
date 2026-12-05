/**
 * Barrel export thống nhất cho toàn bộ lõi Toán học Tài chính & Phân tích (6 module gọn <= 260 dòng/file)
 */
export {
  computeCycleTotals,
  entryMatchesAnyTag,
  getEntryCategoryAmounts,
  getEntryPrimaryAmount,
  getExcludedEventTagSet,
  isRecurringBillPaidInCycle,
  resolveActiveCycleFromSettings,
  type CycleTotals,
} from './ledgerSelectors';

export {
  calculateCycleSafeToSpend,
  type CycleSafeToSpendResult,
} from './safeToSpend';

export {
  buildCycleBurnRate,
  buildCycleZeroSpendAndHeatmap,
  type CycleBurnPoint,
  type CycleHeatmapCell,
} from './burnAndHeatmap';

export {
  buildCycleCategoryBreakdown,
  buildCycleSankey,
  buildSixCycleCashflow,
  type CycleCategorySlice,
  type SankeyGraphData,
  type SankeyGroupedItem,
  type SixCycleCashflowPoint,
} from './categoryAndCashflow';

export {
  buildBehaviorAndTimeOfDay,
  type TimeOfDayStat,
  type WeekdayStat,
} from './behaviorStats';

export {
  buildCycleSmartInsights,
  type CycleInsight,
} from './smartInsights';
