import { useState } from 'react';
import { PiggyBank, Plus, X } from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { addDays, format } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { db } from '@/db';
import type { SavingsGoal } from '@/db/schema';
import { formatVND } from '@/lib/finance/formatVND';

interface SavingsJarsSectionProps {
  goals: SavingsGoal[];
  privacyMode: boolean;
}

const JAR_ICONS = ['📱', '💻', '🌲', '🛵', '🎓', '🎸', '🛡️', '✈️'];
const JAR_COLORS = ['#6366F1', '#10B981', '#EC4899', '#F59E0B', '#06B6D4'];

export function SavingsJarsSection({
  goals,
  privacyMode,
}: SavingsJarsSectionProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [targetStr, setTargetStr] = useState('3000000');
  const [icon, setIcon] = useState('📱');
  const [color, setColor] = useState('#6366F1');

  const handleDeposit = async (goal: SavingsGoal, addAmount: number) => {
    const nextAmount = goal.currentAmount + addAmount;
    await db.savingsGoals.update(goal.id, { currentAmount: nextAmount });

    if (nextAmount >= goal.targetAmount && goal.currentAmount < goal.targetAmount) {
      confetti({ particleCount: 95, spread: 75, origin: { y: 0.65 } });
      toast.success(`🎉 Chúc mừng! Bạn đã hoàn thành hũ "${goal.name}"!`);
    } else {
      toast.success(
        `Đã nạp thêm ${formatVND(addAmount, { compact: true })} vào "${goal.name}"`
      );
    }
  };

  const handleCreateJar = async () => {
    const target = Math.round(Number(targetStr));
    if (!name.trim() || target <= 0) {
      toast.error('Nhập tên hũ và số tiền mục tiêu hợp lệ');
      return;
    }
    await db.savingsGoals.put({
      id: `goal_${Date.now()}`,
      name: name.trim(),
      targetAmount: target,
      currentAmount: 0,
      icon,
      color,
      createdAt: Date.now(),
    });
    toast.success(`Đã mở hũ tiết kiệm "${name.trim()}"!`);
    setName('');
    setCreateOpen(false);
  };

  // Tính ngày dự kiến đạt dựa trên tốc độ tích lũy kể từ lúc tạo hũ
  const estimateReachDate = (goal: SavingsGoal): string => {
    if (goal.currentAmount >= goal.targetAmount) return 'Đã cán đích 100% 🎉';
    const elapsedDays = Math.max(
      1,
      Math.round((Date.now() - goal.createdAt) / 86_400_000)
    );
    const dailyPace = goal.currentAmount / elapsedDays;
    if (dailyPace <= 0) return 'Nạp khoản đầu tiên để dự phóng ngày đạt';
    const remaining = goal.targetAmount - goal.currentAmount;
    const daysLeft = Math.min(1825, Math.ceil(remaining / dailyPace));
    return `Dự kiến đạt: ${format(addDays(new Date(), daysLeft), 'dd/MM/yyyy')}`;
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <PiggyBank size={19} weight="duotone" className="text-indigo-400" />
          <div>
            <h2 className="text-sm font-bold text-text-main">
              Hũ mục tiêu tiết kiệm (Liquid Jars)
            </h2>
            <p className="text-[11px] text-text-dim">
              Theo dõi mực nước tích lũy &amp; dự báo ngày cán đích
            </p>
          </div>
        </div>

        <Button size="sm" variant="indigo" onClick={() => setCreateOpen(true)}>
          <Plus size={14} weight="bold" />
          Tạo hũ
        </Button>
      </div>

      <div className="space-y-3">
        {goals.map((goal) => {
          const pct = Math.min(
            100,
            Math.round((goal.currentAmount / goal.targetAmount) * 100)
          );

          return (
            <div
              key={goal.id}
              className="relative overflow-hidden rounded-2xl bg-elevated-bg border border-subtle-border p-3.5 space-y-2.5"
            >
              {/* Hiệu ứng mực nước dâng (Liquid Progress Background) */}
              <div
                className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-700 ease-out"
                style={{
                  width: `${pct}%`,
                  background: `linear-gradient(90deg, ${goal.color}18 0%, ${goal.color}2E 100%)`,
                }}
              />

              <div className="relative z-10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-card-bg border border-subtle-border flex items-center justify-center text-lg shrink-0">
                    {goal.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-text-main truncate">
                      {goal.name}
                    </p>
                    <p className="text-[10px] text-text-sub">
                      {estimateReachDate(goal)}
                    </p>
                  </div>
                </div>

                <span
                  className="text-sm font-extrabold tabular-money shrink-0"
                  style={{ color: goal.color }}
                >
                  {pct}%
                </span>
              </div>

              <div className="relative z-10 h-2 rounded-full bg-card-bg/90 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${pct}%`, backgroundColor: goal.color }}
                />
              </div>

              <div className="relative z-10 flex items-center justify-between gap-2 pt-0.5">
                <div className="text-[11px] text-text-sub">
                  <AmountDisplay
                    amount={goal.currentAmount}
                    privacyMode={privacyMode}
                    className="font-extrabold text-text-main"
                  />{' '}
                  /{' '}
                  <AmountDisplay
                    amount={goal.targetAmount}
                    compact
                    privacyMode={privacyMode}
                  />
                </div>

                <div className="flex items-center gap-1">
                  {[100_000, 200_000, 500_000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleDeposit(goal, amt)}
                      className="rounded-lg bg-card-bg hover:bg-emerald-500/15 border border-subtle-border px-2 py-1 text-[10px] font-bold tabular-money text-emerald-500 cursor-pointer"
                    >
                      +{amt / 1000}k
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Sheet Tạo Hũ Mới */}
      <Drawer.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(env(safe-area-inset-bottom,16px)+16px)] space-y-3 outline-none">
            <div className="mx-auto mb-1 h-1.5 w-11 rounded-full bg-zinc-400/40" />
            <div className="flex items-center justify-between">
              <Drawer.Title className="text-base font-extrabold text-text-main">
                Mở hũ tiết kiệm mới
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Thiết lập mục tiêu tiết kiệm mới cho sinh viên
              </Drawer.Description>
              <button
                type="button"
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
                  onClick={() => setColor(c)}
                  className="w-7 h-7 rounded-full cursor-pointer"
                  style={{
                    backgroundColor: c,
                    outline: color === c ? '2px solid white' : 'none',
                  }}
                />
              ))}
            </div>

            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên mục tiêu (VD: Mua màn hình rời học code)"
              className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-xs text-text-main"
            />

            <input
              type="number"
              value={targetStr}
              onChange={(e) => setTargetStr(e.target.value)}
              placeholder="Số tiền mục tiêu (VND)"
              className="w-full min-h-[44px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-sm font-bold tabular-money text-text-main"
            />

            <Button size="lg" className="w-full" onClick={handleCreateJar}>
              Bắt đầu tích lũy
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </Card>
  );
}
