import { Trash } from '@phosphor-icons/react';
import type { LedgerAccount } from '@/domain/ledger/types';
import type { SplitCategoryRow } from './useQuickAddForm';

interface SplitCategoryEditorProps {
  splitRows: SplitCategoryRow[];
  visibleCategories: LedgerAccount[];
  totalAmount: number;
  onChangeRows: (updater: (prev: SplitCategoryRow[]) => SplitCategoryRow[]) => void;
  formatMoney: (amount: number, opts?: { compact?: boolean }) => string;
}

export function SplitCategoryEditor({
  splitRows,
  visibleCategories,
  totalAmount,
  onChangeRows,
  formatMoney,
}: SplitCategoryEditorProps) {
  const splitSum = splitRows.reduce(
    (s, r) => s + Math.max(0, Math.round(Number(r.amountStr) || 0)),
    0
  );

  return (
    <div className="rounded-2xl bg-elevated-bg border border-subtle-border p-2.5 space-y-2">
      {splitRows.map((row, idx) => {
        const otherSum = splitRows.reduce(
          (s, r, i) =>
            i === idx ? s : s + Math.max(0, Math.round(Number(r.amountStr) || 0)),
          0
        );
        const remaining = Math.max(0, totalAmount - otherSum);
        return (
          <div key={row.id} className="flex items-center gap-1.5">
            <select
              value={row.categoryAccountId}
              onChange={(e) =>
                onChangeRows((prev) =>
                  prev.map((r) =>
                    r.id === row.id
                      ? { ...r, categoryAccountId: e.target.value }
                      : r
                  )
                )
              }
              className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-2 text-base font-bold text-text-main"
            >
              {visibleCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon} {c.name.split(' & ')[0]}
                </option>
              ))}
            </select>
            <input
              type="number"
              inputMode="numeric"
              value={row.amountStr}
              onChange={(e) =>
                onChangeRows((prev) =>
                  prev.map((r) =>
                    r.id === row.id ? { ...r, amountStr: e.target.value } : r
                  )
                )
              }
              placeholder="VND"
              className="w-28 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-2 text-base font-extrabold tabular-money text-text-main"
            />
            {remaining > 0 && (
              <button
                type="button"
                title="Điền phần còn lại"
                onClick={() =>
                  onChangeRows((prev) =>
                    prev.map((r) =>
                      r.id === row.id
                        ? { ...r, amountStr: String(remaining) }
                        : r
                    )
                  )
                }
                className="px-2 py-1.5 rounded-lg bg-emerald-500/15 text-[11px] font-bold text-tone-emerald shrink-0 cursor-pointer"
              >
                Còn lại
              </button>
            )}
            {splitRows.length > 2 && (
              <button
                type="button"
                aria-label="Xóa dòng tách"
                onClick={() =>
                  onChangeRows((prev) => prev.filter((r) => r.id !== row.id))
                }
                className="p-1 text-tone-rose cursor-pointer"
              >
                <Trash size={14} />
              </button>
            )}
          </div>
        );
      })}
      <div className="flex justify-between text-[11px] text-text-sub pt-1 border-t border-subtle-border">
        <span>
          Tổng tách:{' '}
          <strong className="text-text-main tabular-money">
            {formatMoney(splitSum)}
          </strong>
        </span>
        <span>
          Hóa đơn:{' '}
          <strong className="text-tone-emerald tabular-money">
            {formatMoney(totalAmount)}
          </strong>
        </span>
      </div>
    </div>
  );
}
