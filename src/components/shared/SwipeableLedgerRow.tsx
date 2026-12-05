import { useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  HandCoins,
  PencilSimple,
  Scales,
  Trash,
} from '@phosphor-icons/react';
import { motion, useAnimation } from 'motion/react';
import { CategoryBadge } from '@/components/shared/CategoryBadge';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { SafeNoteText } from '@/components/shared/SafeNoteText';
import { WalletBadge } from '@/components/shared/WalletBadge';
import { getEntryPrimaryAmount } from '@/domain/finance/cycleAnalytics';
import type { LedgerAccount, LedgerEntry } from '@/domain/ledger/types';
import { useHaptics } from '@/hooks/useHaptics';
import { formatTimeShort } from '@/lib/finance/dateUtils';
import { cn } from '@/lib/utils';

interface SwipeableLedgerRowProps {
  entry: LedgerEntry;
  accountMap: Map<string, LedgerAccount>;
  onEdit: (entry: LedgerEntry) => void;
  onDelete: (entryId: string) => void;
}

/**
 * Hàng giao dịch Sổ cái Kép chuẩn iOS:
 * - BỎ cử chỉ vuốt phải để không bao giờ đụng thao tác vuốt Back cạnh trái của iOS Safari.
 * - Chạm để sửa hoặc xem Chi tiết đối soát, vuốt trái để mở nút Sửa / Xóa (Soft-Delete + Command Undo).
 * - Hiển thị tiền 100% qua <MoneyDisplay /> và ghi chú qua <SafeNoteText /> -> 0% rò rỉ Privacy Mode!
 */
