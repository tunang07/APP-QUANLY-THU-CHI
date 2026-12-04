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
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { addTransactionAtomic, db } from '@/db';
import { VIETNAM_BANK_PRESETS } from '@/db/defaults';
import type { DebtRecord, UserSettings, Wallet } from '@/db/schema';
import { formatVND } from '@/lib/finance/formatVND';
import { cn } from '@/lib/utils';

interface DebtSplitSectionProps {
  debts: DebtRecord[];
  wallets: Wallet[];
  settings: UserSettings;
  privacyMode: boolean;
}

const FUNNY_REMINDERS = [
  'Cứu đói cuối tháng, cho mình xin lại {amount} vụ "{note}" nha bro 🥺🍜',
  'Tinh tinh! Ví đang thở oxy, truyền gấp {amount} tiền "{note}" nhé người đẹp ✨',
  'Nhắc nhẹ tình thương mến thương khoản {amount} ({note}) kẻo trôi tin nhắn nè 💸',
  'Đầu tư cho tình bạn bền vững bằng cách quét nhẹ mã QR {amount} ({note}) nha 😂',
];

export function DebtSplitSection({
  debts,
  wallets,
  settings,
  privacyMode,
}: DebtSplitSectionProps) {
  const [qrDebt, setQrDebt] = useState<DebtRecord | null>(null);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [splitSheetOpen, setSplitSheetOpen] = useState(false);

  // Cấu hình VietQR nhanh
  const [bankId, setBankId] = useState(
    settings.vietQrConfig?.bankId ?? 'MB'
  );
  const [accountNo, setAccountNo] = useState(
    settings.vietQrConfig?.accountNo ?? '0987654321'
  );
  const [accountName, setAccountName] = useState(
    settings.vietQrConfig?.accountName ?? 'NGUYEN VAN A'
  );

  // Form Chia hóa đơn nhóm / Thêm nợ
  const [formMode, setFormMode] = useState<'split' | 'single'>('split');
  const [billNote, setBillNote] = useState('');
  const [totalBillStr, setTotalBillStr] = useState('400000');
  const [myShareStr, setMyShareStr] = useState('100000');
  const [friendsCsv, setFriendsCsv] = useState('Minh, Hương, Nam');
  const [payWalletId, setPayWalletId] = useState(
    wallets[0]?.id ?? 'wallet_mb'
  );
  const [singleType, setSingleType] = useState<'lent' | 'borrowed'>('lent');
  const [singlePerson, setSinglePerson] = useState('');
  const [singleAmountStr, setSingleAmountStr] = useState('50000');

  const activeDebts = debts.filter((d) => d.status !== 'paid');

  const handleSaveVietQrConfig = async () => {
    await db.settings.update('default', {
      vietQrConfig: {
        bankId: bankId.trim().toUpperCase(),
        accountNo: accountNo.trim(),
        accountName: accountName.trim().toUpperCase(),
      },
    });
    toast.success('Đã lưu số tài khoản VietQR của bạn!');
  };

  const handleSettleDebt = async (debt: DebtRecord) => {
    const remaining = Math.max(0, debt.amount - debt.paidAmount);
    const targetWallet = debt.walletId ?? wallets[0]?.id;

    await db.debts.update(debt.id, {
      paidAmount: debt.amount,
      status: 'paid',
    });

    if (targetWallet && remaining > 0) {
      await addTransactionAtomic({
        type: debt.type === 'lent' ? 'income' : 'expense',
        amount: remaining,
        walletId: targetWallet,
        categoryId: debt.type === 'lent' ? 'cat_other_inc' : 'cat_other_exp',
        note:
          debt.type === 'lent'
            ? `${debt.personName} trả nợ: ${debt.note}`
            : `Trả nợ ${debt.personName}: ${debt.note}`,
        date: Date.now(),
        isDebtSettlement: true,
        relatedDebtId: debt.id,
      });
    }

    confetti({ particleCount: 45, spread: 55, origin: { y: 0.75 } });
    toast.success(
      debt.type === 'lent'
        ? `Đã nhận ${formatVND(remaining)} từ ${debt.personName} & cộng vào ví!`
        : `Đã tất toán ${formatVND(remaining)} cho ${debt.personName}!`
    );
  };

  const handleCreateSplitOrSingle = async () => {
    const now = Date.now();

    if (formMode === 'single') {
      const amt = Math.round(Number(singleAmountStr));
      if (!singlePerson.trim() || amt <= 0) {
        toast.error('Nhập tên bạn bè và số tiền hợp lệ');
        return;
      }
      await db.debts.put({
        id: `debt_${now}`,
        personName: singlePerson.trim(),
        type: singleType,
        amount: amt,
        paidAmount: 0,
        note: billNote.trim() || 'Khoản nợ bạn bè',
        walletId: payWalletId,
        status: 'unpaid',
        createdAt: now,
      });
      toast.success(`Đã ghi sổ nợ với ${singlePerson.trim()}`);
      setSplitSheetOpen(false);
      return;
    }

    // Chế độ Chia tiền nhóm: Trả hộ nhóm bạn -> trừ đúng ví, chỉ ghi phần của mình vào Chi tiêu ăn uống!
    const totalBill = Math.round(Number(totalBillStr));
    const myShare = Math.round(Number(myShareStr));
    const friendNames = friendsCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (totalBill <= 0 || friendNames.length === 0 || totalBill <= myShare) {
      toast.error('Tổng hóa đơn phải lớn hơn phần của bạn và có ít nhất 1 người bạn');
      return;
    }

    const friendsTotal = totalBill - myShare;
    const perFriend = Math.round(friendsTotal / friendNames.length);
    const title = billNote.trim() || 'Đi ăn nhóm';

    if (myShare > 0) {
      await addTransactionAtomic({
        type: 'expense',
        amount: myShare,
        walletId: payWalletId,
        categoryId: 'cat_food',
        note: `${title} (Phần của mình)`,
        tags: ['#chiatien'],
        date: now,
      });
    }

    await addTransactionAtomic({
      type: 'expense',
      amount: friendsTotal,
      walletId: payWalletId,
      categoryId: 'cat_other_exp',
      note: `Ứng hộ nhóm (${friendNames.join(', ')}): ${title}`,
      tags: ['#ungho'],
      date: now + 1,
      isDebtSettlement: true,
    });

    const newDebts: DebtRecord[] = friendNames.map((name, idx) => ({
      id: `debt_${now}_${idx}`,
      personName: name,
      type: 'lent',
      amount: perFriend,
      paidAmount: 0,
      note: title,
      walletId: payWalletId,
      status: 'unpaid',
      createdAt: now + idx,
    }));

    await db.debts.bulkPut(newDebts);
    toast.success(
      `Đã chia đơn! Tạo ${friendNames.length} khoản phải thu (${formatVND(perFriend)}/người)`
    );
    setSplitSheetOpen(false);
  };

  // URL ảnh VietQR chính thức miễn phí (không cần API key)
  const remainingQrAmount = qrDebt
    ? Math.max(0, qrDebt.amount - qrDebt.paidAmount)
    : 0;
  const cleanTransferInfo = qrDebt
    ? `Tra tien ${qrDebt.note}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .slice(0, 45)
    : '';

  const vietQrUrl = qrDebt
    ? `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNo)}-compact2.png?amount=${remainingQrAmount}&addInfo=${encodeURIComponent(cleanTransferInfo)}&accountName=${encodeURIComponent(accountName)}`
    : '';

  const renderedQuote = qrDebt
    ? FUNNY_REMINDERS[quoteIdx]
        .replace('{amount}', formatVND(remainingQrAmount))
        .replace('{note}', qrDebt.note)
    : '';

  const handleShareReminder = async () => {
    if (!qrDebt) return;
    const shareText = `${renderedQuote}\n👉 STK: ${accountNo} (${bankId} - ${accountName})\n👉 Mã QR chuyển nhanh: ${vietQrUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Nhắc nhẹ từ VibeVí`,
          text: shareText,
          url: vietQrUrl,
        });
        return;
      } catch {
        // Fallback sang copy clipboard nếu người dùng đóng hộp share
      }
    }

    await navigator.clipboard.writeText(shareText);
    toast.success('Đã chép lời nhắc + link VietQR để dán qua Zalo/Messenger!');
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandCoins size={19} weight="duotone" className="text-emerald-500" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Sổ nợ &amp; Đòi nợ tinh tế VietQR
            </h2>
            <p className="text-[11px] text-text-dim">
              Chia hóa đơn đi ăn chung &amp; tạo thẻ QR điền sẵn số tiền
            </p>
          </div>
        </div>

        <Button
          size="sm"
          onClick={() => setSplitSheetOpen(true)}
        >
          <UsersThree size={15} weight="bold" />
          Chia tiền
        </Button>
      </div>

      {activeDebts.length === 0 ? (
        <p className="text-xs text-text-sub py-2 text-center">
          Tuyệt vời! Hiện không có khoản nợ tồn đọng nào với bạn bè.
        </p>
      ) : (
        <div className="space-y-2">
          {activeDebts.map((debt) => {
            const remain = Math.max(0, debt.amount - debt.paidAmount);
            const isLent = debt.type === 'lent';

            return (
              <div
                key={debt.id}
                className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={cn(
                        'inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold mb-1',
                        isLent
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : 'bg-rose-500/15 text-rose-500'
                      )}
                    >
                      {isLent ? 'Bạn nợ mình' : 'Mình nợ bạn'}
                    </span>
                    <p className="text-xs font-extrabold text-text-main truncate">
                      {debt.personName}
                    </p>
                    <p className="text-[11px] text-text-sub truncate">
                      {debt.note}
                    </p>
                  </div>

                  <AmountDisplay
                    amount={remain}
                    privacyMode={privacyMode}
                    className={cn(
                      'text-sm font-extrabold shrink-0',
                      isLent ? 'text-emerald-500' : 'text-rose-500'
                    )}
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1 border-t border-subtle-border">
                  {isLent && (
                    <button
                      type="button"
                      onClick={() => setQrDebt(debt)}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1.5 text-[11px] font-bold text-indigo-400 cursor-pointer"
                    >
                      <QrCode size={14} weight="bold" />
                      Tạo thẻ nhắc nợ QR
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSettleDebt(debt)}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-emerald-500 cursor-pointer"
                  >
                    <CheckCircle size={14} weight="fill" />
                    {isLent ? 'Đã nhận tiền' : 'Đã trả xong'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SHEET 1: TẠO THẺ NHẮC NỢ VIETQR */}
      <Drawer.Root
        open={Boolean(qrDebt)}
        onOpenChange={(open) => {
          if (!open) setQrDebt(null);
        }}
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
            <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="px-4 pb-2.5 flex items-center justify-between border-b border-subtle-border">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Thẻ nhắc nợ tinh tế VietQR
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Tạo mã VietQR điền sẵn số tiền và lời nhắc vui nhộn gửi cho bạn bè
              </Drawer.Description>
              <button
                type="button"
                onClick={() => setQrDebt(null)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto no-scrollbar space-y-3 pb-[calc(env(safe-area-inset-bottom,16px)+16px)]">
              {/* Thẻ Preview đẹp mắt gửi bạn bè */}
              {qrDebt && (
                <div className="rounded-[24px] p-4 bg-gradient-to-br from-indigo-950 via-zinc-900 to-emerald-950 border border-white/15 text-white space-y-3 text-center shadow-xl">
                  <span className="inline-block rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-0.5 text-[10px] font-extrabold text-emerald-300 uppercase tracking-wider">
                    Phiếu Cứu Đói Sinh Viên
                  </span>
                  <p className="text-xs leading-relaxed text-zinc-200 italic px-2">
                    &ldquo;{renderedQuote}&rdquo;
                  </p>

                  <div className="bg-white rounded-2xl p-2.5 mx-auto max-w-[220px] shadow-lg">
                    <img
                      src={vietQrUrl}
                      alt="Mã VietQR chuyển khoản"
                      className="w-full h-auto rounded-xl"
                    />
                  </div>

                  <div className="text-xs space-y-0.5">
                    <p className="font-extrabold text-lg text-emerald-400 tabular-money">
                      {formatVND(remainingQrAmount)}
                    </p>
                    <p className="text-[11px] text-zinc-300">
                      {bankId} • {accountNo} • {accountName}
                    </p>
                  </div>
                </div>
              )}

              {/* Đổi câu nhắc hài hước */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-text-sub">
                  Đổi giọng văn nhắc khéo:
                </span>
                <div className="flex gap-1">
                  {FUNNY_REMINDERS.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setQuoteIdx(i)}
                      className={cn(
                        'w-7 h-7 rounded-lg text-xs font-bold cursor-pointer',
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

              {/* Cài đặt nhanh tài khoản nhận VietQR */}
              <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2">
                <p className="text-[11px] font-bold text-text-sub">
                  Tài khoản nhận tiền của bạn (Lưu 1 lần dùng mãi)
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={bankId}
                    onChange={(e) => setBankId(e.target.value)}
                    className="min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-2 text-xs font-bold text-text-main"
                  >
                    {VIETNAM_BANK_PRESETS.filter((b) => b.vietQrSupported).map(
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
                    placeholder="Số TK"
                    className="col-span-2 min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-xs font-bold tabular-money text-text-main"
                  />
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="TÊN CHỦ TÀI KHOẢN"
                    className="flex-1 min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-xs font-semibold uppercase text-text-main"
                  />
                  <Button size="sm" variant="secondary" onClick={handleSaveVietQrConfig}>
                    Lưu TK
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  onClick={async () => {
                    await navigator.clipboard.writeText(renderedQuote);
                    toast.success('Đã chép câu nhắc hài hước!');
                  }}
                >
                  <Copy size={16} weight="bold" />
                  Chép lời nhắn
                </Button>
                <Button onClick={handleShareReminder}>
                  <ShareNetwork size={16} weight="bold" />
                  Gửi Zalo / Share
                </Button>
              </div>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* SHEET 2: CHIA HÓA ĐƠN NHÓM / THÊM KHOẢN NỢ */}
      <Drawer.Root open={splitSheetOpen} onOpenChange={setSplitSheetOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
            <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="px-4 pb-2.5 flex items-center justify-between border-b border-subtle-border">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Chia tiền ăn chung &amp; Ghi sổ nợ
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Tự động tách phần chi cá nhân và phần ứng hộ bạn bè khi trả hóa đơn nhóm
              </Drawer.Description>
              <button
                type="button"
                onClick={() => setSplitSheetOpen(false)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto no-scrollbar space-y-3 pb-[calc(env(safe-area-inset-bottom,16px)+16px)]">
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
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-text-sub">
                      Nội dung buổi đi ăn / mua chung
                    </label>
                    <input
                      type="text"
                      value={billNote}
                      onChange={(e) => setBillNote(e.target.value)}
                      placeholder="VD: Lẩu nướng cuối tuần"
                      className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs text-text-main"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Tổng bill bạn trả (VND)
                      </label>
                      <input
                        type="number"
                        value={totalBillStr}
                        onChange={(e) => setTotalBillStr(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Phần của riêng bạn
                      </label>
                      <input
                        type="number"
                        value={myShareStr}
                        onChange={(e) => setMyShareStr(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-text-sub">
                      Tên hội bạn nợ (ngăn cách bằng dấu phẩy)
                    </label>
                    <input
                      type="text"
                      value={friendsCsv}
                      onChange={(e) => setFriendsCsv(e.target.value)}
                      placeholder="VD: Minh, Hương, Nam"
                      className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs text-text-main"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-text-sub">
                      Trả từ ví nào?
                    </label>
                    <select
                      value={payWalletId}
                      onChange={(e) => setPayWalletId(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold text-text-main"
                    >
                      {wallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.icon} {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSingleType('lent')}
                      className={cn(
                        'min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer',
                        singleType === 'lent'
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                          : 'border-subtle-border bg-elevated-bg text-text-sub'
                      )}
                    >
                      Bạn nợ mình
                    </button>
                    <button
                      type="button"
                      onClick={() => setSingleType('borrowed')}
                      className={cn(
                        'min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer',
                        singleType === 'borrowed'
                          ? 'border-rose-500 bg-rose-500/15 text-rose-500'
                          : 'border-subtle-border bg-elevated-bg text-text-sub'
                      )}
                    >
                      Mình nợ bạn
                    </button>
                  </div>

                  <input
                    type="text"
                    value={singlePerson}
                    onChange={(e) => setSinglePerson(e.target.value)}
                    placeholder="Tên người bạn (VD: Tuấn cùng phòng)"
                    className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs text-text-main"
                  />

                  <input
                    type="number"
                    value={singleAmountStr}
                    onChange={(e) => setSingleAmountStr(e.target.value)}
                    placeholder="Số tiền VND"
                    className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main"
                  />

                  <input
                    type="text"
                    value={billNote}
                    onChange={(e) => setBillNote(e.target.value)}
                    placeholder="Lý do (VD: Tiền điện tháng 12)"
                    className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs text-text-main"
                  />
                </>
              )}

              <Button size="lg" className="w-full" onClick={handleCreateSplitOrSingle}>
                <Plus size={17} weight="bold" />
                {formMode === 'split' ? 'Tách bill & Tạo phiếu thu' : 'Lưu vào sổ nợ'}
              </Button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
