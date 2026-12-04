import { useRef, useState } from 'react';
import { Camera, Fire, Key, Sparkle, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { db } from '@/db';
import type { useFinanceSummary } from '@/hooks/useFinanceSummary';
import {
  generateStudentFinanceRoast,
  scanReceiptImageWithGemini,
} from '@/lib/ai/geminiClient';
import { buildCategoryBreakdown } from '@/lib/finance/analyticsEngine';
import { formatMonthTitle } from '@/lib/finance/dateUtils';
import { useUIStore } from '@/stores/useUIStore';

type SummaryData = NonNullable<ReturnType<typeof useFinanceSummary>>;

interface AiAssistantSheetProps {
  data: SummaryData;
}

/**
 * Trợ lý AI Tài chính Tùy chọn (BYOK $0 - Dùng Google AI Studio Gemini Flash Key miễn phí):
 * 1. Quét ảnh hóa đơn bằng Camera iPhone -> tự điền số tiền, danh mục & tên quán.
 * 2. "Roast" & Tư vấn cắt giảm chi tiêu cuối tháng hài hước chuẩn sinh viên.
 */
export function AiAssistantSheet({ data }: AiAssistantSheetProps) {
  const {
    aiSheetOpen,
    setAiSheetOpen,
    selectedMonth,
    openQuickAdd,
  } = useUIStore();

  const { settings, categories, monthTransactions, prevMonthTransactions, categoryMap } =
    data;

  const [apiKeyDraft, setApiKeyDraft] = useState(settings.geminiApiKey ?? '');
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [loadingRoast, setLoadingRoast] = useState(false);
  const [roastResult, setRoastResult] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeKey = apiKeyDraft.trim() || settings.geminiApiKey || '';

  const handleSaveKey = async () => {
    await db.settings.update('default', {
      geminiApiKey: apiKeyDraft.trim() || undefined,
    });
    toast.success(
      apiKeyDraft.trim()
        ? 'Đã lưu Gemini API Key cục bộ trên máy!'
        : 'Đã xóa API Key khỏi thiết bị'
    );
  };

  const handleReceiptSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!activeKey) {
      toast.error('Dán Google AI Studio Free Key ở ô bên dưới trước khi quét');
      return;
    }

    setLoadingReceipt(true);
    try {
      const scanned = await scanReceiptImageWithGemini({
        apiKey: activeKey,
        file,
        categories,
      });

      setAiSheetOpen(false);
      openQuickAdd({
        type: 'expense',
        amount: scanned.amount,
        categoryId: scanned.categoryId,
        note: scanned.note,
      });
      toast.success('AI đã đọc xong hóa đơn & điền sẵn vào phiếu thu chi!');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không đọc được hóa đơn'
      );
    } finally {
      setLoadingReceipt(false);
    }
  };

  const handleRoast = async () => {
    if (!activeKey) {
      toast.error('Vui lòng dán Gemini Free API Key trước');
      return;
    }

    setLoadingRoast(true);
    try {
      const topCats = buildCategoryBreakdown({
        monthTransactions,
        prevMonthTransactions,
        categoryMap,
      })
        .slice(0, 4)
        .map((c) => ({ name: c.name, amount: c.amount }));

      const text = await generateStudentFinanceRoast({
        apiKey: activeKey,
        monthLabel: formatMonthTitle(selectedMonth),
        monthlyIncome: data.monthlyIncome,
        monthlyExpense: data.monthlyExpense,
        monthlyBudget: settings.monthlyBudget,
        zeroSpendDays: data.zeroSpendDays,
        topCategories: topCats,
      });

      setRoastResult(text);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi gọi Gemini AI');
    } finally {
      setLoadingRoast(false);
    }
  };

  return (
    <Drawer.Root open={aiSheetOpen} onOpenChange={setAiSheetOpen}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Sparkle size={19} weight="fill" className="text-indigo-400" />
              Trợ lý AI Tài chính (BYOK $0)
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Quét hóa đơn bằng camera và nhận tư vấn tài chính với khóa Gemini miễn phí của riêng bạn
            </Drawer.Description>
            <button
              type="button"
              onClick={() => setAiSheetOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 overflow-y-auto no-scrollbar space-y-3.5 pb-[calc(env(safe-area-inset-bottom,16px)+16px)]">
            {/* 2 Siêu năng lực AI */}
            <div className="grid grid-cols-2 gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleReceiptSelected}
                className="hidden"
              />
              <Button
                variant="primary"
                onClick={() => fileInputRef.current?.click()}
                disabled={loadingReceipt}
                className="h-auto py-3 flex-col gap-1"
              >
                <Camera size={22} weight="duotone" />
                <span className="text-xs font-extrabold">
                  {loadingReceipt ? 'Đang bóc tách...' : 'Quét Hóa Đơn'}
                </span>
              </Button>

              <Button
                variant="indigo"
                onClick={handleRoast}
                disabled={loadingRoast}
                className="h-auto py-3 flex-col gap-1"
              >
                <Fire size={22} weight="duotone" />
                <span className="text-xs font-extrabold">
                  {loadingRoast ? 'Đang suy nghĩ...' : 'Roast Tháng Này'}
                </span>
              </Button>
            </div>

            {roastResult && (
              <Card className="p-3.5 bg-indigo-500/10 border-indigo-500/30 text-xs leading-relaxed text-text-main whitespace-pre-line">
                {roastResult}
              </Card>
            )}

            {/* Cài đặt Google AI Studio Key cục bộ */}
            <Card className="p-3.5 bg-elevated-bg space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-text-main">
                <Key size={15} weight="duotone" className="text-emerald-500" />
                Google AI Studio Free Key (Gemini Flash)
              </div>
              <p className="text-[11px] text-text-sub leading-relaxed">
                100% tính năng chính của VibeVí chạy offline không cần AI. Nếu muốn bật Quét hóa đơn &amp; Roast, lấy mã miễn phí tại{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-500 underline font-semibold"
                >
                  aistudio.google.com
                </a>{' '}
                và dán vào đây (chỉ lưu trong máy bạn):
              </p>

              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="AIzaSy..."
                  className="flex-1 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-3 text-xs text-text-main"
                />
                <Button size="sm" variant="secondary" onClick={handleSaveKey}>
                  Lưu Key
                </Button>
              </div>
            </Card>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
