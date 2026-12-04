import { useMemo, useState } from 'react';
import {
  MagnifyingGlass,
  Plus,
  Wallet as WalletIcon,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { EmptyState } from '@/components/shared/EmptyState';
import { SwipeableTransactionRow } from '@/components/shared/SwipeableTransactionRow';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  deleteTransactionAtomic,
  duplicateTransactionAtomic,
  restoreTransactionAtomic,
} from '@/db';
import type { TransactionType } from '@/db/schema';
import type { useFinanceSummary } from '@/hooks/useFinanceSummary';
import { formatVND } from '@/lib/finance/formatVND';
import { stripVietnameseAccents } from '@/lib/finance/vnNlpParser';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

type SummaryData = NonNullable<ReturnType<typeof useFinanceSummary>>;

interface LedgerTabProps {
  data: SummaryData;
}

const TYPE_FILTERS: Array<{ id: 'all' | TransactionType; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'expense', label: 'Chi tiêu' },
  { id: 'income', label: 'Thu nhập' },
  { id: 'transfer', label: 'Chuyển ví' },
];

export function LedgerTab({ data }: LedgerTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all');
  const [filterWalletId, setFilterWalletId] = useState<string>('all');
  const [filterCategoryId, setFilterCategoryId] = useState<string>('all');

  const {
    openQuickAdd,
    openEditTransaction,
    setWalletManagerOpen,
  } = useUIStore();

  const {
    settings,
    wallets,
    categories,
    dayGroups,
    categoryMap,
    walletMap,
  } = data;
  const privacy = settings.privacyMode;

  const normQuery = stripVietnameseAccents(searchQuery.trim());

  const { filteredGroups, totalFilteredIn, totalFilteredOut, count } = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    let txCount = 0;

    const groups = dayGroups
      .map((group) => {
        const matchedItems = group.items.filter((tx) => {
          if (filterType !== 'all' && tx.type !== filterType) return false;
          if (
            filterWalletId !== 'all' &&
            tx.walletId !== filterWalletId &&
            tx.toWalletId !== filterWalletId
          ) {
            return false;
          }
          if (filterCategoryId !== 'all' && tx.categoryId !== filterCategoryId) {
            return false;
          }

          if (normQuery) {
            const catName = tx.categoryId
              ? categoryMap.get(tx.categoryId)?.name ?? ''
              : '';
            const walletName = walletMap.get(tx.walletId)?.name ?? '';
            const tagsStr = (tx.tags ?? []).join(' ');
            const haystack = stripVietnameseAccents(
              `${tx.note} ${catName} ${walletName} ${tagsStr} ${tx.amount}`
            );
            if (!haystack.includes(normQuery)) return false;
          }

          txCount += 1;
          if (tx.type === 'income') inSum += tx.amount;
          if (tx.type === 'expense') outSum += tx.amount;
          return true;
        });

        const net = matchedItems.reduce((acc, item) => {
          if (item.type === 'income') return acc + item.amount;
          if (item.type === 'expense') return acc - item.amount;
          return acc;
        }, 0);

        return {
          ...group,
          netAmount: net,
          items: matchedItems,
        };
      })
      .filter((g) => g.items.length > 0);

    return {
      filteredGroups: groups,
      totalFilteredIn: inSum,
      totalFilteredOut: outSum,
      count: txCount,
    };
  }, [
    dayGroups,
    filterType,
    filterWalletId,
    filterCategoryId,
    normQuery,
    categoryMap,
    walletMap,
  ]);

  const handleDelete = async (txId: string) => {
    const removed = await deleteTransactionAtomic(txId);
    if (!removed) return;
    toast('Đã xóa giao dịch khỏi sổ', {
      description: `${removed.note} • ${formatVND(removed.amount)}`,
      action: {
        label: 'Hoàn tác',
        onClick: () => {
          void restoreTransactionAtomic(removed);
        },
      },
    });
  };

  const handleDuplicate = async (txId: string) => {
    const dup = await duplicateTransactionAtomic(txId);
    if (dup) {
      toast.success(`Đã nhân bản nhanh: ${dup.note}`);
    }
  };

  return (
    <div className="px-4 space-y-3.5 pb-safe-dock">
      {/* Thanh tìm kiếm không dấu & có dấu tức thì */}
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
          placeholder="Tìm món ăn, quán cafe, #hashtag, số tiền..."
          className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl bg-card-bg border border-subtle-border text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-emerald-500"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-3 text-text-dim hover:text-text-main cursor-pointer"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Hàng lọc Loại + Ví */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {TYPE_FILTERS.map((opt) => {
          const active = filterType === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilterType(opt.id)}
              className={cn(
                'min-h-[36px] px-3 rounded-full text-xs font-bold shrink-0 transition cursor-pointer',
                active
                  ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                  : 'bg-card-bg border border-subtle-border text-text-sub'
              )}
            >
              {opt.label}
            </button>
          );
        })}

        <select
          value={filterWalletId}
          onChange={(e) => setFilterWalletId(e.target.value)}
          className="min-h-[36px] rounded-full bg-card-bg border border-subtle-border px-3 text-xs font-semibold text-text-sub shrink-0"
        >
          <option value="all">Mọi ví ({wallets.length})</option>
          {wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.icon} {w.name}
            </option>
          ))}
        </select>

        <select
          value={filterCategoryId}
          onChange={(e) => setFilterCategoryId(e.target.value)}
          className="min-h-[36px] rounded-full bg-card-bg border border-subtle-border px-3 text-xs font-semibold text-text-sub shrink-0"
        >
          <option value="all">Mọi danh mục</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon} {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Dải tóm tắt kết quả lọc + Nút Quản lý Ví */}
      <Card className="px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs">
          <div>
            <span className="text-text-dim block text-[10px]">Kết quả</span>
            <strong className="text-text-main tabular-money">{count} GD</strong>
          </div>
          <div className="h-6 w-px bg-subtle-border" />
          <div>
            <span className="text-text-dim block text-[10px]">Tổng thu</span>
            <AmountDisplay
              amount={totalFilteredIn}
              compact
              privacyMode={privacy}
              className="font-bold text-emerald-500"
            />
          </div>
          <div className="h-6 w-px bg-subtle-border" />
          <div>
            <span className="text-text-dim block text-[10px]">Tổng chi</span>
            <AmountDisplay
              amount={totalFilteredOut}
              compact
              privacyMode={privacy}
              className="font-bold text-rose-500"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setWalletManagerOpen(true)}
          className="inline-flex items-center gap-1 rounded-xl bg-elevated-bg border border-subtle-border px-2.5 py-1.5 text-[11px] font-bold text-emerald-500 cursor-pointer"
        >
          <WalletIcon size={14} weight="duotone" />
          Khớp ví
        </button>
      </Card>

      {/* Danh sách giao dịch theo ngày */}
      {filteredGroups.length === 0 ? (
        <EmptyState
          emoji="📒"
          title="Không có giao dịch phù hợp"
          description="Thử đổi từ khóa tìm kiếm hoặc bấm dấu (+) để ghi khoản mới."
          action={
            <Button size="sm" onClick={() => openQuickAdd()}>
              <Plus size={15} weight="bold" />
              Ghi giao dịch mới
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredGroups.map((group) => (
            <Card key={group.dayStartMs} className="overflow-hidden">
              <div className="px-4 py-2 bg-elevated-bg/70 border-b border-subtle-border flex items-center justify-between">
                <span className="text-xs font-bold text-text-main">
                  {group.label}
                </span>
                <span
                  className={cn(
                    'text-xs font-bold tabular-money',
                    group.netAmount >= 0 ? 'text-emerald-500' : 'text-text-sub'
                  )}
                >
                  {privacy
                    ? '•••.•••đ'
                    : formatVND(group.netAmount, { showSign: true })}
                </span>
              </div>

              <div className="divide-y divide-subtle-border">
                {group.items.map((tx) => (
                  <SwipeableTransactionRow
                    key={tx.id}
                    tx={tx}
                    category={
                      tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
                    }
                    wallet={walletMap.get(tx.walletId)}
                    toWallet={
                      tx.toWalletId ? walletMap.get(tx.toWalletId) : undefined
                    }
                    privacyMode={privacy}
                    onEdit={openEditTransaction}
                    onDelete={handleDelete}
                    onDuplicate={handleDuplicate}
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
