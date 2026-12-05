import { useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  PiggyBank,
  Plus,
  X,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { addDays, format } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import { buildTransferEntry } from '@/domain/ledger/builders';
import type { LedgerAccount } from '@/domain/ledger/types';
import { uuidv7 } from '@/domain/ledger/uuidv7';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useMoney } from '@/hooks/useMoney';
import { useLedgerStore } from '@/stores/useLedgerStore';

interface SavingsJarsSectionProps {
  vm: CycleViewModel;
}

const JAR_ICONS = ['🛡️', '✈️', '🛵', '💻', '🏥', '🧧', '🏠', '💍'];
const JAR_COLORS = ['#6366F1', '#10B981', '#EC4899', '#F59E0B', '#06B6D4'];

/**
 * Hũ tích lũy Sinking Funds theo mô hình Phong bì Sổ cái Kép:
 * - Mỗi hũ là một `asset_envelope` gắn chặt `parentWalletId`.
 * - Nạp/Rút hũ gắn cờ `isEnvelopeTransfer: true` + `clientRequestId` chống double-tap.
 */
export function SavingsJarsSection({ vm }: SavingsJarsSectionProps) {
  const portalContainer = usePortalContainer();
  const { activeEnvelopes, activeWallets, accountMap, derived, settings } = vm;
  const addEntry = useLedgerStore((s) => s.addEntry);
  const saveAccount = useLedgerStore((s) => s.saveAccount);
  const toggleArchiveAccount = useLedgerStore((s) => s.toggleArchiveAccount);
  const { formatMoney } = useMoney();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [targetStr, setTargetStr] = useState('10000000');
  const [parentWalletId, setParentWalletId] = useState(
    activeWallets[0]?.id ?? 'wallet_vtb'
  );
  const [icon, setIcon] = useState('🛡️');
  const [color, setColor] = useState('#6366F1');

  const [moveTarget, setMoveTarget] = useState<{
    envelope: LedgerAccount;
    direction: 'deposit' | 'withdraw';
  } | null>(null);
  const [moveAmountStr, setMoveAmountStr] = useState('500000');
  const movingRef = useRef(false);

  const handleMoveEnvelope = async (
    envelope: LedgerAccount,
    direction: 'deposit' | 'withdraw',
    amount: number
  ) => {
    if (movingRef.current) return;
    const parentId = envelope.parentWalletId ?? activeWallets[0]?.id;
    if (!parentId || amount <= 0) {
      toast.error('Nhập số tiền hợp lệ lớn hơn 0đ');
      return;
    }

    const currentBal = derived.accountBalances.get(envelope.id) ?? 0;
    if (direction === 'withdraw' && amount > currentBal) {
      toast.error('Số tiền rút vượt quá số dư đang có trong hũ');
      return;
    }

    movingRef.current = true;
    try {
      const nowTs = Date.now();
      const cycle = resolveCycleKeyForDate(nowTs, settings.cycleAnchorDay);
      const entry = buildTransferEntry({
        amount,
        fromAccountId: direction === 'deposit' ? parentId : envelope.id,
        toAccountId: direction === 'deposit' ? envelope.id : parentId,
        occurredAt: nowTs,
        budgetCycle: cycle,
        isEnvelopeTransfer: true,
        clientRequestId: uuidv7(),
        note:
          direction === 'deposit'
            ? `Bỏ ống vào "${envelope.name}"`
            : `Rút tiền từ "${envelope.name}" về ví`,
      });

      await addEntry(entry);

      if (
        direction === 'deposit' &&
        envelope.targetAmount &&
        currentBal < envelope.targetAmount &&
        currentBal + amount >= envelope.targetAmount
      ) {
        confetti({ particleCount: 95, spread: 75, origin: { y: 0.65 } });
        toast.success(`🎉 Cán đích 100% mục tiêu "${envelope.name}"!`);
      } else {
        toast.success(
          direction === 'deposit'
            ? `Đã khoanh ${formatMoney(amount, { compact: true })} từ ví mẹ vào "${envelope.name}"`
            : `Đã rút ${formatMoney(amount, { compact: true })} từ "${envelope.name}" về ví khả dụng`
        );
      }
      setMoveTarget(null);
    } finally {
      movingRef.current = false;
    }
  };

  const handleCreateJar = async () => {
    const target = Math.round(Number(targetStr));
    if (!name.trim() || target <= 0) {
      toast.error('Nhập tên quỹ và mục tiêu > 0đ');
      return;
    }
    await saveAccount({
      id: `env_${uuidv7().slice(0, 8)}`,
      name: name.trim(),
      type: 'asset_envelope',
      parentWalletId: parentWalletId || activeWallets[0]?.id || 'wallet_vtb',
      targetAmount: target,
      icon,
      color,
      sortOrder: activeEnvelopes.length + 1,
      createdAt: Date.now(),
      archivedAt: null,
    });
    toast.success(`Đã mở quỹ tích lũy "${name.trim()}"!`);
    setName('');
    setCreateOpen(false);
  };

  const estimateReachDate = (env: LedgerAccount, current: number): string => {
    const target = env.targetAmount ?? 0;
    if (target > 0 && current >= target) return 'Đã cán đích 100% 🎉';
    if (current <= 0 || target <= 0) {
      return 'Khoanh khoản đầu tiên để theo dõi tiến độ';
    }
    const elapsedDays = Math.floor((Date.now() - env.createdAt) / 86_400_000);
    if (elapsedDays < 3) {
      return 'Mới tạo quỹ — đang theo dõi nhịp tích lũy';
    }
    const pace = current / elapsedDays;
    if (pace <= 0) return 'Chưa có nhịp tích lũy';
    const daysLeft = Math.min(1825, Math.ceil((target - current) / pace));
    return `Dự kiến đạt: ${format(addDays(new Date(), daysLeft), 'dd/MM/yy')}`;
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PiggyBank size={19} weight="duotone" className="text-tone-indigo" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Hũ tích lũy &amp; Quỹ phong bì (Sinking Funds)
            </h2>
            <p className="text-[11px] text-text-dim">
              Khoanh trực tiếp từ ví mẹ — 0% đếm trùng, hỗ trợ nạp &amp; rút
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant="indigo"
          className="shrink-0 whitespace-nowrap"
          onClick={() => setCreateOpen(true)}
        >
          <Plus size={14} weight="bold" />
          Tạo quỹ
        </Button>
      </div>

      {activeEnvelopes.length === 0 ? (
        <p className="text-xs text-text-sub py-2 text-center">
          Chưa có quỹ tích lũy nào. Bấm &ldquo;Tạo quỹ&rdquo; để khoanh mục tiêu (quỹ dự phòng, du lịch, bảo hiểm xe, quỹ Tết...).
        </p>
      ) : (
        <div className="space-y-3">
          {activeEnvelopes.map((env) => {
            const current = derived.accountBalances.get(env.id) ?? 0;
            const target = env.targetAmount ?? 1;
            const pct = Math.min(100, Math.round((current / target) * 100));
            const parentName = env.parentWalletId
              ? accountMap.get(env.parentWalletId)?.name ?? 'Ví mẹ'
              : 'Ví mẹ';

            return (
              <div
                key={env.id}
                className="relative overflow-hidden rounded-2xl bg-elevated-bg border border-subtle-border p-3.5 space-y-2.5"
              >
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-700"
                  style={{
                    width: `${pct}%`,
                    background: `linear-gradient(90deg, ${env.color}18 0%, ${env.color}2E 100%)`,
                  }}
                />

                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-card-bg border border-subtle-border flex items-center justify-center text-lg shrink-0">
                      {env.icon}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-text-main truncate">
                        {env.name}
                      </p>
                      <p className="text-[11px] text-text-sub truncate">
                        Gắn {parentName} • {estimateReachDate(env, current)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className="text-sm font-extrabold tabular-money"
                      style={{ color: env.color }}
                    >
                      {pct}%
                    </span>
                    {current === 0 && (
                      <button
                        type="button"
                        onClick={() => void toggleArchiveAccount(env.id, true)}
                        aria-label={`Ẩn hũ ${env.name}`}
                        title="Ẩn hũ đã rút trống"
                        className="p-1 text-text-dim hover:text-tone-rose cursor-pointer"
                      >
                        <Archive size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative z-10 h-2 rounded-full bg-card-bg/90 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${pct}%`, backgroundColor: env.color }}
                  />
                </div>

                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="text-[11px] text-text-sub">
                    <MoneyDisplay
                      amount={current}
                      className="font-extrabold text-text-main"
                    />{' '}
                    / <MoneyDisplay amount={target} compact />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMoveTarget({ envelope: env, direction: 'deposit' });
                        setMoveAmountStr('500000');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-card-bg border border-subtle-border px-2.5 py-1 text-[11px] font-bold text-tone-emerald cursor-pointer"
                    >
                      <ArrowDown size={12} weight="bold" />
                      Bỏ hũ
                    </button>
                    {current > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoveTarget({ envelope: env, direction: 'withdraw' });
                          setMoveAmountStr(String(Math.min(current, 500_000)));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-card-bg border border-subtle-border px-2.5 py-1 text-[11px] font-bold text-tone-amber cursor-pointer"
                      >
                        <ArrowUp size={12} weight="bold" />
                        Rút hũ
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sheet Bỏ hũ / Rút hũ */}
      <Drawer.Root
        open={Boolean(moveTarget)}
        onOpenChange={(o) => !o && setMoveTarget(null)}
        shouldScaleBackground={!portalContainer}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3 outline-none">
            <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <Drawer.Title className="text-base font-extrabold text-text-main">
              {moveTarget?.direction === 'deposit'
                ? `Bỏ ống vào "${moveTarget.envelope.name}"`
                : `Rút từ "${moveTarget?.envelope.name}" về ví mẹ`}
            </Drawer.Title>
            <Drawer.Description className="text-xs text-text-sub">
              Thực hiện bằng bút toán chuyển nội bộ Sổ cái Kép — tổng tài sản ròng giữ nguyên.
            </Drawer.Description>

            <input
              type="number"
              inputMode="numeric"
              value={moveAmountStr}
              onChange={(e) => setMoveAmountStr(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl bg-elevated-bg border border-subtle-border px-4 text-lg font-extrabold tabular-money text-text-main"
            />

            <div className="flex gap-2">
              {[200_000, 500_000, 1_000_000, 2_000_000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setMoveAmountStr(String(v))}
                  className="flex-1 py-1.5 rounded-xl bg-elevated-bg border border-subtle-border text-xs font-bold tabular-money text-text-sub cursor-pointer"
                >
                  {formatMoney(v, { compact: true })}
                </button>
              ))}
            </div>

            <Button
              size="lg"
              className="w-full"
              onClick={() =>
                moveTarget &&
                void handleMoveEnvelope(
                  moveTarget.envelope,
                  moveTarget.direction,
                  Math.round(Number(moveAmountStr) || 0)
                )
              }
            >
              Xác nhận
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Sheet Tạo Hũ Mới */}
      <Drawer.Root
        open={createOpen}
        onOpenChange={setCreateOpen}
        shouldScaleBackground={!portalContainer}
      >
        <Drawer.Portal container={portalContainer}>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3 outline-none">
            <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="flex items-center justify-between">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Mở quỹ tích lũy mới (Sinking Fund)
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Tạo quỹ tích lũy gắn với một ví ngân hàng mẹ
              </Drawer.Description>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {JAR_ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setIcon(ic)}
                  className={`w-10 h-10 rounded-xl text-xl flex items-center justify-center border shrink-0 cursor-pointer ${
                    icon === ic
                      ? 'border-emerald-500 bg-emerald-500/15'
                      : 'border-subtle-border bg-elevated-bg'
                  }`}
                >
                  {ic}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              {JAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Chọn màu ${c}`}
                  onClick={() => setColor(c)}
                  className="w-7 h-7 rounded-full cursor-pointer"
                  style={{
                    backgroundColor: c,
                    outline: color === c ? '2px solid currentColor' : 'none',
                  }}
                />
              ))}
            </div>

            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên quỹ (VD: Quỹ dự phòng 6 tháng, Quỹ Tết)"
              className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main"
            />

            <input
              type="number"
              inputMode="numeric"
              value={targetStr}
              onChange={(e) => setTargetStr(e.target.value)}
              placeholder="Số tiền mục tiêu (VND)"
              className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base font-bold tabular-money text-text-main"
            />

            <div>
              <label className="text-xs font-bold text-text-sub block mb-1">
                Ví mẹ giữ tiền của quỹ này:
              </label>
              <select
                value={parentWalletId}
                onChange={(e) => setParentWalletId(e.target.value)}
                className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold text-text-main"
              >
                {activeWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.icon} {w.name}
                  </option>
                ))}
              </select>
            </div>

            <Button size="lg" className="w-full" onClick={() => void handleCreateJar()}>
              Tạo quỹ tích lũy
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
