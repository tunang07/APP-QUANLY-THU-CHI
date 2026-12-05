import {
  ArrowsLeftRight,
  CalendarBlank,
  Check,
  Lightning,
  Plus,
  Scissors,
  X,
} from '@phosphor-icons/react';
import { format, subDays } from 'date-fns';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { CATEGORY_DEFAULT_BEHAVIOR } from '@/db/v2/presets';
import {
  resolveCycleKeyForDate,
  shiftCycleKey,
} from '@/domain/finance/budgetCycle';
import { useVisualViewport } from '@/hooks/useVisualViewport';
import { cn } from '@/lib/utils';
import { CalculatorNumpad } from './CalculatorNumpad';
import { NlpSmartBar } from './NlpSmartBar';
import { SplitCategoryEditor } from './SplitCategoryEditor';
import { useQuickAddForm } from './useQuickAddForm';

const QUICK_AMOUNT_PRESETS = [35_000, 45_000, 75_000, 100_000, 200_000, 500_000];

/**
 * Màn hình Ghi Siêu Tốc (< 2 giây) đã được mô-đun hóa (≤ 300 LOC):
 * - Kết nối `useQuickAddForm` (IndexedDB Drafts, Stage 0 NLP, Double-Tap Idempotency).
 * - Tích hợp `useVisualViewport` giữ nút Lưu luôn nhìn thấy khi mở bàn phím ảo iOS Safari.
 */
