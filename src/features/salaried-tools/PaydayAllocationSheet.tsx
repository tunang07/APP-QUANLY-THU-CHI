import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  CalendarBlank,
  CheckCircle,
  FloppyDisk,
  Plus,
  Trash,
  X,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  clearEphemeralDraft,
  loadEphemeralDraft,
  saveEphemeralDraft,
} from '@/db/v2/database';
import {
  resolveCycleKeyForDate,
  shiftCycleKey,
} from '@/domain/finance/budgetCycle';
import {
  buildPaydayAllocationEntry,
  resolvePaydayRuleAmounts,
} from '@/domain/ledger/builders';
import type { PaydayAllocationRule } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

interface AllocationRow {
  id: string;
  targetAccountId: string;
  mode: 'fixed' | 'percent';
  valueStr: string;
}

const SALARY_PRESETS = [12_000_000, 15_000_000, 20_000_000, 25_000_000];
const DRAFT_KEY = 'payday';

/**
 * Trình Phân bổ Lương 1 chạm (Payday Allocation Wizard):
 * - Ghi nhớ khuôn mẫu phân bổ (`settings.paydayTemplate` — hỗ trợ cả số tiền cố định VND lẫn %).
 * - Hỗ trợ SỬA trực tiếp bút toán Phân bổ lương cũ (`editingPaydayEntry`) mà không cần xóa đi tạo lại!
 * - Chọn được ngày nhận lương (`occurredAt`) & kỳ ngân sách hạch toán (`budgetCycle`).
 * - Lưu nháp tự động vào IndexedDB `ephemeralDrafts` + chống Double-Tap bằng `clientRequestId`.
 */
