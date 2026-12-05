import { useRef, useState } from 'react';
import {
  ChatText,
  CheckCircle,
  Copy,
  HandCoins,
  ShareNetwork,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import {
  buildDebtIssueEntry,
  buildDebtSettleEntry,
  buildSplitBillEntry,
} from '@/domain/ledger/builders';
import type { LedgerAccount } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useMoney } from '@/hooks/useMoney';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { cn } from '@/lib/utils';

interface DebtSplitSectionProps {
  vm: CycleViewModel;
}

const POLITE_REMINDERS = [
  'Chào {name}, mình gửi lại khoản ứng trước {amount} để tiện đối chiếu cuối tháng nhé!',
  'Nhắc nhẹ {name} khoản {amount} hôm trước mình thanh toán giúp kẻo trôi tin nhắn nhé.',
  'Gửi {name} số tiền cần tất toán là {amount} — lúc nào tiện chuyển giúp mình nha, cảm ơn nhiều!',
];

async function safeCopyClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback
  }
  return false;
}

/**
 * Sổ nợ Sổ cái Kép & Chia hóa đơn nhóm (thuần Shadow Ledger — 0% cấu hình ngân hàng phức tạp):
 * - Hỗ trợ chia bill theo mọi danh mục & tất toán từng phần vô hạn lần.
 * - Hỗ trợ nhắn nhắc nhẹ lịch sự cho đồng nghiệp / bạn bè qua Copy hoặc Web Share.
 */
