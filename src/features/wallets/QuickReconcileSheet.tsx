import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Scales, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import { buildAdjustmentEntry } from '@/domain/ledger/builders';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import { useMoney } from '@/hooks/useMoney';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

/**
 * Guilt-Free Quick Reconcile 1 chạm (Điểm mù #7):
 * - Nếu bận vài ngày quên ghi chép, chỉ cần chạm nút "Cập nhật số dư" ngay trên thẻ ví,
 *   nhập số dư thực tế đang hiện trên App VietinBank / Agribank / trong túi -> cân bằng trong 5 giây!
 * - Đối với Thẻ tín dụng (`walletSubType === 'credit'`), người dùng nhập Dư nợ hiện tại là SỐ DƯƠNG
 *   (không cần phím dấu `-` trên bàn phím số iPhone), hệ thống tự đổi thành số dư âm `-Math.abs(input)`.
 */
export function QuickReconcileSheet() {
  const portalContainer = usePortalContainer();
  const { quickReconcileWalletId, closeQuickReconcile } = useUIStore();

  const accounts = useLedgerStore((s) => s.accounts);
  const entries = useLedgerStore((s) => s.entries);
  const derived = useLedgerStore((s) => s.derived);
  const settings = useLedgerStore((s) => s.settings);
  const addEntry = useLedgerStore((s) => s.addEntry);
  const { formatMoney } = useMoney();

  const wallet = useMemo(
    () => accounts.find((a) => a.id === quickReconcileWalletId) ?? null,
    [accounts, quickReconcileWalletId]
  );

  const isCredit = wallet?.walletSubType === 'credit';
  const bookTotal = wallet ? (derived.walletBankTotals.get(wallet.id) ?? 0) : 0;
  const activeEntryCount = useMemo(
    () => entries.filter((e) => e.deletedAt === null).length,
    [entries]
  );

  const [inputStr, setInputStr] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!wallet) return;
    submittingRef.current = false;
    setSaving(false);
    setInputStr(isCredit ? String(Math.abs(Math.min(0, bookTotal))) : String(bookTotal));
    setNote('');
  }, [wallet, isCredit, bookTotal]);

  const parsedNum = Math.round(Number(inputStr));
  const actualSignedBalance =
    inputStr.trim() === '' || !Number.isSafeInteger(parsedNum)
      ? null
      : isCredit
        ? -Math.abs(parsedNum)
        : parsedNum;

  const delta =
    actualSignedBalance !== null ? actualSignedBalance - bookTotal : 0;

  const handleConfirm = async () => {
    if (!wallet || submittingRef.current) return;
    if (actualSignedBalance === null) {
      toast.error('Vui lòng nhập số tiền hợp lệ');
      return;
    }
    if (delta === 0) {
      toast.info(`Số dư ${wallet.name} đã khớp 100% với thực tế!`);
      closeQuickReconcile();
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const nowTs = Date.now();
      const isOpening = activeEntryCount === 0;
      const entry = buildAdjustmentEntry({
        walletAccountId: wallet.id,
        deltaAmount: delta,
        isOpening,
        occurredAt: nowTs,
        budgetCycle: resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay),
        clientRequestId: uuidv7(),
        note:
          note.trim() ||
          (isOpening
            ? `Số dư đầu kỳ ${wallet.name}`
            : `Cập nhật nhanh số dư ${wallet.name}`),
      });

      await addEntry(entry, `Hoàn tác đối soát nhanh ${wallet.name}`);
      toast.success(
        `Đã cân bằng ${wallet.name} (${formatMoney(delta, { showSign: true })}) — không làm lệch báo cáo ăn tiêu!`
      );
      closeQuickReconcile();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi đối soát số dư');
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Drawer.Root
      open={Boolean(wallet)}
      onOpenChange={(open) => {
        if (!open) closeQuickReconcile();
      }}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3.5 outline-none shadow-2xl">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="flex items-center justify-between">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Scales size={19} weight="duotone" className="text-tone-emerald" />
              Cập nhật số dư nhanh (5 giây)
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Nhập số dư thực tế đang hiện trên App Ngân hàng hoặc trong ví để tự động cân bằng không cần nhớ từng giao dịch nhỏ bị quên
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={closeQuickReconcile}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          {wallet && (
            <>
              <Card className="p-3.5 bg-elevated-bg space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-text-main">
                    {wallet.icon} {wallet.name}
                  </span>
                  <span className="text-[11px] text-text-dim">
                    {isCredit ? 'Dư nợ hiện tại trên sổ' : 'Tổng trên sổ (gồm Hũ)'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-sub">Số liệu hiện tại:</span>
                  <MoneyDisplay
                    amount={isCredit ? Math.abs(Math.min(0, bookTotal)) : bookTotal}
                    className={
                      isCredit
                        ? 'text-sm font-extrabold text-tone-rose'
                        : 'text-sm font-extrabold text-text-main'
                    }
                  />
                </div>
              </Card>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-main block">
                  {isCredit
                    ? 'Nhập tổng dư nợ thực tế trên App Ngân hàng (nhập số dương):'
                    : 'Nhập số dư thực tế đang hiện trên App Ngân hàng / trong túi:'}
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={inputStr}
                  onChange={(e) => setInputStr(e.target.value)}
                  placeholder="VND"
                  className="w-full min-h-[48px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-xl font-extrabold tabular-money text-text-main focus:outline-none focus:border-emerald-500"
                />
                <p className="text-[11.5px] text-text-sub leading-relaxed">
                  Khoản chênh lệch sẽ ghi thành bút toán{' '}
                  <strong className="text-text-main">Đối soát</strong>:{' '}
                  <strong className="text-tone-emerald tabular-money">
                    {formatMoney(delta, { showSign: true })}
                  </strong>{' '}
                  (tách riêng khỏi chi tiêu sinh hoạt để biểu đồ luôn sạch).
                </p>
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú ngắn (VD: Quên ghi vài bữa trưa tuần này...)"
                className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main placeholder:text-text-dim"
              />

              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={closeQuickReconcile}>
                  Để sau
                </Button>
                <Button
                  disabled={saving || actualSignedBalance === null}
                  onClick={() => void handleConfirm()}
                >
                  <Check size={16} weight="bold" />
                  Cân bằng ngay
                </Button>
              </div>
            </>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
