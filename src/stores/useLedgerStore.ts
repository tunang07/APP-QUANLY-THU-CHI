import { create } from 'zustand';
import {
  ensureTenantInitialized,
  getTenantDb,
  migrateLegacyV1ToProdV2,
} from '@/db/v2/database';
import { DEFAULT_USER_SETTINGS } from '@/db/v2/presets';
import { rebuildDemoSandboxDatabase } from '@/db/v2/seedDemo';
import {
  assertLedgerEntryInvariant,
  deriveLedgerBalances,
  type DerivedLedgerState,
} from '@/domain/ledger/invariants';
import type {
  DbTenant,
  LedgerAccount,
  LedgerEntry,
  NlpMemoryRecord,
  QuickTemplate,
  RecurringBill,
  UserSettings,
} from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import { recordNlpPersonalMemory } from '@/domain/nlp/personalLearner';

export interface UndoCommand {
  id: string;
  label: string;
  undo: () => Promise<void>;
}

const EMPTY_DERIVED: DerivedLedgerState = {
  accountBalances: new Map(),
  walletBankTotals: new Map(),
  walletAvailableTotals: new Map(),
  totalWalletAssets: 0,
  totalEnvelopes: 0,
  totalReceivables: 0,
  totalPayables: 0,
  netWorth: 0,
  accountingBalanceCheck: 0,
};

const TENANT_PREF_KEY = 'vibevi_active_tenant_v2';

interface LedgerStoreState {
  tenant: DbTenant;
  hydrated: boolean;
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  recurringBills: RecurringBill[];
  quickTemplates: QuickTemplate[];
  nlpMemory: NlpMemoryRecord[];
  settings: UserSettings;
  derived: DerivedLedgerState;
  undoStack: UndoCommand[];

  // Lifecycle & Multi-Tenant Switching (Zero blast radius!)
  hydrate: (tenantOverride?: DbTenant) => Promise<void>;
  switchTenant: (nextTenant: DbTenant) => Promise<void>;
  rebuildDemoAndSwitch: () => Promise<{ entryCount: number }>;
  exitAndDeleteDemo: () => Promise<void>;

  // Ledger Entry Mutations (Atomic Dexie Write + Synchronous RAM Read Model Update!)
  addEntry: (entry: LedgerEntry, undoLabel?: string) => Promise<void>;
  updateEntry: (entry: LedgerEntry) => Promise<void>;
  softDeleteEntry: (entryId: string) => Promise<LedgerEntry | undefined>;
  restoreEntry: (entryId: string) => Promise<void>;

  // Account CRUD & Soft-Archive (Không bao giờ DELETE cứng tài khoản đã có Posting!)
  saveAccount: (account: LedgerAccount) => Promise<void>;
  toggleArchiveAccount: (accountId: string, archive: boolean) => Promise<void>;

  // Recurring Bills & Templates & Settings
  saveRecurringBill: (bill: RecurringBill) => Promise<void>;
  archiveRecurringBill: (billId: string) => Promise<void>;
  markBillPaidAndRecord: (
    bill: RecurringBill,
    cycleKey: string,
    entry: LedgerEntry
  ) => Promise<void>;
  saveQuickTemplate: (tpl: QuickTemplate) => Promise<void>;
  deleteQuickTemplate: (tplId: string) => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;

  // Command-Pattern Global Undo Queue
  undoLast: () => Promise<string | null>;
}

function recompute(accounts: LedgerAccount[], entries: LedgerEntry[]) {
  return deriveLedgerBalances(accounts, entries);
}

