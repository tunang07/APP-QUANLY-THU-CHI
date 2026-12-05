import { create } from 'zustand';
import {
  isQuickAddEditableEntry,
  type EntryKind,
  type LedgerEntry,
  type QuickAddLedgerEntry,
} from '@/domain/ledger/types';
import { getCurrentMonthKey } from '@/lib/finance/dateUtils';

export type AppTabId = 'overview' | 'ledger' | 'analytics' | 'hub';

export interface QuickAddPrefill {
  kind?: EntryKind;
  text?: string;
  amount?: number;
  categoryAccountId?: string;
  walletAccountId?: string;
  toWalletAccountId?: string;
  note?: string;
}

interface UIState {
  activeTab: AppTabId;
  selectedCycle: string;

  quickAddOpen: boolean;
  quickAddPrefill: QuickAddPrefill | null;
  /** Lớp phòng thủ 1 (Compile-time): QuickAddSheet CHỈ nhận bút toán giao dịch thường ngày! */
  editingEntry: QuickAddLedgerEntry | null;
  /** Lớp phòng thủ 3 (UX): Bút toán Sổ nợ / Đối soát / Phân bổ lương mở ở Audit Detail Sheet! */
  inspectingAuditEntry: LedgerEntry | null;

  walletManagerOpen: boolean;
  wrappedModalOpen: boolean;
  aiSheetOpen: boolean;
  securitySheetOpen: boolean;
  shortcutGuideOpen: boolean;
  backupImportOpen: boolean;
  paydayWizardOpen: boolean;
  monthEndCloseOpen: boolean;

  desktopFrameEnabled: boolean;
  isStoragePersisted: boolean | null;
  storageUsageBytes: number | null;
  storageQuotaBytes: number | null;
  appUnlocked: boolean;

  setActiveTab: (tab: AppTabId) => void;
  setSelectedCycle: (cycleKey: string) => void;

  openQuickAdd: (prefill?: QuickAddPrefill) => void;
  openEditEntry: (entry: LedgerEntry) => void;
  closeQuickAdd: () => void;
  closeAuditDetail: () => void;

  setWalletManagerOpen: (open: boolean) => void;
  setWrappedModalOpen: (open: boolean) => void;
  setAiSheetOpen: (open: boolean) => void;
  setSecuritySheetOpen: (open: boolean) => void;
  setShortcutGuideOpen: (open: boolean) => void;
  setBackupImportOpen: (open: boolean) => void;
  setPaydayWizardOpen: (open: boolean) => void;
  setMonthEndCloseOpen: (open: boolean) => void;

  /** Reset sạch toàn bộ modal & trạng thái tạm trong RAM khi chuyển Tenant (vibevidb_prod <-> vibevidb_demo) */
  resetEphemeralState: () => void;

  toggleDesktopFrame: () => void;
  setStorageInfo: (info: {
    persisted: boolean;
    usageBytes?: number;
    quotaBytes?: number;
  }) => void;
  setAppUnlocked: (unlocked: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  activeTab: 'overview',
  selectedCycle: getCurrentMonthKey(),

  quickAddOpen: false,
  quickAddPrefill: null,
  editingEntry: null,
  inspectingAuditEntry: null,

  walletManagerOpen: false,
  wrappedModalOpen: false,
  aiSheetOpen: false,
  securitySheetOpen: false,
  shortcutGuideOpen: false,
  backupImportOpen: false,
  paydayWizardOpen: false,
  monthEndCloseOpen: false,

  desktopFrameEnabled: true,
  isStoragePersisted: null,
  storageUsageBytes: null,
  storageQuotaBytes: null,
  appUnlocked: false,

  setActiveTab: (activeTab) => set({ activeTab }),
  setSelectedCycle: (selectedCycle) => set({ selectedCycle }),

  openQuickAdd: (prefill) =>
    set({
      quickAddOpen: true,
      quickAddPrefill: prefill ?? null,
      editingEntry: null,
      inspectingAuditEntry: null,
    }),

  openEditEntry: (entry) => {
    if (isQuickAddEditableEntry(entry)) {
      set({
        quickAddOpen: true,
        editingEntry: entry,
        quickAddPrefill: null,
        inspectingAuditEntry: null,
      });
    } else {
      set({
        quickAddOpen: false,
        editingEntry: null,
        quickAddPrefill: null,
        inspectingAuditEntry: entry,
      });
    }
  },

  closeQuickAdd: () =>
    set({
      quickAddOpen: false,
      quickAddPrefill: null,
      editingEntry: null,
    }),

  closeAuditDetail: () => set({ inspectingAuditEntry: null }),

  setWalletManagerOpen: (walletManagerOpen) => set({ walletManagerOpen }),
  setWrappedModalOpen: (wrappedModalOpen) => set({ wrappedModalOpen }),
  setAiSheetOpen: (aiSheetOpen) => set({ aiSheetOpen }),
  setSecuritySheetOpen: (securitySheetOpen) => set({ securitySheetOpen }),
  setShortcutGuideOpen: (shortcutGuideOpen) => set({ shortcutGuideOpen }),
  setBackupImportOpen: (backupImportOpen) => set({ backupImportOpen }),
  setPaydayWizardOpen: (paydayWizardOpen) => set({ paydayWizardOpen }),
  setMonthEndCloseOpen: (monthEndCloseOpen) => set({ monthEndCloseOpen }),

  resetEphemeralState: () =>
    set({
      quickAddOpen: false,
      quickAddPrefill: null,
      editingEntry: null,
      inspectingAuditEntry: null,
      walletManagerOpen: false,
      wrappedModalOpen: false,
      aiSheetOpen: false,
      securitySheetOpen: false,
      shortcutGuideOpen: false,
      backupImportOpen: false,
      paydayWizardOpen: false,
      monthEndCloseOpen: false,
      selectedCycle: getCurrentMonthKey(),
    }),

  toggleDesktopFrame: () =>
    set((s) => ({ desktopFrameEnabled: !s.desktopFrameEnabled })),
  setStorageInfo: ({ persisted, usageBytes, quotaBytes }) =>
    set({
      isStoragePersisted: persisted,
      storageUsageBytes: usageBytes ?? null,
      storageQuotaBytes: quotaBytes ?? null,
    }),
  setAppUnlocked: (appUnlocked) => set({ appUnlocked }),
}));
