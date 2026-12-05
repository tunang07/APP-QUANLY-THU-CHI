import { create } from 'zustand';
import {
  clearEphemeralDraft,
  ensureTenantInitialized,
  getTenantDb,
  migrateLegacyV1ToProdV2,
} from '@/db/v2/database';
import {
  createDefaultDeviceConfig,
  DEFAULT_USER_SETTINGS,
} from '@/db/v2/presets';
import { resolveActiveCycleFromSettings } from '@/domain/finance/ledgerSelectors';
import { buildCreditSettlementEntry } from '@/domain/ledger/builders';
import { tickHlc } from '@/domain/ledger/hlc';
import {
  assertLedgerEntryInvariant,
  assertValidLedgerMutation,
  deriveLedgerBalances,
  type DerivedLedgerState,
} from '@/domain/ledger/invariants';
import type {
  DbTenant,
  DeviceLocalConfig,
  EventBudget,
  LedgerAccount,
  LedgerEntry,
  NlpMemoryRecord,
  QuickTemplate,
  RecurringBill,
  UserSettings,
} from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import { recordNlpPersonalMemory } from '@/domain/nlp/personalLearner';
import { useUIStore } from './useUIStore';

/**
 * Single-Writer Command Record thuần dữ liệu (Triệt tiêu hoàn toàn Boomerang Undo — P1-04!):
 * Mọi Undo/Redo đều chạy với `recordUndo = false` và quản lý tách bạch 2 stack `undoStack` / `redoStack`.
 */
export type LedgerCommandRecord =
  | {
      id: string;
      label: string;
      type: 'add_entries';
      entryIds: string[];
    }
  | {
      id: string;
      label: string;
      type: 'update_entry';
      prevEntry: LedgerEntry;
      nextEntry: LedgerEntry;
    }
  | {
      id: string;
      label: string;
      type: 'soft_delete_entry';
      entryId: string;
    }
  | {
      id: string;
      label: string;
      type: 'pay_recurring_bill';
      entryId: string;
      prevBill: RecurringBill;
      nextBill: RecurringBill;
    }
  | {
      id: string;
      label: string;
      type: 'settle_credit_card';
      entryId: string;
      prevWallet: LedgerAccount;
      nextWallet: LedgerAccount;
    };

const EMPTY_DERIVED: DerivedLedgerState = {
  accountBalances: new Map(),
  walletBankTotals: new Map(),
  walletAvailableTotals: new Map(),
  liquidUnallocatedCash: 0,
  creditCardObligationReserve: 0,
  totalWalletAssets: 0,
  totalEnvelopes: 0,
  totalReceivables: 0,
  totalPayables: 0,
  netWorth: 0,
  accountingBalanceCheck: 0,
};

const TENANT_PREF_KEY = 'vibevi_active_tenant_v2';

export function getTenantStorageKey(tenant: DbTenant, key: string): string {
  return `vibevidb_${tenant}::${key}`;
}

function safeReadTenantPref(): DbTenant {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(TENANT_PREF_KEY) === 'demo'
        ? 'demo'
        : 'prod';
    }
  } catch {
    // Ignore restricted storage
  }
  return 'prod';
}

function safeWriteTenantPref(tenant: DbTenant): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TENANT_PREF_KEY, tenant);
    }
  } catch {
    // Ignore restricted storage
  }
}

interface LedgerStoreState {
  tenant: DbTenant;
  hydrated: boolean;
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  recurringBills: RecurringBill[];
  eventBudgets: EventBudget[];
  quickTemplates: QuickTemplate[];
  nlpMemory: NlpMemoryRecord[];
  /** Cấu hình cấu trúc Sổ cái (thuộc Ledger — đồng bộ qua sao lưu) */
  settings: UserSettings;
  /** Cấu hình cục bộ thiết bị (KHÔNG BAO GIỜ xuất/sync hay bị ghi đè khi khôi phục!) */
  deviceConfig: DeviceLocalConfig;
  derived: DerivedLedgerState;
  undoStack: LedgerCommandRecord[];
  redoStack: LedgerCommandRecord[];

  // Lifecycle & Multi-Tenant Switching (Zero blast radius!)
  hydrate: (tenantOverride?: DbTenant) => Promise<void>;
  switchTenant: (nextTenant: DbTenant) => Promise<void>;
  rebuildDemoAndSwitch: () => Promise<{ entryCount: number }>;
  exitAndDeleteDemo: () => Promise<void>;