export function SwipeableLedgerRow({
  entry,
  accountMap,
  onEdit,
  onDelete,
}: SwipeableLedgerRowProps) {
  const controls = useAnimation();
  const [actionsOpen, setActionsOpen] = useState(false);
  const { triggerLight } = useHaptics();

  const closeRow = () => {
    setActionsOpen(false);
    void controls.start({
      x: 0,
      transition: { type: 'spring', stiffness: 420, damping: 32 },
    });
  };

  // Suy diễn thông tin hiển thị thân thiện từ Postings
  const primaryAmount = getEntryPrimaryAmount(entry);
  const walletPostings = entry.postings.filter((p) => {
    const t = accountMap.get(p.accountId)?.type;
    return t === 'asset_wallet' || t === 'asset_envelope';
  });
  const categoryPosting = entry.postings.find((p) => {
    const t = accountMap.get(p.accountId)?.type;
    return t === 'expense' || t === 'income';
  });

  const fromPosting = walletPostings.find((p) => p.amount < 0) ?? walletPostings[0];
  const toPosting =
    walletPostings.length >= 2
      ? walletPostings.find((p) => p.amount > 0)
      : undefined;

  const wallet = fromPosting ? accountMap.get(fromPosting.accountId) : undefined;
  const toWallet = toPosting ? accountMap.get(toPosting.accountId) : undefined;
  const category = categoryPosting
    ? accountMap.get(categoryPosting.accountId)
    : undefined;

  // Dấu tiền hiển thị theo hướng tác động lên dòng tiền cá nhân
  const signedDisplayAmount =
    entry.kind === 'expense'
      ? -primaryAmount
      : entry.kind === 'income' || entry.kind === 'refund'
        ? +primaryAmount
        : entry.kind === 'adjustment'
          ? (fromPosting?.amount ?? primaryAmount)
          : primaryAmount;

  const isEnvelopeMove =
    entry.metadata?.isEnvelopeTransfer ||
    entry.postings.some(
      (p) => accountMap.get(p.accountId)?.type === 'asset_envelope'
    );

  const badgeLabel =
    entry.kind === 'refund'
      ? 'Hoàn tiền'
      : entry.kind === 'adjustment'
        ? 'Đối soát'
        : entry.kind === 'debt_issue'
          ? 'Sổ nợ'
          : entry.kind === 'debt_settle'
            ? 'Thu/Trả nợ'
            : entry.metadata?.isCreditSettlement
              ? 'Trả thẻ TD'
              : entry.metadata?.isPaydayAllocation ||
                  (entry.kind === 'income' && entry.postings.length > 2)
                ? 'Phân bổ lương'
                : entry.kind === 'transfer' && isEnvelopeMove
                  ? 'Hũ phong bì'
                  : entry.metadata?.isSplitExpense ||
                      (entry.kind === 'expense' && entry.postings.length > 2)
                    ? `Tách ${entry.postings.length - 1} mục`
                    : entry.behavior === 'fixed'
                      ? 'Cố định'
                      : entry.behavior === 'irregular'
                        ? 'Đột xuất'
                        : undefined;

  return (
    <div className="relative overflow-hidden bg-card-bg">
      {/* Nền hành động bên phải khi vuốt trái */}
      <div className="absolute inset-y-0 right-0 flex items-center gap-1.5 pr-3">
        <button
          type="button"
          onClick={() => {
            closeRow();
            onEdit(entry);
          }}
          className="w-11 h-11 rounded-2xl bg-indigo-500 text-white flex flex-col items-center justify-center text-[11px] font-bold cursor-pointer"
        >
          <PencilSimple size={15} weight="bold" />
          Sửa
        </button>
        <button
          type="button"
          onClick={() => {
            closeRow();
            onDelete(entry.id);
          }}
          className="w-11 h-11 rounded-2xl bg-rose-500 text-white flex flex-col items-center justify-center text-[11px] font-bold cursor-pointer"
        >
          <Trash size={15} weight="bold" />
          Xóa
        </button>
      </div>

      {/* Lớp nội dung chỉ kéo sang trái (right: 0 chống đụng iOS Back Swipe) */}
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -108, right: 0 }}
        dragElastic={{ left: 0.14, right: 0 }}
        animate={controls}
        onDragEnd={(_e, info) => {
          if (info.offset.x < -44) {
            triggerLight();
            setActionsOpen(true);
            void controls.start({
              x: -104,
              transition: { type: 'spring', stiffness: 420, damping: 32 },
            });
          } else {
            closeRow();
          }
        }}
        onClick={() => {
          if (actionsOpen) closeRow();
          else onEdit(entry);
        }}
        className="relative z-10 bg-card-bg px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          {entry.kind === 'transfer' ? (
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-tone-indigo shrink-0">
              <ArrowsLeftRight size={20} weight="duotone" />
            </div>
          ) : entry.kind === 'refund' ? (
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-tone-emerald shrink-0">
              <ArrowCounterClockwise size={20} weight="duotone" />
            </div>
          ) : entry.kind === 'debt_issue' || entry.kind === 'debt_settle' ? (
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-tone-amber shrink-0">
              <HandCoins size={20} weight="duotone" />
            </div>
          ) : entry.kind === 'adjustment' ? (
            <div className="w-11 h-11 rounded-2xl bg-zinc-500/15 border border-zinc-500/30 flex items-center justify-center text-text-sub shrink-0">
              <Scales size={20} weight="duotone" />
            </div>
          ) : (
            <CategoryBadge
              icon={category?.icon ?? '💸'}
              color={category?.color ?? '#10B981'}
            />
          )}

          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-main truncate">
              <SafeNoteText
                text={entry.note}
                fallback={category?.name || 'Giao dịch sổ cái'}
              />
            </p>
            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
              {wallet && (
                <WalletBadge
                  compact
                  name={wallet.name}
                  icon={wallet.icon}
                  color={wallet.color}
                  bankCode={wallet.bankCode}
                />
              )}
              {toWallet && (
                <>
                  <span className="text-[11px] text-text-dim">→</span>
                  <WalletBadge
                    compact
                    name={toWallet.name}
                    icon={toWallet.icon}
                    color={toWallet.color}
                    bankCode={toWallet.bankCode}
                  />
                </>
              )}
              <span className="text-[11px] text-text-dim tabular-money">
                {formatTimeShort(entry.occurredAt)}
              </span>
              {badgeLabel && (
                <span className="text-[11px] font-semibold text-text-sub bg-elevated-bg border border-subtle-border px-1.5 py-0.5 rounded-md">
                  {badgeLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <MoneyDisplay
            amount={signedDisplayAmount}
            showSign={
              entry.kind !== 'transfer' &&
              entry.kind !== 'debt_issue' &&
              entry.kind !== 'debt_settle'
            }
            className={cn(
              'text-sm font-bold',
              (entry.kind === 'income' || entry.kind === 'refund') &&
                'text-tone-emerald',
              entry.kind === 'expense' && 'text-text-main',
              entry.kind === 'transfer' && 'text-tone-indigo',
              (entry.kind === 'debt_issue' || entry.kind === 'debt_settle') &&
                'text-tone-amber'
            )}
          />
        </div>
      </motion.div>
    </div>
  );
}
