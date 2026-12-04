import { useEffect, useMemo, useState } from 'react';
import {
  ArrowsLeftRight,
  Backspace,
  CalendarBlank,
  Check,
  Lightning,
  MagicWand,
  Microphone,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { format, subDays } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { Button } from '@/components/ui/button';
import {
  addTransactionAtomic,
  updateTransactionAtomic,
} from '@/db';
import type { Category, TransactionType, Wallet } from '@/db/schema';
import { useHaptics } from '@/hooks/useHaptics';
import { evaluateVndExpression } from '@/lib/finance/calculator';
import { formatVND } from '@/lib/finance/formatVND';
import { parseVietnameseQuickInput } from '@/lib/finance/vnNlpParser';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface QuickAddSheetProps {
  wallets: Wallet[];
  categories: Category[];
}

const STUDENT_PRESETS = [15_000, 25_000, 35_000, 50_000, 100_000, 200_000];

const NLP_EXAMPLES = [
  'ăn phở bò 45k momo',
  'đổ xăng 70k tiền mặt',
  'mẹ gửi 3tr vcb',
  'trà sữa 35k #hocnhom',
];

export function QuickAddSheet({ wallets, categories }: QuickAddSheetProps) {
  const {
    quickAddOpen,
    quickAddPrefill,
    editingTransaction,
    closeQuickAdd,
  } = useUIStore();
  const { triggerLight, triggerSuccess } = useHaptics();

  const [nlpText, setNlpText] = useState('');
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [expr, setExpr] = useState('35000');
  const [selectedCategoryId, setSelectedCategoryId] = useState('cat_food');
  const [walletId, setWalletId] = useState('wallet_momo');
  const [toWalletId, setToWalletId] = useState('wallet_cash');
  const [note, setNote] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [dateMs, setDateMs] = useState<number>(() => Date.now());
  const [isFixedExpense, setIsFixedExpense] = useState(false);
  const [showNumpad, setShowNumpad] = useState(true);

  const calcResult = useMemo(() => evaluateVndExpression(expr, true), [expr]);

  const nlpPreview = useMemo(() => {
    if (!nlpText.trim()) return null;
    return parseVietnameseQuickInput(nlpText, wallets, categories);
  }, [nlpText, wallets, categories]);

  // Đồng bộ dữ liệu khi mở Sheet (Thêm mới, Prefill Deep-Link/AI, hoặc Sửa giao dịch)
  useEffect(() => {
    if (!quickAddOpen) return;

    if (editingTransaction) {
      setNlpText('');
      setTxType(editingTransaction.type);
      setExpr(String(editingTransaction.amount));
      if (editingTransaction.categoryId) {
        setSelectedCategoryId(editingTransaction.categoryId);
      }
      setWalletId(editingTransaction.walletId);
      if (editingTransaction.toWalletId) {
        setToWalletId(editingTransaction.toWalletId);
      }
      setNote(editingTransaction.note);
      setTagsText((editingTransaction.tags ?? []).join(' '));
      setDateMs(editingTransaction.date);
      setIsFixedExpense(Boolean(editingTransaction.isFixedExpense));
      setShowNumpad(true);
      return;
    }

    setDateMs(Date.now());
    setIsFixedExpense(false);
    setTagsText('');
    setShowNumpad(true);

    if (quickAddPrefill) {
      if (quickAddPrefill.text) {
        setNlpText(quickAddPrefill.text);
      } else {
        setNlpText('');
      }
      if (quickAddPrefill.type) setTxType(quickAddPrefill.type);
      if (quickAddPrefill.amount) setExpr(String(quickAddPrefill.amount));
      else if (!quickAddPrefill.text) setExpr('');
      if (quickAddPrefill.categoryId) {
        setSelectedCategoryId(quickAddPrefill.categoryId);
      }
      if (quickAddPrefill.walletId) setWalletId(quickAddPrefill.walletId);
      if (quickAddPrefill.toWalletId) setToWalletId(quickAddPrefill.toWalletId);
      setNote(quickAddPrefill.note ?? '');
    } else {
      setNlpText('');
      setTxType('expense');
      setExpr('');
      setNote('');
    }
  }, [quickAddOpen, editingTransaction, quickAddPrefill]);

  // Tự động áp kết quả bóc tách NLP thời gian thực vào Form
  useEffect(() => {
    if (!nlpPreview) return;
    setTxType(nlpPreview.type);
    if (nlpPreview.amount !== null && nlpPreview.amount > 0) {
      setExpr(String(nlpPreview.amount));
    }
    if (nlpPreview.categoryId) {
      setSelectedCategoryId(nlpPreview.categoryId);
    }
    if (nlpPreview.walletId) {
      setWalletId(nlpPreview.walletId);
    }
    if (nlpPreview.toWalletId) {
      setToWalletId(nlpPreview.toWalletId);
    }
    if (nlpPreview.note) {
      setNote(nlpPreview.note);
    }
    if (nlpPreview.tags.length > 0) {
      setTagsText(nlpPreview.tags.join(' '));
    }
    setDateMs(nlpPreview.dateTimestamp);
  }, [nlpPreview]);

  // Đảm bảo category luôn hợp lệ theo loại giao dịch
  const visibleCategories = useMemo(
    () => categories.filter((c) => c.type === (txType === 'income' ? 'income' : 'expense')),
    [categories, txType]
  );

  useEffect(() => {
    if (
      txType !== 'transfer' &&
      visibleCategories.length > 0 &&
      !visibleCategories.some((c) => c.id === selectedCategoryId)
    ) {
      setSelectedCategoryId(visibleCategories[0].id);
    }
  }, [txType, visibleCategories, selectedCategoryId]);

  useEffect(() => {
    if (wallets.length > 0 && !wallets.some((w) => w.id === walletId)) {
      setWalletId(wallets[0].id);
    }
    if (wallets.length > 1 && walletId === toWalletId) {
      const other = wallets.find((w) => w.id !== walletId);
      if (other) setToWalletId(other.id);
    }
  }, [wallets, walletId, toWalletId]);

  const handleNumpadPress = (key: string) => {
    triggerLight();
    setExpr((prev) => {
      if (key === 'C') return '';
      if (key === 'BACK') return prev.slice(0, -1);
      if (key === '=') {
        const evaluated = evaluateVndExpression(prev, true);
        return evaluated.vndAmount > 0 ? String(evaluated.vndAmount) : '';
      }
      if (['+', '-', '×', '÷'].includes(key)) {
        if (!prev) return '';
        if (/[+\-×÷]$/.test(prev)) {
          return prev.slice(0, -1) + key;
        }
        return prev + key;
      }
      if (key === 'k' || key === 'tr') {
        if (!prev || /[ktr+\-×÷]$/i.test(prev)) return prev;
        return prev + key;
      }
      return prev + key;
    });
  };

  const handleSave = async () => {
    const finalAmount = calcResult.vndAmount;
    if (!calcResult.isValid || finalAmount <= 0) {
      toast.error('Nhập số tiền hợp lệ lớn hơn 0đ (VD: 35+5 hoặc 45k)');
      return;
    }

    if (txType === 'transfer' && walletId === toWalletId) {
      toast.error('Ví nguồn và ví đích phải khác nhau');
      return;
    }

    const chosenCat = categories.find((c) => c.id === selectedCategoryId);
    const parsedTags = tagsText
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t.toLowerCase() : `#${t.toLowerCase()}`));

    const payload = {
      type: txType,
      amount: finalAmount,
      walletId,
      toWalletId: txType === 'transfer' ? toWalletId : undefined,
      categoryId: txType === 'transfer' ? undefined : selectedCategoryId,
      note:
        note.trim() ||
        (txType === 'transfer'
          ? 'Chuyển tiền nội bộ'
          : chosenCat?.name ?? 'Giao dịch'),
      tags: parsedTags.length > 0 ? parsedTags : undefined,
      date: dateMs,
      isFixedExpense: txType === 'expense' ? isFixedExpense : false,
    };

    if (editingTransaction) {
      await updateTransactionAtomic(editingTransaction.id, payload);
      triggerSuccess();
      toast.success('Đã cập nhật giao dịch & đồng bộ ví');
    } else {
      await addTransactionAtomic(payload);
      triggerSuccess();
      toast.success(
        `Đã ghi ${
          txType === 'expense'
            ? 'chi'
            : txType === 'income'
              ? 'thu'
              : 'chuyển ví'
        } ${formatVND(finalAmount)}`
      );
    }

    closeQuickAdd();
  };

  const todayStart = new Date().setHours(0, 0, 0, 0);
  const yesterdayStart = subDays(new Date(), 1).setHours(0, 0, 0, 0);
  const selectedDayStart = new Date(dateMs).setHours(0, 0, 0, 0);

  return (
    <Drawer.Root
      open={quickAddOpen}
      onOpenChange={(open) => {
        if (!open) closeQuickAdd();
      }}
      shouldScaleBackground
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          {/* Thanh kéo Vaul */}
          <div className="mx-auto mt-2.5 mb-1.5 h-1.5 w-11 shrink-0 rounded-full bg-zinc-400/40" />

          {/* Header */}
          <div className="px-4 pb-2 flex items-center justify-between shrink-0">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-1.5">
              <Lightning size={18} weight="fill" className="text-emerald-500" />
              {editingTransaction ? 'Chỉnh sửa giao dịch' : 'Ghi siêu tốc 3 giây'}
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Nhập giao dịch bằng bàn phím máy tính hoặc ngôn ngữ tự nhiên tiếng Việt offline
            </Drawer.Description>
            <button
              type="button"
              onClick={closeQuickAdd}
              aria-label="Đóng"
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          {/* Nội dung cuộn mượt */}
          <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-[calc(env(safe-area-inset-bottom,12px)+14px)] space-y-3">
            {/* 1. SPOTLIGHT VIETNAMESE OFFLINE NLP BAR */}
            {!editingTransaction && (
              <div className="space-y-1.5">
                <div className="relative flex items-center">
                  <MagicWand
                    size={16}
                    weight="duotone"
                    className="absolute left-3.5 text-emerald-500 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={nlpText}
                    onFocus={() => setShowNumpad(false)}
                    onChange={(e) => setNlpText(e.target.value)}
                    placeholder='Gõ nhanh: "ăn phở bò 45k momo" hoặc Mic iOS...'
                    className="w-full min-h-[42px] pl-9 pr-9 rounded-2xl bg-elevated-bg border border-emerald-500/25 focus:border-emerald-500 text-xs text-text-main placeholder:text-text-dim focus:outline-none"
                  />
                  {nlpText ? (
                    <button
                      type="button"
                      onClick={() => setNlpText('')}
                      className="absolute right-2.5 p-1 text-text-dim hover:text-text-main cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  ) : (
                    <Microphone
                      size={15}
                      weight="duotone"
                      className="absolute right-3 text-text-dim pointer-events-none"
                    />
                  )}
                </div>

                {/* Gợi ý mẫu câu hoặc Chip Xác Nhận thời gian thực */}
                {nlpPreview && nlpText.trim() ? (
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                      <Sparkle size={10} weight="fill" />
                      {nlpPreview.type === 'expense'
                        ? 'Chi tiêu'
                        : nlpPreview.type === 'income'
                          ? 'Thu nhập'
                          : 'Chuyển ví'}
                    </span>
                    {nlpPreview.amount && (
                      <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[10px] font-bold tabular-money text-text-main">
                        {formatVND(nlpPreview.amount)}
                      </span>
                    )}
                    {nlpPreview.categoryId && (
                      <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[10px] font-semibold text-text-main">
                        {categories.find((c) => c.id === nlpPreview.categoryId)?.icon}{' '}
                        {categories.find((c) => c.id === nlpPreview.categoryId)?.name}
                      </span>
                    )}
                    {nlpPreview.walletId && (
                      <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[10px] font-semibold text-indigo-400">
                        {wallets.find((w) => w.id === nlpPreview.walletId)?.name}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                    {NLP_EXAMPLES.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          triggerLight();
                          setNlpText(sample);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-elevated-bg/80 border border-subtle-border text-[10px] text-text-sub shrink-0 hover:text-text-main cursor-pointer"
                      >
                        &ldquo;{sample}&rdquo;
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2. CHUYỂN LOẠI GIAO DỊCH (3 CHẾ ĐỘ) */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-elevated-bg">
              {(
                [
                  { id: 'expense', label: 'Chi tiêu', activeCls: 'bg-rose-500 text-white' },
                  { id: 'income', label: 'Thu nhập', activeCls: 'bg-emerald-500 text-zinc-950' },
                  { id: 'transfer', label: 'Chuyển ví', activeCls: 'bg-indigo-500 text-white' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerLight();
                    setTxType(tab.id);
                  }}
                  className={cn(
                    'min-h-[36px] rounded-xl text-xs font-bold transition cursor-pointer',
                    txType === tab.id ? `${tab.activeCls} shadow-sm` : 'text-text-sub'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 3. MÀN HÌNH SỐ TIỀN + PHÉP TÍNH */}
            <div
              onClick={() => setShowNumpad(true)}
              className="rounded-2xl bg-elevated-bg border border-subtle-border px-4 py-2.5 flex items-center justify-between cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-text-dim">
                  {expr ? `Biểu thức: ${expr}` : 'Chạm bàn phím số bên dưới'}
                </p>
                {calcResult.isAutoThousand && (
                  <p className="text-[10px] text-emerald-500 font-medium">
                    Tự động nhân .000đ chuẩn tiền Việt
                  </p>
                )}
              </div>

              <div className="text-right">
                <span
                  className={cn(
                    'text-2xl font-extrabold tabular-money tracking-tight',
                    txType === 'expense' && 'text-rose-500',
                    txType === 'income' && 'text-emerald-500',
                    txType === 'transfer' && 'text-indigo-400'
                  )}
                >
                  {formatVND(calcResult.vndAmount)}
                </span>
              </div>
            </div>

            {/* Dải mệnh giá nhanh sinh viên */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {STUDENT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    triggerLight();
                    setExpr(String(preset));
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-xl text-xs font-bold tabular-money shrink-0 border transition cursor-pointer',
                    calcResult.vndAmount === preset
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  {formatVND(preset, { compact: true })}
                </button>
              ))}
            </div>

            {/* 4. CHỌN DANH MỤC HOẶC VÍ CHUYỂN TIỀN */}
            {txType === 'transfer' ? (
              <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-3 space-y-2">
                <p className="text-[11px] font-bold text-text-sub">
                  Chuyển tiền nội bộ (Không tính vào Thu/Chi tháng)
                </p>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <select
                    value={walletId}
                    onChange={(e) => setWalletId(e.target.value)}
                    className="min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-xs font-bold text-text-main"
                  >
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      triggerLight();
                      const temp = walletId;
                      setWalletId(toWalletId);
                      setToWalletId(temp);
                    }}
                    className="w-9 h-9 rounded-full bg-indigo-500/15 text-indigo-400 flex items-center justify-center cursor-pointer"
                    title="Đảo chiều ví"
                  >
                    <ArrowsLeftRight size={16} weight="bold" />
                  </button>

                  <select
                    value={toWalletId}
                    onChange={(e) => setToWalletId(e.target.value)}
                    className="min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-2.5 text-xs font-bold text-text-main"
                  >
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.icon} {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {visibleCategories.map((cat) => {
                  const selected = cat.id === selectedCategoryId;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        triggerLight();
                        setSelectedCategoryId(cat.id);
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

            {/* 5. VÍ NGUỒN, NGÀY GIỜ & GHI CHÚ */}
            <div className="grid grid-cols-2 gap-2">
              {txType !== 'transfer' && (
                <select
                  value={walletId}
                  onChange={(e) => setWalletId(e.target.value)}
                  className="min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs font-semibold text-text-main focus:outline-none"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.icon} {w.name}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={note}
                onFocus={() => setShowNumpad(false)}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú (VD: Phở bò tái)"
                className={cn(
                  'min-h-[42px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-xs text-text-main placeholder:text-text-dim focus:outline-none',
                  txType === 'transfer' && 'col-span-2'
                )}
              />
            </div>

            {/* Chọn nhanh Hôm nay / Hôm qua / Ngày khác + Chi cố định */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDateMs(Date.now())}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    selectedDayStart === todayStart
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => setDateMs(subDays(new Date(), 1).getTime())}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    selectedDayStart === yesterdayStart
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                      : 'bg-elevated-bg border-subtle-border text-text-sub'
                  )}
                >
                  Hôm qua
                </button>
                <label className="relative inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated-bg border border-subtle-border text-[11px] font-semibold text-text-sub cursor-pointer">
                  <CalendarBlank size={13} />
                  <span>{format(new Date(dateMs), 'dd/MM')}</span>
                  <input
                    type="date"
                    value={format(new Date(dateMs), 'yyyy-MM-dd')}
                    onChange={(e) => {
                      if (e.target.value) {
                        const d = new Date(`${e.target.value}T12:00:00`);
                        setDateMs(d.getTime());
                      }
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
              </div>

              {txType === 'expense' && (
                <button
                  type="button"
                  onClick={() => setIsFixedExpense((v) => !v)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer',
                    isFixedExpense
                      ? 'bg-indigo-500/15 border-indigo-500 text-indigo-400'
                      : 'bg-elevated-bg border-subtle-border text-text-dim'
                  )}
                >
                  {isFixedExpense ? '✓ Chi cố định' : 'Chi cố định'}
                </button>
              )}
            </div>

            {/* 6. BÀN PHÍM MÁY TÍNH TÍCH HỢP (IN-SHEET CALCULATOR NUMPAD) */}
            {showNumpad ? (
              <div className="pt-1 space-y-1.5">
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: 'C', key: 'C', tone: 'op' },
                    { label: '.000', key: '000', tone: 'unit' },
                    { label: 'tr', key: 'tr', tone: 'unit' },
                    { label: '÷', key: '÷', tone: 'math' },

                    { label: '7', key: '7', tone: 'num' },
                    { label: '8', key: '8', tone: 'num' },
                    { label: '9', key: '9', tone: 'num' },
                    { label: '×', key: '×', tone: 'math' },

                    { label: '4', key: '4', tone: 'num' },
                    { label: '5', key: '5', tone: 'num' },
                    { label: '6', key: '6', tone: 'num' },
                    { label: '-', key: '-', tone: 'math' },

                    { label: '1', key: '1', tone: 'num' },
                    { label: '2', key: '2', tone: 'num' },
                    { label: '3', key: '3', tone: 'num' },
                    { label: '+', key: '+', tone: 'math' },

                    { label: '0', key: '0', tone: 'num' },
                    { label: '.', key: '.', tone: 'num' },
                    { label: 'BACK', key: 'BACK', tone: 'op' },
                    { label: '=', key: '=', tone: 'eq' },
                  ].map((btn) => (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={() => handleNumpadPress(btn.key)}
                      className={cn(
                        'min-h-[45px] rounded-2xl font-bold text-base tabular-money flex items-center justify-center active:scale-95 transition cursor-pointer',
                        btn.tone === 'num' &&
                          'bg-elevated-bg border border-subtle-border text-text-main',
                        btn.tone === 'unit' &&
                          'bg-emerald-500/12 border border-emerald-500/25 text-emerald-500 text-xs',
                        btn.tone === 'math' &&
                          'bg-indigo-500/12 border border-indigo-500/25 text-indigo-400 text-lg',
                        btn.tone === 'op' &&
                          'bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs',
                        btn.tone === 'eq' &&
                          'bg-amber-500/15 border border-amber-500/30 text-amber-500 text-lg'
                      )}
                    >
                      {btn.key === 'BACK' ? (
                        <Backspace size={20} weight="duotone" />
                      ) : (
                        btn.label
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowNumpad(true)}
                className="w-full py-2 rounded-xl bg-elevated-bg border border-subtle-border text-xs font-semibold text-emerald-500 cursor-pointer"
              >
                Hiện bàn phím máy tính (+ - × ÷)
              </button>
            )}

            {/* NÚT LƯU CHÍNH */}
            <Button size="lg" className="w-full" onClick={handleSave}>
              <Check size={18} weight="bold" />
              {editingTransaction ? 'Lưu thay đổi' : 'Ghi vào sổ'} (
              {formatVND(calcResult.vndAmount, { compact: true })})
            </Button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
