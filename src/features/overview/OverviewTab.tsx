import { useState } from 'react';
import {
  ArrowRight,
  Flame,
  GearSix,
  PencilSimple,
  PlayCircle,
  Plus,
  ShieldWarning,
  Sparkle,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { SwipeableLedgerRow } from '@/components/shared/SwipeableLedgerRow';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useHaptics } from '@/hooks/useHaptics';
import { useMoney } from '@/hooks/useMoney';
import { toPhoBowls } from '@/lib/finance/formatVND';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';
import { BalanceCarousel } from './BalanceCarousel';

interface OverviewTabProps {
  vm: CycleViewModel;
}

export function OverviewTab({ vm }: OverviewTabProps) {
  const [seeding, setSeeding] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  const {
    openQuickAdd,
    openEditEntry,
    setActiveTab,
    setWalletManagerOpen,
    setWrappedModalOpen,
    setPaydayWizardOpen,
    setMonthEndCloseOpen,
  } = useUIStore();

  const updateSettings = useLedgerStore((s) => s.updateSettings);
  const softDeleteEntry = useLedgerStore((s) => s.softDeleteEntry);
  const restoreEntry = useLedgerStore((s) => s.restoreEntry);
  const rebuildDemoAndSwitch = useLedgerStore((s) => s.rebuildDemoAndSwitch);

  const { triggerLight, triggerSuccess } = useHaptics();
  const { formatMoney, privacyMode } = useMoney();

  const {
    tenant,
    settings,
    activeWallets,
    accountMap,
    allActiveEntries,
    dayGroups,
    derived,
    totals,
    safeToSpend,
    zeroSpendDays,
    insights,
    totalEnvelopeTarget,
    cycleWindow,
  } = vm;

  // Nhắc sao lưu nếu đã quá 14 ngày chưa backup (Chống iOS Storage Eviction!)
  const daysSinceBackup = settings.lastBackupAt
    ? Math.floor((Date.now() - settings.lastBackupAt) / 86_400_000)
    : null;
  const needsBackupNudge =
    tenant === 'prod' &&
    allActiveEntries.length >= 5 &&
    (daysSinceBackup === null || daysSinceBackup >= 14);

  const handleOpenDemoSandbox = async () => {
    setSeeding(true);
    try {
      const res = await rebuildDemoAndSwitch();
      triggerSuccess();
      confetti({ particleCount: 70, spread: 65, origin: { y: 0.7 } });
      toast.success(
        `Đã mở Sandbox Minh họa (${res.entryCount} bút toán kép) — Sổ thật của bạn hoàn toàn tách biệt!`
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleDelete = async (entryId: string) => {
    triggerLight();
    const removed = await softDeleteEntry(entryId);
    if (!removed) return;

    toast('Đã chuyển bút toán vào thùng rác mềm', {
      description: removed.note || 'Giao dịch sổ cái',
      action: {
        label: 'Hoàn tác',
        onClick: () => {
          void restoreEntry(entryId);
          toast.success('Đã khôi phục nguyên trạng bút toán!');
        },
      },
    });
  };

  const handleSaveBudget = async () => {
    const nextVal = Math.round(Number(budgetDraft));
    if (Number.isFinite(nextVal) && nextVal >= 500_000) {
      await updateSettings({ monthlyBudget: nextVal });
      toast.success(`Đã đặt ngân sách kỳ: ${formatMoney(nextVal)}`);
      setEditingBudget(false);
    } else {
      toast.error('Ngân sách tối thiểu 500.000đ');
    }
  };

  const gaugeColor =
    safeToSpend.status === 'uninitialized'
      ? '#64748B'
      : safeToSpend.status === 'safe'
        ? '#10B981'
        : safeToSpend.status === 'warning'
          ? '#F59E0B'
          : '#F43F5E';

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - safeToSpend.progressRatio);

  return (
    <div className="px-4 space-y-4 pb-safe-dock">
      {/* Cảnh báo sao lưu sau 14 ngày trên sổ thật */}
      {needsBackupNudge && (
        <Card className="p-3.5 border-amber-500/35 bg-amber-500/10 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldWarning
              size={19}
              weight="duotone"
              className="text-tone-amber shrink-0 mt-0.5"
            />
            <div className="text-xs">
              <p className="font-bold text-text-main">
                {daysSinceBackup === null
                  ? 'Chưa có bản sao lưu iCloud nào'
                  : `Đã ${daysSinceBackup} ngày bạn chưa sao lưu sổ`}
              </p>
              <p className="text-[11px] text-text-sub">
                Xuất 1 file JSON sang iCloud để chống iOS tự dọn bộ nhớ.
              </p>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setActiveTab('hub')}>
            Sao lưu
          </Button>
        </Card>
      )}

      {/* Thẻ Khởi động nhanh Sandbox Minh họa (Multi-Tenant an toàn tuyệt đối P0-2) */}
      {tenant === 'prod' && allActiveEntries.length === 0 && (
        <Card className="relative overflow-hidden p-4 border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-card-bg to-indigo-500/10">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-2xl shrink-0">
              🚀
            </div>
            <div className="space-y-1.5 flex-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-tone-emerald">
                <Sparkle size={12} weight="fill" />
                Sổ thật đang sạch 0đ
              </span>
              <h2 className="text-sm font-extrabold text-text-main">
                Bắt đầu ghi thật hoặc xem thử Sandbox Minh họa
              </h2>
              <p className="text-xs text-text-sub leading-relaxed">
                Dữ liệu minh họa chạy trên database riêng biệt (<code className="font-semibold">vibevidb_demo</code>), tuyệt đối không bao giờ ghi đè hay làm mất dữ liệu thật của bạn.
              </p>
              <div className="pt-1.5 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => openQuickAdd()}>
                  <Plus size={14} weight="bold" />
                  Ghi khoản thật đầu tiên
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleOpenDemoSandbox()}
                  disabled={seeding}
                >
                  {seeding ? 'Đang tạo...' : '🧪 Mở Sandbox Minh họa'}
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 1. APPLE WALLET 3-SLIDE CAROUSEL */}
      <BalanceCarousel
        netWorth={derived.netWorth}
        totalReceivables={derived.totalReceivables}
        totalPayables={derived.totalPayables}
        cycleIncome={totals.totalIncome}
        cycleExpense={totals.totalExpense}
        fixedExpense={totals.fixedExpense}
        discretionaryExpense={totals.discretionaryExpense + totals.irregularExpense}
        totalRefunds={totals.totalRefunds}
        totalEnvelopes={derived.totalEnvelopes}
        totalEnvelopeTarget={totalEnvelopeTarget}
        walletCount={activeWallets.length}
      />

      {/* 2. ĐỒNG HỒ SAFE-TO-SPEND (UNINITIALIZED + CHẶN BỞI TIỀN MẶT KHẢ DỤNG + 100% PRIVACY SAFE) */}
      <Card className="p-4 space-y-3" data-testid="safe-to-spend-card">
        {safeToSpend.isUninitialized ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-text-sub">
                Hạn mức chi hôm nay
              </span>
              <span className="rounded-full bg-zinc-500/15 border border-subtle-border px-2.5 py-0.5 text-[11px] font-bold text-text-sub">
                Chưa khởi tạo
              </span>
            </div>
            <p className="text-sm font-bold text-text-main leading-snug">
              Nhập số dư ban đầu VietinBank / Agribank hoặc ghi khoản lương đầu tiên để kích hoạt đồng hồ Safe-to-Spend.
            </p>
            <div className="flex flex-wrap gap-2 pt-0.5">
              <Button size="sm" onClick={() => setPaydayWizardOpen(true)}>
                💼 Ghi &amp; Phân bổ Lương
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setMonthEndCloseOpen(true)}
              >
                ⚖️ Nhập số dư đầu kỳ
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative w-[104px] h-[104px] shrink-0 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 104 104">
                <circle
                  cx="52"
                  cy="52"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="9"
                  className="text-zinc-200 dark:text-zinc-800"
                />
                <circle
                  cx="52"
                  cy="52"
                  r={radius}
                  fill="none"
                  stroke={gaugeColor}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-500 ease-out"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-1">
                <span className="text-[11px] font-semibold text-text-dim">
                  {safeToSpend.temporalStatus === 'CURRENT'
                    ? `Còn ${safeToSpend.daysRemaining}n`
                    : safeToSpend.temporalStatus === 'PAST'
                      ? 'Đã kết'
                      : 'Dự kiến'}
                </span>
                <span
                  className="text-xs font-extrabold tabular-money"
                  style={{ color: gaugeColor }}
                >
                  {Math.round(safeToSpend.progressRatio * 100)}%
                </span>
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setBudgetDraft(String(settings.monthlyBudget));
                    setEditingBudget((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-text-sub hover:text-text-main whitespace-nowrap cursor-pointer"
                >
                  <span>
                    {safeToSpend.temporalStatus === 'CURRENT'
                      ? 'Hôm nay được tiêu'
                      : safeToSpend.temporalStatus === 'PAST'
                        ? 'Dư ngân sách kỳ'
                        : 'Ngân sách dự kiến'}
                  </span>
                  <PencilSimple size={12} />
                </button>
              </div>

              <MoneyDisplay
                amount={safeToSpend.remainingToday}
                className={cn(
                  'text-2xl font-extrabold tracking-tight block',
                  safeToSpend.status === 'safe' && 'text-tone-emerald',
                  safeToSpend.status === 'warning' && 'text-tone-amber',
                  safeToSpend.status === 'danger' && 'text-tone-rose'
                )}
              />

              <div className="flex flex-wrap items-center gap-1.5">
                {zeroSpendDays > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10.5px] font-bold text-tone-amber">
                    <Flame size={11} weight="fill" />
                    {zeroSpendDays} ngày 0đ
                  </span>
                )}
                {safeToSpend.isCashConstrained && (
                  <span className="inline-flex items-center rounded-full bg-rose-500/12 border border-rose-500/30 px-2 py-0.5 text-[10.5px] font-bold text-tone-rose">
                    Giới hạn tiền mặt khả dụng
                  </span>
                )}
              </div>

              <p className="text-[11px] leading-snug text-text-sub">
                {safeToSpend.temporalStatus !== 'CURRENT' ? (
                  <>
                    Tổng chi ròng kỳ {cycleWindow.label}:{' '}
                    <MoneyDisplay
                      amount={safeToSpend.spentTotalCycle}
                      className="font-bold text-text-main"
                    />
                  </>
                ) : safeToSpend.status === 'danger' ? (
                  <>
                    Vượt định mức hôm nay! Cần giảm{' '}
                    <MoneyDisplay
                      amount={safeToSpend.rebalanceCutTomorrow}
                      className="font-bold text-tone-rose"
                    />
                    /ngày từ mai.
                  </>
                ) : (
                  <>
                    Hạn mức kỳ:{' '}
                    <MoneyDisplay
                      amount={settings.monthlyBudget}
                      compact
                      className="font-bold text-text-main"
                    />
                    {!privacyMode && (
                      <>
                        {' '}
                        • Dư ~{toPhoBowls(Math.max(0, safeToSpend.remainingToday))} bát phở
                      </>
                    )}
                  </>
                )}
              </p>
            </div>
          </div>
        )}

        {editingBudget && (
          <div className="pt-2 border-t border-subtle-border flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              placeholder="Ngân sách mục tiêu kỳ"
              className="flex-1 min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 font-bold tabular-money text-text-main focus:outline-none"
            />
            <Button size="sm" onClick={() => void handleSaveBudget()}>
              Lưu
            </Button>
          </div>
        )}
      </Card>

      {/* Dải thao tác nhanh cho Người nhận lương */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setPaydayWizardOpen(true)}
          className="rounded-2xl bg-card-bg border border-subtle-border px-3 py-2.5 flex items-center gap-2 text-left active:scale-[0.98] transition cursor-pointer"
        >
          <span className="text-lg">💼</span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-text-main truncate">
              Phân bổ Lương
            </p>
            <p className="text-[10.5px] text-text-dim truncate">
              VietinBank → Hũ &amp; Agri
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMonthEndCloseOpen(true)}
          className="rounded-2xl bg-card-bg border border-subtle-border px-3 py-2.5 flex items-center gap-2 text-left active:scale-[0.98] transition cursor-pointer"
        >
          <span className="text-lg">🧾</span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-text-main truncate">
              Đối soát 5 phút
            </p>
            <p className="text-[10.5px] text-text-dim truncate">
              Khớp App NH &amp; Khóa sổ
            </p>
          </div>
        </button>
      </div>

      {/* 3. TRỢ LÝ CẢNH BÁO THÔNG MINH (CHỐNG NHIỄU CHI CỐ ĐỊNH + 100% PRIVACY SAFE) */}
      {insights.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-sm font-bold text-text-main flex items-center gap-1.5">
              <Sparkle size={15} weight="fill" className="text-tone-emerald" />
              Trợ lý cảnh báo thông minh
            </h2>
            <button
              type="button"
              onClick={() => setWrappedModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1 text-[11px] font-bold text-tone-indigo cursor-pointer"
            >
              <PlayCircle size={14} weight="fill" />
              Wrapped
            </button>
          </div>

          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
            {insights.map((ins) => (
              <Card
                key={ins.id}
                className={cn(
                  'min-w-[235px] max-w-[260px] p-3.5 shrink-0 space-y-1',
                  ins.tone === 'rose' && 'border-rose-500/25 bg-rose-500/[0.05]',
                  ins.tone === 'amber' && 'border-amber-500/25 bg-amber-500/[0.05]',
                  ins.tone === 'emerald' &&
                    'border-emerald-500/25 bg-emerald-500/[0.05]',
                  ins.tone === 'indigo' &&
                    'border-indigo-500/25 bg-indigo-500/[0.05]'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-base">{ins.emoji}</span>
                    <p className="text-xs font-extrabold text-text-main truncate">
                      {ins.title}
                    </p>
                  </div>
                  {ins.moneyValue !== undefined && (
                    <MoneyDisplay
                      amount={ins.moneyValue}
                      compact
                      className="text-xs font-extrabold text-text-main shrink-0"
                    />
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-text-sub">
                  {ins.description}
                  {!privacyMode && ins.phoBowls ? (
                    <> (~{ins.phoBowls} bát phở)</>
                  ) : null}
                </p>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* 4. HỆ THỐNG VÍ & NGÂN HÀNG */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-sm font-bold text-text-main">
            Ví khả dụng &amp; Đối soát
          </h2>
          <button
            type="button"
            onClick={() => setWalletManagerOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-bold text-tone-emerald cursor-pointer"
          >
            <GearSix size={14} weight="duotone" />
            Quản lý &amp; Đối soát
          </button>
        </div>

        <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
          {activeWallets.map((w) => {
            const freeBal = derived.walletAvailableTotals.get(w.id) ?? 0;
            const bankTotal = derived.walletBankTotals.get(w.id) ?? 0;
            return (
              <Card
                key={w.id}
                onClick={() => setWalletManagerOpen(true)}
                className="min-w-[154px] p-3.5 shrink-0 flex flex-col justify-between gap-2 cursor-pointer hover:border-emerald-500/35 transition"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-base"
                    style={{
                      backgroundColor: `${w.color}20`,
                      border: `1px solid ${w.color}38`,
                    }}
                  >
                    {w.icon}
                  </span>
                  <span className="text-[11px] font-bold uppercase text-text-dim">
                    {w.walletSubType === 'credit' ? 'Trả sau' : w.bankCode ?? 'Ví'}
                  </span>
                </div>

                <div>
                  <p className="text-xs font-semibold text-text-sub truncate">
                    {w.name}
                  </p>
                  <MoneyDisplay
                    amount={freeBal}
                    className={cn(
                      'text-sm font-extrabold mt-0.5',
                      freeBal < 0 ? 'text-tone-rose' : 'text-text-main'
                    )}
                  />
                  {bankTotal !== freeBal && (
                    <p className="text-[11px] text-text-dim tabular-money mt-0.5">
                      App NH: <MoneyDisplay amount={bankTotal} compact />
                    </p>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 5. GIAO DỊCH GẦN ĐÂY */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Bút toán gần đây
            </h2>
            {dayGroups.length > 0 && (
              <p className="text-[11px] text-text-dim">
                Chạm để sửa • Vuốt trái để xóa mềm (có Hoàn tác)
              </p>
            )}
          </div>
          {dayGroups.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className="inline-flex items-center gap-1 text-xs font-bold text-tone-emerald cursor-pointer"
            >
              Mở sổ
              <ArrowRight size={13} weight="bold" />
            </button>
          )}
        </div>

        {dayGroups.length === 0 ? (
          <EmptyState
            emoji="🍜"
            title="Chưa có giao dịch trong chu kỳ này"
            description="Bấm dấu (+) ở giữa thanh điều hướng dưới cùng để ghi chép dưới 2 giây."
            action={
              <Button size="sm" onClick={() => openQuickAdd()}>
                <Plus size={15} weight="bold" />
                Ghi khoản đầu tiên
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {dayGroups.slice(0, 4).map((group) => (
              <Card key={group.dayStartMs} className="overflow-hidden">
                <div className="px-4 py-2 bg-elevated-bg/75 border-b border-subtle-border flex items-center justify-between">
                  <span className="text-xs font-bold text-text-main">
                    {group.label}
                  </span>
                  <MoneyDisplay
                    amount={group.netCashflow}
                    showSign
                    className={cn(
                      'text-xs font-bold',
                      group.netCashflow >= 0 ? 'text-tone-emerald' : 'text-text-sub'
                    )}
                  />
                </div>

                <div className="divide-y divide-subtle-border">
                  {group.items.slice(0, 6).map((entry) => (
                    <SwipeableLedgerRow
                      key={entry.id}
                      entry={entry}
                      accountMap={accountMap}
                      onEdit={openEditEntry}
                      onDelete={(id) => void handleDelete(id)}
                    />
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