export function DebtSplitSection({ vm }: DebtSplitSectionProps) {
  const portalContainer = usePortalContainer();
  const { activeWallets, activeCategories, activeCounterparties, derived, settings } = vm;
  const addEntry = useLedgerStore((s) => s.addEntry);
  const saveAccount = useLedgerStore((s) => s.saveAccount);
  const { formatMoney } = useMoney();

  // State cho Sheet Chia bill / Ghi nợ 1-1
  const [splitSheetOpen, setSplitSheetOpen] = useState(false);
  const [formMode, setFormMode] = useState<'split' | 'single'>('split');
  const [billNote, setBillNote] = useState('');
  const [totalBillStr, setTotalBillStr] = useState('400000');
  const [myShareStr, setMyShareStr] = useState('100000');
  const [splitCategoryId, setSplitCategoryId] = useState('cat_food');
  const [friendsCsv, setFriendsCsv] = useState('Anh Tuấn, Chị Lan');
  const [payWalletId, setPayWalletId] = useState(
    activeWallets[0]?.id ?? 'wallet_vtb'
  );
  const [singleType, setSingleType] = useState<'lent' | 'borrowed'>('lent');
  const [singlePerson, setSinglePerson] = useState('');
  const [singleAmountStr, setSingleAmountStr] = useState('200000');

  // State cho Thu/Trả từng phần (Partial Repayment)
  const [settleTarget, setSettleTarget] = useState<{
    account: LedgerAccount;
    remaining: number;
    direction: 'collect' | 'repay';
  } | null>(null);
  const [settleAmountStr, setSettleAmountStr] = useState('');
  const [settleWalletId, setSettleWalletId] = useState(
    activeWallets[0]?.id ?? 'wallet_vtb'
  );

  // State cho Nhắc nhẹ lịch sự (thuần tin nhắn & chia sẻ)
  const [remindTarget, setRemindTarget] = useState<{
    account: LedgerAccount;
    remaining: number;
  } | null>(null);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const submittingRef = useRef(false);

  const expenseCategories = activeCategories.filter((c) => c.type === 'expense');

  const openBalances = activeCounterparties
    .map((acc) => {
      const bal = derived.accountBalances.get(acc.id) ?? 0;
      return { account: acc, bal };
    })
    .filter((item) => item.bal !== 0);

  const findOrCreateCounterparty = async (
    personName: string,
    type: 'receivable' | 'payable'
  ): Promise<LedgerAccount> => {
    const clean = personName.trim();
    const existing = activeCounterparties.find(
      (a) => a.type === type && a.name.toLowerCase() === clean.toLowerCase()
    );
    if (existing) return existing;

    const acc: LedgerAccount = {
      id: `${type === 'receivable' ? 'recv' : 'pay'}_${uuidv7().slice(0, 8)}`,
      name: clean,
      type,
      color: type === 'receivable' ? '#10B981' : '#F43F5E',
      icon: type === 'receivable' ? '🤝' : '🧾',
      createdAt: Date.now(),
      archivedAt: null,
    };
    await saveAccount(acc);
    return acc;
  };

  const handleSubmitDebtOrSplit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      const nowTs = Date.now();
      const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
      const effectiveWallet = payWalletId || activeWallets[0]?.id || 'wallet_vtb';

      if (formMode === 'single') {
        const amt = Math.round(Number(singleAmountStr));
        if (!singlePerson.trim() || amt <= 0) {
          toast.error('Nhập tên đối tác và số tiền > 0đ');
          return;
        }
        const cp = await findOrCreateCounterparty(
          singlePerson,
          singleType === 'lent' ? 'receivable' : 'payable'
        );
        const entry = buildDebtIssueEntry({
          direction: singleType,
          amount: amt,
          walletAccountId: effectiveWallet,
          counterpartyAccountId: cp.id,
          counterpartyName: cp.name,
          occurredAt: nowTs,
          budgetCycle: cycle,
          clientRequestId: uuidv7(),
          note:
            billNote.trim() ||
            (singleType === 'lent' ? `Cho ${cp.name} vay` : `Vay của ${cp.name}`),
        });
        await addEntry(entry);
        toast.success(
          `Đã ghi bút toán nợ kép với ${cp.name} (${formatMoney(amt)}) — số dư ví đã cân bằng!`
        );
        setSplitSheetOpen(false);
        return;
      }

      const totalBill = Math.round(Number(totalBillStr));
      const myShare = Math.max(0, Math.round(Number(myShareStr) || 0));
      const friendNames = friendsCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      if (totalBill <= myShare || friendNames.length === 0) {
        toast.error('Tổng bill phải lớn hơn phần của bạn và có ít nhất 1 người');
        return;
      }

      const friendsTotal = totalBill - myShare;
      const basePerFriend = Math.floor(friendsTotal / friendNames.length);
      let remainder = friendsTotal - basePerFriend * friendNames.length;

      const friendShares: Array<{
        counterpartyAccountId: string;
        counterpartyName: string;
        amount: number;
      }> = [];

      for (const name of friendNames) {
        const cp = await findOrCreateCounterparty(name, 'receivable');
        const share = basePerFriend + (remainder > 0 ? 1 : 0);
        if (remainder > 0) remainder -= 1;
        friendShares.push({
          counterpartyAccountId: cp.id,
          counterpartyName: cp.name,
          amount: share,
        });
      }

      const entry = buildSplitBillEntry({
        walletAccountId: effectiveWallet,
        categoryAccountId: splitCategoryId,
        behavior: 'discretionary',
        myShare,
        friendShares,
        occurredAt: nowTs,
        budgetCycle: cycle,
        clientRequestId: uuidv7(),
        note: billNote.trim() || 'Chia hóa đơn nhóm',
      });

      await addEntry(entry);
      toast.success(
        `Đã tạo 1 bút toán chia bill chuẩn kép (${friendShares.length} người)!`
      );
      setSplitSheetOpen(false);
    } finally {
      submittingRef.current = false;
    }
  };

  const handleConfirmPartialSettle = async () => {
    if (!settleTarget || submittingRef.current) return;
    const amt = Math.round(Number(settleAmountStr));
    if (amt <= 0) {
      toast.error('Số tiền tất toán phải lớn hơn 0đ');
      return;
    }

    submittingRef.current = true;
    try {
      const nowTs = Date.now();
      const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
      const entry = buildDebtSettleEntry({
        direction: settleTarget.direction,
        amount: amt,
        walletAccountId: settleWalletId || activeWallets[0]?.id || 'wallet_vtb',
        counterpartyAccountId: settleTarget.account.id,
        counterpartyName: settleTarget.account.name,
        occurredAt: nowTs,
        budgetCycle: cycle,
        clientRequestId: uuidv7(),
        note:
          settleTarget.direction === 'collect'
            ? `${settleTarget.account.name} trả nợ`
            : `Trả nợ ${settleTarget.account.name}`,
      });

      await addEntry(entry);
      if (amt >= settleTarget.remaining) {
        confetti({ particleCount: 45, spread: 55, origin: { y: 0.75 } });
        toast.success(
          `🎉 Đã tất toán xong công nợ với ${settleTarget.account.name}!`
        );
      } else {
        toast.success(
          `Đã ghi nhận trả từng phần ${formatMoney(amt)} (còn ${formatMoney(
            settleTarget.remaining - amt
          )})`
        );
      }
      setSettleTarget(null);
    } finally {
      submittingRef.current = false;
    }
  };

  const renderedQuote = remindTarget
    ? POLITE_REMINDERS[quoteIdx]
        .replace('{amount}', formatMoney(remindTarget.remaining))
        .replace('{name}', remindTarget.account.name)
    : '';

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandCoins size={19} weight="duotone" className="text-tone-emerald" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Sổ nợ Sổ cái Kép &amp; Chia bill nhóm
            </h2>
            <p className="text-[11px] text-text-dim">
              Theo dõi tiền ứng hộ đồng nghiệp &amp; trả nợ từng phần không lệch ví
            </p>
          </div>
        </div>

        <Button
          size="sm"
          className="shrink-0 whitespace-nowrap"
          onClick={() => setSplitSheetOpen(true)}
        >
          <UsersThree size={15} weight="bold" />
          Chia tiền
        </Button>
      </div>

      {openBalances.length === 0 ? (
        <p className="text-xs text-text-sub py-2 text-center">
          Hiện không còn dư nợ tồn đọng nào.
        </p>
      ) : (
        <div className="space-y-2">
          {openBalances.map(({ account, bal }) => {
            const isFriendOwesMe = bal > 0;
            const remain = Math.abs(bal);
            return (
              <div
                key={account.id}
                className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={cn(
                        'inline-block rounded-md px-1.5 py-0.5 text-[11px] font-bold mb-1',
                        isFriendOwesMe
                          ? 'bg-emerald-500/15 text-tone-emerald'
                          : 'bg-rose-500/15 text-tone-rose'
                      )}
                    >
                      {isFriendOwesMe
                        ? 'Phải thu (Họ nợ mình)'
                        : 'Phải trả (Mình nợ họ)'}
                    </span>
                    <p className="text-xs font-extrabold text-text-main truncate">
                      {account.name}
                    </p>
                  </div>

                  <MoneyDisplay
                    amount={remain}
                    className={cn(
                      'text-sm font-extrabold shrink-0',
                      isFriendOwesMe ? 'text-tone-emerald' : 'text-tone-rose'
                    )}
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1 border-t border-subtle-border">
                  {isFriendOwesMe && (
                    <button
                      type="button"
                      onClick={() =>
                        setRemindTarget({ account, remaining: remain })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1.5 text-[11px] font-bold text-tone-indigo cursor-pointer"
                    >
                      <ChatText size={14} weight="bold" />
                      Nhắc nhẹ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSettleTarget({
                        account,
                        remaining: remain,
                        direction: isFriendOwesMe ? 'collect' : 'repay',
                      });
                      setSettleAmountStr(String(remain));
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-tone-emerald cursor-pointer"
                  >
                    <CheckCircle size={14} weight="fill" />
                    {isFriendOwesMe
                      ? 'Thu nợ / Từng phần'
                      : 'Trả nợ / Từng phần'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SHEET 1: THU / TRẢ NỢ TỪNG PHẦN */}
      <Drawer.Root
        open={Boolean(settleTarget)}
        onOpenChange={(o) => !o && setSettleTarget(null)}
        shouldScaleBackground={!portalContainer}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3 outline-none">
            <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <Drawer.Title className="text-base font-extrabold text-text-main">
              {settleTarget?.direction === 'collect'
                ? `Thu nợ từ ${settleTarget.account.name}`
                : `Trả nợ cho ${settleTarget?.account.name}`}
            </Drawer.Title>
            <Drawer.Description className="text-xs text-text-sub">
              Dư nợ hiện tại:{' '}
              <MoneyDisplay
                amount={settleTarget?.remaining ?? 0}
                className="font-bold text-text-main"
              />
              . Bạn có thể nhập số tiền nhỏ hơn để trả góp nhiều lần.
            </Drawer.Description>

            <input
              type="number"
              inputMode="numeric"
              value={settleAmountStr}
              onChange={(e) => setSettleAmountStr(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-lg font-extrabold tabular-money text-text-main"
            />

            <select
              value={settleWalletId}
              onChange={(e) => setSettleWalletId(e.target.value)}
              className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold text-text-main"
            >
              {activeWallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.icon} {w.name}
                </option>
              ))}
            </select>

            <Button
              size="lg"
              className="w-full"
              onClick={() => void handleConfirmPartialSettle()}
            >
              Xác nhận bút toán tất toán
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* SHEET 2: LỜI NHẮC NHẸ LỊCH SỰ (KHÔNG NHỒI QR/STK PHỨC TẠP) */}
      <Drawer.Root
        open={Boolean(remindTarget)}
        onOpenChange={(o) => !o && setRemindTarget(null)}
        shouldScaleBackground={!portalContainer}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3 outline-none">
            <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="flex items-center justify-between">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Nhắc nhẹ công nợ
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Chọn mẫu tin nhắn nhắc nhẹ lịch sự để sao chép hoặc chia sẻ qua Zalo/Tin nhắn
              </Drawer.Description>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setRemindTarget(null)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {remindTarget && (
              <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-text-sub">
                    {remindTarget.account.name}
                  </span>
                  <MoneyDisplay
                    amount={remindTarget.remaining}
                    className="font-extrabold text-tone-emerald"
                  />
                </div>
                <p className="text-xs leading-relaxed text-text-main bg-card-bg border border-subtle-border rounded-xl p-3">
                  &ldquo;{renderedQuote}&rdquo;
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-text-sub">Chọn mẫu câu:</span>
              <div className="flex gap-1.5">
                {POLITE_REMINDERS.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setQuoteIdx(i)}
                    className={cn(
                      'w-8 h-8 rounded-lg text-xs font-bold cursor-pointer',
                      quoteIdx === i
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-elevated-bg text-text-sub'
                    )}
                  >
                    #{i + 1}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={async () => {
                  const ok = await safeCopyClipboard(renderedQuote);
                  toast[ok ? 'success' : 'info'](
                    ok ? 'Đã sao chép lời nhắn!' : renderedQuote
                  );
                }}
              >
                <Copy size={16} weight="bold" />
                Sao chép
              </Button>
              <Button
                onClick={async () => {
                  if (navigator.share) {
                    try {
                      await navigator.share({
                        title: 'Nhắc nhẹ từ VibeVí',
                        text: renderedQuote,
                      });
                      return;
                    } catch {
                      // Fallback
                    }
                  }
                  const ok = await safeCopyClipboard(renderedQuote);
                  toast[ok ? 'success' : 'info'](
                    ok ? 'Đã sao chép để gửi Zalo/Tin nhắn!' : renderedQuote
                  );
                }}
              >
                <ShareNetwork size={16} weight="bold" />
                Chia sẻ
              </Button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* SHEET 3: CHIA HÓA ĐƠN NHÓM / GHI NỢ 1-1 */}
      <Drawer.Root
        open={splitSheetOpen}
        onOpenChange={setSplitSheetOpen}
        shouldScaleBackground={!portalContainer}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
            <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="px-4 pb-2.5 flex items-center justify-between border-b border-subtle-border">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Chia bill nhóm &amp; Ghi nợ kép
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Tạo bút toán chia hóa đơn nhóm với danh mục tùy chọn hoặc ghi nợ 1-1 cân bằng ví
              </Drawer.Description>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setSplitSheetOpen(false)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto no-scrollbar space-y-3 pb-[calc(var(--safe-bottom)+16px)]">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-elevated-bg">
                <button
                  type="button"
                  onClick={() => setFormMode('split')}
                  className={cn(
                    'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                    formMode === 'split'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-text-sub'
                  )}
                >
                  Chia bill nhóm
                </button>
                <button
                  type="button"
                  onClick={() => setFormMode('single')}
                  className={cn(
                    'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                    formMode === 'single'
                      ? 'bg-indigo-500 text-white'
                      : 'text-text-sub'
                  )}
                >
                  Ghi nợ 1-1
                </button>
              </div>

              {formMode === 'split' ? (
                <>
                  <input
                    type="text"
                    value={billNote}
                    onChange={(e) => setBillNote(e.target.value)}
                    placeholder="Nội dung (VD: Ăn trưa nhóm phòng, Lẩu cuối tuần...)"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Tổng bill bạn trả
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={totalBillStr}
                        onChange={(e) => setTotalBillStr(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Phần của bạn
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={myShareStr}
                        onChange={(e) => setMyShareStr(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-tone-emerald"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={splitCategoryId}
                      onChange={(e) => setSplitCategoryId(e.target.value)}
                      className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-base font-semibold text-text-main"
                    >
                      {expenseCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {c.name.split(' & ')[0]}
                        </option>
                      ))}
                    </select>

                    <select
                      value={payWalletId}
                      onChange={(e) => setPayWalletId(e.target.value)}
                      className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-base font-semibold text-text-main"
                    >
                      {activeWallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.icon} {w.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="text"
                    value={friendsCsv}
                    onChange={(e) => setFriendsCsv(e.target.value)}
                    placeholder="Tên các người tham gia (ngăn bằng dấu phẩy)"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main"
                  />
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSingleType('lent')}
                      className={cn(
                        'min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer',
                        singleType === 'lent'
                          ? 'border-emerald-500 bg-emerald-500/15 text-tone-emerald'
                          : 'border-subtle-border bg-elevated-bg text-text-sub'
                      )}
                    >
                      Cho vay / Ứng hộ (Ví giảm)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSingleType('borrowed')}
                      className={cn(
                        'min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer',
                        singleType === 'borrowed'
                          ? 'border-rose-500 bg-rose-500/15 text-tone-rose'
                          : 'border-subtle-border bg-elevated-bg text-text-sub'
                      )}
                    >
                      Mình đi vay (Ví tăng)
                    </button>
                  </div>

                  <input
                    type="text"
                    value={singlePerson}
                    onChange={(e) => setSinglePerson(e.target.value)}
                    placeholder="Tên người liên quan"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main"
                  />

                  <input
                    type="number"
                    inputMode="numeric"
                    value={singleAmountStr}
                    onChange={(e) => setSingleAmountStr(e.target.value)}
                    placeholder="Số tiền VND"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
                  />

                  <select
                    value={payWalletId}
                    onChange={(e) => setPayWalletId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-semibold text-text-main"
                  >
                    {activeWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={billNote}
                    onChange={(e) => setBillNote(e.target.value)}
                    placeholder="Ghi chú khoản nợ (tùy chọn)"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main"
                  />
                </>
              )}

              <Button
                size="lg"
                className="w-full"
                onClick={() => void handleSubmitDebtOrSplit()}
              >
                Ghi bút toán Sổ cái Kép
              </Button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