  // Ledger Entry Mutations (Atomic Dexie Write + HLC + Idempotency + RAM Read Model)
  addEntry: (entry: LedgerEntry, undoLabel?: string) => Promise<string | null>;
  addEntriesBatch: (
    entries: LedgerEntry[],
    undoLabel?: string
  ) => Promise<string | null>;
  updateEntry: (entry: LedgerEntry) => Promise<void>;
  updateEntryMetadataOnly: (
    entryId: string,
    patch: { note: string; occurredAt: number; budgetCycle: string }
  ) => Promise<void>;
  softDeleteEntry: (
    entryId: string
  ) => Promise<{ entry: LedgerEntry; undoCommandId: string } | undefined>;
  restoreEntry: (entryId: string) => Promise<void>;

  // Account CRUD, Soft-Archive & Atomic Credit Settlement
  saveAccount: (account: LedgerAccount) => Promise<void>;
  toggleArchiveAccount: (accountId: string, archive: boolean) => Promise<void>;
  settleCreditCard: (params: {
    creditWallet: LedgerAccount;
    sourceWalletId: string;
    amount: number;
    occurredAt: number;
    budgetCycle: string;
    clientRequestId?: string;
  }) => Promise<void>;

  // Normalized Collections: Recurring Bills, Event Budgets, Templates
  saveRecurringBill: (bill: RecurringBill) => Promise<void>;
  archiveRecurringBill: (billId: string) => Promise<void>;
  markBillPaidAndRecord: (
    bill: RecurringBill,
    cycleKey: string,
    entry: LedgerEntry
  ) => Promise<void>;
  saveEventBudget: (ev: EventBudget) => Promise<void>;
  archiveEventBudget: (eventId: string) => Promise<void>;
  saveQuickTemplate: (tpl: QuickTemplate) => Promise<void>;
  deleteQuickTemplate: (tplId: string) => Promise<void>;

  // Separated Config Mutations
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  updateDeviceConfig: (patch: Partial<DeviceLocalConfig>) => Promise<void>;

  // Single-Writer Undo / Redo Executor
  undoLast: () => Promise<string | null>;
  undoCommandById: (commandId: string) => Promise<string | null>;
  redoLast: () => Promise<string | null>;
}

function recompute(accounts: LedgerAccount[], entries: LedgerEntry[]) {
  return deriveLedgerBalances(accounts, entries);
}

function makeAccountMap(accounts: LedgerAccount[]): Map<string, LedgerAccount> {
  return new Map(accounts.map((a) => [a.id, a]));
}