export const useLedgerStore = create<LedgerStoreState>((set, get) => {
  const pushUndo = (cmd: UndoCommand) => {
    set((s) => ({ undoStack: [cmd, ...s.undoStack].slice(0, 25) }));
  };

  return {
    tenant: 'prod',
    hydrated: false,
    accounts: [],
    entries: [],
    recurringBills: [],
    quickTemplates: [],
    nlpMemory: [],
    settings: DEFAULT_USER_SETTINGS,
    derived: EMPTY_DERIVED,
    undoStack: [],

    hydrate: async (tenantOverride) => {
      const savedTenant =
        tenantOverride ??
        ((typeof localStorage !== 'undefined' &&
          localStorage.getItem(TENANT_PREF_KEY) === 'demo')
          ? 'demo'
          : 'prod');

      if (savedTenant === 'prod') {
        await migrateLegacyV1ToProdV2();
      }
      await ensureTenantInitialized(savedTenant);

      // Nếu người dùng đang mở demo mà DB demo trống thì nạp sẵn demo
      const db = getTenantDb(savedTenant);
      if (savedTenant === 'demo' && (await db.entries.count()) === 0) {
        await rebuildDemoSandboxDatabase();
      }

      const [
        accounts,
        entries,
        recurringBills,
        quickTemplates,
        nlpMemory,
        settingsRow,
      ] = await Promise.all([
        db.accounts.toArray(),
        db.entries.toArray(),
        db.recurringBills.toArray(),
        db.quickTemplates.toArray(),
        db.nlpMemory.toArray(),
        db.settings.get('default'),
      ]);

      accounts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
      entries.sort((a, b) => b.occurredAt - a.occurredAt);
      quickTemplates.sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.usageCount - a.usageCount;
      });

      const settings = settingsRow ?? DEFAULT_USER_SETTINGS;
      const derived = recompute(accounts, entries);

      set({
        tenant: savedTenant,
        hydrated: true,
        accounts,
        entries,
        recurringBills,
        quickTemplates,
        nlpMemory,
        settings,
        derived,
        undoStack: [],
      });
    },

    switchTenant: async (nextTenant) => {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TENANT_PREF_KEY, nextTenant);
      }
      await get().hydrate(nextTenant);
    },

    rebuildDemoAndSwitch: async () => {
      const res = await rebuildDemoSandboxDatabase();
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TENANT_PREF_KEY, 'demo');
      }
      await get().hydrate('demo');
      return res;
    },

    exitAndDeleteDemo: async () => {
      const demo = getTenantDb('demo');
      await demo.delete();
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TENANT_PREF_KEY, 'prod');
      }
      await get().hydrate('prod');
    },

    addEntry: async (entry, undoLabel) => {
      assertLedgerEntryInvariant(entry);
      const { tenant, settings, nlpMemory } = get();
      const db = getTenantDb(tenant);

      // Cập nhật ledgerEpoch nếu đây là giao dịch đầu tiên của sổ
      const nextEpoch =
        settings.ledgerEpoch !== undefined
          ? Math.min(settings.ledgerEpoch, entry.occurredAt)
          : entry.occurredAt;

      // Học từ vựng NLP cá nhân cục bộ (Tầng 4 — Online Personal Learner)
      const nextMemory =
        entry.metadata?.primaryCategoryId && entry.note
          ? recordNlpPersonalMemory({
              existing: nlpMemory,
              note: entry.note,
              categoryAccountId: entry.metadata.primaryCategoryId,
              walletAccountId: entry.metadata.primaryWalletId,
              amount: Math.max(...entry.postings.map((p) => Math.abs(p.amount))),
              timestamp: entry.occurredAt,
            })
          : nlpMemory;

      await db.transaction(
        'rw',
        [db.entries, db.settings, db.nlpMemory],
        async () => {
          await db.entries.put(entry);
          if (nextEpoch !== settings.ledgerEpoch) {
            await db.settings.update('default', { ledgerEpoch: nextEpoch });
          }
          if (nextMemory !== nlpMemory) {
            await db.nlpMemory.bulkPut(nextMemory);
          }
        }
      );

      set((s) => {
        const nextEntries = [entry, ...s.entries].sort(
          (a, b) => b.occurredAt - a.occurredAt
        );
        return {
          entries: nextEntries,
          nlpMemory: nextMemory,
          settings: { ...s.settings, ledgerEpoch: nextEpoch },
          derived: recompute(s.accounts, nextEntries),
        };
      });

      pushUndo({
        id: uuidv7(),
        label: undoLabel ?? `Hoàn tác ghi "${entry.note || 'giao dịch'}"`,
        undo: async () => {
          await get().softDeleteEntry(entry.id);
        },
      });
    },

    updateEntry: async (entry) => {
      assertLedgerEntryInvariant(entry);
      const prev = get().entries.find((e) => e.id === entry.id);
      const updated: LedgerEntry = { ...entry, updatedAt: Date.now() };
      const db = getTenantDb(get().tenant);

      await db.entries.put(updated);

      set((s) => {
        const nextEntries = s.entries
          .map((e) => (e.id === updated.id ? updated : e))
          .sort((a, b) => b.occurredAt - a.occurredAt);
        return {
          entries: nextEntries,
          derived: recompute(s.accounts, nextEntries),
        };
      });

      if (prev) {
        pushUndo({
          id: uuidv7(),
          label: `Hoàn tác sửa "${prev.note}"`,
          undo: async () => {
            await getTenantDb(get().tenant).entries.put(prev);
            set((s) => {
              const reverted = s.entries
                .map((e) => (e.id === prev.id ? prev : e))
                .sort((a, b) => b.occurredAt - a.occurredAt);
              return {
                entries: reverted,
                derived: recompute(s.accounts, reverted),
              };
            });
          },
        });
      }
    },

    softDeleteEntry: async (entryId) => {
      const target = get().entries.find((e) => e.id === entryId);
      if (!target || target.deletedAt !== null) return undefined;

      const deleted: LedgerEntry = {
        ...target,
        deletedAt: Date.now(),
        updatedAt: Date.now(),
      };
      await getTenantDb(get().tenant).entries.put(deleted);

      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === entryId ? deleted : e
        );
        return {
          entries: nextEntries,
          derived: recompute(s.accounts, nextEntries),
        };
      });

      pushUndo({
        id: uuidv7(),
        label: `Khôi phục "${target.note}"`,
        undo: async () => {
          await get().restoreEntry(entryId);
        },
      });

      return target;
    },

    restoreEntry: async (entryId) => {
      const target = get().entries.find((e) => e.id === entryId);
      if (!target) return;

      const restored: LedgerEntry = {
        ...target,
        deletedAt: null,
        updatedAt: Date.now(),
      };
      await getTenantDb(get().tenant).entries.put(restored);

      set((s) => {
        const nextEntries = s.entries.map((e) =>
          e.id === entryId ? restored : e
        );
        return {
          entries: nextEntries,
          derived: recompute(s.accounts, nextEntries),
        };
      });
    },

    saveAccount: async (account) => {
      await getTenantDb(get().tenant).accounts.put(account);
      set((s) => {
        const exists = s.accounts.some((a) => a.id === account.id);
        const nextAccounts = exists
          ? s.accounts.map((a) => (a.id === account.id ? account : a))
          : [...s.accounts, account];
        nextAccounts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
        return {
          accounts: nextAccounts,
          derived: recompute(nextAccounts, s.entries),
        };
      });
    },

    toggleArchiveAccount: async (accountId, archive) => {
      const target = get().accounts.find((a) => a.id === accountId);
      if (!target) return;
      const updated: LedgerAccount = {
        ...target,
        archivedAt: archive ? Date.now() : null,
      };
      await getTenantDb(get().tenant).accounts.put(updated);
      set((s) => {
        const nextAccounts = s.accounts.map((a) =>
          a.id === accountId ? updated : a
        );
        return {
          accounts: nextAccounts,
          derived: recompute(nextAccounts, s.entries),
        };
      });
    },

    saveRecurringBill: async (bill) => {
      await getTenantDb(get().tenant).recurringBills.put(bill);
      set((s) => {
        const exists = s.recurringBills.some((b) => b.id === bill.id);
        const next = exists
          ? s.recurringBills.map((b) => (b.id === bill.id ? bill : b))
          : [...s.recurringBills, bill];
        next.sort((a, b) => a.dayOfMonth - b.dayOfMonth);
        return { recurringBills: next };
      });
    },

    archiveRecurringBill: async (billId) => {
      const bill = get().recurringBills.find((b) => b.id === billId);
      if (!bill) return;
      const updated: RecurringBill = {
        ...bill,
        isActive: false,
        archivedAt: Date.now(),
      };
      await getTenantDb(get().tenant).recurringBills.put(updated);
      set((s) => ({
        recurringBills: s.recurringBills.map((b) =>
          b.id === billId ? updated : b
        ),
      }));
    },

    markBillPaidAndRecord: async (bill, cycleKey, entry) => {
      assertLedgerEntryInvariant(entry);
      const db = getTenantDb(get().tenant);
      const prevPaidCycle = bill.lastPaidCycle;
      const updatedBill: RecurringBill = { ...bill, lastPaidCycle: cycleKey };

      await db.transaction('rw', [db.entries, db.recurringBills], async () => {
        await db.entries.put(entry);
        await db.recurringBills.put(updatedBill);
      });

      set((s) => {
        const nextEntries = [entry, ...s.entries].sort(
          (a, b) => b.occurredAt - a.occurredAt
        );
        const nextBills = s.recurringBills.map((b) =>
          b.id === bill.id ? updatedBill : b
        );
        return {
          entries: nextEntries,
          recurringBills: nextBills,
          derived: recompute(s.accounts, nextEntries),
        };
      });

      pushUndo({
        id: uuidv7(),
        label: `Hoàn tác đóng "${bill.name}"`,
        undo: async () => {
          const revertedBill: RecurringBill = {
            ...bill,
            lastPaidCycle: prevPaidCycle,
          };
          const dbUndo = getTenantDb(get().tenant);
          await dbUndo.transaction(
            'rw',
            [dbUndo.entries, dbUndo.recurringBills],
            async () => {
              await dbUndo.entries.update(entry.id, { deletedAt: Date.now() });
              await dbUndo.recurringBills.put(revertedBill);
            }
          );
          set((s) => {
            const nextEntries = s.entries.map((e) =>
              e.id === entry.id ? { ...e, deletedAt: Date.now() } : e
            );
            return {
              entries: nextEntries,
              recurringBills: s.recurringBills.map((b) =>
                b.id === bill.id ? revertedBill : b
              ),
              derived: recompute(s.accounts, nextEntries),
            };
          });
        },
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
      const next: UserSettings = { ...get().settings, ...patch, id: 'default' };
      await getTenantDb(get().tenant).settings.put(next);
      set({ settings: next });
    },

    undoLast: async () => {
      const [latest, ...rest] = get().undoStack;
      if (!latest) return null;
      set({ undoStack: rest });
      await latest.undo();
      return latest.label;
    },
  };
});
