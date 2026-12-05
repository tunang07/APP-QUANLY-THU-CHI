import { useRef, useState } from 'react';
import { Archive, CalendarCheck, Check, Plus, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { isRecurringBillPaidInCycle } from '@/domain/finance/cycleAnalytics';
import { buildExpenseEntry } from '@/domain/ledger/builders';
import type { RecurringBill } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useMoney } from '@/hooks/useMoney';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { cn } from '@/lib/utils';

interface RecurringBillsSectionProps {
  vm: CycleViewModel;
}

/**
 * Hóa đơn cố định định kỳ (SSOT tuyệt đối từ bảng entries):
 * Trạng thái "Đã đóng" được suy ra trực tiếp từ `isRecurringBillPaidInCycle` —
 * nếu người dùng xóa bút toán hóa đơn trong Sổ cái, hóa đơn tự động mở lại để đóng!
 */
export function RecurringBillsSection({ vm }: RecurringBillsSectionProps) {
  const portalContainer = usePortalContainer();
  const {
    recurringBills,
    activeWallets,
    activeCategories,
    cycleWindow,
    allActiveEntries,
  } = vm;
  const saveRecurringBill = useLedgerStore((s) => s.saveRecurringBill);
  const archiveRecurringBill = useLedgerStore((s) => s.archiveRecurringBill);
  const markBillPaidAndRecord = useLedgerStore((s) => s.markBillPaidAndRecord);
  const { formatMoney } = useMoney();

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [amountStr, setAmountStr] = useState('500000');
  const [dayStr, setDayStr] = useState('10');
  const [walletId, setWalletId] = useState(
    activeWallets[0]?.id ?? 'wallet_vtb'
  );
  const [categoryId, setCategoryId] = useState('cat_housing');
  const payingIdsRef = useRef<Set<string>>(new Set());

  const todayDay = new Date().getDate();
  const cycleKey = cycleWindow.cycleKey;

  const handlePayOneTap = async (bill: RecurringBill) => {
    if (payingIdsRef.current.has(bill.id)) return;
    payingIdsRef.current.add(bill.id);
    try {
      const entry = buildExpenseEntry({
        amount: bill.amount,
        walletAccountId: bill.walletAccountId,
        categoryAccountId: bill.categoryAccountId,
        behavior: 'fixed',
        occurredAt: Date.now(),
        budgetCycle: cycleKey,
        note: `Hóa đơn định kỳ (${cycleKey}): ${bill.name}`,
        tags: ['#dinhky'],
        recurringBillId: bill.id,
        clientRequestId: uuidv7(),
      });

      await markBillPaidAndRecord(bill, cycleKey, entry);
      toast.success(
        `Đã đóng "${bill.name}" (${formatMoney(bill.amount)}) cho kỳ ${cycleKey}!`
      );
    } finally {
      payingIdsRef.current.delete(bill.id);
    }
  };

  const handleCreateBill = async () => {
    const amount = Math.round(Number(amountStr));
    const day = Math.min(31, Math.max(1, Math.round(Number(dayStr) || 1)));
    if (!name.trim() || amount <= 0) {
      toast.error('Nhập tên hóa đơn và số tiền > 0đ');
      return;
    }

    await saveRecurringBill({
      id: `bill_${uuidv7().slice(0, 8)}`,
      name: name.trim(),
      amount,
      categoryAccountId: categoryId,
      walletAccountId: walletId || activeWallets[0]?.id || 'wallet_vtb',
      behavior: 'fixed',
      dayOfMonth: day,
      isActive: true,
      archivedAt: null,
    });

    toast.success(`Đã lưu lịch nhắc "${name.trim()}" ngày ${day} hằng tháng!`);
    setName('');
    setAddOpen(false);
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarCheck size={19} weight="duotone" className="text-tone-amber" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Hóa đơn cố định (Kỳ {cycleKey})
            </h2>
            <p className="text-[11px] text-text-dim">
              Hạch toán chính xác vào kỳ hóa đơn, đồng bộ trực tiếp với Sổ cái
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant="secondary"
          className="shrink-0 whitespace-nowrap"
          onClick={() => setAddOpen(true)}
        >
          <Plus size={14} weight="bold" />
          Thêm
        </Button>
      </div>

      {recurringBills.length === 0 ? (
        <p className="text-xs text-text-sub py-2 text-center">
          Chưa có hóa đơn định kỳ nào. Hãy thêm tiền nhà, điện nước, internet hoặc gói dịch vụ hằng tháng.
        </p>
      ) : (
        <div className="space-y-2">
          {recurringBills.map((bill) => {
            const isPaid = isRecurringBillPaidInCycle(
              bill,
              cycleKey,
              allActiveEntries
            );
            const daysDiff = bill.dayOfMonth - todayDay;

            return (
              <div
                key={bill.id}
                className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold text-text-main truncate">
                      {bill.name}
                    </p>
                    <span
                      className={cn(
                        'rounded-md px-1.5 py-0.5 text-[11px] font-bold shrink-0',
                        isPaid
                          ? 'bg-emerald-500/15 text-tone-emerald'
                          : daysDiff < 0
                            ? 'bg-rose-500/15 text-tone-rose'
                            : daysDiff <= 3
                              ? 'bg-amber-500/15 text-tone-amber'
                              : 'bg-card-bg text-text-dim'
                      )}
                    >
                      {isPaid
                        ? 'Đã đóng'
                        : daysDiff < 0
                          ? `Trễ ${Math.abs(daysDiff)}n`
                          : daysDiff === 0
                            ? 'Hôm nay'
                            : `Ngày ${bill.dayOfMonth}`}
                    </span>
                  </div>
                  <MoneyDisplay
                    amount={bill.amount}
                    className="text-xs font-extrabold text-text-sub mt-0.5"
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isPaid ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-tone-emerald">
                      <Check size={14} weight="bold" />
                      Xong
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handlePayOneTap(bill)}
                      className="rounded-xl bg-emerald-500 text-zinc-950 px-3 py-1.5 text-xs font-extrabold active:scale-95 transition cursor-pointer"
                    >
                      Đóng 1 chạm
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void archiveRecurringBill(bill.id)}
                    aria-label={`Ẩn hóa đơn ${bill.name}`}
                    className="p-1.5 text-text-dim hover:text-tone-rose cursor-pointer"
                  >
                    <Archive size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Drawer.Root
        open={addOpen}
        onOpenChange={setAddOpen}
        shouldScaleBackground={!portalContainer}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3 outline-none">
            <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="flex items-center justify-between">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Thêm hóa đơn định kỳ
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Cài đặt khoản chi cố định lặp lại theo chu kỳ
              </Drawer.Description>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setAddOpen(false)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên hóa đơn (VD: Tiền nhà, Điện nước, Internet)"
              className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main"
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                inputMode="numeric"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="Số tiền VND"
                className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
              />
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                value={dayStr}
                onChange={(e) => setDayStr(e.target.value)}
                placeholder="Ngày đóng (1-31)"
                className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-base font-semibold text-text-main"
              >
                {activeCategories
                  .filter((c) => c.type === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.name.split(' & ')[0]}
                    </option>
                  ))}
              </select>

              <select
                value={walletId}
                onChange={(e) => setWalletId(e.target.value)}
                className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-base font-semibold text-text-main"
              >
                {activeWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.icon} {w.name}
                  </option>
                ))}
              </select>
            </div>

            <Button
              size="lg"
              className="w-full"
              onClick={() => void handleCreateBill()}
            >
              Lưu lịch nhắc
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