export function QuickAddSheet() {
  const portalContainer = usePortalContainer();
  const f = useQuickAddForm();
  const viewport = useVisualViewport(f.quickAddOpen);

  const todayStart = new Date().setHours(0, 0, 0, 0);
  const yesterdayStart = subDays(new Date(), 1).setHours(0, 0, 0, 0);
  const selectedDayStart = new Date(f.occurredAt).setHours(0, 0, 0, 0);
  const currentCycleDefault = resolveCycleKeyForDate(
    Date.now(),
    f.settings.cycleAnchorDay
  );
  const prevCycleOption = shiftCycleKey(currentCycleDefault, -1);

  // Bảo toàn chu kỳ gốc nếu đang sửa một giao dịch từ nhiều tháng trước
  const cycleOptions = Array.from(
    new Set([f.budgetCycle, currentCycleDefault, prevCycleOption])
  );

  return (
    <Drawer.Root
      open={f.quickAddOpen}
      onOpenChange={(open) => {
        if (!open) f.closeQuickAdd();
      }}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content
          style={
            viewport.height
              ? { maxHeight: `${Math.min(Math.round(viewport.height * 0.94), 780)}px` }
              : undefined
          }
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl"
        >
          <div className="mx-auto mt-2.5 mb-1.5 h-1.5 w-11 shrink-0 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-2 flex items-center justify-between shrink-0">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-1.5">
              <Lightning size={18} weight="fill" className="text-emerald-500" />
              {f.editingEntry ? 'Sửa bút toán Sổ cái' : 'Ghi siêu tốc < 2 giây'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Ghi nhận thu chi, hoàn tiền hoặc chuyển ví bằng bàn phím máy tính, mẫu 1 chạm hoặc bộ hiểu tiếng Việt
            </Drawer.Description>
            <button
              type="button"
              onClick={f.closeQuickAdd}
              aria-label="Đóng"
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-[calc(var(--safe-bottom)+14px)] space-y-3">
            {/* 0. TEMPLATE 1 CHẠM */}
            {!f.editingEntry && f.quickTemplates.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {f.quickTemplates.slice(0, 5).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={f.isSubmitting}
                    onClick={() => void f.handleQuickTemplateTap(tpl)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-bold text-tone-emerald shrink-0 active:scale-95 transition cursor-pointer disabled:opacity-60"
                  >
                    ⚡ {tpl.label}
                  </button>
                ))}
              </div>
            )}

            {/* 1. SPOTLIGHT NLP + DÁN SMS */}
            {!f.editingEntry && (
              <NlpSmartBar
                nlpText={f.nlpText}
                onChangeText={f.setNlpText}
                onFocusInput={() => f.setShowNumpad(false)}
                onPasteSmart={() => void f.handlePasteClipboardSmart()}
                onSampleSelect={(sample) => {
                  f.triggerLight();
                  f.setNlpText(sample, false);
                }}
                onApplySuggestedSplits={f.handleApplySuggestedSplits}
                preview={f.nlpPreview}
                activeCategories={f.activeCategories}
                formatMoney={f.formatMoney}
              />
            )}

            {/* 2. 4 LOẠI BÚT TOÁN */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-elevated-bg">
              {(
                [
                  { id: 'expense', label: 'Chi tiêu', cls: 'bg-rose-500 text-white' },
                  { id: 'income', label: 'Thu nhập', cls: 'bg-emerald-500 text-zinc-950' },
                  { id: 'refund', label: 'Hoàn tiền', cls: 'bg-teal-500 text-zinc-950' },
                  { id: 'transfer', label: 'Chuyển ví', cls: 'bg-indigo-500 text-white' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    f.triggerLight();
                    f.setKindField({ value: tab.id, source: 'user' });
                  }}
                  className={cn(
                    'min-h-[36px] rounded-xl text-[11px] font-extrabold transition cursor-pointer',
                    f.kindField.value === tab.id
                      ? `${tab.cls} shadow-sm`
                      : 'text-text-sub'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 3. MÀN HÌNH SỐ TIỀN + PHÉP TÍNH */}
            <div
              onClick={() => f.setShowNumpad(true)}
              className="rounded-2xl bg-elevated-bg border border-subtle-border px-4 py-2.5 flex items-center justify-between cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-text-dim truncate">
                  {f.exprField.value
                    ? `Biểu thức: ${f.exprField.value}`
                    : 'Chạm phím số bên dưới'}
                </p>
                {f.calcResult.isAutoThousand && (
                  <p className="text-[11px] text-tone-emerald font-semibold">
                    Tự nhân .000đ chuẩn tiền Việt
                  </p>
                )}
                {f.isPristineLoaded && (
                  <p className="text-[11px] text-tone-indigo font-semibold">
                    Đang sửa giá trị gốc (không tự nhân)
                  </p>
                )}
              </div>

              <span
                className={cn(
                  'text-2xl font-extrabold tabular-money tracking-tight shrink-0',
                  f.kindField.value === 'expense' && 'text-tone-rose',
                  (f.kindField.value === 'income' ||
                    f.kindField.value === 'refund') &&
                    'text-tone-emerald',
                  f.kindField.value === 'transfer' && 'text-tone-indigo'
                )}
              >
                {f.formatMoney(f.calcResult.vndAmount)}
              </span>
            </div>

            {/* Mệnh giá nhanh */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {QUICK_AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    f.triggerLight();
                    f.setIsPristineLoaded(false);
                    f.setExprField({ value: String(preset), source: 'user' });
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-xl text-xs font-bold tabular-money shrink-0 border transition cursor-pointer',
                    f.calcResult.vndAmount === preset
                      ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  {f.formatMoney(preset, { compact: true })}
                </button>
              ))}
            </div>

            {/* 4. CHỌN DANH MỤC HOẶC CHUYỂN VÍ */}
            {f.kindField.value === 'transfer' ? (
              <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2">
                <p className="text-xs font-bold text-text-sub">
                  Chuyển tiền nội bộ (Tổng tài sản ròng đổi = 0đ)
                </p>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
                  <select
                    value={f.walletField.value}
                    onChange={(e) =>
                      f.setWalletField({ value: e.target.value, source: 'user' })
                    }
                    className="w-full min-w-0 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-2 text-sm font-bold text-text-main truncate"
                  >
                    {f.activeWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      f.triggerLight();
                      const a = f.walletField.value;
                      f.setWalletField({
                        value: f.toWalletField.value,
                        source: 'user',
                      });
                      f.setToWalletField({ value: a, source: 'user' });
                    }}
                    className="w-8 h-8 rounded-full bg-indigo-500/15 text-tone-indigo flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Đảo chiều ví"
                  >
                    <ArrowsLeftRight size={15} weight="bold" />
                  </button>

                  <select
                    value={f.toWalletField.value}
                    onChange={(e) =>
                      f.setToWalletField({
                        value: e.target.value,
                        source: 'user',
                      })
                    }
                    className="w-full min-w-0 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-2 text-sm font-bold text-text-main truncate"
                  >
                    {f.activeWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <>
                {f.kindField.value === 'expense' && (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        f.setSplitMode((v) => !v);
                        f.setShowNumpad(false);
                      }}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-bold border cursor-pointer',
                        f.splitMode
                          ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                          : 'bg-elevated-bg border-subtle-border text-text-sub'
                      )}
                    >
                      <Scissors size={13} weight="bold" />
                      {f.splitMode
                        ? 'Đang tách nhiều danh mục'
                        : 'Tách nhiều danh mục (Siêu thị...)'}
                    </button>

                    {f.splitMode && (
                      <button
                        type="button"
                        onClick={() =>
                          f.setSplitRows((prev) => [
                            ...prev,
                            {
                              id: `sp-${Date.now()}`,
                              categoryAccountId:
                                f.visibleCategories[
                                  prev.length % f.visibleCategories.length
                                ]?.id ?? 'cat_other_exp',
                              amountStr: '',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-tone-indigo cursor-pointer"
                      >
                        <Plus size={12} weight="bold" />
                        Thêm dòng
                      </button>
                    )}
                  </div>
                )}

                {f.kindField.value === 'expense' && f.splitMode ? (
                  <SplitCategoryEditor
                    splitRows={f.splitRows}
                    visibleCategories={f.visibleCategories}
                    totalAmount={f.calcResult.vndAmount}
                    onChangeRows={f.setSplitRows}
                    formatMoney={f.formatMoney}
                  />
                ) : (
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    {f.visibleCategories.map((cat) => {
                      const selected = cat.id === f.categoryField.value;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            f.triggerLight();
                            f.setCategoryField({ value: cat.id, source: 'user' });
                            if (f.behaviorField.source !== 'user') {
                              f.setBehaviorField({
                                value:
                                  CATEGORY_DEFAULT_BEHAVIOR[cat.id] ??
                                  'discretionary',
                                source: 'default',
                              });
                            }
                          }}
                          className={cn(
                            'px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 shrink-0 text-xs font-semibold transition cursor-pointer',
                            selected
                              ? 'border-emerald-500 bg-emerald-500/15 text-text-main'
                              : 'border-subtle-border bg-elevated-bg text-text-sub'
                          )}
                        >
                          <span>{cat.icon}</span>
                          <span>{cat.name.split(' & ')[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Hành vi dòng tiền */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-text-sub">
                    Hành vi:
                  </span>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { id: 'discretionary', label: 'Linh hoạt' },
                        { id: 'fixed', label: 'Cố định' },
                        { id: 'irregular', label: 'Đột xuất' },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          f.setBehaviorField({ value: b.id, source: 'user' })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                          f.behaviorField.value === b.id
                            ? 'bg-indigo-500/15 border-indigo-500 text-tone-indigo'
                            : 'bg-elevated-bg border-subtle-border text-text-sub'
                        )}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* 5. VÍ NGUỒN & GHI CHÚ */}
            <div className="grid grid-cols-2 gap-2">
              {f.kindField.value !== 'transfer' && (
                <select
                  value={f.walletField.value}
                  onChange={(e) =>
                    f.setWalletField({ value: e.target.value, source: 'user' })
                  }
                  className="min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-semibold text-text-main focus:outline-none"
                >
                  {f.activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.icon} {w.name}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={f.noteField.value}
                onFocus={() => f.setShowNumpad(false)}
                onChange={(e) =>
                  f.setNoteField({ value: e.target.value, source: 'user' })
                }
                placeholder="Ghi chú..."
                className={cn(
                  'min-h-[44px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base text-text-main placeholder:text-text-dim focus:outline-none',
                  f.kindField.value === 'transfer' && 'col-span-2'
                )}
              />
            </div>

            {/* 6. NGÀY CHI TIỀN & KỲ NGÂN SÁCH */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => f.setOccurredAt(Date.now())}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    selectedDayStart === todayStart
                      ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => f.setOccurredAt(subDays(new Date(), 1).getTime())}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    selectedDayStart === yesterdayStart
                      ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  Hôm qua
                </button>
                <label className="relative inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated-bg border border-subtle-border text-[11px] font-semibold text-text-sub cursor-pointer">
                  <CalendarBlank size={13} />
                  <span>{format(new Date(f.occurredAt), 'dd/MM')}</span>
                  <input
                    type="date"
                    value={format(new Date(f.occurredAt), 'yyyy-MM-dd')}
                    onChange={(e) => {
                      if (e.target.value) {
                        const d = new Date(`${e.target.value}T12:00:00`);
                        f.setOccurredAt(d.getTime());
                      }
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
              </div>

              <select
                value={f.budgetCycle}
                onChange={(e) => f.setBudgetCycle(e.target.value)}
                title="Kỳ ngân sách hạch toán (Accrual basis)"
                className="min-h-[32px] rounded-lg bg-elevated-bg border border-subtle-border px-2 text-xs font-bold text-text-sub"
              >
                {cycleOptions.map((c) => (
                  <option key={c} value={c}>
                    {c === currentCycleDefault
                      ? `Tính vào kỳ ${c}`
                      : c === prevCycleOption
                        ? `Hạch toán kỳ trước (${c})`
                        : `Kỳ gốc (${c})`}
                  </option>
                ))}
              </select>
            </div>

            {/* 7. BÀN PHÍM MÁY TÍNH TÍCH HỢP */}
            {f.showNumpad ? (
              <CalculatorNumpad onPress={f.handleNumpadPress} />
            ) : (
              <button
                type="button"
                onClick={() => f.setShowNumpad(true)}
                className="w-full py-2 rounded-xl bg-elevated-bg border border-subtle-border text-xs font-bold text-tone-emerald cursor-pointer"
              >
                Hiện bàn phím máy tính (+ - × ÷)
              </button>
            )}

            <Button
              size="lg"
              className="w-full"
              disabled={f.isSubmitting}
              onClick={() => void f.handleSave()}
            >
              <Check size={18} weight="bold" />
              {f.editingEntry ? 'Lưu bút toán' : 'Ghi vào Sổ cái'} (
              {f.formatMoney(f.calcResult.vndAmount, { compact: true })})
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
