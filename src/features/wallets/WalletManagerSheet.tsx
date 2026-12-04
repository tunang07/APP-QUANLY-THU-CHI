import { useState } from 'react';
import {
  ArrowsLeftRight,
  Check,
  Plus,
  Scales,
  Wallet as WalletIcon,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  reconcileWalletBalanceAtomic,
  saveWalletAtomic,
} from '@/db';
import { VIETNAM_BANK_PRESETS } from '@/db/defaults';
import type { Wallet } from '@/db/schema';
import { formatVND } from '@/lib/finance/formatVND';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface WalletManagerSheetProps {
  wallets: Wallet[];
  privacyMode: boolean;
}

type Mode = 'list' | 'reconcile' | 'create';

export function WalletManagerSheet({
  wallets,
  privacyMode,
}: WalletManagerSheetProps) {
  const {
    walletManagerOpen,
    setWalletManagerOpen,
    openQuickAdd,
  } = useUIStore();

  const [mode, setMode] = useState<Mode>('list');
  const [selectedWallet, setSelectedWallet] = useState<Wallet | null>(null);
  const [actualAmountStr, setActualAmountStr] = useState('');

  // Form tạo ví mới từ Preset Ngân hàng VN
  const [presetCode, setPresetCode] = useState('TCB');
  const [customName, setCustomName] = useState('Techcombank');
  const [initialBalStr, setInitialBalStr] = useState('0');
  const [creditLimitStr, setCreditLimitStr] = useState('3000000');
  const [statementDayStr, setStatementDayStr] = useState('10');

  const chosenPreset =
    VIETNAM_BANK_PRESETS.find((p) => p.code === presetCode) ??
    VIETNAM_BANK_PRESETS[0];

  const handleSelectPreset = (code: string) => {
    setPresetCode(code);
    const p = VIETNAM_BANK_PRESETS.find((item) => item.code === code);
    if (p) setCustomName(p.shortName);
  };

  const handleReconcile = async () => {
    if (!selectedWallet) return;
    const actual = Number(actualAmountStr);
    if (!Number.isFinite(actual)) {
      toast.error('Số dư thực tế không hợp lệ');
      return;
    }

    const { diff } = await reconcileWalletBalanceAtomic(
      selectedWallet.id,
      actual
    );
    if (diff === 0) {
      toast.info('Số dư đã khớp 100%, không cần điều chỉnh!');
    } else {
      toast.success(
        `Đã tạo bút toán kiểm kê (${formatVND(diff, { showSign: true })}) — khớp 100%!`
      );
    }
    setMode('list');
  };

  const handleCreateWallet = async () => {
    if (!customName.trim()) {
      toast.error('Vui lòng nhập tên ví');
      return;
    }

    await saveWalletAtomic({
      name: customName.trim(),
      type: chosenPreset.type,
      bankCode: chosenPreset.code,
      initialBalance: Number(initialBalStr) || 0,
      creditLimit:
        chosenPreset.type === 'credit'
          ? Number(creditLimitStr) || 3_000_000
          : undefined,
      statementDay:
        chosenPreset.type === 'credit'
          ? Math.min(31, Math.max(1, Number(statementDayStr) || 10))
          : undefined,
      color: chosenPreset.color,
      icon: chosenPreset.icon,
    });

    toast.success(`Đã thêm ví ${customName.trim()}!`);
    setMode('list');
  };

  return (
    <Drawer.Root
      open={walletManagerOpen}
      onOpenChange={(open) => {
        setWalletManagerOpen(open);
        if (!open) setMode('list');
      }}
      shouldScaleBackground
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 shrink-0 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <WalletIcon size={19} weight="duotone" className="text-emerald-500" />
              {mode === 'list' && 'Hệ thống Ví & Ngân hàng VN'}
              {mode === 'reconcile' && 'Khớp số dư thực tế'}
              {mode === 'create' && 'Thêm Ví / Ngân hàng mới'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Quản lý danh sách ví ngân hàng Việt Nam, chuyển tiền nội bộ và kiểm kê khớp số dư
            </Drawer.Description>
            <button
              type="button"
              onClick={() =>
                mode === 'list' ? setWalletManagerOpen(false) : setMode('list')
              }
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3 pb-[calc(env(safe-area-inset-bottom,16px)+16px)]">
            {mode === 'list' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    onClick={() => setMode('create')}
                  >
                    <Plus size={15} weight="bold" />
                    Thêm ví mới
                  </Button>
                  <Button
                    size="sm"
                    variant="indigo"
                    onClick={() => {
                      setWalletManagerOpen(false);
                      openQuickAdd({ type: 'transfer' });
                    }}
                  >
                    <ArrowsLeftRight size={15} weight="bold" />
                    Chuyển tiền ví
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {wallets.map((w) => (
                    <Card key={w.id} className="p-3.5 space-y-2.5">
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
                              {w.name}
                            </p>
                            <p className="text-[11px] text-text-dim">
                              {w.type === 'credit'
                                ? `Sao kê ngày ${w.statementDay ?? 10} • Hạn mức ${formatVND(w.creditLimit ?? 0, { compact: true })}`
                                : `Số dư gốc: ${formatVND(w.initialBalance, { compact: true })}`}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <AmountDisplay
                            amount={w.balance}
                            privacyMode={privacyMode}
                            className={cn(
                              'text-sm font-extrabold',
                              w.balance < 0 ? 'text-rose-500' : 'text-text-main'
                            )}
                          />
                          <div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWallet(w);
                                setActualAmountStr(String(w.balance));
                                setMode('reconcile');
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500 hover:underline cursor-pointer"
                            >
                              <Scales size={12} weight="bold" />
                              Khớp số thực tế
                            </button>
                          </div>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </>
            )}

            {mode === 'reconcile' && selectedWallet && (
              <div className="space-y-4">
                <Card className="p-4 bg-elevated-bg space-y-2">
                  <p className="text-xs text-text-sub">
                    Ví đang chọn: <strong className="text-text-main">{selectedWallet.icon} {selectedWallet.name}</strong>
                  </p>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-sub">Số dư trên sổ hiện tại:</span>
                    <span className="font-bold tabular-money text-text-main">
                      {formatVND(selectedWallet.balance)}
                    </span>
                  </div>
                </Card>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-text-main">
                    Nhập số dư thật hiện có trong túi / app ngân hàng (VND)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={actualAmountStr}
                    onChange={(e) => setActualAmountStr(e.target.value)}
                    className="w-full min-h-[48px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-lg font-extrabold tabular-money text-text-main focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[11px] text-text-sub leading-relaxed">
                    Chênh lệch:{' '}
                    <strong className="text-emerald-500 tabular-money">
                      {formatVND(
                        (Number(actualAmountStr) || 0) - selectedWallet.balance,
                        { showSign: true }
                      )}
                    </strong>
                    . App sẽ tự tạo giao dịch &ldquo;Chênh lệch kiểm kê&rdquo; để khớp 100% mà không làm sai lệch biểu đồ ăn tiêu.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => setMode('list')}>
                    Hủy
                  </Button>
                  <Button onClick={handleReconcile}>
                    <Check size={16} weight="bold" />
                    Khớp 100%
                  </Button>
                </div>
              </div>
            )}

            {mode === 'create' && (
              <div className="space-y-3.5">
                <div>
                  <p className="text-xs font-bold text-text-sub mb-2">
                    Chọn Ngân hàng / Ví điện tử Việt Nam
                  </p>
                  <div className="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto no-scrollbar">
                    {VIETNAM_BANK_PRESETS.map((preset) => {
                      const active = preset.code === presetCode;
                      return (
                        <button
                          key={preset.code}
                          type="button"
                          onClick={() => handleSelectPreset(preset.code)}
                          className={cn(
                            'p-2.5 rounded-2xl border text-left transition cursor-pointer',
                            active
                              ? 'border-emerald-500 bg-emerald-500/12'
                              : 'border-subtle-border bg-elevated-bg'
                          )}
                        >
                          <div className="text-lg">{preset.icon}</div>
                          <p className="mt-1 text-[11px] font-bold text-text-main truncate">
                            {preset.shortName}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-text-sub block">
                    Tên hiển thị
                  </label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-sm font-semibold text-text-main focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-text-sub block">
                    {chosenPreset.type === 'credit'
                      ? 'Dư nợ hiện tại (nhập số âm nếu đang nợ, VD: -200000)'
                      : 'Số dư ban đầu (VND)'}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={initialBalStr}
                    onChange={(e) => setInitialBalStr(e.target.value)}
                    className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-sm font-bold tabular-money text-text-main focus:outline-none"
                  />
                </div>

                {chosenPreset.type === 'credit' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Hạn mức cấp (VND)
                      </label>
                      <input
                        type="number"
                        value={creditLimitStr}
                        onChange={(e) => setCreditLimitStr(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-text-sub block mb-1">
                        Ngày chốt sao kê
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={statementDayStr}
                        onChange={(e) => setStatementDayStr(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main"
                      />
                    </div>
                  </div>
                )}

                <Button size="lg" className="w-full" onClick={handleCreateWallet}>
                  <Check size={17} weight="bold" />
                  Tạo ví {customName}
                </Button>
              </div>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
