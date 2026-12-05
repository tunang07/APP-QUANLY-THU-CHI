import { useEffect, useMemo, useState } from 'react';
import { Briefcase, CheckCircle, Plus, Trash, X } from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import { buildPaydayAllocationEntry } from '@/domain/ledger/builders';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

interface AllocationRow {
  id: string;
  targetAccountId: string;
  amountStr: string;
}

const SALARY_PRESETS = [10_000_000, 15_000_000, 20_000_000, 25_000_000];

/**
 * Trình Phân bổ Lương 1 chạm (Payday Allocation Wizard):
 * Ghi nhận lương về VietinBank / Agribank + chia thẳng sang Hũ tiết kiệm & Ví chi tiêu phụ
 * trong ĐÚNG 1 LedgerEntry cân bằng tuyệt đối (Σ postings = 0)!
 */
export function PaydayAllocationSheet() {
  const portalContainer = usePortalContainer();
  const { paydayWizardOpen, setPaydayWizardOpen } = useUIStore();
  const accounts = useLedgerStore((s) => s.accounts);
  const settings = useLedgerStore((s) => s.settings);
  const addEntry = useLedgerStore((s) => s.addEntry);

  const activeWallets = useMemo(
    () =>
      accounts.filter(
        (a) =>
          a.type === 'asset_wallet' &&
          a.archivedAt === null &&
          a.walletSubType !== 'credit'
      ),
    [accounts]
  );
  const activeEnvelopes = useMemo(
    () =>
      accounts.filter(
        (a) => a.type === 'asset_envelope' && a.archivedAt === null
      ),
    [accounts]
  );
  const incomeCategories = useMemo(
    () => accounts.filter((a) => a.type === 'income' && a.archivedAt === null),
    [accounts]
  );

  const [salaryStr, setSalaryStr] = useState('15000000');
  const [primaryWalletId, setPrimaryWalletId] = useState('wallet_vtb');
  const [incomeCatId, setIncomeCatId] = useState('cat_parttime');
  const [note, setNote] = useState('Lương tháng & Phân bổ tự động');
  const [rows, setRows] = useState<AllocationRow[]>([]);
  const [saving, setSaving] = useState(false);

  // Khởi tạo mặc định thông minh: nhận ở VietinBank, gợi ý chia Hũ + Agribank
  useEffect(() => {
    if (!paydayWizardOpen) return;
    const defaultPrimary =
      activeWallets.find((w) => w.id === 'wallet_vtb')?.id ??
      activeWallets[0]?.id ??
      'wallet_vtb';
    setPrimaryWalletId(defaultPrimary);

    const defaultInc =
      incomeCategories.find((c) => c.id === 'cat_parttime')?.id ??
      incomeCategories[0]?.id ??
      'cat_parttime';
    setIncomeCatId(defaultInc);

    const initialRows: AllocationRow[] = [];
    if (activeEnvelopes[0]) {
      initialRows.push({
        id: 'row-env-1',
        targetAccountId: activeEnvelopes[0].id,
        amountStr: '3000000',
      });
    }
    const secondaryBank = activeWallets.find(
      (w) => w.id !== defaultPrimary && w.id === 'wallet_agb'
    ) ?? activeWallets.find((w) => w.id !== defaultPrimary);
    if (secondaryBank) {
      initialRows.push({
        id: 'row-bank-2',
        targetAccountId: secondaryBank.id,
        amountStr: '4500000',
      });
    }
    setRows(initialRows);
  }, [paydayWizardOpen, activeWallets, activeEnvelopes, incomeCategories]);

  const salaryAmount = Math.max(0, Math.round(Number(salaryStr) || 0));
  const allocatedSum = rows.reduce(
    (s, r) => s + Math.max(0, Math.round(Number(r.amountStr) || 0)),
    0
  );
  const retainedInPrimary = salaryAmount - allocatedSum;

  const targetOptions = useMemo(
    () => [
      ...activeEnvelopes.map((e) => ({
        id: e.id,
        label: `🏺 ${e.name} (Hũ)`,
      })),
      ...activeWallets
        .filter((w) => w.id !== primaryWalletId)
        .map((w) => ({
          id: w.id,
          label: `${w.icon} ${w.name} (Ví phụ)`,
        })),
    ],
    [activeEnvelopes, activeWallets, primaryWalletId]
  );

  const handleAddRow = () => {
    const used = new Set(rows.map((r) => r.targetAccountId));
    const nextOpt =
      targetOptions.find((o) => !used.has(o.id)) ?? targetOptions[0];
    if (!nextOpt) {
      toast.info('Hãy tạo thêm Ví hoặc Hũ tiết kiệm trước để phân bổ');
      return;
    }
    setRows((prev) => [
      ...prev,
      {
        id: `row-${Date.now()}`,
        targetAccountId: nextOpt.id,
        amountStr: '1000000',
      },
    ]);
  };

  const applyPercentToRow = (rowId: string, pct: number) => {
    if (salaryAmount <= 0) return;
    const amt = Math.round((salaryAmount * pct) / 100 / 1000) * 1000;
    setRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, amountStr: String(amt) } : r))
    );
  };

  const handleCommitPayday = async () => {
    if (salaryAmount <= 0) {
      toast.error('Nhập số tiền lương > 0đ');
      return;
    }
    if (retainedInPrimary < 0) {
      toast.error('Tổng phân bổ đang vượt quá tổng lương thực nhận!');
      return;
    }

    setSaving(true);
    try {
      const nowTs = Date.now();
      const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
      const entry = buildPaydayAllocationEntry({
        totalSalary: salaryAmount,
        incomeCategoryAccountId: incomeCatId,
        primaryWalletAccountId: primaryWalletId,
        allocations: rows
          .map((r) => ({
            targetAccountId: r.targetAccountId,
            amount: Math.max(0, Math.round(Number(r.amountStr) || 0)),
          }))
          .filter((a) => a.amount > 0),
        occurredAt: nowTs,
        budgetCycle: cycle,
        note: note.trim() || 'Lương tháng & Phân bổ tự động',
      });

      await addEntry(entry, 'Hoàn tác phân bổ lương');
      confetti({ particleCount: 75, spread: 70, origin: { y: 0.7 } });
      toast.success(
        `🎉 Đã ghi lương & phân bổ vào ${entry.postings.length - 1} đích trong 1 bút toán cân bằng!`
      );
      setPaydayWizardOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi phân bổ lương');
    } finally {
      setSaving(false);
    }
  };

  const primaryWalletName =
    activeWallets.find((w) => w.id === primaryWalletId)?.name ?? 'VietinBank';

  return (
    <Drawer.Root
      open={paydayWizardOpen}
      onOpenChange={setPaydayWizardOpen}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Briefcase size={19} weight="duotone" className="text-tone-emerald" />
              Phân bổ Lương 1 chạm
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Nhận lương vào VietinBank hoặc Agribank và tự chia vào các Hũ tiết kiệm, ví phụ trong 1 bút toán cân bằng
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setPaydayWizardOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3.5 pb-[calc(var(--safe-bottom)+16px)]">
            <div className="space-y-2">
              <label className="text-xs font-bold text-text-sub block">
                Tổng lương thực nhận (VND)
              </label>
              <input
                type="number"
                inputMode="numeric"
                value={salaryStr}
                onChange={(e) => setSalaryStr(e.target.value)}
                className="w-full min-h-[48px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-xl font-extrabold tabular-money text-tone-emerald focus:outline-none focus:border-emerald-500"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {SALARY_PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSalaryStr(String(v))}
                    className="py-1.5 rounded-xl bg-elevated-bg border border-subtle-border text-[11px] font-bold text-text-sub cursor-pointer"
                  >
                    {v / 1_000_000}tr
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-bold text-text-sub block mb-1">
                  Tài khoản nhận lương
                </label>
                <select
                  value={primaryWalletId}
                  onChange={(e) => setPrimaryWalletId(e.target.value)}
                  className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-2.5 text-xs font-bold text-text-main"
                >
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.icon} {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-sub block mb-1">
                  Nhóm thu nhập
                </label>
                <select
                  value={incomeCatId}
                  onChange={(e) => setIncomeCatId(e.target.value)}
                  className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-2.5 text-xs font-bold text-text-main"
                >
                  {incomeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Danh sách các nhánh phân bổ */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-text-main">
                  Chia tự động vào Hũ / Ví phụ
                </p>
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1 text-xs font-bold text-tone-emerald cursor-pointer"
                >
                  <Plus size={13} weight="bold" />
                  Thêm nhánh
                </button>
              </div>

              {rows.map((row) => (
                <Card key={row.id} className="p-3 bg-elevated-bg space-y-2">
                  <div className="flex items-center gap-2">
                    <select
                      value={row.targetAccountId}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id
                              ? { ...r, targetAccountId: e.target.value }
                              : r
                          )
                        )
                      }
                      className="flex-1 min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-xs font-bold text-text-main"
                    >
                      {targetOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Xóa nhánh phân bổ"
                      onClick={() =>
                        setRows((prev) => prev.filter((r) => r.id !== row.id))
                      }
                      className="w-8 h-8 rounded-xl bg-rose-500/12 text-tone-rose flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash size={14} />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={row.amountStr}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id
                              ? { ...r, amountStr: e.target.value }
                              : r
                          )
                        )
                      }
                      className="flex-1 min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-3 text-sm font-extrabold tabular-money text-text-main"
                    />
                    {[10, 20, 30].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => applyPercentToRow(row.id, pct)}
                        className="px-2 py-1.5 rounded-lg bg-card-bg border border-subtle-border text-[11px] font-bold text-text-sub cursor-pointer"
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </Card>
              ))}
            </div>

            {/* Phần giữ lại ở tài khoản nhận lương chính */}
            <Card className="p-3.5 bg-emerald-500/10 border-emerald-500/30 flex items-center justify-between gap-2">
              <div className="text-xs">
                <p className="font-bold text-text-main flex items-center gap-1.5">
                  <CheckCircle size={15} weight="fill" className="text-tone-emerald" />
                  Giữ lại trên {primaryWalletName}
                </p>
                <p className="text-[11px] text-text-sub">
                  Dùng chi cố định &amp; sinh hoạt còn lại
                </p>
              </div>
              <MoneyDisplay
                amount={retainedInPrimary}
                className={
                  retainedInPrimary < 0
                    ? 'text-base font-extrabold text-tone-rose'
                    : 'text-base font-extrabold text-tone-emerald'
                }
              />
            </Card>

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú kỳ lương..."
              className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-sm text-text-main"
            />

            <Button
              size="lg"
              className="w-full"
              disabled={saving || salaryAmount <= 0 || retainedInPrimary < 0}
              onClick={() => void handleCommitPayday()}
            >
              Xác nhận Nhận &amp; Phân bổ Lương
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
