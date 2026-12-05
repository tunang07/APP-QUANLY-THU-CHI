import { useRef, useState } from 'react';
import {
  Camera,
  ChatCircleDots,
  Fire,
  Key,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { useMoney } from '@/hooks/useMoney';
import {
  explainLocalFinanceQueryWithGemini,
  scanReceiptImageWithGemini,
} from '@/lib/ai/geminiClient';
import { executeLocalFinanceQuery } from '@/lib/ai/localQueryExecutor';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

interface AiAssistantSheetProps {
  vm: CycleViewModel;
}

const SAMPLE_QUESTIONS = [
  'Kỳ này mình tiêu cafe/trà sữa bao nhiêu so với kỳ trước?',
  'Nhóm chi linh hoạt nào đang ngốn tiền nhiều nhất?',
  'Roast nhẹ tình hình ví tiền kỳ này và cho 3 mẹo giữ tiền!',
];

export function AiAssistantSheet({ vm }: AiAssistantSheetProps) {
  const portalContainer = usePortalContainer();
  const { aiSheetOpen, setAiSheetOpen, openQuickAdd } = useUIStore();
  const updateSettings = useLedgerStore((s) => s.updateSettings);
  const { privacyMode } = useMoney();

  const { settings, accounts, allActiveEntries, derived, cycleWindow } = vm;

  const [apiKeyDraft, setApiKeyDraft] = useState(settings.geminiApiKey ?? '');
  const [question, setQuestion] = useState(SAMPLE_QUESTIONS[0]);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [loadingAnswer, setLoadingAnswer] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeKey = apiKeyDraft.trim() || settings.geminiApiKey || '';

  const handleSaveKey = async () => {
    await updateSettings({ geminiApiKey: apiKeyDraft.trim() || undefined });
    toast.success(
      apiKeyDraft.trim()
        ? 'Đã lưu Gemini API Key cục bộ trên máy!'
        : 'Đã gỡ bỏ API Key'
    );
  };

  const handleReceiptSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!activeKey) {
      toast.error('Dán Google AI Studio Free Key ở dưới trước khi quét');
      return;
    }

    setLoadingReceipt(true);
    try {
      const scanned = await scanReceiptImageWithGemini({
        apiKey: activeKey,
        file,
        categories: accounts,
      });

      setAiSheetOpen(false);
      openQuickAdd({
        kind: 'expense',
        amount: scanned.amount,
        categoryAccountId: scanned.categoryAccountId,
        note: scanned.note,
      });
      toast.success('AI đã bóc tách hóa đơn & điền sẵn vào phiếu!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi quét hóa đơn');
    } finally {
      setLoadingReceipt(false);
    }
  };

  const handleAskLocalQueryAi = async (customQ?: string) => {
    const q = (customQ ?? question).trim();
    if (!q) return;
    if (privacyMode) {
      toast.error('Đang bật Privacy Mode — hãy tắt ẩn số tiền để xem câu trả lời chi tiết');
      return;
    }

    // BƯỚC 1: Chạy truy vấn kế toán kép 100% cục bộ bằng TypeScript (0% AI tự cộng trừ!)
    const factSheet = executeLocalFinanceQuery({
      question: q,
      cycleKey: cycleWindow.cycleKey,
      accounts,
      entries: allActiveEntries,
      derived,
    });

    // Nếu chưa có API key -> vẫn trả về bảng số liệu cục bộ ngay tức thì!
    if (!activeKey) {
      setAnswerText(
        `[Kết quả tính toán cục bộ — chưa gắn Gemini Key]\nIntent: ${factSheet.intent} (${factSheet.cycleKey})\n${JSON.stringify(
          factSheet.facts,
          null,
          2
        )}`
      );
      return;
    }

    setLoadingAnswer(true);
    try {
      const reply = await explainLocalFinanceQueryWithGemini({
        apiKey: activeKey,
        question: q,
        factSheet,
      });
      setAnswerText(reply);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi gọi Gemini AI');
    } finally {
      setLoadingAnswer(false);
    }
  };

  return (
    <Drawer.Root open={aiSheetOpen} onOpenChange={setAiSheetOpen}>
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Sparkle size={19} weight="fill" className="text-tone-indigo" />
              Trợ lý AI Text-to-Query (BYOK)
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Quét hóa đơn và hỏi đáp tài chính an toàn theo kiến trúc Text-to-Query Plan cục bộ
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setAiSheetOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 overflow-y-auto no-scrollbar space-y-3.5 pb-[calc(var(--safe-bottom)+16px)]">
            <div className="grid grid-cols-2 gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handleReceiptSelected(e)}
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
                  {loadingReceipt ? 'Đang đọc bill...' : 'Quét Hóa Đơn'}
                </span>
              </Button>

              <Button
                variant="indigo"
                onClick={() => void handleAskLocalQueryAi(SAMPLE_QUESTIONS[2])}
                disabled={loadingAnswer}
                className="h-auto py-3 flex-col gap-1"
              >
                <Fire size={22} weight="duotone" />
                <span className="text-xs font-extrabold">
                  {loadingAnswer ? 'Đang phân tích...' : 'Roast Kỳ Này'}
                </span>
              </Button>
            </div>

            {/* Hỏi đáp tài chính Text-to-Query an toàn */}
            <Card className="p-3.5 bg-elevated-bg space-y-2.5">
              <p className="text-xs font-bold text-text-main flex items-center gap-1.5">
                <ChatCircleDots size={16} weight="duotone" className="text-tone-emerald" />
                Hỏi số liệu (TypeScript tự tính cục bộ, AI chỉ diễn giải)
              </p>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="VD: Kỳ này tiêu cafe bao nhiêu?"
                  className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-text-main"
                />
                <Button
                  size="sm"
                  onClick={() => void handleAskLocalQueryAi()}
                  disabled={loadingAnswer}
                >
                  Hỏi
                </Button>
              </div>

              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {SAMPLE_QUESTIONS.slice(0, 2).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuestion(q);
                      void handleAskLocalQueryAi(q);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-card-bg border border-subtle-border text-[11px] text-text-sub shrink-0 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </Card>

            {answerText && (
              <Card className="p-3.5 bg-indigo-500/10 border-indigo-500/30 text-xs leading-relaxed text-text-main whitespace-pre-line">
                {answerText}
              </Card>
            )}

            <Card className="p-3.5 bg-elevated-bg space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-text-main">
                <Key size={15} weight="duotone" className="text-tone-emerald" />
                Google AI Studio Free Key (Tùy chọn)
              </div>
              <p className="text-[11px] text-text-sub leading-relaxed">
                Lấy key miễn phí tại{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-tone-emerald underline font-semibold"
                >
                  aistudio.google.com
                </a>
                . Ứng dụng không bao giờ gửi danh sách giao dịch thô hay số tài khoản lên AI.
              </p>

              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="AIzaSy..."
                  className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-text-main"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleSaveKey()}
                >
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
