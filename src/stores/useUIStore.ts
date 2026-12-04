import { create } from 'zustand';
import type { EntryKind, LedgerEntry } from '@/domain/ledger/types';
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
  editingEntry: LedgerEntry | null;

  walletManagerOpen: boolean;
  wrappedModalOpen: boolean;
  aiSheetOpen: boolean;
  securitySheetOpen: boolean;
  shortcutGuideOpen: boolean;
  backupImportOpen: boolean;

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

  setWalletManagerOpen: (open: boolean) => void;
  setWrappedModalOpen: (open: boolean) => void;
  setAiSheetOpen: (open: boolean) => void;
  setSecuritySheetOpen: (open: boolean) => void;
  setShortcutGuideOpen: (open: boolean) => void;
  setBackupImportOpen: (open: boolean) => void;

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

  walletManagerOpen: false,
  wrappedModalOpen: false,
  aiSheetOpen: false,
  securitySheetOpen: false,
  shortcutGuideOpen: false,
  backupImportOpen: false,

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
    }),
  openEditEntry: (entry) =>
    set({
      quickAddOpen: true,
      editingEntry: entry,
      quickAddPrefill: null,
    }),
  closeQuickAdd: () =>
    set({
      quickAddOpen: false,
      quickAddPrefill: null,
      editingEntry: null,
    }),

  setWalletManagerOpen: (walletManagerOpen) => set({ walletManagerOpen }),
  setWrappedModalOpen: (wrappedModalOpen) => set({ wrappedModalOpen }),
  setAiSheetOpen: (aiSheetOpen) => set({ aiSheetOpen }),
  setSecuritySheetOpen: (securitySheetOpen) => set({ securitySheetOpen }),
  setShortcutGuideOpen: (shortcutGuideOpen) => set({ shortcutGuideOpen }),
  setBackupImportOpen: (backupImportOpen) => set({ backupImportOpen }),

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
