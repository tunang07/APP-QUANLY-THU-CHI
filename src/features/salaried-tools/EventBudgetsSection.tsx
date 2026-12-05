import { useMemo, useState } from 'react';
import { Hash, Plus, Trash, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { getEntryCategoryAmounts } from '@/domain/finance/cycleAnalytics';
import type { EventBudget } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

interface EventBudgetsSectionProps {
  vm: CycleViewModel;
}

const EVENT_ICONS = ['✈️', '🎉', '🏠', '💍', '🛍️', '🚗', '🏥', '🎯'];

/**
 * Ngân sách Sự kiện theo #Tag (Du lịch, Tết, Mua sắm lớn...):
 * Gom toàn bộ giao dịch mang #tag xuyên suốt các chu kỳ mà không làm méo ngân sách sinh hoạt tháng!
 */
export function EventBudgetsSection({ vm }: EventBudgetsSectionProps) {
  const portalContainer = usePortalContainer();
  const { settings, allActiveEntries, accountMap } = vm;
  const updateSettings = useLedgerStore((s) => s.updateSettings);
  const { openQuickAdd } = useUIStore();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [budgetStr, setBudgetStr] = useState('3000000');
  const [icon, setIcon] = useState('✈️');

  const activeEvents = useMemo(
    () => (settings.eventBudgets ?? []).filter((e) => e.archivedAt === null),
    [settings.eventBudgets]
  );

  const eventStats = useMemo(() => {
    return activeEvents.map((ev) => {
      const normTag = ev.tag.toLowerCase();
      let spent = 0;
      let count = 0;
      for (const entry of allActiveEntries) {
        const hasTag = (entry.tags ?? []).some(
          (t) => t.toLowerCase() === normTag
        );
        if (!hasTag) continue;
        const expSum = getEntryCategoryAmounts(entry, accountMap)
          .filter((c) => c.type === 'expense')
          .reduce((s, c) => s + c.signedAmount, 0);
        if (expSum !== 0) {
          spent += expSum;
          count += 1;
        }
      }
      const netSpent = Math.max(0, spent);
      const pct =
        ev.targetBudget > 0
          ? Math.min(100, Math.round((netSpent / ev.targetBudget) * 100))
          : 0;
      return { event: ev, spent: netSpent, count, pct };
    });
  }, [activeEvents, allActiveEntries, accountMap]);

  const handleCreateEvent = async () => {
    const cleanTag = tagInput
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/\s+/g, '');
    const target = Math.round(Number(budgetStr) || 0);
    if (!name.trim() || !cleanTag || target <= 0) {
      toast.error('Nhập tên sự kiện, mã #tag (không dấu cách) và ngân sách > 0đ');
      return;
    }

    const newEv: EventBudget = {
      id: `evt_${uuidv7().slice(0, 8)}`,
      tag: `#${cleanTag}`,
      name: name.trim(),
      targetBudget: target,
      icon,
      color: '#6366F1',
      createdAt: Date.now(),
      archivedAt: null,
    };

    await updateSettings({
      eventBudgets: [...(settings.eventBudgets ?? []), newEv],
    });
    toast.success(`Đã tạo Ngân sách Sự kiện ${newEv.tag}!`);
    setName('');
    setTagInput('');
    setCreateOpen(false);
  };

  const handleArchiveEvent = async (id: string) => {
    const next = (settings.eventBudgets ?? []).map((e) =>
      e.id === id ? { ...e, archivedAt: Date.now() } : e
    );
    await updateSettings({ eventBudgets: next });
    toast.info('Đã ẩn sự kiện khỏi danh sách hoạt động');
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Hash size={19} weight="bold" className="text-tone-indigo" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Ngân sách Sự kiện theo #Tag
            </h2>
            <p className="text-[11px] text-text-dim">
              Theo dõi riêng Du lịch, Tết, Mua sắm lớn xuyên nhiều tháng
            </p>
          </div>
        </div>

        <Button size="sm" variant="indigo" onClick={() => setCreateOpen(true)}>
          <Plus size={14} weight="bold" />
          Tạo
        </Button>
      </div>

      {eventStats.length === 0 ? (
        <p className="text-xs text-text-sub text-center py-2">
          Chưa có sự kiện nào. Tạo ngân sách theo `#tag` (VD: `#dulich`, `#tet2027`) để gom chi phí tự động.
        </p>
      ) : (
        <div className="space-y-2.5">
          {eventStats.map(({ event, spent, count, pct }) => {
            const over = spent > event.targetBudget;
            return (
              <div
                key={event.id}
                className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-text-main truncate">
                      {event.icon} {event.name}{' '}
                      <span className="text-tone-indigo font-bold">
                        {event.tag}
                      </span>
                    </p>
                    <p className="text-[11px] text-text-sub">
                      {count} giao dịch • Đã dùng{' '}
                      <MoneyDisplay
                        amount={spent}
                        compact
                        className={over ? 'font-bold text-tone-rose' : 'font-bold text-text-main'}
                      />{' '}
                      / <MoneyDisplay amount={event.targetBudget} compact />
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openQuickAdd({ text: `${event.tag} ` })}
                      className="rounded-lg bg-card-bg border border-subtle-border px-2 py-1 text-[11px] font-bold text-tone-emerald cursor-pointer"
                    >
                      + Ghi
                    </button>
                    <button
                      type="button"
                      aria-label="Xóa sự kiện"
                      onClick={() => void handleArchiveEvent(event.id)}
                      className="p-1 text-text-dim hover:text-tone-rose cursor-pointer"
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-card-bg overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: over ? '#F43F5E' : event.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Drawer.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3 outline-none">
            <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="flex items-center justify-between">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Tạo Ngân sách Sự kiện (#Tag)
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Theo dõi chi phí một sự kiện lớn qua hashtag
              </Drawer.Description>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {EVENT_ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setIcon(ic)}
                  className={`w-10 h-10 rounded-xl text-xl flex items-center justify-center border shrink-0 cursor-pointer ${
                    icon === ic
                      ? 'border-emerald-500 bg-emerald-500/15'
                      : 'border-subtle-border bg-elevated-bg'
                  }`}
                >
                  {ic}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên sự kiện (VD: Du lịch Đà Nẵng)"
              className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-sm text-text-main"
            />
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Mã #tag (VD: #danang2026)"
              className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-sm font-bold text-tone-indigo"
            />
            <input
              type="number"
              inputMode="numeric"
              value={budgetStr}
              onChange={(e) => setBudgetStr(e.target.value)}
              placeholder="Ngân sách tối đa (VND)"
              className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 font-bold tabular-money text-text-main"
            />

            <Button size="lg" className="w-full" onClick={() => void handleCreateEvent()}>
              Tạo ngân sách sự kiện
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
