import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle,
  FloppyDisk,
  Scales,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import { buildAdjustmentEntry } from '@/domain/ledger/builders';
import type { LedgerEntry } from '@/domain/ledger/types';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

/**
 * Quy trình Đối soát & Khóa sổ Cuối tháng 5 phút (Month-End Close Wizard):
 * - Liệt kê toàn bộ ví đang hoạt động (VietinBank, Agribank, Tiền mặt, MoMo, Thẻ tín dụng)
 * - So sánh trực tiếp với Tổng App Ngân hàng (`walletBankTotals` = Ví + Hũ con)
 * - Nhập số thực tế trên App NH -> tự động sinh batch bút toán `adjustment` cân bằng -> nhắc Sao lưu 1 chạm!
 */
export function MonthEndCloseSheet() {
  const portalContainer = usePortalContainer();
  const { monthEndCloseOpen, setMonthEndCloseOpen, setBackupImportOpen } =
    useUIStore();

  const accounts = useLedgerStore((s) => s.accounts);
  const entries = useLedgerStore((s) => s.entries);
  const recurringBills = useLedgerStore((s) => s.recurringBills);
  const settings = useLedgerStore((s) => s.settings);
  const derived = useLedgerStore((s) => s.derived);
  const addEntriesBatch = useLedgerStore((s) => s.addEntriesBatch);

  const activeWallets = useMemo(
    () =>
      accounts.filter(
        (a) => a.type === 'asset_wallet' && a.archivedAt === null
      ),
    [accounts]
  );

  const activeEntryCount = useMemo(
    () => entries.filter((e) => e.deletedAt === null).length,
    [entries]
  );

  const [actualInputs, setActualInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!monthEndCloseOpen) return;
    const initial: Record<string, string> = {};
    for (const w of activeWallets) {
      const bankTotal = derived.walletBankTotals.get(w.id) ?? 0;
      initial[w.id] = String(bankTotal);
    }
    setActualInputs(initial);
  }, [monthEndCloseOpen, activeWallets, derived.walletBankTotals]);

  const diffs = useMemo(() => {
    return activeWallets.map((w) => {
      const bookTotal = derived.walletBankTotals.get(w.id) ?? 0;
      const raw = actualInputs[w.id];
      const actualVal =
        raw !== undefined && raw.trim() !== ''
          ? Math.round(Number(raw))
          : bookTotal;
      const delta = Number.isFinite(actualVal) ? actualVal - bookTotal : 0;
      return { wallet: w, bookTotal, actualVal, delta };
    });
  }, [activeWallets, actualInputs, derived.walletBankTotals]);

  const changedRows = diffs.filter((d) => d.delta !== 0);
  const isInitialSetup = activeEntryCount === 0;

  const currentCycle = resolveCycleKeyForDate(
    Date.now(),
    settings.cycleAnchorDay
  );
  const unpaidBillsCount = recurringBills.filter(
    (b) =>
      b.isActive && b.archivedAt === null && b.lastPaidCycle !== currentCycle
  ).length;

  const handleApplyAllAdjustments = async () => {
    if (changedRows.length === 0) {
      toast.info('Toàn bộ các ví đã khớp 100% với App Ngân hàng!');
      return;
    }
    setSaving(true);
    try {
      const nowTs = Date.now();
      const batch: LedgerEntry[] = changedRows.map((row, idx) =>
        buildAdjustmentEntry({
          walletAccountId: row.wallet.id,
          deltaAmount: row.delta,
          isOpening: isInitialSetup,
          occurredAt: nowTs + idx,
          budgetCycle: currentCycle,
          note: isInitialSetup
            ? `Số dư đầu kỳ ${row.wallet.name}`
            : `Đối soát khóa sổ ${row.wallet.name}`,
        })
      );

      await addEntriesBatch(
        batch,
        `Hoàn tác đối soát ${batch.length} ví`
      );
      toast.success(
        `Đã đối soát khớp 100% cho ${batch.length} ví! Đừng quên xuất file sao lưu khóa sổ.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi đối soát');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer.Root
      open={monthEndCloseOpen}
      onOpenChange={setMonthEndCloseOpen}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Scales size={19} weight="duotone" className="text-tone-indigo" />
              {isInitialSetup
                ? 'Khởi tạo Số dư Đầu kỳ'
                : 'Đối soát & Khóa sổ 5 phút'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Nhập số dư thực tế đang hiện trên App VietinBank, Agribank, MoMo để đối soát nhanh và sao lưu khóa sổ
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setMonthEndCloseOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3.5 pb-[calc(var(--safe-bottom)+16px)]">
            <p className="text-xs text-text-sub leading-relaxed">
              {isInitialSetup
                ? 'Nhập số tiền đang có thực tế trên VietinBank, Agribank, Tiền mặt để kích hoạt sổ cái phản chiếu chuẩn xác 100%.'
                : 'Mở App VietinBank iPay / Agribank Plus và gõ số dư thực tế từng ví — hệ thống tự so với Tổng App NH (đã gồm Hũ con) và sinh bút toán cân bằng.'}
            </p>

            <div className="space-y-2.5">
              {diffs.map(({ wallet, bookTotal, delta }) => (
                <Card key={wallet.id} className="p-3 bg-elevated-bg space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-text-main truncate">
                      {wallet.icon} {wallet.name}
                    </span>
                    <span className="text-[11px] text-text-sub shrink-0">
                      Trên sổ:{' '}
                      <MoneyDisplay
                        amount={bookTotal}
                        compact
                        className="font-bold text-text-main"
                      />
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={actualInputs[wallet.id] ?? ''}
                      onChange={(e) =>
                        setActualInputs((prev) => ({
                          ...prev,
                          [wallet.id]: e.target.value,
                        }))
                      }
                      placeholder="Số dư thực tế (VND)"
                      className="flex-1 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-3 text-sm font-extrabold tabular-money text-text-main focus:outline-none focus:border-emerald-500"
                    />
                    <span
                      className={cn(
                        'min-w-[80px] text-right text-[11px] font-extrabold tabular-money',
                        delta === 0
                          ? 'text-tone-emerald'
                          : delta > 0
                            ? 'text-tone-indigo'
                            : 'text-tone-rose'
                      )}
                    >
                      {delta === 0 ? (
                        'Khớp ✓'
                      ) : (
                        <MoneyDisplay amount={delta} compact showSign />
                      )}
                    </span>
                  </div>
                </Card>
              ))}
            </div>

            <Button
              size="lg"
              className="w-full"
              disabled={saving || changedRows.length === 0}
              onClick={() => void handleApplyAllAdjustments()}
            >
              {changedRows.length === 0
                ? 'Tất cả ví đã khớp 100% ✓'
                : isInitialSetup
                  ? `Lưu số dư đầu kỳ (${changedRows.length} ví)`
                  : `Cân bằng ${changedRows.length} ví lệch ngay`}
            </Button>

            {/* Checklist Khóa sổ & Nhắc Sao lưu */}
            <Card className="p-3.5 bg-elevated-bg space-y-2">
              <p className="text-xs font-extrabold text-text-main">
                Checklist Khóa sổ cuối kỳ ({currentCycle})
              </p>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-text-sub flex items-center gap-1.5">
                    <CheckCircle size={14} weight="fill" className="text-tone-emerald" />
                    Bất biến Sổ cái Kép (Σ Postings)
                  </span>
                  <strong className="text-tone-emerald">
                    {derived.accountingBalanceCheck === 0 ? '0đ ✓' : 'Lệch'}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-sub flex items-center gap-1.5">
                    {unpaidBillsCount === 0 ? (
                      <CheckCircle size={14} weight="fill" className="text-tone-emerald" />
                    ) : (
                      <WarningCircle size={14} weight="fill" className="text-tone-amber" />
                    )}
                    Hóa đơn cố định định kỳ
                  </span>
                  <strong
                    className={
                      unpaidBillsCount === 0
                        ? 'text-tone-emerald'
                        : 'text-tone-amber'
                    }
                  >
                    {unpaidBillsCount === 0
                      ? 'Đã đóng đủ ✓'
                      : `Còn ${unpaidBillsCount} hóa đơn`}
                  </strong>
                </div>
              </div>

              <Button
                size="sm"
                variant="indigo"
                className="w-full mt-1"
                onClick={() => {
                  setMonthEndCloseOpen(false);
                  setBackupImportOpen(true);
                }}
              >
                <FloppyDisk size={15} weight="bold" />
                Sao lưu khóa sổ (.json / .enc.json)
              </Button>
            </Card>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
