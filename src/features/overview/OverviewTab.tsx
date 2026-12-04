import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Flame,
  GearSix,
  PencilSimple,
  PlayCircle,
  Plus,
  Sparkle,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { EmptyState } from '@/components/shared/EmptyState';
import { SwipeableTransactionRow } from '@/components/shared/SwipeableTransactionRow';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  db,
  deleteTransactionAtomic,
  duplicateTransactionAtomic,
  restoreTransactionAtomic,
} from '@/db';
import { seedStudentDemoData } from '@/db/seed';
import type { useFinanceSummary } from '@/hooks/useFinanceSummary';
import { useHaptics } from '@/hooks/useHaptics';
import { formatVND, toPhoBowls } from '@/lib/finance/formatVND';
import { generateSmartLocalInsights } from '@/lib/finance/insightsEngine';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';
import { BalanceCarousel } from './BalanceCarousel';

type SummaryData = NonNullable<ReturnType<typeof useFinanceSummary>>;

interface OverviewTabProps {
  data: SummaryData;
}

export function OverviewTab({ data }: OverviewTabProps) {
  const [seeding, setSeeding] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  const {
    selectedMonth,
    openQuickAdd,
    openEditTransaction,
    setActiveTab,
    setWalletManagerOpen,
    setWrappedModalOpen,
  } = useUIStore();
  const { triggerLight, triggerSuccess } = useHaptics();

  const {
    settings,
    wallets,
    walletMap,
    categoryMap,
    monthTransactions,
    sixMonthTransactions,
    dayGroups,
    totalTransactionCount,
    netWorth,
    totalSavings,
    totalSavingsTarget,
    monthlyIncome,
    monthlyExpense,
    zeroSpendDays,
    safeToSpend,
    recurringBills,
  } = data;

  const privacy = settings.privacyMode;

  const insights = useMemo(
    () =>
      generateSmartLocalInsights({
        monthTransactions,
        sixMonthTransactions,
        recurringBills,
        wallets,
        zeroSpendDays,
        monthKey: selectedMonth,
        privacyMode: privacy,
      }),
    [
      monthTransactions,
      sixMonthTransactions,
      recurringBills,
      wallets,
      zeroSpendDays,
      selectedMonth,
      privacy,
    ]
  );

  const handleTogglePrivacy = async () => {
    triggerLight();
    await db.settings.update('default', { privacyMode: !privacy });
  };

  const handleLoadSeed = async () => {
    setSeeding(true);
    try {
      const res = await seedStudentDemoData();
      triggerSuccess();
      confetti({ particleCount: 75, spread: 65, origin: { y: 0.7 } });
      toast.success(
        `Đã nạp ${res.transactionCount} giao dịch mẫu Sinh viên 2 tháng!`
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleDeleteTx = async (txId: string) => {
    triggerLight();
    const removed = await deleteTransactionAtomic(txId);
    if (!removed) return;

    toast('Đã xóa giao dịch', {
      description: `${removed.note || 'Giao dịch'} • ${formatVND(removed.amount)}`,
      action: {
        label: 'Hoàn tác',
        onClick: () => {
          void restoreTransactionAtomic(removed);
          toast.success('Đã khôi phục giao dịch & đồng bộ lại ví');
        },
      },
    });
  };

  const handleDuplicateTx = async (txId: string) => {
    const dup = await duplicateTransactionAtomic(txId);
    if (dup) {
      toast.success(`Đã nhân bản: ${dup.note} (${formatVND(dup.amount)})`);
    }
  };

  const handleSaveBudget = async () => {
    const nextVal = Math.round(Number(budgetDraft));
    if (Number.isFinite(nextVal) && nextVal >= 500_000) {
      await db.settings.update('default', { monthlyBudget: nextVal });
      toast.success(`Đã đặt ngân sách tháng: ${formatVND(nextVal)}`);
      setEditingBudget(false);
    } else {
      toast.error('Ngân sách tháng tối thiểu 500.000đ');
    }
  };

  const gaugeColor =
    safeToSpend.status === 'safe'
      ? '#10B981'
      : safeToSpend.status === 'warning'
        ? '#F59E0B'
        : '#F43F5E';

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - safeToSpend.progressRatio);

  return (
    <div className="px-4 space-y-4 pb-safe-dock">
      {/* Thẻ Onboarding khi chưa có dữ liệu */}
      {totalTransactionCount === 0 && (
        <Card className="relative overflow-hidden p-4 border-emerald-500/30 bg-gradient-to-br from-emerald-500/15 via-card-bg to-indigo-500/10">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-2xl shrink-0">
              🚀
            </div>
            <div className="space-y-1.5 flex-1">
              <div className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-400">
                <Sparkle size={12} weight="fill" />
                Khởi động nhanh 1 chạm
              </div>
              <h2 className="text-sm font-bold text-text-main">
                Nạp dữ liệu mẫu Sinh viên Năm 2 (2 tháng)
              </h2>
              <p className="text-xs text-text-sub leading-relaxed">
                Khám phá ngay toàn bộ biểu đồ Burn Rate, Sankey, Lịch nhiệt, VietQR đòi nợ &amp; Finance Wrapped với bộ dữ liệu mẫu sát thực tế.
              </p>
              <div className="pt-1.5 flex flex-wrap gap-2">
                <Button size="sm" onClick={handleLoadSeed} disabled={seeding}>
                  {seeding ? 'Đang tạo dữ liệu...' : '✨ Nạp dữ liệu mẫu ngay'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openQuickAdd()}
                >
                  <Plus size={14} weight="bold" />
                  Tự ghi món đầu tiên
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 1. APPLE WALLET 3-SLIDE CAROUSEL */}
      <BalanceCarousel
        netWorth={netWorth}
        monthlyIncome={monthlyIncome}
        monthlyExpense={monthlyExpense}
        totalSavings={totalSavings}
        totalSavingsTarget={totalSavingsTarget}
        walletCount={wallets.length}
        privacyMode={privacy}
        onTogglePrivacy={handleTogglePrivacy}
      />

      {/* 2. ĐỒNG HỒ SAFE-TO-SPEND DAILY GAUGE */}
      <Card className="p-4 space-y-3">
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
              <span className="text-[10px] font-semibold text-text-dim">
                Còn {safeToSpend.daysRemaining} ngày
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
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => {
                  setBudgetDraft(String(settings.monthlyBudget));
                  setEditingBudget((v) => !v);
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-text-sub hover:text-text-main cursor-pointer"
              >
                <span>Hôm nay được tiêu</span>
                <PencilSimple size={12} />
              </button>

              {zeroSpendDays > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-500">
                  <Flame size={11} weight="fill" />
                  {zeroSpendDays} ngày 0đ
                </span>
              )}
            </div>

            <AmountDisplay
              amount={safeToSpend.remainingToday}
              privacyMode={privacy}
              className={cn(
                'text-2xl font-extrabold tracking-tight',
                safeToSpend.status === 'safe' && 'text-emerald-500',
                safeToSpend.status === 'warning' && 'text-amber-500',
                safeToSpend.status === 'danger' && 'text-rose-500'
              )}
            />

            <p className="text-[11px] leading-snug text-text-sub">
              {safeToSpend.status === 'danger' ? (
                <>
                  Lố định mức hôm nay! Cần giảm{' '}
                  <strong className="text-rose-500 tabular-money">
                    {privacy ? '•••đ' : formatVND(safeToSpend.rebalanceCutTomorrow)}
                  </strong>
                  /ngày từ mai để không thủng ngân sách.
                </>
              ) : (
                <>
                  Ngân sách:{' '}
                  <strong className="text-text-main tabular-money">
                    {privacy
                      ? '•••'
                      : formatVND(settings.monthlyBudget, { compact: true })}
                  </strong>{' '}
                  • Dư ~{toPhoBowls(Math.max(0, safeToSpend.remainingToday))} bát phở hôm nay
                </>
              )}
            </p>
          </div>
        </div>

        {editingBudget && (
          <div className="pt-2 border-t border-subtle-border flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              placeholder="Ngân sách mục tiêu tháng"
              className="flex-1 min-h-[40px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-bold tabular-money text-text-main focus:outline-none"
            />
            <Button size="sm" onClick={handleSaveBudget}>
              Lưu hạn mức
            </Button>
          </div>
        )}
      </Card>

      {/* 3. DẢI THẺ TRỢ LÝ CẢNH BÁO THÔNG MINH (SMART LOCAL INSIGHTS) */}
      {insights.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-sm font-bold text-text-main flex items-center gap-1.5">
              <Sparkle size={15} weight="fill" className="text-emerald-500" />
              Trợ lý cảnh báo thông minh
            </h2>
            <button
              type="button"
              onClick={() => setWrappedModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1 text-[11px] font-bold text-indigo-400 hover:bg-indigo-500/25 cursor-pointer"
            >
              <PlayCircle size={14} weight="fill" />
              Finance Wrapped
            </button>
          </div>

          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
            {insights.map((ins) => (
              <Card
                key={ins.id}
                className={cn(
                  'min-w-[235px] max-w-[255px] p-3.5 shrink-0 space-y-1',
                  ins.tone === 'rose' && 'border-rose-500/25 bg-rose-500/[0.05]',
                  ins.tone === 'amber' && 'border-amber-500/25 bg-amber-500/[0.05]',
                  ins.tone === 'emerald' &&
                    'border-emerald-500/25 bg-emerald-500/[0.05]',
                  ins.tone === 'indigo' &&
                    'border-indigo-500/25 bg-indigo-500/[0.05]'
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="text-base">{ins.emoji}</span>
                  <p className="text-xs font-extrabold text-text-main truncate">
                    {ins.title}
                  </p>
                </div>
                <p className="text-[11px] leading-relaxed text-text-sub">
                  {ins.description}
                </p>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* 4. HỆ THỐNG VÍ & NGÂN HÀNG VIỆT NAM */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-sm font-bold text-text-main">
            Ví &amp; Ngân hàng của tôi
          </h2>
          <button
            type="button"
            onClick={() => setWalletManagerOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-500 hover:opacity-80 cursor-pointer"
          >
            <GearSix size={14} weight="duotone" />
            Quản lý &amp; Khớp số
          </button>
        </div>

        <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
          {wallets.map((w) => (
            <Card
              key={w.id}
              onClick={() => setWalletManagerOpen(true)}
              className="min-w-[148px] p-3.5 shrink-0 flex flex-col justify-between gap-2.5 cursor-pointer hover:border-emerald-500/30 transition"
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
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-dim">
                  {w.type === 'credit' ? 'Trả sau' : w.bankCode ?? w.type}
                </span>
              </div>

              <div>
                <p className="text-xs font-semibold text-text-sub truncate">
                  {w.name}
                </p>
                <AmountDisplay
                  amount={w.balance}
                  privacyMode={privacy}
                  className={cn(
                    'text-sm font-extrabold mt-0.5',
                    w.balance < 0 ? 'text-rose-500' : 'text-text-main'
                  )}
                />
                {w.type === 'credit' && w.creditLimit && (
                  <p className="text-[10px] text-text-dim tabular-money mt-0.5">
                    Còn dùng:{' '}
                    {privacy
                      ? '•••'
                      : formatVND(w.creditLimit + w.balance, { compact: true })}
                  </p>
                )}
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* 5. DANH SÁCH GIAO DỊCH GẦN ĐÂY (VUỐT PHẢI NHÂN BẢN / VUỐT TRÁI SỬA XÓA) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Giao dịch gần đây
            </h2>
            {dayGroups.length > 0 && (
              <p className="text-[10px] text-text-dim">
                Vuốt phải để nhân bản • Vuốt trái để sửa/xóa
              </p>
            )}
          </div>
          {dayGroups.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-500 hover:opacity-80 cursor-pointer"
            >
              Mở sổ đầy đủ
              <ArrowRight size={13} weight="bold" />
            </button>
          )}
        </div>

        {dayGroups.length === 0 ? (
          <EmptyState
            emoji="🍜"
            title="Chưa có giao dịch trong tháng này"
            description="Bấm dấu (+) ở giữa thanh điều hướng dưới cùng để ghi chép dưới 3 giây."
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
                <div className="px-4 py-2 bg-elevated-bg/70 border-b border-subtle-border flex items-center justify-between">
                  <span className="text-xs font-bold text-text-main">
                    {group.label}
                  </span>
                  <span
                    className={cn(
                      'text-xs font-bold tabular-money',
                      group.netAmount >= 0 ? 'text-emerald-500' : 'text-text-sub'
                    )}
                  >
                    {privacy
                      ? '•••.•••đ'
                      : formatVND(group.netAmount, { showSign: true })}
                  </span>
                </div>

                <div className="divide-y divide-subtle-border">
                  {group.items.slice(0, 6).map((tx) => (
                    <SwipeableTransactionRow
                      key={tx.id}
                      tx={tx}
                      category={
                        tx.categoryId
                          ? categoryMap.get(tx.categoryId)
                          : undefined
                      }
                      wallet={walletMap.get(tx.walletId)}
                      toWallet={
                        tx.toWalletId
                          ? walletMap.get(tx.toWalletId)
                          : undefined
                      }
                      privacyMode={privacy}
                      onEdit={openEditTransaction}
                      onDelete={handleDeleteTx}
                      onDuplicate={handleDuplicateTx}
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