export function PaydayAllocationSheet() {
  const portalContainer = usePortalContainer();
  const { paydayWizardOpen, editingPaydayEntry, setPaydayWizardOpen } =
    useUIStore();

  const tenant = useLedgerStore((s) => s.tenant);
  const accounts = useLedgerStore((s) => s.accounts);
  const settings = useLedgerStore((s) => s.settings);
  const addEntry = useLedgerStore((s) => s.addEntry);
  const updateEntry = useLedgerStore((s) => s.updateEntry);
  const updateSettings = useLedgerStore((s) => s.updateSettings);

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

  const [salaryStr, setSalaryStr] = useState('18000000');
  const [primaryWalletId, setPrimaryWalletId] = useState('wallet_vtb');
  const [incomeCatId, setIncomeCatId] = useState('cat_parttime');
  const [note, setNote] = useState('Lương tháng & Phân bổ tự động');
  const [occurredAt, setOccurredAt] = useState<number>(() => Date.now());
  const [budgetCycle, setBudgetCycle] = useState<string>(() =>
    resolveCycleKeyForDate(Date.now(), settings.cycleAnchorDay)
  );
  const [rows, setRows] = useState<AllocationRow[]>([]);
  const [saveAsTemplate, setSaveAsTemplate] = useState(true);
  const [saving, setSaving] = useState(false);

  const submittingRef = useRef(false);
  const clientRequestIdRef = useRef<string>(uuidv7());

  // Nạp dữ liệu khi mở Sheet: (1) Sửa bút toán cũ -> (2) Draft IndexedDB -> (3) PaydayTemplate -> (4) Mặc định thông minh
  useEffect(() => {
    if (!paydayWizardOpen) return;
    let cancelled = false;
    clientRequestIdRef.current = uuidv7();
    submittingRef.current = false;
    setSaving(false);

    if (editingPaydayEntry) {
      const incPosting = editingPaydayEntry.postings.find((p) => {
        const t = accounts.find((a) => a.id === p.accountId)?.type;
        return t === 'income';
      });
      const totalSalary = incPosting
        ? Math.abs(incPosting.amount)
        : editingPaydayEntry.postings
            .filter((p) => p.amount > 0)
            .reduce((s, p) => s + p.amount, 0);

      const primaryId =
        editingPaydayEntry.metadata?.primaryWalletId ??
        activeWallets[0]?.id ??
        'wallet_vtb';

      const allocPostings = editingPaydayEntry.postings.filter(
        (p) => p.amount > 0 && p.accountId !== primaryId
      );

      setSalaryStr(String(totalSalary));
      setPrimaryWalletId(primaryId);
      setIncomeCatId(
        incPosting?.accountId ??
          editingPaydayEntry.metadata?.primaryCategoryId ??
          'cat_parttime'
      );
      setNote(editingPaydayEntry.note);
      setOccurredAt(editingPaydayEntry.occurredAt);
      setBudgetCycle(editingPaydayEntry.budgetCycle);
      setRows(
        allocPostings.map((p, idx) => ({
          id: `edit-row-${idx}`,
          targetAccountId: p.accountId,
          mode: 'fixed',
          valueStr: String(p.amount),
        }))
      );
      setSaveAsTemplate(false);
      return;
    }

    const nowTs = Date.now();
    setOccurredAt(nowTs);
    setBudgetCycle(resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay));

    const tpl = settings.paydayTemplate;
    const defaultPrimary =
      (tpl?.primaryWalletId &&
      activeWallets.some((w) => w.id === tpl.primaryWalletId)
        ? tpl.primaryWalletId
        : null) ??
      activeWallets.find((w) => w.id === 'wallet_vtb')?.id ??
      activeWallets[0]?.id ??
      'wallet_vtb';

    const defaultInc =
      (tpl?.incomeCategoryAccountId &&
      incomeCategories.some((c) => c.id === tpl.incomeCategoryAccountId)
        ? tpl.incomeCategoryAccountId
        : null) ??
      incomeCategories.find((c) => c.id === 'cat_parttime')?.id ??
      incomeCategories[0]?.id ??
      'cat_parttime';

    setPrimaryWalletId(defaultPrimary);
    setIncomeCatId(defaultInc);
    setNote(tpl?.defaultNote ?? 'Lương tháng & Phân bổ tự động');
    setSaveAsTemplate(true);

    const validAccountIds = new Set([
      ...activeWallets.map((w) => w.id),
      ...activeEnvelopes.map((e) => e.id),
    ]);

    if (tpl && tpl.allocations.length > 0) {
      setRows(
        tpl.allocations
          .filter(
            (r) =>
              validAccountIds.has(r.targetAccountId) &&
              r.targetAccountId !== defaultPrimary
          )
          .map((r, idx) => ({
            id: `tpl-row-${idx}`,
            targetAccountId: r.targetAccountId,
            mode: r.mode,
            valueStr: String(r.value),
          }))
      );
    } else {
      const initialRows: AllocationRow[] = [];
      if (activeEnvelopes[0]) {
        initialRows.push({
          id: 'row-env-1',
          targetAccountId: activeEnvelopes[0].id,
          mode: 'percent',
          valueStr: '20',
        });
      }
      const secondaryBank =
        activeWallets.find(
          (w) => w.id !== defaultPrimary && w.id === 'wallet_agb'
        ) ?? activeWallets.find((w) => w.id !== defaultPrimary);
      if (secondaryBank) {
        initialRows.push({
          id: 'row-bank-2',
          targetAccountId: secondaryBank.id,
          mode: 'fixed',
          valueStr: '4500000',
        });
      }
      setRows(initialRows);
    }

    // Kiểm tra Draft trong IndexedDB nếu lỡ thoát ngang trên iOS
    void loadEphemeralDraft<{
      salaryStr?: string;
      primaryWalletId?: string;
      note?: string;
      rows?: AllocationRow[];
    }>(tenant, DRAFT_KEY).then((draft) => {
      if (cancelled || !draft) return;
      if (draft.salaryStr) setSalaryStr(draft.salaryStr);
      if (draft.primaryWalletId && validAccountIds.has(draft.primaryWalletId)) {
        setPrimaryWalletId(draft.primaryWalletId);
      }
      if (draft.note) setNote(draft.note);
      if (draft.rows && draft.rows.length > 0) {
        const cleanRows = draft.rows.filter((r) =>
          validAccountIds.has(r.targetAccountId)
        );
        if (cleanRows.length > 0) setRows(cleanRows);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    paydayWizardOpen,
    editingPaydayEntry,
    accounts,
    activeWallets,
    activeEnvelopes,
    incomeCategories,
    settings.cycleAnchorDay,
    settings.paydayTemplate,
    tenant,
  ]);

  // Lưu draft tự động vào IndexedDB khi đang nhập mới
  useEffect(() => {
    if (!paydayWizardOpen || editingPaydayEntry) return;
    const t = window.setTimeout(() => {
      void saveEphemeralDraft(tenant, DRAFT_KEY, {
        salaryStr,
        primaryWalletId,
        note,
        rows,
      });
    }, 300);
    return () => window.clearTimeout(t);
  }, [
    paydayWizardOpen,
    editingPaydayEntry,
    salaryStr,
    primaryWalletId,
    note,
    rows,
    tenant,
  ]);

  const salaryAmount = Math.max(0, Math.round(Number(salaryStr) || 0));

  const parsedRules: PaydayAllocationRule[] = useMemo(
    () =>
      rows.map((r) => ({
        targetAccountId: r.targetAccountId,
        mode: r.mode,
        value: Math.max(0, Number(r.valueStr) || 0),
      })),
    [rows]
  );

  const resolvedAllocations = useMemo(
    () => resolvePaydayRuleAmounts(salaryAmount, parsedRules),
    [salaryAmount, parsedRules]
  );

  const allocatedSum = resolvedAllocations.reduce((s, a) => s + a.amount, 0);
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
        mode: 'fixed',
        valueStr: '1000000',
      },
    ]);
  };

  const handleCommitPayday = async () => {
    if (submittingRef.current) return;
    if (salaryAmount <= 0) {
      toast.error('Nhập số tiền lương > 0đ');
      return;
    }
    if (retainedInPrimary < 0) {
      toast.error('Tổng phân bổ đang vượt quá tổng lương thực nhận!');
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const entry = buildPaydayAllocationEntry({
        id: editingPaydayEntry?.id,
        totalSalary: salaryAmount,
        incomeCategoryAccountId: incomeCatId,
        primaryWalletAccountId: primaryWalletId,
        allocations: resolvedAllocations,
        occurredAt,
        budgetCycle,
        note: note.trim() || 'Lương tháng & Phân bổ tự động',
        clientRequestId: editingPaydayEntry
          ? editingPaydayEntry.metadata?.clientRequestId
          : clientRequestIdRef.current,
      });

      if (editingPaydayEntry) {
        await updateEntry({
          ...entry,
          createdAt: editingPaydayEntry.createdAt,
        });
        toast.success('Đã cập nhật bút toán Phân bổ Lương!');
      } else {
        await addEntry(entry, 'Hoàn tác phân bổ lương');
        await clearEphemeralDraft(tenant, DRAFT_KEY);
        if (saveAsTemplate) {
          await updateSettings({
            paydayTemplate: {
              primaryWalletId,
              incomeCategoryAccountId: incomeCatId,
              allocations: parsedRules.filter((r) => r.value > 0),
              defaultNote: note.trim() || 'Lương tháng & Phân bổ tự động',
            },
          });
        }
        confetti({ particleCount: 75, spread: 70, origin: { y: 0.7 } });
        toast.success(
          `🎉 Đã ghi lương & phân bổ vào ${entry.postings.length - 1} đích trong 1 bút toán cân bằng!`
        );
      }

      setPaydayWizardOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi phân bổ lương');
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const primaryWalletName =
    activeWallets.find((w) => w.id === primaryWalletId)?.name ?? 'VietinBank';
  const currentCycleDefault = resolveCycleKeyForDate(
    Date.now(),
    settings.cycleAnchorDay
  );
  const cycleOptions = Array.from(
    new Set([
      budgetCycle,
      currentCycleDefault,
      shiftCycleKey(currentCycleDefault, -1),
      shiftCycleKey(currentCycleDefault, 1),
    ])
  );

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
              {editingPaydayEntry
                ? 'Sửa Phân bổ Lương'
                : 'Phân bổ Lương 1 chạm'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Nhận lương vào VietinBank hoặc Agribank và tự chia theo khuôn mẫu cố định hoặc tỷ lệ phần trăm vào các Hũ tiết kiệm, ví phụ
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
                  className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-2.5 text-sm font-bold text-text-main"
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
                  className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-2.5 text-sm font-bold text-text-main"
                >
                  {incomeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ngày nhận lương & Kỳ ngân sách */}
            <div className="grid grid-cols-2 gap-2">
              <label className="relative flex items-center justify-between gap-1.5 min-h-[40px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold text-text-main cursor-pointer">
                <span className="flex items-center gap-1.5 text-text-sub">
                  <CalendarBlank size={14} />
                  Ngày nhận
                </span>
                <span className="tabular-money">
                  {format(new Date(occurredAt), 'dd/MM/yy')}
                </span>
                <input
                  type="date"
                  value={format(new Date(occurredAt), 'yyyy-MM-dd')}
                  onChange={(e) => {
                    if (e.target.value) {
                      const ts = new Date(`${e.target.value}T09:00:00`).getTime();
                      setOccurredAt(ts);
                      if (!editingPaydayEntry) {
                        setBudgetCycle(
                          resolveCycleKeyForDate(ts, settings.cycleAnchorDay)
                        );
                      }
                    }
                  }}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
              </label>

              <select
                value={budgetCycle}
                onChange={(e) => setBudgetCycle(e.target.value)}
                className="min-h-[40px] rounded-xl bg-elevated-bg border border-subtle-border px-2.5 text-xs font-bold text-text-main"
              >
                {cycleOptions.map((c) => (
                  <option key={c} value={c}>
                    Kỳ lương {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Danh sách các nhánh phân bổ (hỗ trợ cả VND lẫn %!) */}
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

              {rows.map((row) => {
                const resolvedVal =
                  row.mode === 'percent'
                    ? Math.floor(
                        (salaryAmount * Math.max(0, Number(row.valueStr) || 0)) /
                          100
                      )
                    : Math.max(0, Math.round(Number(row.valueStr) || 0));

                return (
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
                        className="flex-1 min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-sm font-bold text-text-main"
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
                      <div className="inline-flex rounded-xl bg-card-bg border border-subtle-border p-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? {
                                      ...r,
                                      mode: 'fixed',
                                      valueStr: String(resolvedVal || 1_000_000),
                                    }
                                  : r
                              )
                            )
                          }
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            row.mode === 'fixed'
                              ? 'bg-emerald-500 text-zinc-950'
                              : 'text-text-sub'
                          }`}
                        >
                          VND
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? {
                                      ...r,
                                      mode: 'percent',
                                      valueStr:
                                        salaryAmount > 0
                                          ? String(
                                              Math.min(
                                                100,
                                                Math.round(
                                                  (resolvedVal / salaryAmount) *
                                                    100
                                                ) || 10
                                              )
                                            )
                                          : '10',
                                    }
                                  : r
                              )
                            )
                          }
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            row.mode === 'percent'
                              ? 'bg-indigo-500 text-white'
                              : 'text-text-sub'
                          }`}
                        >
                          %
                        </button>
                      </div>

                      <input
                        type="number"
                        inputMode="numeric"
                        value={row.valueStr}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, valueStr: e.target.value }
                                : r
                            )
                          )
                        }
                        className="flex-1 min-w-0 min-h-[38px] rounded-xl bg-card-bg border border-subtle-border px-3 text-base font-extrabold tabular-money text-text-main"
                      />

                      {row.mode === 'percent' && (
                        <MoneyDisplay
                          amount={resolvedVal}
                          compact
                          className="text-xs font-extrabold text-tone-indigo shrink-0"
                        />
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* Phần giữ lại ở tài khoản nhận lương chính (Remainder Allocation) */}
            <Card className="p-3.5 bg-emerald-500/10 border-emerald-500/30 flex items-center justify-between gap-2">
              <div className="text-xs">
                <p className="font-bold text-text-main flex items-center gap-1.5">
                  <CheckCircle
                    size={15}
                    weight="fill"
                    className="text-tone-emerald"
                  />
                  Giữ lại trên {primaryWalletName}
                </p>
                <p className="text-[11px] text-text-sub">
                  Bao gồm phần dư làm tròn — cân bằng 100%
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
              className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main"
            />

            {!editingPaydayEntry && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs">
                  <FloppyDisk
                    size={16}
                    weight="duotone"
                    className="text-tone-indigo shrink-0"
                  />
                  <span className="font-semibold text-text-main">
                    Ghi nhớ khuôn mẫu cho kỳ lương sau
                  </span>
                </div>
                <Switch
                  checked={saveAsTemplate}
                  onCheckedChange={setSaveAsTemplate}
                />
              </div>
            )}

            <Button
              size="lg"
              className="w-full"
              disabled={saving || salaryAmount <= 0 || retainedInPrimary < 0}
              onClick={() => void handleCommitPayday()}
            >
              {editingPaydayEntry
                ? 'Cập nhật Bút toán Phân bổ Lương'
                : 'Xác nhận Nhận & Phân bổ Lương'}
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