export const useLedgerStore = create<LedgerStoreState>((set, get) => {
  const pushUndo = (cmd: LedgerCommandRecord) => {
    set((s) => ({
      undoStack: [cmd, ...s.undoStack].slice(0, 30),
      redoStack: [],
    }));
  };

  const nextHlcStamp = (): string => {
    const { settings, deviceConfig } = get();
    return tickHlc(settings.lastHlc, deviceConfig.deviceId);
  };

  const resetRamState = () => {
    set({
      accounts: [],
      entries: [],
      recurringBills: [],
      eventBudgets: [],
      quickTemplates: [],
      nlpMemory: [],
      settings: { ...DEFAULT_USER_SETTINGS },
      derived: EMPTY_DERIVED,
      undoStack: [],
      redoStack: [],
    });
  };

  /**
   * Thực thi hoàn tác một CommandRecord với `recordUndo = false` (diệt vĩnh viễn Boomerang Undo!)
   */
  const executeRevertCommand = async (cmd: LedgerCommandRecord): Promise<void> => {
    const db = getTenantDb(get().tenant);
    const now = Date.now();
    const hlc = nextHlcStamp();

    if (cmd.type === 'add_entries') {
      const idSet = new Set(cmd.entryIds);
      await db.transaction('rw', [db.entries, db.settings], async () => {
        for (const id of cmd.entryIds) {
          await db.entries.update(id, { deletedAt: now, updatedAt: now, hlc });
        }
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          idSet.has(e.id) ? { ...e, deletedAt: now, updatedAt: now, hlc } : e
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'soft_delete_entry') {
      const restored = get().entries.find((e) => e.id === cmd.entryId);
      if (!restored) return;
      const next: LedgerEntry = {
        ...restored,
        deletedAt: null,
        updatedAt: now,
        hlc,
      };
      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.put(next);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === cmd.entryId ? next : e
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'update_entry') {
      const reverted: LedgerEntry = {
        ...cmd.prevEntry,
        updatedAt: now,
        hlc,
      };
      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.put(reverted);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });
      set((s) => {
        const nextEntries = s.entries
          .map((e) => (e.id === reverted.id ? reverted : e))
          .sort((a, b) => b.occurredAt - a.occurredAt);
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'pay_recurring_bill') {
      const revertedBill: RecurringBill = {
        ...cmd.prevBill,
        updatedAt: now,
        hlc,
      };
      await db.transaction(
        'rw',
        [db.entries, db.recurringBills, db.settings],
        async () => {
          await db.entries.update(cmd.entryId, {
            deletedAt: now,
            updatedAt: now,
            hlc,
          });
          await db.recurringBills.put(revertedBill);
          await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
        }
      );
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === cmd.entryId
            ? { ...e, deletedAt: now, updatedAt: now, hlc }
            : e
        );
        return {
          entries: nextEntries,
          recurringBills: s.recurringBills.map((b) =>
            b.id === revertedBill.id ? revertedBill : b
          ),
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'settle_credit_card') {
      const revertedWallet: LedgerAccount = {
        ...cmd.prevWallet,
        updatedAt: now,
        hlc,
      };
      await db.transaction(
        'rw',
        [db.entries, db.accounts, db.settings],
        async () => {
          await db.entries.update(cmd.entryId, {
            deletedAt: now,
            updatedAt: now,
            hlc,
          });
          await db.accounts.put(revertedWallet);
          await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
        }
      );
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === cmd.entryId
            ? { ...e, deletedAt: now, updatedAt: now, hlc }
            : e
        );
        const nextAccounts = s.accounts.map((a) =>
          a.id === revertedWallet.id ? revertedWallet : a
        );
        return {
          accounts: nextAccounts,
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(nextAccounts, nextEntries),
        };
      });
    }
  };

  /**
   * Thực thi làm lại (Redo) một CommandRecord với `recordUndo = false`
   */
  const executeReapplyCommand = async (cmd: LedgerCommandRecord): Promise<void> => {
    const db = getTenantDb(get().tenant);
    const now = Date.now();
    const hlc = nextHlcStamp();

    if (cmd.type === 'add_entries') {
      const idSet = new Set(cmd.entryIds);
      await db.transaction('rw', [db.entries, db.settings], async () => {
        for (const id of cmd.entryIds) {
          await db.entries.update(id, { deletedAt: null, updatedAt: now, hlc });
        }
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          idSet.has(e.id) ? { ...e, deletedAt: null, updatedAt: now, hlc } : e
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'soft_delete_entry') {
      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.update(cmd.entryId, {
          deletedAt: now,
          updatedAt: now,
          hlc,
        });
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === cmd.entryId
            ? { ...e, deletedAt: now, updatedAt: now, hlc }
            : e
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'update_entry') {
      const reapplied: LedgerEntry = { ...cmd.nextEntry, updatedAt: now, hlc };
      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.put(reapplied);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });
      set((s) => {
        const nextEntries = s.entries
          .map((e) => (e.id === reapplied.id ? reapplied : e))
          .sort((a, b) => b.occurredAt - a.occurredAt);
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'pay_recurring_bill') {
      const nextBill: RecurringBill = { ...cmd.nextBill, updatedAt: now, hlc };
      await db.transaction(
        'rw',
        [db.entries, db.recurringBills, db.settings],
        async () => {
          await db.entries.update(cmd.entryId, {
            deletedAt: null,
            updatedAt: now,
            hlc,
          });
          await db.recurringBills.put(nextBill);
          await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
        }
      );
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === cmd.entryId
            ? { ...e, deletedAt: null, updatedAt: now, hlc }
            : e
        );
        return {
          entries: nextEntries,
          recurringBills: s.recurringBills.map((b) =>
            b.id === nextBill.id ? nextBill : b
          ),
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(s.accounts, nextEntries),
        };
      });
      return;
    }

    if (cmd.type === 'settle_credit_card') {
      const nextWallet: LedgerAccount = { ...cmd.nextWallet, updatedAt: now, hlc };
      await db.transaction(
        'rw',
        [db.entries, db.accounts, db.settings],
        async () => {
          await db.entries.update(cmd.entryId, {
            deletedAt: null,
            updatedAt: now,
            hlc,
          });
          await db.accounts.put(nextWallet);
          await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
        }
      );
      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === cmd.entryId
            ? { ...e, deletedAt: null, updatedAt: now, hlc }
            : e
        );
        const nextAccounts = s.accounts.map((a) =>
          a.id === nextWallet.id ? nextWallet : a
        );
        return {
          accounts: nextAccounts,
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc, updatedAt: now },
          derived: recompute(nextAccounts, nextEntries),
        };
      });
    }
  };

  return {
    tenant: 'prod',
    hydrated: false,
    accounts: [],
    entries: [],
    recurringBills: [],
    eventBudgets: [],
    quickTemplates: [],
    nlpMemory: [],
    settings: { ...DEFAULT_USER_SETTINGS },
    deviceConfig: createDefaultDeviceConfig(),
    derived: EMPTY_DERIVED,
    undoStack: [],
    redoStack: [],

    hydrate: async (tenantOverride) => {
      const savedTenant = tenantOverride ?? safeReadTenantPref();

      if (savedTenant === 'prod') {
        await migrateLegacyV1ToProdV2();
      }
      await ensureTenantInitialized(savedTenant);

      const db = getTenantDb(savedTenant);
      if (savedTenant === 'demo' && (await db.entries.count()) === 0) {
        // Dynamic import seedDemo để KHÔNG kéo file seed vào main bundle lúc khởi động!
        const { rebuildDemoSandboxDatabase } = await import('@/db/v2/seedDemo');
        await rebuildDemoSandboxDatabase();
      }

      const [
        accounts,
        entries,
        recurringBills,
        eventBudgets,
        quickTemplates,
        nlpMemory,
        settingsRow,
        deviceCfgRow,
      ] = await Promise.all([
        db.accounts.toArray(),
        db.entries.toArray(),
        db.recurringBills.toArray(),
        db.eventBudgets.toArray(),
        db.quickTemplates.toArray(),
        db.nlpMemory.toArray(),
        db.settings.get('default'),
        db.deviceConfig.get('device'),
      ]);

      accounts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
      entries.sort((a, b) => b.occurredAt - a.occurredAt);
      quickTemplates.sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.usageCount - a.usageCount;
      });

      const settings: UserSettings = settingsRow
        ? { ...DEFAULT_USER_SETTINGS, ...settingsRow, id: 'default' }
        : { ...DEFAULT_USER_SETTINGS };

      const deviceConfig: DeviceLocalConfig = deviceCfgRow
        ? { ...createDefaultDeviceConfig(), ...deviceCfgRow, id: 'device' }
        : createDefaultDeviceConfig();

      const derived = recompute(accounts, entries);

      set({
        tenant: savedTenant,
        hydrated: true,
        accounts,
        entries,
        recurringBills,
        eventBudgets,
        quickTemplates,
        nlpMemory,
        settings,
        deviceConfig,
        derived,
        undoStack: [],
        redoStack: [],
      });

      // Luôn đồng bộ selectedCycle theo cycleAnchorDay thực tế của tenant vừa nạp (Trị P1-08!)
      useUIStore
        .getState()
        .setSelectedCycle(
          resolveActiveCycleFromSettings(settings.cycleAnchorDay)
        );
    },

    switchTenant: async (nextTenant) => {
      safeWriteTenantPref(nextTenant);
      useUIStore.getState().resetEphemeralState();
      resetRamState();
      await get().hydrate(nextTenant);
    },

    rebuildDemoAndSwitch: async () => {
      useUIStore.getState().resetEphemeralState();
      resetRamState();
      const { rebuildDemoSandboxDatabase } = await import('@/db/v2/seedDemo');
      const res = await rebuildDemoSandboxDatabase();
      safeWriteTenantPref('demo');
      await get().hydrate('demo');
      return res;
    },

    exitAndDeleteDemo: async () => {
      useUIStore.getState().resetEphemeralState();
      resetRamState();
      await clearEphemeralDraft('demo', 'quick_add');
      await clearEphemeralDraft('demo', 'payday');
      await clearEphemeralDraft('demo', 'month_end_close');
      const demo = getTenantDb('demo');
      await demo.delete();
      safeWriteTenantPref('prod');
      await get().hydrate('prod');
    },

    addEntry: async (entry, undoLabel) => {
      const { tenant, accounts, entries, settings, nlpMemory } = get();

      // Chống chạm đúp Idempotency Key (Điểm mù #5):
      const reqId = entry.metadata?.clientRequestId;
      if (
        reqId &&
        entries.some(
          (e) => e.deletedAt === null && e.metadata?.clientRequestId === reqId
        )
      ) {
        return null;
      }

      const accMap = makeAccountMap(accounts);
      assertLedgerEntryInvariant(entry, accMap);

      const hlc = nextHlcStamp();
      const stampedEntry: LedgerEntry = {
        ...entry,
        hlc,
        updatedAt: Date.now(),
      };

      const db = getTenantDb(tenant);
      const nextEpoch =
        settings.ledgerEpoch !== undefined
          ? Math.min(settings.ledgerEpoch, stampedEntry.occurredAt)
          : stampedEntry.occurredAt;

      const nextMemory =
        stampedEntry.metadata?.primaryCategoryId && stampedEntry.note
          ? recordNlpPersonalMemory({
              existing: nlpMemory,
              note: stampedEntry.note,
              categoryAccountId: stampedEntry.metadata.primaryCategoryId,
              walletAccountId: stampedEntry.metadata.primaryWalletId,
              amount: Math.max(
                ...stampedEntry.postings.map((p) => Math.abs(p.amount))
              ),
              timestamp: stampedEntry.occurredAt,
            })
          : nlpMemory;

      await db.transaction(
        'rw',
        [db.entries, db.settings, db.nlpMemory],
        async () => {
          await db.entries.put(stampedEntry);
          await db.settings.update('default', {
            ledgerEpoch: nextEpoch,
            lastHlc: hlc,
            updatedAt: Date.now(),
          });
          if (nextMemory !== nlpMemory) {
            await db.nlpMemory.bulkPut(nextMemory);
          }
        }
      );

      set((s) => {
        const nextEntries = [stampedEntry, ...s.entries].sort(
          (a, b) => b.occurredAt - a.occurredAt
        );
        return {
          entries: nextEntries,
          nlpMemory: nextMemory,
          settings: { ...s.settings, ledgerEpoch: nextEpoch, lastHlc: hlc },
          derived: recompute(s.accounts, nextEntries),
        };
      });

      const cmdId = uuidv7();
      pushUndo({
        id: cmdId,
        label: undoLabel ?? `Hoàn tác ghi "${stampedEntry.note || 'giao dịch'}"`,
        type: 'add_entries',
        entryIds: [stampedEntry.id],
      });
      return cmdId;
    },

    addEntriesBatch: async (batchEntries, undoLabel) => {
      if (batchEntries.length === 0) return null;
      const { tenant, accounts, entries, settings } = get();
      const accMap = makeAccountMap(accounts);

      const deduped = batchEntries.filter((e) => {
        const reqId = e.metadata?.clientRequestId;
        if (!reqId) return true;
        return !entries.some(
          (cur) =>
            cur.deletedAt === null && cur.metadata?.clientRequestId === reqId
        );
      });
      if (deduped.length === 0) return null;

      let latestHlc = settings.lastHlc;
      const deviceId = get().deviceConfig.deviceId;
      const stamped = deduped.map((e) => {
        assertLedgerEntryInvariant(e, accMap);
        latestHlc = tickHlc(latestHlc, deviceId);
        return { ...e, hlc: latestHlc, updatedAt: Date.now() };
      });

      const db = getTenantDb(tenant);
      const minTs = Math.min(...stamped.map((e) => e.occurredAt));
      const nextEpoch =
        settings.ledgerEpoch !== undefined
          ? Math.min(settings.ledgerEpoch, minTs)
          : minTs;

      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.bulkPut(stamped);
        await db.settings.update('default', {
          ledgerEpoch: nextEpoch,
          lastHlc: latestHlc,
          updatedAt: Date.now(),
        });
      });

      set((s) => {
        const nextEntries = [...stamped, ...s.entries].sort(
          (a, b) => b.occurredAt - a.occurredAt
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, ledgerEpoch: nextEpoch, lastHlc: latestHlc },
          derived: recompute(s.accounts, nextEntries),
        };
      });

      const cmdId = uuidv7();
      pushUndo({
        id: cmdId,
        label: undoLabel ?? `Hoàn tác ${stamped.length} giao dịch cập nhật số dư`,
        type: 'add_entries',
        entryIds: stamped.map((e) => e.id),
      });
      return cmdId;
    },

    updateEntry: async (entry) => {
      const { tenant, accounts, entries } = get();
      const accMap = makeAccountMap(accounts);
      assertLedgerEntryInvariant(entry, accMap);

      const db = getTenantDb(tenant);
      const prevInRam = entries.find((e) => e.id === entry.id);
      const prevInDb = await db.entries.get(entry.id);
      const prev = prevInDb ?? prevInRam;

      if (prev) {
        assertValidLedgerMutation(prev, entry, accMap);
      }

      const hlc = nextHlcStamp();
      const updated: LedgerEntry = {
        ...entry,
        hlc,
        updatedAt: Date.now(),
      };

      await db.transaction('rw', [db.entries, db.settings], async () => {
        const latestDb = await db.entries.get(entry.id);
        if (latestDb) {
          assertValidLedgerMutation(latestDb, updated, accMap);
        }
        await db.entries.put(updated);
        await db.settings.update('default', {
          lastHlc: hlc,
          updatedAt: Date.now(),
        });
      });

      set((s) => {
        const nextEntries = s.entries
          .map((e) => (e.id === updated.id ? updated : e))
          .sort((a, b) => b.occurredAt - a.occurredAt);
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc },
          derived: recompute(s.accounts, nextEntries),
        };
      });

      if (prev) {
        pushUndo({
          id: uuidv7(),
          label: `Hoàn tác sửa "${prev.note}"`,
          type: 'update_entry',
          prevEntry: prev,
          nextEntry: updated,
        });
      }
    },

    updateEntryMetadataOnly: async (entryId, patch) => {
      const prev = get().entries.find((e) => e.id === entryId);
      if (!prev) return;
      const updated: LedgerEntry = {
        ...prev,
        note: patch.note.trim(),
        occurredAt: patch.occurredAt,
        budgetCycle: patch.budgetCycle,
        updatedAt: Date.now(),
      };
      await get().updateEntry(updated);
    },

    softDeleteEntry: async (entryId) => {
      const target = get().entries.find((e) => e.id === entryId);
      if (!target || target.deletedAt !== null) return undefined;

      const hlc = nextHlcStamp();
      const now = Date.now();
      const deleted: LedgerEntry = {
        ...target,
        deletedAt: now,
        updatedAt: now,
        hlc,
      };
      const db = getTenantDb(get().tenant);
      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.put(deleted);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });

      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === entryId ? deleted : e
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc },
          derived: recompute(s.accounts, nextEntries),
        };
      });

      const undoCommandId = uuidv7();
      pushUndo({
        id: undoCommandId,
        label: `Khôi phục "${target.note}"`,
        type: 'soft_delete_entry',
        entryId,
      });

      return { entry: target, undoCommandId };
    },

    restoreEntry: async (entryId) => {
      const target = get().entries.find((e) => e.id === entryId);
      if (!target) return;
      const hlc = nextHlcStamp();
      const now = Date.now();
      const restored: LedgerEntry = {
        ...target,
        deletedAt: null,
        updatedAt: now,
        hlc,
      };
      const db = getTenantDb(get().tenant);
      await db.transaction('rw', [db.entries, db.settings], async () => {
        await db.entries.put(restored);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: now });
      });

      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === entryId ? restored : e
        );
        return {
          entries: nextEntries,
          settings: { ...s.settings, lastHlc: hlc },
          derived: recompute(s.accounts, nextEntries),
        };
      });
    },

    saveAccount: async (account) => {
      const hlc = nextHlcStamp();
      const stamped: LedgerAccount = { ...account, updatedAt: Date.now(), hlc };
      const db = getTenantDb(get().tenant);
      await db.transaction('rw', [db.accounts, db.settings], async () => {
        await db.accounts.put(stamped);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: Date.now() });
      });
      set((s) => {
        const exists = s.accounts.some((a) => a.id === stamped.id);
        const nextAccounts = exists
          ? s.accounts.map((a) => (a.id === stamped.id ? stamped : a))
          : [...s.accounts, stamped];
        nextAccounts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
        return {
          accounts: nextAccounts,
          settings: { ...s.settings, lastHlc: hlc },
          derived: recompute(nextAccounts, s.entries),
        };
      });
    },

    toggleArchiveAccount: async (accountId, archive) => {
      const target = get().accounts.find((a) => a.id === accountId);
      if (!target) return;
      await get().saveAccount({
        ...target,
        archivedAt: archive ? Date.now() : null,
      });
    },

    /**
     * Tất toán Thẻ tín dụng / Ví Trả Sau NGUYÊN TỬ TRONG 1 DEXIE TRANSACTION (Trị P1-04!):
     * Ghi đồng thời bút toán `transfer (isCreditSettlement: true)` + cập nhật `statementBalance` + `ledgerEpoch`,
     * hoàn tác (Undo) sẽ trả nguyên vẹn cả 2 cùng lúc!
     */
    settleCreditCard: async ({
      creditWallet,
      sourceWalletId,
      amount,
      occurredAt,
      budgetCycle,
      clientRequestId,
    }) => {
      const { tenant, accounts, entries, settings } = get();
      if (
        clientRequestId &&
        entries.some(
          (e) =>
            e.deletedAt === null &&
            e.metadata?.clientRequestId === clientRequestId
        )
      ) {
        return;
      }

      const accMap = makeAccountMap(accounts);
      const hlc = nextHlcStamp();
      const entry = buildCreditSettlementEntry({
        amount,
        sourceWalletAccountId: sourceWalletId,
        creditWalletAccountId: creditWallet.id,
        occurredAt,
        budgetCycle,
        note: `Tất toán ${creditWallet.name}`,
        clientRequestId,
      });
      assertLedgerEntryInvariant(entry, accMap);

      const stampedEntry: LedgerEntry = { ...entry, hlc, updatedAt: Date.now() };
      const prevStmt = creditWallet.statementBalance ?? 0;
      const nextWallet: LedgerAccount = {
        ...creditWallet,
        statementBalance: Math.max(0, prevStmt - Math.round(amount)),
        updatedAt: Date.now(),
        hlc,
      };
      const nextEpoch =
        settings.ledgerEpoch !== undefined
          ? Math.min(settings.ledgerEpoch, occurredAt)
          : occurredAt;

      const db = getTenantDb(tenant);
      await db.transaction(
        'rw',
        [db.entries, db.accounts, db.settings],
        async () => {
          await db.entries.put(stampedEntry);
          await db.accounts.put(nextWallet);
          await db.settings.update('default', {
            ledgerEpoch: nextEpoch,
            lastHlc: hlc,
            updatedAt: Date.now(),
          });
        }
      );

      set((s) => {
        const nextEntries = [stampedEntry, ...s.entries].sort(
          (a, b) => b.occurredAt - a.occurredAt
        );
        const nextAccounts = s.accounts.map((a) =>
          a.id === nextWallet.id ? nextWallet : a
        );
        return {
          accounts: nextAccounts,
          entries: nextEntries,
          settings: { ...s.settings, ledgerEpoch: nextEpoch, lastHlc: hlc },
          derived: recompute(nextAccounts, nextEntries),
        };
      });

      pushUndo({
        id: uuidv7(),
        label: `Hoàn tác tất toán ${creditWallet.name}`,
        type: 'settle_credit_card',
        entryId: stampedEntry.id,
        prevWallet: creditWallet,
        nextWallet,
      });
    },

    saveRecurringBill: async (bill) => {
      const hlc = nextHlcStamp();
      const stamped: RecurringBill = {
        ...bill,
        updatedAt: Date.now(),
        deletedAt: bill.deletedAt ?? null,
        hlc,
      };
      const db = getTenantDb(get().tenant);
      await db.transaction('rw', [db.recurringBills, db.settings], async () => {
        await db.recurringBills.put(stamped);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: Date.now() });
      });
      set((s) => {
        const exists = s.recurringBills.some((b) => b.id === stamped.id);
        const next = exists
          ? s.recurringBills.map((b) => (b.id === stamped.id ? stamped : b))
          : [...s.recurringBills, stamped];
        next.sort((a, b) => a.dayOfMonth - b.dayOfMonth);
        return {
          recurringBills: next,
          settings: { ...s.settings, lastHlc: hlc },
        };
      });
    },

    archiveRecurringBill: async (billId) => {
      const bill = get().recurringBills.find((b) => b.id === billId);
      if (!bill) return;
      await get().saveRecurringBill({
        ...bill,
        isActive: false,
        archivedAt: Date.now(),
      });
    },

    markBillPaidAndRecord: async (bill, cycleKey, entry) => {
      const { tenant, accounts, settings } = get();
      const accMap = makeAccountMap(accounts);
      assertLedgerEntryInvariant(entry, accMap);

      const hlc = nextHlcStamp();
      const now = Date.now();
      const stampedEntry: LedgerEntry = {
        ...entry,
        metadata: {
          ...entry.metadata,
          recurringBillId: bill.id,
        },
        hlc,
        updatedAt: now,
      };
      const updatedBill: RecurringBill = {
        ...bill,
        lastPaidCycle: cycleKey,
        updatedAt: now,
        hlc,
      };
      const nextEpoch =
        settings.ledgerEpoch !== undefined
          ? Math.min(settings.ledgerEpoch, stampedEntry.occurredAt)
          : stampedEntry.occurredAt;

      const db = getTenantDb(tenant);
      await db.transaction(
        'rw',
        [db.entries, db.recurringBills, db.settings],
        async () => {
          await db.entries.put(stampedEntry);
          await db.recurringBills.put(updatedBill);
          await db.settings.update('default', {
            ledgerEpoch: nextEpoch,
            lastHlc: hlc,
            updatedAt: now,
          });
        }
      );

      set((s) => {
        const nextEntries = [stampedEntry, ...s.entries].sort(
          (a, b) => b.occurredAt - a.occurredAt
        );
        const nextBills = s.recurringBills.map((b) =>
          b.id === bill.id ? updatedBill : b
        );
        return {
          entries: nextEntries,
          recurringBills: nextBills,
          settings: { ...s.settings, ledgerEpoch: nextEpoch, lastHlc: hlc },
          derived: recompute(s.accounts, nextEntries),
        };
      });

      pushUndo({
        id: uuidv7(),
        label: `Hoàn tác đóng "${bill.name}"`,
        type: 'pay_recurring_bill',
        entryId: stampedEntry.id,
        prevBill: bill,
        nextBill: updatedBill,
      });
    },

    saveEventBudget: async (ev) => {
      const hlc = nextHlcStamp();
      const stamped: EventBudget = {
        ...ev,
        excludeFromMonthlyAnalytics: ev.excludeFromMonthlyAnalytics ?? true,
        updatedAt: Date.now(),
        deletedAt: ev.deletedAt ?? null,
        hlc,
      };
      const db = getTenantDb(get().tenant);
      await db.transaction('rw', [db.eventBudgets, db.settings], async () => {
        await db.eventBudgets.put(stamped);
        await db.settings.update('default', { lastHlc: hlc, updatedAt: Date.now() });
      });
      set((s) => {
        const exists = s.eventBudgets.some((x) => x.id === stamped.id);
        const next = exists
          ? s.eventBudgets.map((x) => (x.id === stamped.id ? stamped : x))
          : [...s.eventBudgets, stamped];
        return {
          eventBudgets: next,
          settings: { ...s.settings, lastHlc: hlc },
        };
      });
    },

    archiveEventBudget: async (eventId) => {
      const target = get().eventBudgets.find((e) => e.id === eventId);
      if (!target) return;
      await get().saveEventBudget({
        ...target,
        archivedAt: Date.now(),
      });
    },

    saveQuickTemplate: async (tpl) => {
      await getTenantDb(get().tenant).quickTemplates.put(tpl);
      set((s) => {
        const exists = s.quickTemplates.some((t) => t.id === tpl.id);
        const next = exists
          ? s.quickTemplates.map((t) => (t.id === tpl.id ? tpl : t))
          : [tpl, ...s.quickTemplates];
        next.sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return b.usageCount - a.usageCount;
        });
        return { quickTemplates: next };
      });
    },

    deleteQuickTemplate: async (tplId) => {
      await getTenantDb(get().tenant).quickTemplates.delete(tplId);
      set((s) => ({
        quickTemplates: s.quickTemplates.filter((t) => t.id !== tplId),
      }));
    },

    updateSettings: async (patch) => {
      const hlc = nextHlcStamp();
      const next: UserSettings = {
        ...get().settings,
        ...patch,
        id: 'default',
        lastHlc: hlc,
        updatedAt: Date.now(),
      };
      await getTenantDb(get().tenant).settings.put(next);
      set({ settings: next });
    },

    updateDeviceConfig: async (patch) => {
      const next: DeviceLocalConfig = {
        ...get().deviceConfig,
        ...patch,
        id: 'device',
      };
      await getTenantDb(get().tenant).deviceConfig.put(next);
      set({ deviceConfig: next });
    },

    undoLast: async () => {
      const [latest, ...rest] = get().undoStack;
      if (!latest) return null;
      set((s) => ({
        undoStack: rest,
        redoStack: [latest, ...s.redoStack].slice(0, 30),
      }));
      await executeRevertCommand(latest);
      return latest.label;
    },

    undoCommandById: async (commandId) => {
      const idx = get().undoStack.findIndex((c) => c.id === commandId);
      if (idx === -1) return null;
      const target = get().undoStack[idx];
      const nextStack = [
        ...get().undoStack.slice(0, idx),
        ...get().undoStack.slice(idx + 1),
      ];
      set((s) => ({
        undoStack: nextStack,
        redoStack: [target, ...s.redoStack].slice(0, 30),
      }));
      await executeRevertCommand(target);
      return target.label;
    },

    redoLast: async () => {
      const [latest, ...rest] = get().redoStack;
      if (!latest) return null;
      set((s) => ({
        redoStack: rest,
        undoStack: [latest, ...s.undoStack].slice(0, 30),
      }));
      await executeReapplyCommand(latest);
      return latest.label;
    },
  };
});
