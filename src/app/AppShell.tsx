import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FloatingDock } from '@/components/layout/FloatingDock';
import { LargeHeader, LargePageTitle } from '@/components/layout/LargeHeader';
import { PwaInstallBanner } from '@/components/layout/PwaInstallBanner';
import { PwaUpdateBanner } from '@/components/layout/PwaUpdateBanner';
import { WidgetErrorBoundary } from '@/components/shared/ErrorBoundaries';
import { OverviewTab } from '@/features/overview/OverviewTab';
import { useCycleViewModel } from '@/hooks/useCycleViewModel';
import { useUIStore, type AppTabId } from '@/stores/useUIStore';

// Tách gói lazy-load các Tab phụ & toàn bộ Bottom Sheets để rút gọn bundle khởi chạy (<260KB) trên Safari iOS!
const LedgerTabLazy = lazy(() =>
  import('@/features/ledger/LedgerTab').then((m) => ({
    default: m.LedgerTab,
  }))
);
const AnalyticsTabLazy = lazy(() =>
  import('@/features/analytics/AnalyticsTab').then((m) => ({
    default: m.AnalyticsTab,
  }))
);
const HubTabLazy = lazy(() =>
  import('@/features/hub/HubTab').then((m) => ({
    default: m.HubTab,
  }))
);
const QuickAddSheetLazy = lazy(() =>
  import('@/features/quick-add/QuickAddSheet').then((m) => ({
    default: m.QuickAddSheet,
  }))
);
const QuickReconcileSheetLazy = lazy(() =>
  import('@/features/wallets/QuickReconcileSheet').then((m) => ({
    default: m.QuickReconcileSheet,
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
    subtitle: 'Chống nhiễu chi cố định, sự kiện & khung giờ',
  },
  hub: {
    title: 'Tiện ích',
    subtitle: 'Hũ phong bì, Sổ nợ kép, Sao lưu AES-256 & AI',
  },
};

const TabLoadingFallback = (
  <div className="py-16 flex justify-center">
    <div className="w-7 h-7 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
  </div>
);

export function AppShell() {
  const {
    activeTab,
    selectedCycle,
    quickAddOpen,
    quickReconcileWalletId,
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

  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const titleSentinelRef = useRef<HTMLDivElement>(null);

  const vm = useCycleViewModel(selectedCycle);

  // IntersectionObserver trên LargePageTitle trong scroll body -> 0px layout jump (P2-01)!
  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = titleSentinelRef.current;
    if (!root || !sentinel || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setHeaderCollapsed(!entry.isIntersecting);
      },
      {
        root,
        threshold: 0,
        rootMargin: '-44px 0px 0px 0px',
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeTab]);

  // Reset vị trí cuộn gọn gàng khi chuyển tab
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setHeaderCollapsed(false);
  }, [activeTab]);

  const headerMeta = TAB_TITLES[activeTab];

  return (
    <div
      vaul-drawer-wrapper=""
      className="relative h-full w-full flex flex-col bg-app-bg overflow-hidden"
    >
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto no-scrollbar overscroll-y-contain"
      >
        <LargeHeader
          title={headerMeta.title}
          cycleLabel={vm.cycleWindow.label}
          collapsed={headerCollapsed}
          showCyclePicker={activeTab !== 'hub'}
        />

        <div ref={titleSentinelRef}>
          <LargePageTitle
            title={headerMeta.title}
            subtitle={headerMeta.subtitle}
          />
        </div>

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
                <Suspense fallback={TabLoadingFallback}>
                  <LedgerTabLazy vm={vm} />
                </Suspense>
              </WidgetErrorBoundary>
            )}
            {activeTab === 'analytics' && (
              <WidgetErrorBoundary name="Tab Phân tích">
                <Suspense fallback={TabLoadingFallback}>
                  <AnalyticsTabLazy vm={vm} />
                </Suspense>
              </WidgetErrorBoundary>
            )}
            {activeTab === 'hub' && (
              <WidgetErrorBoundary name="Tab Tiện ích">
                <Suspense fallback={TabLoadingFallback}>
                  <HubTabLazy vm={vm} />
                </Suspense>
              </WidgetErrorBoundary>
            )}
          </motion.main>
        </AnimatePresence>
      </div>

      <FloatingDock />

      {quickAddOpen && (
        <Suspense fallback={null}>
          <QuickAddSheetLazy />
        </Suspense>
      )}
      {quickReconcileWalletId && (
        <Suspense fallback={null}>
          <QuickReconcileSheetLazy />
        </Suspense>
      )}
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
