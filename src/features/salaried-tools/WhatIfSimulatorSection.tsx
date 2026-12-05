import { useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle,
  Info,
  ShieldWarning,
  Warning,
} from '@phosphor-icons/react';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Card } from '@/components/ui/card';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { cn } from '@/lib/utils';

interface WhatIfSimulatorSectionProps {
  vm: CycleViewModel;
}

type InstallmentPlan = 1 | 3 | 6 | 12;

/**
 * Bộ giả lập "Mua món này có ổn không?" (What-If Affordability Simulator):
 * - Phòng vệ rõ ràng cho trạng thái Sổ mới khởi tạo (`UNINITIALIZED`) hoặc kỳ quá khứ (`PAST`).
 * - Tính chính xác `afterDaily` từ tổng quỹ chu kỳ còn lại (`remainingCyclePool`) & số dư khả dụng VietinBank + Agribank.
 */
export function WhatIfSimulatorSection({ vm }: WhatIfSimulatorSectionProps) {
  const [itemName, setItemName] = useState('');
  const [priceStr, setPriceStr] = useState('3000000');
  const [months, setMonths] = useState<InstallmentPlan>(1);

  const { safeToSpend, derived, activeEnvelopes, totals } = vm;

  const isDisabledState =
    safeToSpend.isUninitialized || safeToSpend.temporalStatus === 'PAST';

  const sim = useMemo(() => {
    const totalPrice = Math.max(0, Math.round(Number(priceStr) || 0));
    const monthlyBurden =
      months === 1 ? totalPrice : Math.ceil(totalPrice / months);
    const daysLeft = Math.max(1, safeToSpend.daysRemaining || 1);

    const beforeDaily = Math.max(0, safeToSpend.dailyAllowance);
    const remainingCyclePool = Math.max(0, safeToSpend.remainingCyclePool);
    const afterDaily = Math.floor(
      (remainingCyclePool - monthlyBurden) / daysLeft
    );

    const monthlySavingPower = Math.max(
      1_000_000,
      totals.netCashflow > 0 ? totals.netCashflow : derived.totalEnvelopes / 3
    );
    const envelopeDelayDays =
      totalPrice > 0 ? Math.ceil((totalPrice / monthlySavingPower) * 30) : 0;

    const cashAfter = derived.liquidUnallocatedCash - monthlyBurden;

    let verdict: 'safe' | 'caution' | 'danger' = 'safe';
    if (cashAfter < 0 || afterDaily < 0) verdict = 'danger';
    else if (
      (beforeDaily > 0 && afterDaily < beforeDaily * 0.45) ||
      (totals.totalIncome > 0 && monthlyBurden > totals.totalIncome * 0.25)
    ) {
      verdict = 'caution';
    }

    return {
      totalPrice,
      monthlyBurden,
      beforeDaily,
      afterDaily,
      cashAfter,
      envelopeDelayDays,
      primaryEnvelope: activeEnvelopes[0] ?? null,
      verdict,
    };
  }, [priceStr, months, safeToSpend, derived, activeEnvelopes, totals]);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Calculator size={19} weight="duotone" className="text-tone-emerald" />
        <div>
          <h2 className="text-sm font-bold text-text-main">
            Giả lập &ldquo;Mua món này có ổn không?&rdquo; (What-If)
          </h2>
          <p className="text-[11px] text-text-dim">
            Đo tác động lên hạn mức chi hằng ngày &amp; tiền mặt khả dụng
          </p>
        </div>
      </div>

      {isDisabledState ? (
        <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 flex items-start gap-2 text-xs text-text-sub">
          <Info size={16} weight="duotone" className="text-tone-indigo shrink-0 mt-0.5" />
          <span>
            {safeToSpend.isUninitialized
              ? 'Hãy nhập số dư đầu kỳ cho VietinBank / Agribank hoặc ghi khoản lương đầu tiên để kích hoạt bộ giả lập chính xác.'
              : 'Bộ giả lập chỉ áp dụng cho chu kỳ hiện tại hoặc tương lai — hãy chuyển về kỳ đang chạy.'}
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Tên món (VD: Tai nghe, Xe máy)"
              className="min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main"
            />
            <input
              type="number"
              inputMode="numeric"
              value={priceStr}
              onChange={(e) => setPriceStr(e.target.value)}
              placeholder="Giá (VND)"
              className="min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-base font-extrabold tabular-money text-text-main"
            />
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { m: 1, label: 'Trả thẳng' },
                { m: 3, label: 'Góp 3T' },
                { m: 6, label: 'Góp 6T' },
                { m: 12, label: 'Góp 12T' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.m}
                type="button"
                onClick={() => setMonths(opt.m)}
                className={cn(
                  'py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer',
                  months === opt.m
                    ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                    : 'bg-elevated-bg border-subtle-border text-text-sub'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {sim.totalPrice > 0 && (
            <div
              className={cn(
                'rounded-2xl border p-3.5 space-y-2',
                sim.verdict === 'safe' &&
                  'bg-emerald-500/10 border-emerald-500/30',
                sim.verdict === 'caution' &&
                  'bg-amber-500/10 border-amber-500/30',
                sim.verdict === 'danger' && 'bg-rose-500/10 border-rose-500/30'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    'text-xs font-extrabold flex items-center gap-1.5',
                    sim.verdict === 'safe' && 'text-tone-emerald',
                    sim.verdict === 'caution' && 'text-tone-amber',
                    sim.verdict === 'danger' && 'text-tone-rose'
                  )}
                >
                  {sim.verdict === 'safe' && (
                    <CheckCircle size={15} weight="fill" />
                  )}
                  {sim.verdict === 'caution' && (
                    <Warning size={15} weight="fill" />
                  )}
                  {sim.verdict === 'danger' && (
                    <ShieldWarning size={15} weight="fill" />
                  )}
                  {sim.verdict === 'safe'
                    ? 'An toàn trong vùng kiểm soát'
                    : sim.verdict === 'caution'
                      ? 'Cân nhắc giảm chi linh hoạt'
                      : 'Gây áp lực dòng tiền kỳ này!'}
                </span>
                {months > 1 && (
                  <span className="text-[11px] font-bold text-text-sub tabular-money">
                    <MoneyDisplay amount={sim.monthlyBurden} compact />/tháng
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-xl bg-card-bg/85 p-2.5">
                  <span className="text-text-dim block">
                    Safe-to-Spend / ngày
                  </span>
                  <span className="font-extrabold text-text-main">
                    <MoneyDisplay amount={sim.beforeDaily} compact /> →{' '}
                    <MoneyDisplay
                      amount={sim.afterDaily}
                      compact
                      className={
                        sim.afterDaily < 0
                          ? 'text-tone-rose'
                          : 'text-tone-emerald'
                      }
                    />
                  </span>
                </div>
                <div className="rounded-xl bg-card-bg/85 p-2.5">
                  <span className="text-text-dim block">
                    Khả dụng còn sau mua
                  </span>
                  <MoneyDisplay
                    amount={sim.cashAfter}
                    compact
                    className={cn(
                      'font-extrabold',
                      sim.cashAfter < 0 ? 'text-tone-rose' : 'text-text-main'
                    )}
                  />
                </div>
              </div>

              {sim.primaryEnvelope && (
                <p className="text-[11px] text-text-sub">
                  Tương đương lùi tiến độ tích lũy {sim.primaryEnvelope.icon}{' '}
                  <strong className="text-text-main">
                    {sim.primaryEnvelope.name}
                  </strong>{' '}
                  khoảng <strong className="tabular-money">+{sim.envelopeDelayDays} ngày</strong>.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}
