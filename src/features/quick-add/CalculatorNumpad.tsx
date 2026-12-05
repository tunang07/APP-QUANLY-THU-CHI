import { Backspace } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';

const NUMPAD_KEYS = [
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
] as const;

interface CalculatorNumpadProps {
  onPress: (key: string) => void;
}

export function CalculatorNumpad({ onPress }: CalculatorNumpadProps) {
  return (
    <div className="grid grid-cols-4 gap-1.5 pt-0.5">
      {NUMPAD_KEYS.map((btn) => (
        <button
          key={btn.key}
          type="button"
          aria-label={btn.key === 'BACK' ? 'Xóa lùi 1 ký tự' : btn.label}
          onClick={() => onPress(btn.key)}
          className={cn(
            'min-h-[44px] rounded-2xl font-bold text-base tabular-money flex items-center justify-center active:scale-95 transition cursor-pointer',
            btn.tone === 'num' &&
              'bg-elevated-bg border border-subtle-border text-text-main',
            btn.tone === 'unit' &&
              'bg-emerald-500/12 border border-emerald-500/25 text-tone-emerald text-xs',
            btn.tone === 'math' &&
              'bg-indigo-500/12 border border-indigo-500/25 text-tone-indigo text-lg',
            btn.tone === 'op' &&
              'bg-rose-500/10 border border-rose-500/20 text-tone-rose text-xs',
            btn.tone === 'eq' &&
              'bg-amber-500/15 border border-amber-500/30 text-tone-amber text-lg'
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
  );
}
