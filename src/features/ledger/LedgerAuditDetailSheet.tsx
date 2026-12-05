import { useEffect, useState } from 'react';
import {
  CheckCircle,
  LockSimple,
  Scales,
  Trash,
  X,
} from '@phosphor-icons/react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { MoneyDisplay } from '@/components/shared/MoneyDisplay';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveCycleKeyForDate } from '@/domain/finance/budgetCycle';
import type { AccountType, AuditReadonlyReason } from '@/domain/ledger/types';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  asset_wallet: 'Ví',
  asset_envelope: 'Quỹ tiết kiệm',
  receivable: 'Phải thu',
  payable: 'Phải trả',
  income: 'Thu nhập',
  expense: 'Chi tiêu',
  equity: 'Điều chỉnh',
};

const REASON_META: Record<
  AuditReadonlyReason,
  { label: string; hint: string; recreateTarget: string }
> = {
  debt: {
    label: 'Khoản nợ / Chia tiền nhóm',
    hint: 'Giữ nguyên số tiền và đối tác để số dư nợ luôn khớp. Bạn có thể sửa ghi chú, ngày hoặc xóa để tạo lại.',
    recreateTarget: 'Sổ nợ',
  },
  reconciliation: {
    label: 'Số dư ban đầu / Cập nhật số dư',
    hint: 'Giữ nguyên mức điều chỉnh để số dư ví luôn khớp. Bạn có thể sửa ghi chú, ngày hoặc xóa để cập nhật lại.',
    recreateTarget: 'Quản lý ví',
  },
  envelope_transfer: {
    label: 'Nạp / Rút quỹ tiết kiệm',
    hint: 'Giữ nguyên số tiền giữa ví và quỹ tiết kiệm. Bạn có thể sửa ghi chú, ngày hoặc xóa để tạo lại.',
    recreateTarget: 'Quỹ tiết kiệm',
  },
  credit_settlement: {
    label: 'Thanh toán thẻ tín dụng',
    hint: 'Liên kết với dư nợ sao kê thẻ tín dụng. Bạn có thể sửa ghi chú, ngày hoặc xóa để thanh toán lại.',
    recreateTarget: 'Quản lý ví',
  },
  archived_wallet: {
    label: 'Gắn với tài khoản đã ẩn',
    hint: 'Tài khoản liên quan đang được ẩn. Hãy hiện lại tài khoản trong Quản lý ví nếu muốn thay đổi số tiền.',
    recreateTarget: 'Quản lý ví',
  },
  multi_posting: {
    label: 'Giao dịch nhiều tài khoản',
    hint: 'Giao dịch phân bổ qua nhiều tài khoản. Bạn có thể sửa ghi chú, ngày hoặc xóa để tạo lại.',
    recreateTarget: 'Tiện ích',
  },
};

/**
 * Phòng thủ Lớp 3 (Safe UX Detail Sheet):
 * Hiển thị minh bạch từng dòng Posting của các bút toán hệ thống (Nợ, Đối soát, Hũ phong bì, Tất toán thẻ, Tài khoản đã ẩn)
 * và CHỈ cho phép sửa trường phi kế toán (Ghi chú, Ngày, Kỳ) hoặc Hủy mềm có Hoàn tác (Undo).
 */
