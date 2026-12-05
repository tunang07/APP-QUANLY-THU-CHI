import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle,
  DownloadSimple,
  FloppyDisk,
  Scales,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  clearEphemeralDraft,
  loadEphemeralDraft,
  saveEphemeralDraft,
} from '@/db/v2/database';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import { isRecurringBillPaidInCycle } from '@/domain/finance/cycleAnalytics';
import { buildAdjustmentEntry } from '@/domain/ledger/builders';
import type { LedgerEntry } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import { serializeLedgerBackupSync } from '@/lib/backup/atomicBackup';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

const DRAFT_KEY = 'month_end_close';

/**
 * Quy trình Đối soát & Khóa sổ Cuối tháng 5 phút (Month-End Close Wizard):
 * - Thẻ tín dụng cho nhập Dư nợ hiện tại là SỐ DƯƠNG (không cần dấu `-` trên bàn phím iOS!).
 * - Lưu nháp tự động vào IndexedDB `ephemeralDrafts` để qua lại App VietinBank/Agribank không mất số đang gõ!
 * - Đếm hóa đơn chưa đóng theo SSOT (`isRecurringBillPaidInCycle`).
 * - Nút Xuất sao lưu `.json` SHA-256 ký sẵn 1 chạm trực tiếp ngay trong Wizard khóa sổ!
 */
