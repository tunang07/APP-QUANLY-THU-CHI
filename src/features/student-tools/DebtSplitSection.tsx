import { useState } from 'react';
import {
  CheckCircle,
  Copy,
  HandCoins,
  Plus,
  QrCode,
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
import {
  buildVerifiedVietQrPayload,
  VIETNAM_BANK_REGISTRY,
} from '@/db/v2/presets';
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

const FUNNY_REMINDERS = [
  'Cứu đói cuối kỳ, cho mình xin lại {amount} vụ "{note}" nha bro 🥺🍜',
  'Tinh tinh! Ví đang thở oxy, truyền gấp {amount} tiền "{note}" nhé người đẹp ✨',
  'Nhắc nhẹ tình thương mến thương khoản {amount} ({note}) kẻo trôi tin nhắn nè 💸',
  'Đầu tư cho tình bạn bền vững bằng cách hoàn lại {amount} ({note}) nha 😂',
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

export function DebtSplitSection({ vm }: DebtSplitSectionProps) {
  const portalContainer = usePortalContainer();
  const { activeWallets, activeCategories, activeCounterparties, derived, settings } = vm;
  const addEntry = useLedgerStore((s) => s.addEntry);
  const saveAccount = useLedgerStore((s) => s.saveAccount);
  const updateSettings = useLedgerStore((s) => s.updateSettings);
  const { formatMoney } = useMoney();

  // State cho Sheet Chia bill / Ghi nợ 1-1
  const [splitSheetOpen, setSplitSheetOpen] = useState(false);
  const [formMode, setFormMode] = useState<'split' | 'single'>('split');
  const [billNote, setBillNote] = useState('');
  const [totalBillStr, setTotalBillStr] = useState('400000');
  const [myShareStr, setMyShareStr] = useState('100000');
  const [splitCategoryId, setSplitCategoryId] = useState('cat_food');
  const [friendsCsv, setFriendsCsv] = useState('Minh, Hương, Nam');
  const [payWalletId, setPayWalletId] = useState(
    activeWallets[0]?.id ?? 'wallet_mb'
  );
  const [singleType, setSingleType] = useState<'lent' | 'borrowed'>('lent');
  const [singlePerson, setSinglePerson] = useState('');
  const [singleAmountStr, setSingleAmountStr] = useState('100000');

  // State cho Thu/Trả từng phần (Partial Repayment — trị P1-7!)
  const [settleTarget, setSettleTarget] = useState<{
    account: LedgerAccount;
    remaining: number;
    direction: 'collect' | 'repay';
  } | null>(null);
  const [settleAmountStr, setSettleAmountStr] = useState('');
  const [settleWalletId, setSettleWalletId] = useState(
    activeWallets[0]?.id ?? 'wallet_momo'
  );

  // State cho Thẻ nhắc nợ VietQR (Chế độ Minh họa có Watermark HOẶC STK thật kiểm chứng EMVCo CRC-16)
  const [qrTarget, setQrTarget] = useState<{
    account: LedgerAccount;
    remaining: number;
  } | null>(null);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [bankId, setBankId] = useState(settings.vietQrConfig?.bankId ?? 'MB');
  const [accountNo, setAccountNo] = useState(
    settings.vietQrConfig?.accountNo ?? ''
  );
  const [accountName, setAccountName] = useState(
    settings.vietQrConfig?.accountName ?? settings.userName.toUpperCase()
  );

  const expenseCategories = activeCategories.filter((c) => c.type === 'expense');

  // Danh sách đối tác đang còn dư nợ khác 0 (tự động suy ra từ Sổ cái Kép — 0% lệch!)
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
    const nowTs = Date.now();
    const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);

    if (formMode === 'single') {
      const amt = Math.round(Number(singleAmountStr));
      if (!singlePerson.trim() || amt <= 0) {
        toast.error('Nhập tên bạn bè và số tiền > 0đ');
        return;
      }
      const cp = await findOrCreateCounterparty(
        singlePerson,
        singleType === 'lent' ? 'receivable' : 'payable'
      );
      const entry = buildDebtIssueEntry({
        direction: singleType,
        amount: amt,
        walletAccountId: payWalletId,
        counterpartyAccountId: cp.id,
        counterpartyName: cp.name,
        occurredAt: nowTs,
        budgetCycle: cycle,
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

    // Chế độ Chia hóa đơn nhóm: 1 LedgerEntry đa bút toán với DANH MỤC TỰ CHỌN!
    const totalBill = Math.round(Number(totalBillStr));
    const myShare = Math.max(0, Math.round(Number(myShareStr) || 0));
    const friendNames = friendsCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (totalBill <= myShare || friendNames.length === 0) {
      toast.error('Tổng bill phải lớn hơn phần của bạn và có ít nhất 1 người bạn');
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
      walletAccountId: payWalletId,
      categoryAccountId: splitCategoryId,
      behavior: 'discretionary',
      myShare,
      friendShares,
      occurredAt: nowTs,
      budgetCycle: cycle,
      note: billNote.trim() || 'Chia hóa đơn nhóm',
    });

    await addEntry(entry);
    toast.success(
      `Đã tạo 1 bút toán chia bill chuẩn kép (${friendShares.length} người bạn)!`
    );
    setSplitSheetOpen(false);
  };

  const handleConfirmPartialSettle = async () => {
    if (!settleTarget) return;
    const amt = Math.round(Number(settleAmountStr));
    if (amt <= 0) {
      toast.error('Số tiền tất toán phải lớn hơn 0đ');
      return;
    }

    const nowTs = Date.now();
    const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
    const entry = buildDebtSettleEntry({
      direction: settleTarget.direction,
      amount: amt,
      walletAccountId: settleWalletId,
      counterpartyAccountId: settleTarget.account.id,
      counterpartyName: settleTarget.account.name,
      occurredAt: nowTs,
      budgetCycle: cycle,
      note:
        settleTarget.direction === 'collect'
          ? `${settleTarget.account.name} trả nợ`
          : `Trả nợ ${settleTarget.account.name}`,
    });

    await addEntry(entry);
    if (amt >= settleTarget.remaining) {
      confetti({ particleCount: 45, spread: 55, origin: { y: 0.75 } });
      toast.success(`🎉 Đã tất toán xong công nợ với ${settleTarget.account.name}!`);
    } else {
      toast.success(
        `Đã ghi nhận trả từng phần ${formatMoney(amt)} (còn ${formatMoney(
          settleTarget.remaining - amt
        )})`
      );
    }
    setSettleTarget(null);
  };

  const bankPreset = VIETNAM_BANK_REGISTRY.find((b) => b.code === bankId);
  const hasRealConfig =
    Boolean(settings.vietQrConfig?.accountNo) &&
    !settings.vietQrConfig?.isDemoMode;

  const emvValidation = buildVerifiedVietQrPayload({
    bankBin: bankPreset?.bin ?? '',
    accountNo: settings.vietQrConfig?.accountNo ?? '',
    amount: qrTarget?.remaining ?? 0,
    addInfo: qrTarget ? `Tra no ${qrTarget.account.name}` : '',
  });

  const handleSaveRealVietQr = async () => {
    const check = buildVerifiedVietQrPayload({
      bankBin: bankPreset?.bin ?? '',
      accountNo: accountNo.trim(),
      amount: 10_000,
      addInfo: 'TEST',
    });
    if (!check.isValid) {
      toast.error('Số tài khoản hoặc mã BIN ngân hàng không đúng chuẩn EMVCo (4–20 ký tự)');
      return;
    }
    await updateSettings({
      vietQrConfig: {
        bankId,
        bankBin: bankPreset?.bin,
        accountNo: accountNo.trim(),
        accountName: accountName.trim().toUpperCase(),
        isDemoMode: false,
      },
    });
    toast.success(`Đã lưu & xác thực CRC-16 (${check.crc}) cho tài khoản ${bankId}!`);
  };

  const renderedQuote = qrTarget
    ? FUNNY_REMINDERS[quoteIdx]
        .replace('{amount}', formatMoney(qrTarget.remaining))
        .replace('{note}', qrTarget.account.name)
    : '';

  const realQrUrl =
    qrTarget && hasRealConfig && emvValidation.isValid
      ? `https://img.vietqr.io/image/${encodeURIComponent(
          settings.vietQrConfig!.bankId
        )}-${encodeURIComponent(
          settings.vietQrConfig!.accountNo
        )}-compact2.png?amount=${qrTarget.remaining}&addInfo=${encodeURIComponent(
          `Tra no ${qrTarget.account.name}`
        )}&accountName=${encodeURIComponent(settings.vietQrConfig!.accountName)}`
      : '';

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandCoins size={19} weight="duotone" className="text-tone-emerald" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Sổ nợ Sổ cái Kép &amp; VietQR
            </h2>
            <p className="text-[11px] text-text-dim">
              Hỗ trợ chia bill mọi danh mục &amp; trả nợ từng phần vô hạn lần
            </p>
          </div>
        </div>

        <Button size="sm" onClick={() => setSplitSheetOpen(true)}>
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
                      {isFriendOwesMe ? 'Phải thu (Bạn nợ mình)' : 'Phải trả (Mình nợ bạn)'}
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
                      onClick={() => setQrTarget({ account, remaining: remain })}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1.5 text-[11px] font-bold text-tone-indigo cursor-pointer"
                    >
                      <QrCode size={14} weight="bold" />
                      Thẻ QR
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
                    {isFriendOwesMe ? 'Thu nợ / Từng phần' : 'Trả nợ / Từng phần'}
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
              className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-sm font-bold text-text-main"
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

      {/* SHEET 2: THẺ VIETQR (AN TOÀN FAIL-CLOSED + MINH HỌA CÓ WATERMARK RÕ RÀNG) */}
      <Drawer.Root
        open={Boolean(qrTarget)}
        onOpenChange={(o) => !o && setQrTarget(null)}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
            <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="px-4 pb-2.5 flex items-center justify-between border-b border-subtle-border">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Thẻ nhắc nợ VietQR
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Xem minh họa thẻ nhắc nợ hoặc cấu hình tài khoản ngân hàng thực có xác thực EMVCo CRC-16
              </Drawer.Description>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setQrTarget(null)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto no-scrollbar space-y-3 pb-[calc(var(--safe-bottom)+16px)]">
              {qrTarget && (
                <div className="rounded-[24px] p-4 bg-gradient-to-br from-indigo-950 via-zinc-900 to-emerald-950 border border-white/15 text-white space-y-3 text-center shadow-xl">
                  <span className="inline-block rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-0.5 text-[11px] font-extrabold text-emerald-300">
                    {hasRealConfig
                      ? `VietQR Xác thực CRC-16 (${emvValidation.crc})`
                      : '🎨 CHẾ ĐỘ MINH HỌA (CHƯA GẮN STK THẬT)'}
                  </span>

                  <p className="text-xs leading-relaxed text-zinc-200 italic px-2">
                    &ldquo;{renderedQuote}&rdquo;
                  </p>

                  {hasRealConfig && realQrUrl ? (
                    <div className="bg-white rounded-2xl p-2.5 mx-auto max-w-[215px]">
                      <img
                        src={realQrUrl}
                        alt="Mã VietQR chuyển khoản"
                        className="w-full h-auto rounded-xl"
                      />
                    </div>
                  ) : (
                    <div className="mx-auto max-w-[215px] rounded-2xl bg-white/10 border border-dashed border-amber-400/60 p-5 space-y-1.5">
                      <QrCode size={68} weight="duotone" className="mx-auto text-amber-300" />
                      <p className="text-[11px] font-extrabold text-amber-300">
                        KHUNG QR MINH HỌA
                      </p>
                      <p className="text-[11px] text-zinc-300">
                        Không chứa STK giả để tránh chuyển nhầm tiền cho người lạ. Nhập STK của bạn ở dưới nếu muốn quét thật.
                      </p>
                    </div>
                  )}

                  <MoneyDisplay
                    amount={qrTarget.remaining}
                    className="text-lg font-extrabold text-emerald-400"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-text-sub">
                  Câu nhắc hài hước:
                </span>
                <div className="flex gap-1">
                  {FUNNY_REMINDERS.map((_, i) => (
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

              <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2">
                <p className="text-[11px] font-bold text-text-sub">
                  Gắn STK thật của bạn (Tùy chọn • Kiểm tra BIN + CRC-16)
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={bankId}
                    onChange={(e) => setBankId(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-2 text-xs font-bold text-text-main"
                  >
                    {VIETNAM_BANK_REGISTRY.filter((b) => b.vietQrSupported).map(
                      (b) => (
                        <option key={b.code} value={b.code}>
                          {b.code}
                        </option>
                      )
                    )}
                  </select>
                  <input
                    type="text"
                    value={accountNo}
                    onChange={(e) => setAccountNo(e.target.value)}
                    placeholder="Số tài khoản thật"
                    className="col-span-2 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-sm font-bold tabular-money text-text-main"
                  />
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="TÊN CHỦ TÀI KHOẢN"
                    className="flex-1 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-sm uppercase text-text-main"
                  />
                  <Button size="sm" variant="secondary" onClick={() => void handleSaveRealVietQr()}>
                    Lưu TK
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  onClick={async () => {
                    const ok = await safeCopyClipboard(renderedQuote);
                    toast[ok ? 'success' : 'info'](
                      ok ? 'Đã chép câu nhắc!' : renderedQuote
                    );
                  }}
                >
                  <Copy size={16} weight="bold" />
                  Chép lời nhắn
                </Button>
                <Button
                  onClick={async () => {
                    const text = hasRealConfig
                      ? `${renderedQuote}\n👉 ${realQrUrl}`
                      : renderedQuote;
                    if (navigator.share) {
                      try {
                        await navigator.share({ title: 'Nhắc nhẹ từ VibeVí', text });
                        return;
                      } catch {
                        // Fallback
                      }
                    }
                    const ok = await safeCopyClipboard(text);
                    toast[ok ? 'success' : 'info'](
                      ok ? 'Đã chép nội dung để gửi Zalo!' : text
                    );
                  }}
                >
                  <ShareNetwork size={16} weight="bold" />
                  Chia sẻ
                </Button>
              </div>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* SHEET 3: CHIA HÓA ĐƠN NHÓM / GHI NỢ 1-1 */}
      <Drawer.Root open={splitSheetOpen} onOpenChange={setSplitSheetOpen}>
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
                    placeholder="Nội dung (VD: Vé phim CGV, Lẩu nướng...)"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-text-main"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Tổng bill bạn trả
                      </label>
                      <input
                        type="number"
                        value={totalBillStr}
                        onChange={(e) => setTotalBillStr(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 font-bold tabular-money text-text-main"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Phần của bạn
                      </label>
                      <input
                        type="number"
                        value={myShareStr}
                        onChange={(e) => setMyShareStr(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 font-bold tabular-money text-tone-emerald"
                      />
                    </div>
                  </div>

                  {/* Chọn danh mục cho phần của mình (trị lỗi gán cứng cat_food P1-7!) */}
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={splitCategoryId}
                      onChange={(e) => setSplitCategoryId(e.target.value)}
                      className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-sm font-semibold text-text-main"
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
                      className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-sm font-semibold text-text-main"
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
                    placeholder="Tên các bạn nợ (ngăn bằng dấu phẩy)"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-text-main"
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
                      Cho bạn vay (Ví giảm)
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
                    placeholder="Tên bạn bè"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-text-main"
                  />

                  <input
                    type="number"
                    value={singleAmountStr}
                    onChange={(e) => setSingleAmountStr(e.target.value)}
                    placeholder="Số tiền VND"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 font-bold tabular-money text-text-main"
                  />

                  <select
                    value={payWalletId}
                    onChange={(e) => setPayWalletId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-sm font-semibold text-text-main"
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
                    placeholder="Lý do (VD: Ứng tiền điện)"
                    className="w-full min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-text-main"
                  />
                </>
              )}

              <Button
                size="lg"
                className="w-full"
                onClick={() => void handleSubmitDebtOrSplit()}
              >
                <Plus size={17} weight="bold" />
                {formMode === 'split' ? 'Tách bill chuẩn Kép' : 'Ghi sổ nợ chuẩn Kép'}
              </Button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
