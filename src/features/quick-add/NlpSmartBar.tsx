import {
  ClipboardText,
  MagicWand,
  Scissors,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import type { LedgerAccount } from '@/domain/ledger/types';
import type { SuggestedSplitItem } from '@/domain/nlp/vietnameseNlp';

const NLP_SAMPLES = [
  'cơm trưa 45k agri',
  'đóng tiền điện 800k agribank',
  'nhận lương 15tr vietinbank',
  'chuyển 3tr từ vietin sang agri',
];

interface NlpSmartBarProps {
  nlpText: string;
  onChangeText: (val: string, pasted?: boolean) => void;
  onFocusInput: () => void;
  onPasteSmart: () => void;
  onSampleSelect: (sample: string) => void;
  onApplySuggestedSplits: () => void;
  preview: {
    amount: number | null;
    categoryAccountId?: string;
    matchedByMemory: boolean;
    bankSmsLabel?: string;
    suggestedSplits?: SuggestedSplitItem[];
  } | null;
  activeCategories: LedgerAccount[];
  formatMoney: (amount: number, opts?: { compact?: boolean }) => string;
}

export function NlpSmartBar({
  nlpText,
  onChangeText,
  onFocusInput,
  onPasteSmart,
  onSampleSelect,
  onApplySuggestedSplits,
  preview,
  activeCategories,
  formatMoney,
}: NlpSmartBarProps) {
  const matchedCat = preview?.categoryAccountId
    ? activeCategories.find((c) => c.id === preview.categoryAccountId)
    : undefined;

  return (
    <div className="space-y-1.5">
      <div className="flex gap-1.5 items-center">
        <div className="relative flex-1 flex items-center">
          <MagicWand
            size={16}
            weight="duotone"
            className="absolute left-3 text-tone-emerald pointer-events-none"
          />
          <input
            type="text"
            autoComplete="off"
            value={nlpText}
            onFocus={onFocusInput}
            onPaste={() => {
              // Đánh dấu để Stage 0 nhận biết văn bản vừa dán (SMS biến động số dư)
              window.setTimeout(() => {
                // onChange sẽ cập nhật giá trị mới; flag paste kích hoạt ngay trên lần paste kế tiếp
              }, 0);
            }}
            onChange={(e) => {
              const nativeEvt = e.nativeEvent as InputEvent | undefined;
              const isPaste = nativeEvt?.inputType === 'insertFromPaste';
              onChangeText(e.target.value, isPaste);
            }}
            placeholder="Gõ nhanh: cơm trưa 45k agri..."
            className="w-full min-h-[44px] pl-9 pr-8 rounded-2xl bg-elevated-bg border border-emerald-500/30 focus:border-emerald-500 text-base text-text-main placeholder:text-text-dim focus:outline-none"
          />
          {nlpText && (
            <button
              type="button"
              aria-label="Xóa ô nhập nhanh"
              onClick={() => onChangeText('', false)}
              className="absolute right-2.5 p-1 text-text-dim cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onPasteSmart}
          title="Dán biến động số dư VietinBank/Agribank hoặc lệnh [VIBEVÍ] từ Shortcut"
          className="min-h-[44px] px-3 rounded-2xl bg-elevated-bg border border-subtle-border text-text-main flex items-center gap-1 text-xs font-bold shrink-0 cursor-pointer"
        >
          <ClipboardText
            size={16}
            weight="duotone"
            className="text-tone-indigo"
          />
          Dán
        </button>
      </div>

      {preview && nlpText.trim() ? (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-bold text-tone-emerald">
            <Sparkle size={11} weight="fill" />
            {preview.bankSmsLabel
              ? `SMS ${preview.bankSmsLabel}`
              : preview.matchedByMemory
                ? 'Nhớ thói quen'
                : 'NLP tiếng Việt'}
          </span>
          {preview.amount && (
            <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[11px] font-bold tabular-money text-text-main">
              {formatMoney(preview.amount)}
            </span>
          )}
          {matchedCat && (
            <span className="rounded-lg bg-elevated-bg border border-subtle-border px-2 py-0.5 text-[11px] font-semibold text-text-main">
              {matchedCat.icon} {matchedCat.name.split(' & ')[0]}
            </span>
          )}
          {preview.suggestedSplits && preview.suggestedSplits.length >= 2 && (
            <button
              type="button"
              onClick={onApplySuggestedSplits}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 border border-indigo-500/40 px-2 py-0.5 text-[11px] font-extrabold text-tone-indigo cursor-pointer"
            >
              <Scissors size={11} weight="bold" />
              Tách {preview.suggestedSplits.length} món ngay
            </button>
          )}
        </div>
      ) : (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {NLP_SAMPLES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => onSampleSelect(sample)}
              className="px-2.5 py-1 rounded-lg bg-elevated-bg border border-subtle-border text-[11px] text-text-sub shrink-0 cursor-pointer"
            >
              &ldquo;{sample}&rdquo;
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
