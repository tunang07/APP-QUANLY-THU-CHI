import { useState } from 'react';
import {
  ArrowsLeftRight,
  Copy,
  PencilSimple,
  Trash,
} from '@phosphor-icons/react';
import { motion, useAnimation } from 'motion/react';
import { AmountDisplay } from '@/components/shared/AmountDisplay';
import { CategoryBadge } from '@/components/shared/CategoryBadge';
import { WalletBadge } from '@/components/shared/WalletBadge';
import type { Category, Transaction, Wallet } from '@/db/schema';
import { useHaptics } from '@/hooks/useHaptics';
import { formatTimeShort } from '@/lib/finance/dateUtils';
import { cn } from '@/lib/utils';

interface SwipeableTransactionRowProps {
  tx: Transaction;
  category?: Category;
  wallet?: Wallet;
  toWallet?: Wallet;
  privacyMode: boolean;
  onEdit: (tx: Transaction) => void;
  onDelete: (txId: string) => void;
  onDuplicate: (txId: string) => void;
}

/**
 * Hàng giao dịch hỗ trợ thao tác vuốt vật lý chuẩn iOS:
 * - Vuốt sang phải (> 58px): Nhân bản tức thì giao dịch (cơm trưa, gửi xe...)
 * - Vuốt sang trái (< -52px): Mở nút Sửa / Xóa
 */
export function SwipeableTransactionRow({
  tx,
  category,
  wallet,
  toWallet,
  privacyMode,
  onEdit,
  onDelete,
  onDuplicate,
}: SwipeableTransactionRowProps) {
  const controls = useAnimation();
  const [actionsOpen, setActionsOpen] = useState(false);
  const { triggerLight, triggerSuccess } = useHaptics();

  const closeRow = () => {
    setActionsOpen(false);
    void controls.start({
      x: 0,
      transition: { type: 'spring', stiffness: 420, damping: 32 },
    });
  };

  return (
    <div className="relative overflow-hidden bg-card-bg">
      {/* Lớp nền hành động phía dưới khi vuốt */}
      <div className="absolute inset-0 flex items-center justify-between px-3">
        {/* Bên trái: Vuốt phải để Nhân bản nhanh */}
        <div className="flex items-center gap-1.5 text-emerald-500 text-xs font-bold">
          <Copy size={17} weight="duotone" />
          <span>Nhân bản</span>
        </div>

        {/* Bên phải: Nút Sửa & Xóa */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              closeRow();
              onEdit(tx);
            }}
            className="w-11 h-11 rounded-2xl bg-indigo-500 text-white flex flex-col items-center justify-center text-[10px] font-bold cursor-pointer"
          >
            <PencilSimple size={16} weight="bold" />
            Sửa
          </button>
          <button
            type="button"
            onClick={() => {
              closeRow();
              onDelete(tx.id);
            }}
            className="w-11 h-11 rounded-2xl bg-rose-500 text-white flex flex-col items-center justify-center text-[10px] font-bold cursor-pointer"
          >
            <Trash size={16} weight="bold" />
            Xóa
          </button>
        </div>
      </div>

      {/* Lớp nội dung chính kéo trượt được */}
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -108, right: 86 }}
        dragElastic={0.14}
        animate={controls}
        onDragEnd={(_e, info) => {
          if (info.offset.x > 58) {
            triggerSuccess();
            onDuplicate(tx.id);
            closeRow();
          } else if (info.offset.x < -46) {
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
          if (actionsOpen) {
            closeRow();
          } else {
            onEdit(tx);
          }
        }}
        className="relative z-10 bg-card-bg px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          {tx.type === 'transfer' ? (
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
              <ArrowsLeftRight size={20} weight="duotone" />
            </div>
          ) : (
            <CategoryBadge
              icon={category?.icon ?? '💸'}
              color={category?.color ?? '#10B981'}
            />
          )}

          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-main truncate">
              {tx.note || category?.name || 'Chuyển tiền nội bộ'}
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
              {tx.type === 'transfer' && toWallet && (
                <>
                  <span className="text-[10px] text-text-dim">→</span>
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
                {formatTimeShort(tx.date)}
              </span>
              {tx.tags?.slice(0, 2).map((tag) => (
                <span
                  key={tag}
                  className="text-[10px] font-medium text-emerald-500 bg-emerald-500/10 px-1.5 py-0.5 rounded-md"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <AmountDisplay
            amount={tx.type === 'expense' ? -tx.amount : tx.amount}
            showSign={tx.type !== 'transfer'}
            privacyMode={privacyMode}
            className={cn(
              'text-sm font-bold',
              tx.type === 'income' && 'text-emerald-500',
              tx.type === 'expense' && 'text-text-main',
              tx.type === 'transfer' && 'text-indigo-400'
            )}
          />
          {tx.isBalanceAdjustment && (
            <p className="text-[9px] font-semibold text-amber-500">Kiểm kê</p>
          )}
        </div>
      </motion.div>
    </div>
  );
}
