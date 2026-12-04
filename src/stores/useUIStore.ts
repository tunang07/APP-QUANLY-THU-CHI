import { create } from 'zustand';
import type { Transaction, TransactionType } from '@/db/schema';
import { getCurrentMonthKey } from '@/lib/finance/dateUtils';

export type AppTabId = 'overview' | 'ledger' | 'analytics' | 'hub';

export interface QuickAddPrefill {
  type?: TransactionType;
  text?: string;
  amount?: number;
  categoryId?: string;
  walletId?: string;
  toWalletId?: string;
  note?: string;
}

interface UIState {
  activeTab: AppTabId;
  selectedMonth: string;

  quickAddOpen: boolean;
  quickAddPrefill: QuickAddPrefill | null;
  editingTransaction: Transaction | null;

  walletManagerOpen: boolean;
  wrappedModalOpen: boolean;
  aiSheetOpen: boolean;
  securitySheetOpen: boolean;
  shortcutGuideOpen: boolean;

  desktopFrameEnabled: boolean;
  isStoragePersisted: boolean | null;
  appUnlocked: boolean;

  setActiveTab: (tab: AppTabId) => void;
  setSelectedMonth: (monthKey: string) => void;

  openQuickAdd: (prefill?: QuickAddPrefill) => void;
  openEditTransaction: (tx: Transaction) => void;
  closeQuickAdd: () => void;

  setWalletManagerOpen: (open: boolean) => void;
  setWrappedModalOpen: (open: boolean) => void;
  setAiSheetOpen: (open: boolean) => void;
  setSecuritySheetOpen: (open: boolean) => void;
  setShortcutGuideOpen: (open: boolean) => void;

  toggleDesktopFrame: () => void;
  setStoragePersisted: (persisted: boolean) => void;
  setAppUnlocked: (unlocked: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  activeTab: 'overview',
  selectedMonth: getCurrentMonthKey(),

  quickAddOpen: false,
  quickAddPrefill: null,
  editingTransaction: null,

  walletManagerOpen: false,
  wrappedModalOpen: false,
  aiSheetOpen: false,
  securitySheetOpen: false,
  shortcutGuideOpen: false,

  desktopFrameEnabled: true,
  isStoragePersisted: null,
  appUnlocked: false,

  setActiveTab: (activeTab) => set({ activeTab }),
  setSelectedMonth: (selectedMonth) => set({ selectedMonth }),

  openQuickAdd: (prefill) =>
    set({
      quickAddOpen: true,
      quickAddPrefill: prefill ?? null,
      editingTransaction: null,
    }),
  openEditTransaction: (tx) =>
    set({
      quickAddOpen: true,
      editingTransaction: tx,
      quickAddPrefill: null,
    }),
  closeQuickAdd: () =>
    set({
      quickAddOpen: false,
      quickAddPrefill: null,
      editingTransaction: null,
    }),

  setWalletManagerOpen: (walletManagerOpen) => set({ walletManagerOpen }),
  setWrappedModalOpen: (wrappedModalOpen) => set({ wrappedModalOpen }),
  setAiSheetOpen: (aiSheetOpen) => set({ aiSheetOpen }),
  setSecuritySheetOpen: (securitySheetOpen) => set({ securitySheetOpen }),
  setShortcutGuideOpen: (shortcutGuideOpen) => set({ shortcutGuideOpen }),

  toggleDesktopFrame: () =>
    set((s) => ({ desktopFrameEnabled: !s.desktopFrameEnabled })),
  setStoragePersisted: (isStoragePersisted) => set({ isStoragePersisted }),
  setAppUnlocked: (appUnlocked) => set({ appUnlocked }),
}));
