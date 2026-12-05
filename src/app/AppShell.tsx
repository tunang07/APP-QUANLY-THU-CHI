import { lazy, Suspense, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FloatingDock } from '@/components/layout/FloatingDock';
import { LargeHeader } from '@/components/layout/LargeHeader';
import { PwaInstallBanner } from '@/components/layout/PwaInstallBanner';
import { PwaUpdateBanner } from '@/components/layout/PwaUpdateBanner';
import { WidgetErrorBoundary } from '@/components/shared/ErrorBoundaries';
import { HubTab } from '@/features/hub/HubTab';
import { LedgerTab } from '@/features/ledger/LedgerTab';
import { OverviewTab } from '@/features/overview/OverviewTab';
import { QuickAddSheet } from '@/features/quick-add/QuickAddSheet';
import { useCycleViewModel } from '@/hooks/useCycleViewModel';
import { useUIStore, type AppTabId } from '@/stores/useUIStore';

// Tách gói lazy-load các màn hình & Sheet ít mở lúc khởi động để giảm tối đa bundle khởi chạy trên Safari iOS!
const AnalyticsTabLazy = lazy(() =>
  import('@/features/analytics/AnalyticsTab').then((m) => ({
    default: m.AnalyticsTab,
  }))
);
const FinanceWrappedModalLazy = lazy(() =>
  import('@/features/wrapped/FinanceWrappedModal').then((m) => ({
    default: m.FinanceWrappedModal,
  }))
);
const WalletManagerSheetLazy = lazy(() =>
  import('@/features/wallets/WalletManagerSheet').then((m) => ({
    default: m.WalletManagerSheet,
  }))
);
const AiAssistantSheetLazy = lazy(() =>
  import('@/features/ai/AiAssistantSheet').then((m) => ({
    default: m.AiAssistantSheet,
  }))
);
const SecuritySettingsSheetLazy = lazy(() =>
  import('@/features/security/SecuritySettingsSheet').then((m) => ({
    default: m.SecuritySettingsSheet,
  }))
);
const IosShortcutGuideSheetLazy = lazy(() =>
  import('@/features/hub/IosShortcutGuideSheet').then((m) => ({
    default: m.IosShortcutGuideSheet,
  }))
);
const BackupImportSheetLazy = lazy(() =>
  import('@/features/hub/BackupImportSheet').then((m) => ({
    default: m.BackupImportSheet,
  }))
);
const LedgerAuditDetailSheetLazy = lazy(() =>
  import('@/features/ledger/LedgerAuditDetailSheet').then((m) => ({
    default: m.LedgerAuditDetailSheet,
  }))
);
const PaydayAllocationSheetLazy = lazy(() =>
  import('@/features/salaried-tools/PaydayAllocationSheet').then((m) => ({
    default: m.PaydayAllocationSheet,
  }))
);
const MonthEndCloseSheetLazy = lazy(() =>
  import('@/features/salaried-tools/MonthEndCloseSheet').then((m) => ({
    default: m.MonthEndCloseSheet,
  }))
);

const TAB_TITLES: Record<AppTabId, { title: string; subtitle: string }> = {
  overview: {
    title: 'Tổng quan',
    subtitle: 'Sổ cái phản chiếu chuẩn Double-Entry',
  },
  ledger: {
    title: 'Sổ cái',
    subtitle: 'Tìm toàn lịch sử & lọc theo hành vi dòng tiền',
  },
  analytics: {
    title: 'Phân tích',
    subtitle: 'Chống nhiễu chi cố định & phân tích khung giờ',
  },
  hub: {
    title: 'Tiện ích',
    subtitle: 'Hũ phong bì, Sổ nợ kép, Sao lưu AES-256 & AI',
  },
};

export function AppShell() {
  const {
    activeTab,
    selectedCycle,
    inspectingAuditEntry,
    walletManagerOpen,
    wrappedModalOpen,
    aiSheetOpen,
    securitySheetOpen,
    shortcutGuideOpen,
    backupImportOpen,
    paydayWizardOpen,
    monthEndCloseOpen,
  } = useUIStore();

  // Vùng trễ Hysteresis (>64px thu gọn, <32px mở lại) chống rung giật khi cuộn (trị P1-18!)
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const vm = useCycleViewModel(selectedCycle);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    if (top > 64 && !headerCollapsed) setHeaderCollapsed(true);
    else if (top < 32 && headerCollapsed) setHeaderCollapsed(false);
  };

  const headerMeta = TAB_TITLES[activeTab];

  return (
    <div
      vaul-drawer-wrapper=""
      className="relative h-full w-full flex flex-col bg-app-bg overflow-hidden"
    >
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto no-scrollbar overscroll-y-contain"
      >
        <LargeHeader
          title={headerMeta.title}
          subtitle={headerMeta.subtitle}
          cycleLabel={vm.cycleWindow.label}
          collapsed={headerCollapsed}
          showCyclePicker={activeTab !== 'hub'}
        />

        <PwaUpdateBanner />
        <PwaInstallBanner />

        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            {activeTab === 'overview' && (
              <WidgetErrorBoundary name="Tab Tổng quan">
                <OverviewTab vm={vm} />
              </WidgetErrorBoundary>
            )}
            {activeTab === 'ledger' && (
              <WidgetErrorBoundary name="Tab Sổ cái">
                <LedgerTab vm={vm} />
              </WidgetErrorBoundary>
            )}
            {activeTab === 'analytics' && (
              <WidgetErrorBoundary name="Tab Phân tích">
                <Suspense
                  fallback={
                    <div className="py-16 flex justify-center">
                      <div className="w-7 h-7 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
                    </div>
                  }
                >
                  <AnalyticsTabLazy vm={vm} />
                </Suspense>
              </WidgetErrorBoundary>
            )}
            {activeTab === 'hub' && (
              <WidgetErrorBoundary name="Tab Tiện ích">
                <HubTab vm={vm} />
              </WidgetErrorBoundary>
            )}
          </motion.main>
        </AnimatePresence>
      </div>

      <FloatingDock />

      <QuickAddSheet />

      {walletManagerOpen && (
        <Suspense fallback={null}>
          <WalletManagerSheetLazy />
        </Suspense>
      )}
      {aiSheetOpen && (
        <Suspense fallback={null}>
          <AiAssistantSheetLazy vm={vm} />
        </Suspense>
      )}
      {securitySheetOpen && (
        <Suspense fallback={null}>
          <SecuritySettingsSheetLazy />
        </Suspense>
      )}
      {shortcutGuideOpen && (
        <Suspense fallback={null}>
          <IosShortcutGuideSheetLazy />
        </Suspense>
      )}
      {backupImportOpen && (
        <Suspense fallback={null}>
          <BackupImportSheetLazy />
        </Suspense>
      )}
      {wrappedModalOpen && (
        <Suspense fallback={null}>
          <FinanceWrappedModalLazy vm={vm} />
        </Suspense>
      )}
      {inspectingAuditEntry && (
        <Suspense fallback={null}>
          <LedgerAuditDetailSheetLazy />
        </Suspense>
      )}
      {paydayWizardOpen && (
        <Suspense fallback={null}>
          <PaydayAllocationSheetLazy />
        </Suspense>
      )}
      {monthEndCloseOpen && (
        <Suspense fallback={null}>
          <MonthEndCloseSheetLazy />
        </Suspense>
      )}
    </div>
  );
}
