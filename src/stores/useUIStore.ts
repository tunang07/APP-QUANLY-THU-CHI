import { create } from 'zustand';
import {
  resolveEntryEditRoute,
  type AuditReadonlyReason,
  type EntryKind,
  type LedgerAccount,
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
  /** Lớp phòng thủ 3 (UX): Bút toán Sổ nợ / Đối soát / Nạp-Rút Hũ / Tài khoản đã ẩn mở ở Audit Detail Sheet! */
  inspectingAuditEntry: LedgerEntry | null;
  inspectingAuditReason: AuditReadonlyReason | null;
  /** Cho phép sửa trực tiếp bút toán Phân bổ Lương đa ví/hũ ngay trong PaydayAllocationSheet! */
  editingPaydayEntry: LedgerEntry | null;
  /** Guilt-Free Quick Reconcile 1 chạm ngay từ thẻ ví (Điểm mù #7) */
  quickReconcileWalletId: string | null;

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
  openEditEntry: (
    entry: LedgerEntry,
    accountMap?: ReadonlyMap<string, LedgerAccount>
  ) => void;
  closeQuickAdd: () => void;
  closeAuditDetail: () => void;
  openQuickReconcile: (walletId: string) => void;
  closeQuickReconcile: () => void;

  setWalletManagerOpen: (open: boolean) => void;
  setWrappedModalOpen: (open: boolean) => void;
  setAiSheetOpen: (open: boolean) => void;
  setSecuritySheetOpen: (open: boolean) => void;
  setShortcutGuideOpen: (open: boolean) => void;
  setBackupImportOpen: (open: boolean) => void;
  setPaydayWizardOpen: (open: boolean) => void;
  setMonthEndCloseOpen: (open: boolean) => void;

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
  inspectingAuditReason: null,
  editingPaydayEntry: null,
  quickReconcileWalletId: null,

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
      inspectingAuditReason: null,
      editingPaydayEntry: null,
    }),

  openEditEntry: (entry, accountMap) => {
    const route = resolveEntryEditRoute(entry, accountMap);
    if (route.target === 'quick_add') {
      set({
        quickAddOpen: true,
        editingEntry: entry as QuickAddLedgerEntry,
        quickAddPrefill: null,
        inspectingAuditEntry: null,
        inspectingAuditReason: null,
        editingPaydayEntry: null,
      });
    } else if (route.target === 'payday_wizard') {
      set({
        quickAddOpen: false,
        editingEntry: null,
        quickAddPrefill: null,
        inspectingAuditEntry: null,
        inspectingAuditReason: null,
        paydayWizardOpen: true,
        editingPaydayEntry: entry,
      });
    } else {
      set({
        quickAddOpen: false,
        editingEntry: null,
        quickAddPrefill: null,
        editingPaydayEntry: null,
        inspectingAuditEntry: entry,
        inspectingAuditReason: route.reason,
      });
    }
  },

  closeQuickAdd: () =>
    set({
      quickAddOpen: false,
      quickAddPrefill: null,
      editingEntry: null,
    }),

  closeAuditDetail: () =>
    set({ inspectingAuditEntry: null, inspectingAuditReason: null }),

  openQuickReconcile: (walletId) => set({ quickReconcileWalletId: walletId }),
  closeQuickReconcile: () => set({ quickReconcileWalletId: null }),

  setWalletManagerOpen: (walletManagerOpen) => set({ walletManagerOpen }),
  setWrappedModalOpen: (wrappedModalOpen) => set({ wrappedModalOpen }),
  setAiSheetOpen: (aiSheetOpen) => set({ aiSheetOpen }),
  setSecuritySheetOpen: (securitySheetOpen) => set({ securitySheetOpen }),
  setShortcutGuideOpen: (shortcutGuideOpen) => set({ shortcutGuideOpen }),
  setBackupImportOpen: (backupImportOpen) => set({ backupImportOpen }),
  setPaydayWizardOpen: (paydayWizardOpen) =>
    set((s) => ({
      paydayWizardOpen,
      editingPaydayEntry: paydayWizardOpen ? s.editingPaydayEntry : null,
    })),
  setMonthEndCloseOpen: (monthEndCloseOpen) => set({ monthEndCloseOpen }),

  resetEphemeralState: () =>
    set({
      quickAddOpen: false,
      quickAddPrefill: null,
      editingEntry: null,
      inspectingAuditEntry: null,
      inspectingAuditReason: null,
      editingPaydayEntry: null,
      quickReconcileWalletId: null,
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
