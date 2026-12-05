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
import type { AuditReadonlyReason } from '@/domain/ledger/types';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

const REASON_META: Record<
  AuditReadonlyReason,
  { label: string; hint: string; recreateTarget: string }
> = {
  debt: {
    label: 'Bút toán Công nợ / Chia hóa đơn nhóm',
    hint: 'Khóa cấu trúc tài khoản công nợ để bảo toàn chính xác số dư phải thu/phải trả và không biến đổi thành chi tiêu thường.',
    recreateTarget: 'Sổ Nợ',
  },
  reconciliation: {
    label: 'Bút toán Số dư đầu kỳ / Đối soát',
    hint: 'Khóa bút toán đối ứng Vốn (Equity) để bảo toàn chính xác số dư ví và không làm sai lệch báo cáo thu chi.',
    recreateTarget: 'Đối Soát Ví',
  },
  envelope_transfer: {
    label: 'Bút toán Nạp / Rút Hũ Phong bì',
    hint: 'Bút toán dịch chuyển giữa Ví mẹ và Hũ tích lũy được khóa cấu trúc tài khoản để tuyệt đối không bị ép nhầm thành chuyển ví thường làm lệch số dư Hũ.',
    recreateTarget: 'Hũ Tích Lũy',
  },
  credit_settlement: {
    label: 'Bút toán Tất toán Thẻ Tín dụng',
    hint: 'Gắn liền với dư nợ sao kê Thẻ Tín dụng. Bạn chỉ có thể sửa ghi chú/ngày hoặc hủy mềm để tất toán lại chuẩn xác trong Quản lý Ví.',
    recreateTarget: 'Quản Lý Ví',
  },
  archived_wallet: {
    label: 'Bút toán gắn với Tài khoản đã Ẩn mềm',
    hint: 'Tài khoản liên quan đã được ẩn (Soft-Archive) để giữ lịch sử nguyên vẹn. Muốn đổi số tiền, hãy khôi phục tài khoản đó trong Quản lý Ví trước.',
    recreateTarget: 'Quản Lý Ví',
  },
  multi_posting: {
    label: 'Bút toán Đa dòng Phức hợp',
    hint: 'Bút toán có nhiều hơn 2 dòng hạch toán đặc biệt được khóa cấu trúc số tiền để bảo đảm tổng Postings luôn cân bằng = 0đ.',
    recreateTarget: 'Tiện Ích',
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
      toast.success(
        'Đã cập nhật ghi chú & ngày hạch toán (giữ nguyên 100% postings)!'
      );
      closeAuditDetail();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể cập nhật bút toán'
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

    toast('Đã hủy mềm bút toán — bạn có thể tạo lại chính xác hơn', {
      description: removed.entry.note,
      action: {
        label: 'Hoàn tác',
        onClick: () => {
          void undoCommandById(removed.undoCommandId).then((lbl) => {
            if (lbl) toast.success('Đã khôi phục nguyên trạng bút toán!');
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
              Chi tiết Bút toán Kế toán Kép
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Xem từng dòng hạch toán và sửa an toàn ghi chú hoặc ngày mà không làm hỏng cấu trúc kế toán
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

            {/* Bảng hạch toán từng dòng Posting */}
            <Card className="p-3.5 bg-elevated-bg space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-text-sub">
                <span>CÁC DÒNG HẠCH TOÁN (POSTINGS)</span>
                <span className="inline-flex items-center gap-1 text-tone-emerald">
                  <CheckCircle size={13} weight="fill" />
                  Σ = {postingSum}đ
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
                            {acc?.type ?? 'account'}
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

            {/* Chỉ cho sửa trường phi kế toán: Ghi chú, Ngày, Kỳ ngân sách */}
            <div className="space-y-2.5">
              <div>
                <label className="text-[11px] font-bold text-text-sub block mb-1">
                  Ghi chú (sửa an toàn)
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
                    Ngày hạch toán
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
                    Kỳ ngân sách (YYYY-MM)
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
                Lưu ghi chú &amp; ngày hạch toán
              </Button>

              <Button
                size="sm"
                variant="danger"
                className="w-full"
                onClick={() => void handleCancelAndRecreate()}
              >
                <Trash size={14} weight="bold" />
                Hủy &amp; Tạo lại trong {meta.recreateTarget}
              </Button>
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
