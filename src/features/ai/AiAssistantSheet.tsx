import { useRef, useState } from 'react';
import {
  Camera,
  ChatCircleDots,
  Fire,
  Key,
  ShieldCheck,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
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
  'Kỳ này mình tiêu cafe/đồ uống bao nhiêu so với kỳ trước?',
  'Nhóm chi linh hoạt nào đang tốn tiền nhiều nhất?',
  'Nhận xét nhanh tình hình dòng tiền kỳ này và gợi ý 3 cách tối ưu!',
];

export function AiAssistantSheet({ vm }: AiAssistantSheetProps) {
  const portalContainer = usePortalContainer();
  const { aiSheetOpen, setAiSheetOpen, openQuickAdd } = useUIStore();
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);
  const { formatMoney, privacyMode } = useMoney();

  const { deviceConfig, accounts, allActiveEntries, derived, cycleWindow } = vm;

  const [apiKeyDraft, setApiKeyDraft] = useState(
    deviceConfig.geminiApiKey ?? ''
  );
  const [question, setQuestion] = useState(SAMPLE_QUESTIONS[0]);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [loadingAnswer, setLoadingAnswer] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeKey = apiKeyDraft.trim() || deviceConfig.geminiApiKey || '';
  const cloudOptIn = Boolean(deviceConfig.aiCloudOptIn);

  const handleSaveKey = async () => {
    await updateDeviceConfig({ geminiApiKey: apiKeyDraft.trim() || undefined });
    toast.success(
      apiKeyDraft.trim() ? 'Đã lưu khóa API trên thiết bị' : 'Đã xóa khóa API'
    );
  };

  const handleReceiptSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!cloudOptIn) {
      toast.error('Hãy bật "Cho phép kết nối Gemini" ở dưới trước khi quét ảnh.');
      return;
    }
    if (!activeKey) {
      toast.error('Nhập khóa API Gemini ở dưới trước khi quét');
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
      toast.success('Đã đọc xong hóa đơn và điền vào biểu mẫu');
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
      toast.error('Đang ẩn số tiền — hãy tắt ẩn số để xem chi tiết');
      return;
    }

    const factSheet = executeLocalFinanceQuery({
      question: q,
      cycleKey: cycleWindow.cycleKey,
      accounts,
      entries: allActiveEntries,
      derived,
    });

    if (!cloudOptIn || !activeKey) {
      const f = factSheet.facts;
      const lines: string[] = [`Tổng hợp kỳ ${factSheet.cycleKey}:`];
      if (factSheet.intent === 'net_worth_breakdown') {
        lines.push(`• Tổng tài sản: ${formatMoney(Number(f.netWorthVND ?? 0))}`);
        lines.push(`• Các ví: ${formatMoney(Number(f.liquidWalletsVND ?? 0))}`);
        lines.push(`• Quỹ tiết kiệm: ${formatMoney(Number(f.savingsEnvelopesVND ?? 0))}`);
        lines.push(`• Phải thu: ${formatMoney(Number(f.friendsOweMeVND ?? 0))}`);
        lines.push(`• Phải trả: ${formatMoney(Number(f.iOweFriendsVND ?? 0))}`);
      } else if (factSheet.intent === 'category_compare') {
        lines.push(`• Danh mục: ${String(f.categoryName ?? '')}`);
        lines.push(`• Kỳ này: ${formatMoney(Number(f.thisCycleVND ?? 0))} (${Number(f.transactionCount ?? 0)} giao dịch)`);
        lines.push(`• Kỳ trước: ${formatMoney(Number(f.prevCycleVND ?? 0))}`);
        if (f.changePct !== null && f.changePct !== undefined) {
          const pct = Number(f.changePct);
          lines.push(`• Thay đổi: ${pct > 0 ? '+' : ''}${pct}%`);
        }
      } else if (factSheet.intent === 'top_discretionary') {
        lines.push(`• Chi linh hoạt: ${formatMoney(Number(f.totalDiscretionaryVND ?? 0))}`);
        lines.push(`• Chi cố định: ${formatMoney(Number(f.totalFixedVND ?? 0))}`);
        const tops = (f.topCategories as Array<{ name: string; amountVND: number; sharePct: number }>) ?? [];
        for (const item of tops) {
          lines.push(`  - ${item.name}: ${formatMoney(item.amountVND)} (${item.sharePct}%)`);
        }
      } else {
        const cur = f.thisCycle as {
          totalIncome?: number;
          totalExpense?: number;
          savingsRate?: number;
        };
        lines.push(`• Tổng thu: ${formatMoney(cur?.totalIncome ?? 0)}`);
        lines.push(`• Tổng chi: ${formatMoney(cur?.totalExpense ?? 0)}`);
        lines.push(`• Tỉ lệ tiết kiệm: ${cur?.savingsRate ?? 0}%`);
      }
      setAnswerText(lines.join('\n'));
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
      toast.error(err instanceof Error ? err.message : 'Không thể kết nối Gemini');
    } finally {
      setLoadingAnswer(false);
    }
  };

  return (
    <Drawer.Root
      open={aiSheetOpen}
      onOpenChange={setAiSheetOpen}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Sparkle size={19} weight="fill" className="text-tone-indigo" />
              Quét hóa đơn &amp; Hỏi đáp
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Chụp ảnh hóa đơn để điền nhanh hoặc tra cứu tổng hợp thu chi kỳ này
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
                  {loadingReceipt ? 'Đang đọc ảnh...' : 'Quét hóa đơn'}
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
                  {loadingAnswer ? 'Đang tổng hợp...' : 'Tóm tắt kỳ này'}
                </span>
              </Button>
            </div>

            <Card className="p-3.5 bg-elevated-bg space-y-2.5">
              <p className="text-xs font-bold text-text-main flex items-center gap-1.5">
                <ChatCircleDots
                  size={16}
                  weight="duotone"
                  className="text-tone-emerald"
                />
                Hỏi về chi tiêu
              </p>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="VD: Kỳ này tiêu cafe bao nhiêu?"
                  className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-base text-text-main"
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

            <Card className="p-3.5 bg-elevated-bg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <ShieldCheck
                    size={16}
                    weight="duotone"
                    className="text-tone-emerald shrink-0 mt-0.5"
                  />
                  <div>
                    <p className="text-xs font-bold text-text-main">
                      Cho phép kết nối Gemini
                    </p>
                    <p className="text-[11px] text-text-sub leading-relaxed">
                      Chỉ gửi số liệu tổng hợp, không gửi ghi chú cá nhân hay thông tin ví.
                    </p>
                  </div>
                </div>
                <Switch
                  checked={cloudOptIn}
                  onCheckedChange={(checked) =>
                    void updateDeviceConfig({ aiCloudOptIn: checked })
                  }
                />
              </div>

              <div className="pt-2 border-t border-subtle-border space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-text-main">
                  <Key size={15} weight="duotone" className="text-tone-emerald" />
                  Khóa API Gemini (chỉ lưu trên máy này)
                </div>

                <div className="flex gap-2">
                  <input
                    type="password"
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="AIzaSy..."
                    className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-base text-text-main"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleSaveKey()}
                  >
                    Lưu
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
