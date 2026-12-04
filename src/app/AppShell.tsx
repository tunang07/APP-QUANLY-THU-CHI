import { lazy, Suspense, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FloatingDock } from '@/components/layout/FloatingDock';
import { LargeHeader } from '@/components/layout/LargeHeader';
import { PwaInstallBanner } from '@/components/layout/PwaInstallBanner';
import { AiAssistantSheet } from '@/features/ai/AiAssistantSheet';
import { HubTab } from '@/features/hub/HubTab';
import { IosShortcutGuideSheet } from '@/features/hub/IosShortcutGuideSheet';
import { LedgerTab } from '@/features/ledger/LedgerTab';
import { OverviewTab } from '@/features/overview/OverviewTab';
import { QuickAddSheet } from '@/features/quick-add/QuickAddSheet';
import { SecuritySettingsSheet } from '@/features/security/SecuritySettingsSheet';
import { WalletManagerSheet } from '@/features/wallets/WalletManagerSheet';
import { useFinanceSummary } from '@/hooks/useFinanceSummary';
import { useUIStore, type AppTabId } from '@/stores/useUIStore';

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

const TAB_TITLES: Record<AppTabId, { title: string; subtitle: string }> = {
  overview: {
    title: 'Tổng quan',
    subtitle: 'Trung tâm chỉ huy tài chính sinh viên',
  },
  ledger: {
    title: 'Sổ giao dịch',
    subtitle: 'Tìm kiếm, lọc & vuốt nhanh từng khoản',
  },
  analytics: {
    title: 'Phân tích',
    subtitle: '6 biểu đồ dòng tiền & thói quen chuyên sâu',
  },
  hub: {
    title: 'Tiện ích',
    subtitle: 'VietQR đòi nợ, Hũ tiết kiệm, AI & Bảo mật',
  },
};

export function AppShell() {
  const { activeTab, selectedMonth, wrappedModalOpen } = useUIStore();
  const [scrolled, setScrolled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const summary = useFinanceSummary(selectedMonth);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    if (top > 28 && !scrolled) setScrolled(true);
    else if (top <= 18 && scrolled) setScrolled(false);
  };

  if (!summary) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  const headerMeta = TAB_TITLES[activeTab];

  return (
    <div
      vaul-drawer-wrapper=""
      className="relative h-dvh sm:h-full w-full flex flex-col bg-app-bg overflow-hidden"
    >
      {/* Vùng cuộn chính với hiệu ứng thu gọn Large Title */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto no-scrollbar overscroll-y-contain"
      >
        <LargeHeader
          title={headerMeta.title}
          subtitle={headerMeta.subtitle}
          scrolled={scrolled}
          settings={summary.settings}
          showMonthPicker={activeTab !== 'hub'}
        />

        <PwaInstallBanner />

        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          >
            {activeTab === 'overview' && <OverviewTab data={summary} />}
            {activeTab === 'ledger' && <LedgerTab data={summary} />}
            {activeTab === 'analytics' && (
              <Suspense
                fallback={
                  <div className="py-16 flex justify-center">
                    <div className="w-7 h-7 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
                  </div>
                }
              >
                <AnalyticsTabLazy data={summary} />
              </Suspense>
            )}
            {activeTab === 'hub' && <HubTab data={summary} />}
          </motion.main>
        </AnimatePresence>
      </div>

      {/* Thanh điều hướng kính mờ dưới ngón cái (Thumb-zone) */}
      <FloatingDock />

      {/* Hệ thống Vaul Bottom Sheets & Story Modals toàn cục */}
      <QuickAddSheet
        wallets={summary.wallets}
        categories={summary.categories}
      />
      <WalletManagerSheet
        wallets={summary.wallets}
        privacyMode={summary.settings.privacyMode}
      />
      <AiAssistantSheet data={summary} />
      <SecuritySettingsSheet settings={summary.settings} />
      <IosShortcutGuideSheet />

      {wrappedModalOpen && (
        <Suspense fallback={null}>
          <FinanceWrappedModalLazy data={summary} />
        </Suspense>
      )}
    </div>
  );
}