export function LedgerAuditDetailSheet() {
  const portalContainer = usePortalContainer();
  const {
    inspectingAuditEntry,
    inspectingAuditReason,
    closeAuditDetail,
    setActiveTab,
    setWalletManagerOpen,
    setPaydayWizardOpen,
  } = useUIStore();

  const accounts = useLedgerStore((s) => s.accounts);
  const settings = useLedgerStore((s) => s.settings);
  const updateEntryMetadataOnly = useLedgerStore(
    (s) => s.updateEntryMetadataOnly
  );
  const softDeleteEntry = useLedgerStore((s) => s.softDeleteEntry);
  const undoCommandById = useLedgerStore((s) => s.undoCommandById);

  const [note, setNote] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [budgetCycle, setBudgetCycle] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!inspectingAuditEntry) return;
    setNote(inspectingAuditEntry.note);
    setDateInput(format(new Date(inspectingAuditEntry.occurredAt), 'yyyy-MM-dd'));
    setBudgetCycle(inspectingAuditEntry.budgetCycle);
  }, [inspectingAuditEntry]);

  if (!inspectingAuditEntry) return null;

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const postingSum = inspectingAuditEntry.postings.reduce(
    (s, p) => s + p.amount,
    0
  );
  const meta = REASON_META[inspectingAuditReason ?? 'reconciliation'];

  const handleSaveMetadata = async () => {
    setSaving(true);
    try {
      const origTime = new Date(inspectingAuditEntry.occurredAt);
      const [y, m, d] = dateInput.split('-').map(Number);
      const nextDate =
        y && m && d
          ? new Date(
              y,
              m - 1,
              d,
              origTime.getHours(),
              origTime.getMinutes(),
              origTime.getSeconds()
            ).getTime()
          : inspectingAuditEntry.occurredAt;

      const resolvedCycle = /^\d{4}-\d{2}$/.test(budgetCycle)
        ? budgetCycle
        : resolveCycleKeyForDate(nextDate, settings.cycleAnchorDay);

      await updateEntryMetadataOnly(inspectingAuditEntry.id, {
        note: note.trim() || inspectingAuditEntry.note,
        occurredAt: nextDate,
        budgetCycle: resolvedCycle,
      });
      toast.success('Đã cập nhật thông tin giao dịch');
      closeAuditDetail();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể cập nhật giao dịch'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancelAndRecreate = async () => {
    const entryId = inspectingAuditEntry.id;
    const entryKind = inspectingAuditEntry.kind;
    const reason = inspectingAuditReason;
    const removed = await softDeleteEntry(entryId);
    closeAuditDetail();
    if (!removed) return;

    toast('Đã xóa giao dịch — bạn có thể tạo lại mới', {
      description: removed.entry.note,
      action: {
        label: 'Hoàn tác',
        onClick: () => {
          void undoCommandById(removed.undoCommandId).then((lbl) => {
            if (lbl) toast.success('Đã khôi phục giao dịch');
          });
        },
      },
    });

    if (
      entryKind === 'adjustment' ||
      reason === 'credit_settlement' ||
      reason === 'archived_wallet'
    ) {
      setWalletManagerOpen(true);
    } else if (entryKind === 'income') {
      setPaydayWizardOpen(true);
    } else {
      setActiveTab('hub');
    }
  };

  return (
    <Drawer.Root
      open={Boolean(inspectingAuditEntry)}
      onOpenChange={(o) => !o && closeAuditDetail()}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="px-4 pb-3 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Scales size={19} weight="duotone" className="text-tone-amber" />
              Chi tiết giao dịch
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Xem chi tiết dòng tiền và cập nhật ghi chú hoặc ngày giao dịch
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={closeAuditDetail}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3.5 pb-[calc(var(--safe-bottom)+16px)]">
            <Card className="p-3 bg-amber-500/10 border-amber-500/30 space-y-1">
              <p className="text-xs font-extrabold text-tone-amber flex items-center gap-1.5">
                <LockSimple size={14} weight="fill" />
                {meta.label}
              </p>
              <p className="text-[11px] text-text-sub leading-relaxed">
                {meta.hint}
              </p>
            </Card>

            {/* Chi tiết dòng tiền */}
            <Card className="p-3.5 bg-elevated-bg space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-text-sub">
                <span>CHI TIẾT DÒNG TIỀN</span>
                <span className="inline-flex items-center gap-1 text-tone-emerald">
                  <CheckCircle size={13} weight="fill" />
                  {postingSum === 0 ? 'Cân đối' : 'Chênh lệch'}
                </span>
              </div>

              <div className="divide-y divide-subtle-border">
                {inspectingAuditEntry.postings.map((p) => {
                  const acc = accountMap.get(p.accountId);
                  return (
                    <div
                      key={p.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-base">{acc?.icon ?? '📒'}</span>
                        <div className="min-w-0">
                          <p className="font-bold text-text-main truncate">
                            {acc?.name ?? p.accountId}
                          </p>
                          <p className="text-[11px] text-text-dim">
                            {acc ? ACCOUNT_TYPE_LABELS[acc.type] : 'Tài khoản'}
                          </p>
                        </div>
                      </div>
                      <MoneyDisplay
                        amount={p.amount}
                        showSign
                        className={cn(
                          'font-extrabold shrink-0',
                          p.amount >= 0
                            ? 'text-tone-emerald'
                            : 'text-tone-rose'
                        )}
                      />
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Cập nhật ghi chú, ngày, kỳ */}
            <div className="space-y-2.5">
              <div>
                <label className="text-[11px] font-bold text-text-sub block mb-1">
                  Ghi chú
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3.5 text-base text-text-main focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-text-sub block mb-1">
                    Ngày giao dịch
                  </label>
                  <input
                    type="date"
                    value={dateInput}
                    onChange={(e) => {
                      setDateInput(e.target.value);
                      const [yy, mm, dd] = e.target.value.split('-').map(Number);
                      if (yy && mm && dd) {
                        setBudgetCycle(
                          resolveCycleKeyForDate(
                            new Date(yy, mm - 1, dd, 12, 0, 0).getTime(),
                            settings.cycleAnchorDay
                          )
                        );
                      }
                    }}
                    className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-sm font-bold text-text-main"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-text-sub block mb-1">
                    Kỳ chi tiêu
                  </label>
                  <input
                    type="text"
                    value={budgetCycle}
                    onChange={(e) => setBudgetCycle(e.target.value)}
                    placeholder="2026-12"
                    className="w-full min-h-[42px] rounded-2xl bg-elevated-bg border border-subtle-border px-3 text-sm font-bold tabular-money text-text-main"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <Button
                size="lg"
                className="w-full"
                disabled={saving}
                onClick={() => void handleSaveMetadata()}
              >
                Lưu thay đổi
              </Button>

              <Button
                size="sm"
                variant="danger"
                className="w-full"
                onClick={() => void handleCancelAndRecreate()}
              >
                <Trash size={14} weight="bold" />
                Xóa &amp; Tạo lại trong {meta.recreateTarget}
              </Button>
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
