import { useDeferredValue, useMemo, useState } from 'react';
import {
  MagnifyingGlass,
  Plus,
  Wallet as WalletIcon,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { SwipeableLedgerRow } from '@/components/shared/SwipeableLedgerRow';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { getEntryCategoryAmounts } from '@/domain/finance/cycleAnalytics';
import type {
  CashflowBehavior,
  EntryKind,
  LedgerEntry,
} from '@/domain/ledger/types';
import { stripVietnameseAccents } from '@/domain/nlp/vietnameseNlp';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import {
  formatTransactionGroupHeader,
  getDayStartKey,
} from '@/lib/finance/dateUtils';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface LedgerTabProps {
  vm: CycleViewModel;
}

const KIND_FILTERS: Array<{ id: 'all' | EntryKind; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'expense', label: 'Chi tiêu' },
  { id: 'income', label: 'Thu nhập' },
  { id: 'refund', label: 'Hoàn tiền' },
  { id: 'transfer', label: 'Chuyển ví' },
  { id: 'debt_issue', label: 'Sổ nợ' },
];

export function LedgerTab({ vm }: LedgerTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [searchScope, setSearchScope] = useState<'cycle' | 'all_history'>(
    'cycle'
  );
  const [filterKind, setFilterKind] = useState<'all' | EntryKind>('all');
  const [filterBehavior, setFilterBehavior] = useState<
    'all' | CashflowBehavior
  >('all');
  const [filterWalletId, setFilterWalletId] = useState<string>('all');

  const { openQuickAdd, openEditEntry, setWalletManagerOpen } = useUIStore();
  const softDeleteEntry = useLedgerStore((s) => s.softDeleteEntry);
  const undoCommandById = useLedgerStore((s) => s.undoCommandById);

  const { activeWallets, accountMap, cycleEntries, allActiveEntries } = vm;

  // Tiền chỉ mục hóa chuỗi tìm kiếm ASCII không dấu 1 lần theo entries -> gõ phím mượt 60fps trên iPhone!
  const searchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of allActiveEntries) {
      const accountNames = entry.postings
        .map((p) => accountMap.get(p.accountId)?.name ?? '')
        .join(' ');
      const amounts = entry.postings.map((p) => Math.abs(p.amount)).join(' ');
      map.set(
        entry.id,
        stripVietnameseAccents(
          `${entry.note} ${accountNames} ${(entry.tags ?? []).join(' ')} ${amounts} ${entry.budgetCycle}`
        )
      );
    }
    return map;
  }, [allActiveEntries, accountMap]);

  const normQuery = stripVietnameseAccents(deferredSearchQuery.trim());

  const { groups, totalIn, totalOut, count } = useMemo(() => {
    const sourcePool =
      searchScope === 'all_history' || normQuery.length > 0
        ? allActiveEntries
        : cycleEntries;

    let inSum = 0;
    let outSum = 0;
    let matchedCount = 0;

    const groupMap = new Map<
      number,
      { dayStartMs: number; label: string; net: number; items: LedgerEntry[] }
    >();

    for (const entry of sourcePool) {
      if (filterKind !== 'all' && entry.kind !== filterKind) {
        if (!(filterKind === 'debt_issue' && entry.kind === 'debt_settle')) {
          continue;
        }
      }
      if (filterBehavior !== 'all' && entry.behavior !== filterBehavior) {
        continue;
      }
      if (
        filterWalletId !== 'all' &&
        !entry.postings.some((p) => p.accountId === filterWalletId)
      ) {
        continue;
      }

      if (normQuery) {
        const haystack = searchIndex.get(entry.id) ?? '';
        if (!haystack.includes(normQuery)) continue;
      }

      matchedCount += 1;
      const cats = getEntryCategoryAmounts(entry, accountMap);
      let entryNet = 0;
      for (const c of cats) {
        if (c.type === 'income') {
          inSum += c.signedAmount;
          entryNet += c.signedAmount;
        } else {
          outSum += c.signedAmount;
          entryNet -= c.signedAmount;
        }
      }

      const dayKey = getDayStartKey(entry.occurredAt);
      let g = groupMap.get(dayKey);
      if (!g) {
        g = {
          dayStartMs: dayKey,
          label: formatTransactionGroupHeader(entry.occurredAt),
          net: 0,
          items: [],
        };
        groupMap.set(dayKey, g);
      }
      g.items.push(entry);
      g.net += entryNet;
    }

    return {
      groups: Array.from(groupMap.values()).sort(
        (a, b) => b.dayStartMs - a.dayStartMs
      ),
      totalIn: inSum,
      totalOut: Math.max(0, outSum),
      count: matchedCount,
    };
  }, [
    searchScope,
    normQuery,
    allActiveEntries,
    cycleEntries,
    filterKind,
    filterBehavior,
    filterWalletId,
    accountMap,
    searchIndex,
  ]);

  const handleDelete = async (entryId: string) => {
    const removed = await softDeleteEntry(entryId);
    if (!removed) return;
    toast('Đã xóa mềm giao dịch', {
      description: removed.entry.note,
      action: {
        label: 'Hoàn tác',
        onClick: () => {
          void undoCommandById(removed.undoCommandId).then((lbl) => {
            if (lbl) toast.success('Đã khôi phục nguyên trạng bút toán!');
          });
        },
      },
    });
  };

  return (
    <div className="px-4 space-y-3.5 pb-safe-dock">
      {/* Thanh tìm kiếm toàn lịch sử (Pre-indexed + Deferred) */}
      <div className="relative flex items-center">
        <MagnifyingGlass
          size={17}
          weight="bold"
          className="absolute left-3.5 text-text-dim pointer-events-none"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Tìm toàn bộ lịch sử (cơm trưa, vietinbank, #tag...)"
          className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl bg-card-bg border border-subtle-border text-base text-text-main placeholder:text-text-dim focus:outline-none focus:border-emerald-500"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Xóa từ khóa tìm kiếm"
            onClick={() => setSearchQuery('')}
            className="absolute right-3 text-text-dim hover:text-text-main cursor-pointer"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Bộ lọc Loại + Hành vi + Phạm vi */}
      <div className="relative">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pr-6">
          <button
            type="button"
            onClick={() =>
              setSearchScope((s) => (s === 'cycle' ? 'all_history' : 'cycle'))
            }
            className={cn(
              'min-h-[36px] px-3 rounded-full text-xs font-bold shrink-0 border cursor-pointer',
              searchScope === 'all_history' || normQuery.length > 0
                ? 'bg-indigo-500/15 border-indigo-500 text-tone-indigo'
                : 'bg-card-bg border-subtle-border text-text-sub'
            )}
          >
            {searchScope === 'all_history' || normQuery.length > 0
              ? '🌐 Toàn lịch sử'
              : '📅 Kỳ này'}
          </button>

          {KIND_FILTERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilterKind(opt.id)}
              className={cn(
                'min-h-[36px] px-3 rounded-full text-xs font-bold shrink-0 transition cursor-pointer',
                filterKind === opt.id
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'bg-card-bg border border-subtle-border text-text-sub'
              )}
            >
              {opt.label}
            </button>
          ))}

          <select
            value={filterBehavior}
            onChange={(e) =>
              setFilterBehavior(e.target.value as 'all' | CashflowBehavior)
            }
            className="min-h-[36px] rounded-full bg-card-bg border border-subtle-border px-3 text-xs font-semibold text-text-sub shrink-0"
          >
            <option value="all">Mọi hành vi</option>
            <option value="discretionary">Linh hoạt</option>
            <option value="fixed">Cố định</option>
            <option value="irregular">Đột xuất</option>
          </select>

          <select
            value={filterWalletId}
            onChange={(e) => setFilterWalletId(e.target.value)}
            className="min-h-[36px] rounded-full bg-card-bg border border-subtle-border px-3 text-xs font-semibold text-text-sub shrink-0"
          >
            <option value="all">Mọi ví ({activeWallets.length})</option>
            {activeWallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.icon} {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-app-bg to-transparent" />
      </div>

      {/* Dải tổng hợp */}
      <Card className="px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs">
          <div>
            <span className="text-text-dim block text-[11px]">Bút toán</span>
            <strong className="text-text-main tabular-money">{count}</strong>
          </div>
          <div className="h-6 w-px bg-subtle-border" />
          <div>
            <span className="text-text-dim block text-[11px]">Thu</span>
            <MoneyDisplay
              amount={totalIn}
              compact
              className="font-bold text-tone-emerald"
            />
          </div>
          <div className="h-6 w-px bg-subtle-border" />
          <div>
            <span className="text-text-dim block text-[11px]">Chi ròng</span>
            <MoneyDisplay
              amount={totalOut}
              compact
              className="font-bold text-tone-rose"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setWalletManagerOpen(true)}
          className="inline-flex items-center gap-1 rounded-xl bg-elevated-bg border border-subtle-border px-2.5 py-1.5 text-xs font-bold text-tone-emerald cursor-pointer"
        >
          <WalletIcon size={14} weight="duotone" />
          Đối soát
        </button>
      </Card>

      {groups.length === 0 ? (
        <EmptyState
          emoji="📒"
          title="Không có giao dịch phù hợp"
          description="Thử chuyển sang 'Toàn lịch sử', đổi bộ lọc hoặc bấm (+) để ghi mới."
          action={
            <Button size="sm" onClick={() => openQuickAdd()}>
              <Plus size={15} weight="bold" />
              Ghi giao dịch mới
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <Card key={group.dayStartMs} className="overflow-hidden">
              <div className="px-4 py-2 bg-elevated-bg/75 border-b border-subtle-border flex items-center justify-between">
                <span className="text-xs font-bold text-text-main">
                  {group.label}
                </span>
                <MoneyDisplay
                  amount={group.net}
                  showSign
                  className={cn(
                    'text-xs font-bold',
                    group.net >= 0 ? 'text-tone-emerald' : 'text-text-sub'
                  )}
                />
              </div>

              <div className="divide-y divide-subtle-border">
                {group.items.map((entry) => (
                  <SwipeableLedgerRow
                    key={entry.id}
                    entry={entry}
                    accountMap={accountMap}
                    onEdit={(e) => openEditEntry(e, accountMap)}
                    onDelete={(id) => void handleDelete(id)}
                  />
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
