import { useRef, useState } from 'react';
import {
  Archive,
  ArrowsLeftRight,
  Check,
  CreditCard,
  Plus,
  Scales,
  Tag,
  Wallet as WalletIcon,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { VIETNAM_BANK_REGISTRY } from '@/db/v2/presets';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import { buildAdjustmentEntry } from '@/domain/ledger/builders';
import type { LedgerAccount } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import { useMoney } from '@/hooks/useMoney';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

type PanelMode =
  | 'wallets'
  | 'categories'
  | 'reconcile'
  | 'settle_credit'
  | 'create_wallet'
  | 'create_category';

export function WalletManagerSheet() {
  const portalContainer = usePortalContainer();
  const { walletManagerOpen, setWalletManagerOpen, openQuickAdd } = useUIStore();
  const accounts = useLedgerStore((s) => s.accounts);
  const derived = useLedgerStore((s) => s.derived);
  const settings = useLedgerStore((s) => s.settings);
  const addEntry = useLedgerStore((s) => s.addEntry);
  const saveAccount = useLedgerStore((s) => s.saveAccount);
  const toggleArchiveAccount = useLedgerStore((s) => s.toggleArchiveAccount);
  const settleCreditCard = useLedgerStore((s) => s.settleCreditCard);
  const { formatMoney } = useMoney();

  const [mode, setMode] = useState<PanelMode>('wallets');
  const [selectedWallet, setSelectedWallet] = useState<LedgerAccount | null>(null);
  const [actualBankBalanceStr, setActualBankBalanceStr] = useState('');
  const [statementBalInput, setStatementBalInput] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [paySourceWalletId, setPaySourceWalletId] = useState('wallet_vtb');
  const submittingRef = useRef(false);

  // Form tạo ví
  const [presetCode, setPresetCode] = useState('VTB');
  const [walletName, setWalletName] = useState('VietinBank');
  const [openingBalStr, setOpeningBalStr] = useState('0');
  const [creditLimitStr, setCreditLimitStr] = useState('15000000');
  const [statementDayStr, setStatementDayStr] = useState('10');

  // Form tạo danh mục
  const [catType, setCatType] = useState<'expense' | 'income'>('expense');
  const [catName, setCatName] = useState('');
  const [catIcon, setCatIcon] = useState('🎯');
  const [catBudgetStr, setCatBudgetStr] = useState('500000');
  const [catKeywords, setCatKeywords] = useState('');

  const wallets = accounts.filter((a) => a.type === 'asset_wallet');
  const categories = accounts.filter(
    (a) => a.type === 'expense' || a.type === 'income'
  );

  const chosenPreset =
    VIETNAM_BANK_REGISTRY.find((p) => p.code === presetCode) ??
    VIETNAM_BANK_REGISTRY[0];

  const handleReconcile = async () => {
    if (!selectedWallet || submittingRef.current) return;
    const isCredit = selectedWallet.walletSubType === 'credit';
    const rawNum = Math.round(Number(actualBankBalanceStr));
    if (actualBankBalanceStr.trim() === '' || !Number.isSafeInteger(rawNum)) {
      toast.error('Số dư thực tế không hợp lệ');
      return;
    }

    const actualBank = isCredit ? -Math.abs(rawNum) : rawNum;
    const currentBankBook =
      derived.walletBankTotals.get(selectedWallet.id) ?? 0;
    const diff = actualBank - currentBankBook;
    if (diff === 0) {
      toast.info('Số dư trên sổ đã khớp 100% với thực tế!');
      setMode('wallets');
      return;
    }

    submittingRef.current = true;
    try {
      const nowTs = Date.now();
      const entry = buildAdjustmentEntry({
        walletAccountId: selectedWallet.id,
        deltaAmount: diff,
        occurredAt: nowTs,
        budgetCycle: resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay),
        clientRequestId: uuidv7(),
        note: `Đối soát số dư thực tế ${selectedWallet.name}`,
      });

      await addEntry(entry, `Hoàn tác đối soát ${selectedWallet.name}`);
      toast.success(
        `Đã tạo bút toán đối soát ${formatMoney(diff, { showSign: true })} — khớp 100%!`
      );
      setMode('wallets');
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSaveStatementBalance = async () => {
    if (!selectedWallet) return;
    const stmt = Math.max(0, Math.round(Number(statementBalInput) || 0));
    await saveAccount({ ...selectedWallet, statementBalance: stmt });
    setSelectedWallet({ ...selectedWallet, statementBalance: stmt });
    setPayAmountInput(String(stmt));
    toast.success(`Đã cập nhật dư nợ sao kê đến hạn: ${formatMoney(stmt)}`);
  };

  // Tất toán Thẻ Tín dụng nguyên tử 1 Dexie transaction + 1 Command Undo!
  const handleSettleCredit = async () => {
    if (!selectedWallet || submittingRef.current) return;
    const payAmt = Math.round(Number(payAmountInput) || 0);
    if (payAmt <= 0) {
      toast.error('Nhập số tiền thanh toán thẻ > 0đ');
      return;
    }

    submittingRef.current = true;
    try {
      const nowTs = Date.now();
      const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
      await settleCreditCard({
        creditWallet: selectedWallet,
        sourceWalletId: paySourceWalletId,
        amount: payAmt,
        occurredAt: nowTs,
        budgetCycle: cycle,
        clientRequestId: uuidv7(),
      });
      toast.success(
        `Đã tất toán ${formatMoney(payAmt)} vào ${selectedWallet.name}!`
      );
      setMode('wallets');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi tất toán thẻ');
    } finally {
      submittingRef.current = false;
    }
  };

  const handleCreateWallet = async () => {
    if (submittingRef.current) return;
    if (!walletName.trim()) {
      toast.error('Vui lòng nhập tên ví');
      return;
    }

    submittingRef.current = true;
    try {
      const id = `wallet_${uuidv7().slice(0, 8)}`;
      const nowTs = Date.now();
      const isCredit = chosenPreset.walletSubType === 'credit';
      await saveAccount({
        id,
        name: walletName.trim(),
        type: 'asset_wallet',
        walletSubType: chosenPreset.walletSubType,
        bankCode: chosenPreset.code,
        creditLimit: isCredit
          ? Math.round(Number(creditLimitStr) || 15_000_000)
          : undefined,
        statementDay: isCredit
          ? Math.min(31, Math.max(1, Math.round(Number(statementDayStr) || 10)))
          : undefined,
        color: chosenPreset.color,
        icon: chosenPreset.icon,
        sortOrder: wallets.length + 1,
        createdAt: nowTs,
        archivedAt: null,
      });

      const rawOpenBal = Math.round(Number(openingBalStr) || 0);
      const signedOpenBal = isCredit ? -Math.abs(rawOpenBal) : rawOpenBal;
      if (signedOpenBal !== 0) {
        await addEntry(
          buildAdjustmentEntry({
            walletAccountId: id,
            deltaAmount: signedOpenBal,
            isOpening: true,
            occurredAt: nowTs,
            budgetCycle: resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay),
            clientRequestId: uuidv7(),
            note: `Số dư đầu kỳ ${walletName.trim()}`,
          })
        );
      }

      toast.success(`Đã thêm ví ${walletName.trim()}!`);
      setMode('wallets');
    } finally {
      submittingRef.current = false;
    }
  };

  const handleCreateCategory = async () => {
    if (!catName.trim()) {
      toast.error('Vui lòng nhập tên danh mục');
      return;
    }
    const keywords = catKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await saveAccount({
      id: `cat_${uuidv7().slice(0, 8)}`,
      name: catName.trim(),
      type: catType,
      icon: catIcon || '🎯',
      color: catType === 'income' ? '#10B981' : '#6366F1',
      monthlyBudget:
        catType === 'expense' && Number(catBudgetStr) > 0
          ? Math.round(Number(catBudgetStr))
          : undefined,
      keywords: keywords.length > 0 ? keywords : [catName.trim().toLowerCase()],
      createdAt: Date.now(),
      archivedAt: null,
    });
    toast.success(`Đã tạo danh mục "${catName.trim()}"!`);
    setCatName('');
    setCatKeywords('');
    setMode('categories');
  };

  const reconcileIsCredit = selectedWallet?.walletSubType === 'credit';
  const reconcileBookTotal = selectedWallet
    ? (derived.walletBankTotals.get(selectedWallet.id) ?? 0)
    : 0;
  const reconcilePreviewDelta = selectedWallet
    ? (reconcileIsCredit
        ? -Math.abs(Math.round(Number(actualBankBalanceStr) || 0))
        : Math.round(Number(actualBankBalanceStr) || 0)) - reconcileBookTotal
    : 0;

  return (
    <Drawer.Root
      open={walletManagerOpen}
      onOpenChange={(open) => {
        setWalletManagerOpen(open);
        if (!open) setMode('wallets');
      }}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 shrink-0 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <WalletIcon size={19} weight="duotone" className="text-tone-emerald" />
              {mode === 'wallets' && 'Ví, Ngân hàng & Đối soát'}
              {mode === 'categories' && 'Danh mục & Ngân sách con'}
              {mode === 'reconcile' && 'Đối soát số dư thực tế'}
              {mode === 'settle_credit' && 'Sao kê & Tất toán Thẻ'}
              {mode === 'create_wallet' && 'Thêm Ví / Ngân hàng'}
              {mode === 'create_category' && 'Thêm Danh mục mới'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Quản lý ví ngân hàng, danh mục thu chi, lưu trữ mềm Soft-Archive và đối soát số dư thực tế
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() =>
                mode === 'wallets' || mode === 'categories'
                  ? setWalletManagerOpen(false)
                  : setMode('wallets')
              }
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          {(mode === 'wallets' || mode === 'categories') && (
            <div className="px-4 pt-3">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-elevated-bg">
                <button
                  type="button"
                  onClick={() => setMode('wallets')}
                  className={cn(
                    'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                    mode === 'wallets'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-text-sub'
                  )}
                >
                  Ví &amp; Ngân hàng ({wallets.filter((w) => !w.archivedAt).length})
                </button>
                <button
                  type="button"
                  onClick={() => setMode('categories')}
                  className={cn(
                    'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                    mode === 'categories'
                      ? 'bg-indigo-500 text-white'
                      : 'text-text-sub'
                  )}
                >
                  Danh mục ({categories.filter((c) => !c.archivedAt).length})
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3 pb-[calc(var(--safe-bottom)+16px)]">
            {mode === 'wallets' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" onClick={() => setMode('create_wallet')}>
                    <Plus size={15} weight="bold" />
                    Thêm ví
                  </Button>
                  <Button
                    size="sm"
                    variant="indigo"
                    onClick={() => {
                      setWalletManagerOpen(false);
                      openQuickAdd({ kind: 'transfer' });
                    }}
                  >
                    <ArrowsLeftRight size={15} weight="bold" />
                    Chuyển tiền
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {wallets.map((w) => {
                    const freeBal = derived.walletAvailableTotals.get(w.id) ?? 0;
                    const bankTotal = derived.walletBankTotals.get(w.id) ?? 0;
                    const lockedInEnvelopes = bankTotal - freeBal;
                    const isArchived = w.archivedAt !== null;

                    return (
                      <Card
                        key={w.id}
                        className={cn('p-3.5 space-y-2', isArchived && 'opacity-55')}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="w-10 h-10 rounded-2xl flex items-center justify-center text-lg shrink-0"
                              style={{
                                backgroundColor: `${w.color}22`,
                                border: `1px solid ${w.color}40`,
                              }}
                            >
                              {w.icon}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-text-main truncate">
                                {w.name} {isArchived && '(Đã ẩn)'}
                              </p>
                              <p className="text-[11px] text-text-sub">
                                {lockedInEnvelopes > 0
                                  ? `Tổng App NH: ${formatMoney(bankTotal, { compact: true })} (Hũ: ${formatMoney(lockedInEnvelopes, { compact: true })})`
                                  : w.walletSubType === 'credit'
                                    ? `Sao kê N.${w.statementDay ?? 10}: ${formatMoney(w.statementBalance ?? 0, { compact: true })} • Hiện tại: ${formatMoney(Math.abs(Math.min(0, freeBal)), { compact: true })}`
                                    : 'Khả dụng toàn phần'}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <MoneyDisplay
                              amount={freeBal}
                              className={cn(
                                'text-sm font-extrabold',
                                freeBal < 0 ? 'text-tone-rose' : 'text-text-main'
                              )}
                            />
                            <div className="flex items-center justify-end gap-2 mt-0.5">
                              {!isArchived && w.walletSubType === 'credit' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const curDebt = Math.abs(Math.min(0, freeBal));
                                    const stmt = w.statementBalance ?? 0;
                                    setSelectedWallet(w);
                                    setStatementBalInput(String(stmt));
                                    setPayAmountInput(
                                      String(stmt > 0 ? stmt : curDebt)
                                    );
                                    const defaultSrc =
                                      wallets.find(
                                        (x) =>
                                          x.id === 'wallet_vtb' &&
                                          x.archivedAt === null
                                      )?.id ??
                                      wallets.find(
                                        (x) =>
                                          x.walletSubType !== 'credit' &&
                                          x.archivedAt === null
                                      )?.id ??
                                      'wallet_vtb';
                                    setPaySourceWalletId(defaultSrc);
                                    setMode('settle_credit');
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-tone-indigo cursor-pointer"
                                >
                                  <CreditCard size={12} weight="bold" />
                                  Tất toán
                                </button>
                              )}
                              {!isArchived && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedWallet(w);
                                    setActualBankBalanceStr(
                                      w.walletSubType === 'credit'
                                        ? String(Math.abs(Math.min(0, bankTotal)))
                                        : String(bankTotal)
                                    );
                                    setMode('reconcile');
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-tone-emerald cursor-pointer"
                                >
                                  <Scales size={12} weight="bold" />
                                  Đối soát
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void toggleArchiveAccount(w.id, !isArchived)
                                }
                                title="Ẩn mềm (Soft-Archive) bảo toàn báo cáo lịch sử"
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-text-dim hover:text-text-main cursor-pointer"
                              >
                                <Archive size={12} />
                                {isArchived ? 'Hiện' : 'Ẩn'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </>
            )}

            {mode === 'categories' && (
              <>
                <Button
                  size="sm"
                  className="w-full"
                  onClick={() => setMode('create_category')}
                >
                  <Tag size={15} weight="bold" />
                  Tạo danh mục thu / chi mới
                </Button>

                <div className="space-y-2">
                  {categories.map((c) => {
                    const isArchived = c.archivedAt !== null;
                    return (
                      <Card
                        key={c.id}
                        className={cn(
                          'p-3 flex items-center justify-between gap-2',
                          isArchived && 'opacity-50'
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-xl">{c.icon}</span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-text-main truncate">
                              {c.name}
                            </p>
                            <p className="text-[11px] text-text-dim">
                              {c.type === 'income' ? 'Thu nhập' : 'Chi tiêu'}
                              {c.monthlyBudget
                                ? ` • Hạn mức ${formatMoney(c.monthlyBudget, { compact: true })}`
                                : ''}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            void toggleArchiveAccount(c.id, !isArchived)
                          }
                          className="px-2.5 py-1 rounded-lg bg-elevated-bg border border-subtle-border text-[11px] font-bold text-text-sub cursor-pointer"
                        >
                          {isArchived ? 'Khôi phục' : 'Ẩn mềm'}
                        </button>
                      </Card>
                    );
                  })}
                </div>
              </>
            )}

            {mode === 'settle_credit' && selectedWallet && (
              <div className="space-y-4">
                <Card className="p-4 bg-elevated-bg space-y-2 text-xs">
                  <p className="font-extrabold text-text-main">
                    {selectedWallet.icon} {selectedWallet.name}
                  </p>
                  <div className="flex justify-between">
                    <span className="text-text-sub">
                      Dư nợ sao kê đến hạn (ngày {selectedWallet.statementDay ?? 10}):
                    </span>
                    <MoneyDisplay
                      amount={selectedWallet.statementBalance ?? 0}
                      className="font-extrabold text-tone-amber"
                    />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-sub">
                      Tổng dư nợ hiện tại (Current):
                    </span>
                    <MoneyDisplay
                      amount={Math.abs(
                        Math.min(
                          0,
                          derived.walletAvailableTotals.get(selectedWallet.id) ?? 0
                        )
                      )}
                      className="font-extrabold text-tone-rose"
                    />
                  </div>
                </Card>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-text-sub block">
                    Cập nhật Dư nợ Sao kê chốt kỳ (nếu vừa có bảng sao kê mới):
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={statementBalInput}
                      onChange={(e) => setStatementBalInput(e.target.value)}
                      className="flex-1 min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleSaveStatementBalance()}
                    >
                      Chốt sao kê
                    </Button>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-subtle-border">
                  <label className="text-xs font-bold text-text-main block">
                    Thanh toán dư nợ từ tài khoản ngân hàng:
                  </label>
                  <select
                    value={paySourceWalletId}
                    onChange={(e) => setPaySourceWalletId(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold text-text-main"
                  >
                    {wallets
                      .filter(
                        (w) =>
                          w.archivedAt === null &&
                          w.id !== selectedWallet.id &&
                          w.walletSubType !== 'credit'
                      )
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.icon} {w.name}
                        </option>
                      ))}
                  </select>

                  <input
                    type="number"
                    inputMode="numeric"
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    placeholder="Số tiền thanh toán (VND)"
                    className="w-full min-h-[46px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-lg font-extrabold tabular-money text-text-main"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPayAmountInput(
                          String(selectedWallet.statementBalance ?? 0)
                        )
                      }
                      className="py-1.5 rounded-xl bg-amber-500/12 border border-amber-500/30 text-[11px] font-bold text-tone-amber cursor-pointer"
                    >
                      Trả đủ Sao kê
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPayAmountInput(
                          String(
                            Math.abs(
                              Math.min(
                                0,
                                derived.walletAvailableTotals.get(
                                  selectedWallet.id
                                ) ?? 0
                              )
                            )
                          )
                        )
                      }
                      className="py-1.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-[11px] font-bold text-tone-rose cursor-pointer"
                    >
                      Trả hết Hiện tại
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => setMode('wallets')}>
                    Hủy
                  </Button>
                  <Button onClick={() => void handleSettleCredit()}>
                    <Check size={16} weight="bold" />
                    Tất toán ngay
                  </Button>
                </div>
              </div>
            )}

            {mode === 'reconcile' && selectedWallet && (
              <div className="space-y-4">
                <Card className="p-4 bg-elevated-bg space-y-2 text-xs">
                  <p className="font-bold text-text-main">
                    {selectedWallet.icon} {selectedWallet.name}
                  </p>
                  <div className="flex justify-between">
                    <span className="text-text-sub">
                      {reconcileIsCredit
                        ? 'Dư nợ hiện tại trên sổ:'
                        : 'Số dư App NH trên sổ (gồm Hũ con):'}
                    </span>
                    <MoneyDisplay
                      amount={
                        reconcileIsCredit
                          ? Math.abs(Math.min(0, reconcileBookTotal))
                          : reconcileBookTotal
                      }
                      className="font-extrabold text-text-main"
                    />
                  </div>
                </Card>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-text-main block">
                    {reconcileIsCredit
                      ? 'Nhập tổng dư nợ thực tế trên App Ngân hàng (nhập số dương):'
                      : 'Nhập số dư thực tế đang hiện trên App Ngân hàng / trong túi:'}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={actualBankBalanceStr}
                    onChange={(e) => setActualBankBalanceStr(e.target.value)}
                    className="w-full min-h-[48px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-lg font-extrabold tabular-money text-text-main"
                  />
                  <p className="text-xs text-text-sub">
                    Chênh lệch cần điều chỉnh:{' '}
                    <strong className="text-tone-emerald tabular-money">
                      {formatMoney(reconcilePreviewDelta, { showSign: true })}
                    </strong>
                    . Ghi vào bút toán <code className="font-semibold">adjustment</code> — không làm lệch báo cáo ăn tiêu.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => setMode('wallets')}>
                    Hủy
                  </Button>
                  <Button onClick={() => void handleReconcile()}>
                    <Check size={16} weight="bold" />
                    Cân bằng 100%
                  </Button>
                </div>
              </div>
            )}

            {mode === 'create_wallet' && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto no-scrollbar">
                  {VIETNAM_BANK_REGISTRY.map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      onClick={() => {
                        setPresetCode(p.code);
                        setWalletName(p.shortName);
                      }}
                      className={cn(
                        'p-2.5 rounded-2xl border text-left transition cursor-pointer',
                        presetCode === p.code
                          ? 'border-emerald-500 bg-emerald-500/12'
                          : 'border-subtle-border bg-elevated-bg'
                      )}
                    >
                      <div className="text-lg">{p.icon}</div>
                      <p className="mt-1 text-[11px] font-bold text-text-main truncate">
                        {p.shortName}
                      </p>
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={walletName}
                  onChange={(e) => setWalletName(e.target.value)}
                  placeholder="Tên ví hiển thị"
                  className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main"
                />

                <input
                  type="number"
                  inputMode="numeric"
                  value={openingBalStr}
                  onChange={(e) => setOpeningBalStr(e.target.value)}
                  placeholder={
                    chosenPreset.walletSubType === 'credit'
                      ? 'Dư nợ đầu kỳ nếu có (nhập số dương VND)'
                      : 'Số dư đầu kỳ (VND)'
                  }
                  className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base font-bold tabular-money text-text-main"
                />

                {chosenPreset.walletSubType === 'credit' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      value={creditLimitStr}
                      onChange={(e) => setCreditLimitStr(e.target.value)}
                      placeholder="Hạn mức (VND)"
                      className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={31}
                      value={statementDayStr}
                      onChange={(e) => setStatementDayStr(e.target.value)}
                      placeholder="Ngày sao kê"
                      className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
                    />
                  </div>
                )}

                <Button
                  size="lg"
                  className="w-full"
                  onClick={() => void handleCreateWallet()}
                >
                  <Check size={17} weight="bold" />
                  Tạo ví {walletName}
                </Button>
              </div>
            )}

            {mode === 'create_category' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-elevated-bg">
                  <button
                    type="button"
                    onClick={() => setCatType('expense')}
                    className={cn(
                      'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                      catType === 'expense'
                        ? 'bg-rose-500 text-white'
                        : 'text-text-sub'
                    )}
                  >
                    Danh mục Chi
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatType('income')}
                    className={cn(
                      'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                      catType === 'income'
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'text-text-sub'
                    )}
                  >
                    Danh mục Thu
                  </button>
                </div>

                <div className="grid grid-cols-[64px_1fr] gap-2">
                  <input
                    type="text"
                    value={catIcon}
                    onChange={(e) => setCatIcon(e.target.value)}
                    className="min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border text-center text-xl"
                  />
                  <input
                    type="text"
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="Tên danh mục (VD: Thú cưng, Đầu tư)"
                    className="min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main"
                  />
                </div>

                {catType === 'expense' && (
                  <input
                    type="number"
                    inputMode="numeric"
                    value={catBudgetStr}
                    onChange={(e) => setCatBudgetStr(e.target.value)}
                    placeholder="Hạn mức ngân sách kỳ (VND)"
                    className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base font-bold tabular-money text-text-main"
                  />
                )}

                <input
                  type="text"
                  value={catKeywords}
                  onChange={(e) => setCatKeywords(e.target.value)}
                  placeholder="Từ khóa NLP (ngăn bằng dấu phẩy)"
                  className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main"
                />

                <Button
                  size="lg"
                  className="w-full"
                  onClick={() => void handleCreateCategory()}
                >
                  <Check size={17} weight="bold" />
                  Lưu danh mục
                </Button>
              </div>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