export function MonthEndCloseSheet() {
  const portalContainer = usePortalContainer();
  const { monthEndCloseOpen, setMonthEndCloseOpen, setBackupImportOpen } =
    useUIStore();

  const tenant = useLedgerStore((s) => s.tenant);
  const accounts = useLedgerStore((s) => s.accounts);
  const entries = useLedgerStore((s) => s.entries);
  const recurringBills = useLedgerStore((s) => s.recurringBills);
  const eventBudgets = useLedgerStore((s) => s.eventBudgets);
  const quickTemplates = useLedgerStore((s) => s.quickTemplates);
  const nlpMemory = useLedgerStore((s) => s.nlpMemory);
  const settings = useLedgerStore((s) => s.settings);
  const derived = useLedgerStore((s) => s.derived);
  const addEntriesBatch = useLedgerStore((s) => s.addEntriesBatch);
  const updateSettings = useLedgerStore((s) => s.updateSettings);

  const activeWallets = useMemo(
    () =>
      accounts.filter(
        (a) => a.type === 'asset_wallet' && a.archivedAt === null
      ),
    [accounts]
  );

  const activeEntries = useMemo(
    () => entries.filter((e) => e.deletedAt === null),
    [entries]
  );

  const [actualInputs, setActualInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!monthEndCloseOpen) return;
    let cancelled = false;
    submittingRef.current = false;
    setSaving(false);

    const initial: Record<string, string> = {};
    for (const w of activeWallets) {
      const bankTotal = derived.walletBankTotals.get(w.id) ?? 0;
      initial[w.id] =
        w.walletSubType === 'credit'
          ? String(Math.abs(Math.min(0, bankTotal)))
          : String(bankTotal);
    }
    setActualInputs(initial);

    // Phục hồi nháp số dư đang nhập dở khi chuyển app ngân hàng trên iOS
    void loadEphemeralDraft<Record<string, string>>(tenant, DRAFT_KEY).then(
      (draft) => {
        if (cancelled || !draft) return;
        setActualInputs((prev) => ({ ...prev, ...draft }));
      }
    );

    return () => {
      cancelled = true;
    };
  }, [monthEndCloseOpen, activeWallets, derived.walletBankTotals, tenant]);

  // Lưu nháp số dư đối soát vào IndexedDB (debounce 250ms)
  useEffect(() => {
    if (!monthEndCloseOpen || Object.keys(actualInputs).length === 0) return;
    const t = window.setTimeout(() => {
      void saveEphemeralDraft(tenant, DRAFT_KEY, actualInputs);
    }, 250);
    return () => window.clearTimeout(t);
  }, [monthEndCloseOpen, actualInputs, tenant]);

  const diffs = useMemo(() => {
    return activeWallets.map((w) => {
      const isCredit = w.walletSubType === 'credit';
      const bookTotal = derived.walletBankTotals.get(w.id) ?? 0;
      const raw = actualInputs[w.id];
      const parsed =
        raw !== undefined && raw.trim() !== '' ? Math.round(Number(raw)) : NaN;
      const actualSigned = Number.isFinite(parsed)
        ? isCredit
          ? -Math.abs(parsed)
          : parsed
        : bookTotal;
      const delta = actualSigned - bookTotal;
      return { wallet: w, isCredit, bookTotal, actualSigned, delta };
    });
  }, [activeWallets, actualInputs, derived.walletBankTotals]);

  const changedRows = diffs.filter((d) => d.delta !== 0);
  const isInitialSetup = activeEntries.length === 0;

  const currentCycle = resolveCycleKeyForDate(
    Date.now(),
    settings.cycleAnchorDay
  );
  const unpaidBillsCount = useMemo(
    () =>
      recurringBills.filter(
        (b) =>
          b.isActive &&
          b.archivedAt === null &&
          !isRecurringBillPaidInCycle(b, currentCycle, activeEntries)
      ).length,
    [recurringBills, currentCycle, activeEntries]
  );

  // Dựng sẵn file JSON ký SHA-256 đồng bộ để gọi navigator.share() ngay tick-1 (Zero Gesture Loss trên iOS!)
  const prebuiltBackupFile = useMemo(() => {
    if (!monthEndCloseOpen) return null;
    const { json } = serializeLedgerBackupSync({
      accounts,
      entries,
      recurringBills,
      eventBudgets,
      quickTemplates,
      nlpMemory,
      settings,
    });
    const stamp = format(new Date(), 'yyyy-MM-dd-HHmm');
    return new File([json], `VibeVi-KhoaSo-${currentCycle}-${stamp}.json`, {
      type: 'application/json',
    });
  }, [
    monthEndCloseOpen,
    accounts,
    entries,
    recurringBills,
    eventBudgets,
    quickTemplates,
    nlpMemory,
    settings,
    currentCycle,
  ]);

  const handleApplyAllAdjustments = async () => {
    if (submittingRef.current) return;
    if (changedRows.length === 0) {
      toast.info('Toàn bộ các ví đã khớp 100% với App Ngân hàng!');
      return;
    }
    submittingRef.current = true;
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
          clientRequestId: uuidv7(),
          note: isInitialSetup
            ? `Số dư đầu kỳ ${row.wallet.name}`
            : `Đối soát khóa sổ ${row.wallet.name}`,
        })
      );

      await addEntriesBatch(batch, `Hoàn tác đối soát ${batch.length} ví`);
      await clearEphemeralDraft(tenant, DRAFT_KEY);
      toast.success(
        `Đã đối soát khớp 100% cho ${batch.length} ví! Hãy bấm xuất file sao lưu khóa sổ ngay bên dưới.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi đối soát');
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const handleQuickExportCloseBackup = () => {
    if (!prebuiltBackupFile) return;

    const fallbackDownload = () => {
      const url = URL.createObjectURL(prebuiltBackupFile);
      const a = document.createElement('a');
      a.href = url;
      a.download = prebuiltBackupFile.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      void updateSettings({ lastBackupAt: Date.now() });
      toast.success('Đã tải file sao lưu khóa sổ (.json ký SHA-256)!');
    };

    if (navigator.canShare?.({ files: [prebuiltBackupFile] })) {
      void navigator
        .share({
          title: `VibeVí Khóa sổ ${currentCycle}`,
          files: [prebuiltBackupFile],
        })
        .then(() => {
          void updateSettings({ lastBackupAt: Date.now() });
          toast.success('Đã chia sẻ bản sao lưu khóa sổ lên iCloud/Files!');
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          fallbackDownload();
        });
      return;
    }

    fallbackDownload();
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
                : 'Mở App VietinBank iPay / Agribank Plus và gõ số dư thực tế từng ví — hệ thống tự lưu nháp khi bạn chuyển app và sinh bút toán cân bằng.'}
            </p>

            <div className="space-y-2.5">
              {diffs.map(({ wallet, isCredit, bookTotal, delta }) => (
                <Card key={wallet.id} className="p-3 bg-elevated-bg space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-text-main truncate">
                      {wallet.icon} {wallet.name}
                    </span>
                    <span className="text-[11px] text-text-sub shrink-0">
                      {isCredit ? 'Dư nợ sổ:' : 'Trên sổ:'}{' '}
                      <MoneyDisplay
                        amount={
                          isCredit
                            ? Math.abs(Math.min(0, bookTotal))
                            : bookTotal
                        }
                        compact
                        className="font-bold text-text-main"
                      />
                    </span>
                  </div>

                  {isCredit && (
                    <p className="text-[11px] text-tone-amber font-semibold">
                      Nhập tổng dư nợ hiện tại bằng số dương (không cần dấu trừ).
                    </p>
                  )}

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
                      placeholder={
                        isCredit ? 'Dư nợ hiện tại (VND)' : 'Số dư thực tế (VND)'
                      }
                      className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-base font-extrabold tabular-money text-text-main focus:outline-none focus:border-emerald-500"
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

            {/* Checklist Khóa sổ & Xuất Sao lưu 1 chạm */}
            <Card className="p-3.5 bg-elevated-bg space-y-2.5">
              <p className="text-xs font-extrabold text-text-main">
                Checklist Khóa sổ cuối kỳ ({currentCycle})
              </p>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-text-sub flex items-center gap-1.5">
                    <CheckCircle
                      size={14}
                      weight="fill"
                      className="text-tone-emerald"
                    />
                    Bất biến Sổ cái Kép (Σ Postings)
                  </span>
                  <strong className="text-tone-emerald">
                    {derived.accountingBalanceCheck === 0 ? '0đ ✓' : 'Lệch'}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-sub flex items-center gap-1.5">
                    {unpaidBillsCount === 0 ? (
                      <CheckCircle
                        size={14}
                        weight="fill"
                        className="text-tone-emerald"
                      />
                    ) : (
                      <WarningCircle
                        size={14}
                        weight="fill"
                        className="text-tone-amber"
                      />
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

              <div className="grid grid-cols-1 gap-2 pt-1">
                <Button
                  size="sm"
                  className="w-full"
                  onClick={handleQuickExportCloseBackup}
                >
                  <DownloadSimple size={15} weight="bold" />
                  Xuất nhanh sao lưu khóa sổ (.json SHA-256)
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setMonthEndCloseOpen(false);
                    setBackupImportOpen(true);
                  }}
                >
                  <FloppyDisk size={15} weight="bold" />
                  Sao lưu mã hóa (.enc.json) / Xuất Excel
                </Button>
              </div>
            </Card>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
