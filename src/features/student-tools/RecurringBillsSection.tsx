import { useState } from 'react';
import { CalendarCheck, Check, Plus, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { addTransactionAtomic, db } from '@/db';
import type { Category, RecurringBill, Wallet } from '@/db/schema';
import { formatVND } from '@/lib/finance/formatVND';
import { cn } from '@/lib/utils';

interface RecurringBillsSectionProps {
  bills: RecurringBill[];
  wallets: Wallet[];
  categories: Category[];
  monthKey: string;
  privacyMode: boolean;
}

export function RecurringBillsSection({
  bills,
  wallets,
  categories,
  monthKey,
  privacyMode,
}: RecurringBillsSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [amountStr, setAmountStr] = useState('90000');
  const [dayStr, setDayStr] = useState('10');
  const [walletId, setWalletId] = useState(wallets[0]?.id ?? 'wallet_momo');
  const [categoryId, setCategoryId] = useState('cat_telecom');

  const todayDay = new Date().getDate();

  const handlePayOneTap = async (bill: RecurringBill) => {
    await addTransactionAtomic({
      type: 'expense',
      amount: bill.amount,
      walletId: bill.walletId,
      categoryId: bill.categoryId,
      note: `Thanh toán định kỳ: ${bill.name}`,
      tags: ['#dinhky'],
      date: Date.now(),
      isFixedExpense: true,
    });

    await db.recurringBills.update(bill.id, {
      lastPaidMonth: monthKey,
    });

    toast.success(`Đã thanh toán "${bill.name}" (${formatVND(bill.amount)})!`);
  };

  const handleCreateBill = async () => {
    const amount = Math.round(Number(amountStr));
    const day = Math.min(31, Math.max(1, Math.round(Number(dayStr) || 1)));
    if (!name.trim() || amount <= 0) {
      toast.error('Nhập tên hóa đơn và số tiền hợp lệ');
      return;
    }

    await db.recurringBills.put({
      id: `bill_${Date.now()}`,
      name: name.trim(),
      amount,
      categoryId,
      walletId,
      dayOfMonth: day,
      isActive: true,
    });

    toast.success(`Đã thêm lịch nhắc "${name.trim()}" ngày ${day} hằng tháng!`);
    setName('');
    setAddOpen(false);
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarCheck size={19} weight="duotone" className="text-amber-500" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Hóa đơn &amp; Đăng ký định kỳ
            </h2>
            <p className="text-[11px] text-text-dim">
              Tiền trọ, điện nước, 4G, YouTube/Spotify Student
            </p>
          </div>
        </div>

        <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
          <Plus size={14} weight="bold" />
          Thêm lịch
        </Button>
      </div>

      <div className="space-y-2">
        {bills.map((bill) => {
          const isPaid = bill.lastPaidMonth === monthKey;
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
                      'rounded-md px-1.5 py-0.5 text-[9.5px] font-bold shrink-0',
                      isPaid
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : daysDiff < 0
                          ? 'bg-rose-500/15 text-rose-500'
                          : daysDiff <= 3
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-card-bg text-text-dim'
                    )}
                  >
                    {isPaid
                      ? 'Đã đóng'
                      : daysDiff < 0
                        ? `Trễ ${Math.abs(daysDiff)} ngày`
                        : daysDiff === 0
                          ? 'Hôm nay!'
                          : `Ngày ${bill.dayOfMonth}`}
                  </span>
                </div>
                <AmountDisplay
                  amount={bill.amount}
                  privacyMode={privacyMode}
                  className="text-xs font-extrabold text-text-sub mt-0.5"
                />
              </div>

              {isPaid ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-500 shrink-0">
                  <Check size={14} weight="bold" />
                  Xong
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handlePayOneTap(bill)}
                  className="rounded-xl bg-emerald-500 text-zinc-950 px-3 py-1.5 text-[11px] font-extrabold shrink-0 active:scale-95 transition cursor-pointer"
                >
                  Đóng 1 chạm
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Sheet Thêm Hóa Đơn Định Kỳ */}
      <Drawer.Root open={addOpen} onOpenChange={setAddOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(env(safe-area-inset-bottom,16px)+16px)] space-y-3 outline-none">
            <div className="mx-auto mb-1 h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="flex items-center justify-between">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Thêm chi phí cố định hằng tháng
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Cài đặt khoản thu phí lặp lại mỗi tháng để tự nhắc hạn đóng
              </Drawer.Description>
              <button
                type="button"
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
              placeholder="Tên khoản (VD: Spotify Student, Gửi xe tháng)"
              className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs text-text-main"
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="Số tiền VND"
                className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main"
              />
              <input
                type="number"
                min={1}
                max={31}
                value={dayStr}
                onChange={(e) => setDayStr(e.target.value)}
                placeholder="Ngày đóng (1-31)"
                className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-xs font-semibold text-text-main"
              >
                {categories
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
                className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-xs font-semibold text-text-main"
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.icon} {w.name}
                  </option>
                ))}
              </select>
            </div>

            <Button size="lg" className="w-full" onClick={handleCreateBill}>
              Lưu lịch nhắc hằng tháng
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
