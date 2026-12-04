import { useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  Camera,
  Database,
  DeviceMobileCamera,
  DownloadSimple,
  FileCsv,
  PlayCircle,
  ShieldCheck,
  Sparkle,
  UploadSimple,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { db } from '@/db';
import {
  clearAllTransactionsAndReset,
  seedStudentDemoData,
} from '@/db/seed';
import { DebtSplitSection } from '@/features/student-tools/DebtSplitSection';
import { RecurringBillsSection } from '@/features/student-tools/RecurringBillsSection';
import { SavingsJarsSection } from '@/features/student-tools/SavingsJarsSection';
import type { useFinanceSummary } from '@/hooks/useFinanceSummary';
import {
  exportDatabaseBackupJson,
  exportTransactionsCsvUtf8Bom,
  importDatabaseBackupJson,
} from '@/lib/backup/dataTransfer';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

type SummaryData = NonNullable<ReturnType<typeof useFinanceSummary>>;

interface HubTabProps {
  data: SummaryData;
}

export function HubTab({ data }: HubTabProps) {
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    selectedMonth,
    isStoragePersisted,
    setWrappedModalOpen,
    setAiSheetOpen,
    setSecuritySheetOpen,
    setShortcutGuideOpen,
  } = useUIStore();

  const {
    settings,
    wallets,
    categories,
    savingsGoals,
    debts,
    recurringBills,
    totalTransactionCount,
  } = data;

  const privacy = settings.privacyMode;

  const handleSeed = async () => {
    setBusy(true);
    try {
      const res = await seedStudentDemoData();
      confetti({ particleCount: 65, spread: 60, origin: { y: 0.75 } });
      toast.success(
        `Đã nạp mới ${res.transactionCount} giao dịch mẫu Sinh viên 2 tháng!`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetClean = async () => {
    setBusy(true);
    try {
      await clearAllTransactionsAndReset();
      toast.success('Đã làm sạch dữ liệu mẫu — Sẵn sàng ghi chép thực tế!');
    } finally {
      setBusy(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    try {
      const res = await importDatabaseBackupJson(file);
      toast.success(
        `Khôi phục thành công ${res.txCount} giao dịch & ${res.walletCount} ví!`
      );
    } catch {
      toast.error('File sao lưu JSON không hợp lệ hoặc bị hỏng');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = async () => {
    const count = await exportTransactionsCsvUtf8Bom();
    toast.success(`Đã xuất ${count} giao dịch ra Excel (.CSV chuẩn UTF-8)!`);
  };

  return (
    <div className="px-4 space-y-4 pb-safe-dock">
      {/* 1. BENTO 4 SIÊU TIỆN ÍCH NHANH */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setWrappedModalOpen(true)}
          className="p-3.5 rounded-[22px] bg-gradient-to-br from-indigo-600/25 via-card-bg to-emerald-500/15 border border-indigo-500/30 text-left space-y-1.5 active:scale-[0.98] transition cursor-pointer"
        >
          <PlayCircle size={22} weight="fill" className="text-indigo-400" />
          <p className="text-xs font-extrabold text-text-main">
            Finance Wrapped
          </p>
          <p className="text-[10px] text-text-sub">
            Story 5 slide tổng kết tháng
          </p>
        </button>

        <button
          type="button"
          onClick={() => setAiSheetOpen(true)}
          className="p-3.5 rounded-[22px] bg-gradient-to-br from-emerald-600/20 via-card-bg to-teal-500/10 border border-emerald-500/30 text-left space-y-1.5 active:scale-[0.98] transition cursor-pointer"
        >
          <Camera size={22} weight="duotone" className="text-emerald-400" />
          <p className="text-xs font-extrabold text-text-main">
            Quét Bill &amp; Roast AI
          </p>
          <p className="text-[10px] text-text-sub">
            BYOK Gemini Flash $0
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSecuritySheetOpen(true)}
          className="p-3.5 rounded-[22px] bg-card-bg border border-subtle-border text-left space-y-1.5 active:scale-[0.98] transition cursor-pointer"
        >
          <ShieldCheck size={22} weight="duotone" className="text-amber-400" />
          <p className="text-xs font-extrabold text-text-main">
            Khóa PIN &amp; Face ID
          </p>
          <p className="text-[10px] text-text-sub">
            {settings.pinHash ? 'Đang bật khóa bảo vệ' : 'Thiết lập mật mã 4 số'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setShortcutGuideOpen(true)}
          className="p-3.5 rounded-[22px] bg-card-bg border border-subtle-border text-left space-y-1.5 active:scale-[0.98] transition cursor-pointer"
        >
          <DeviceMobileCamera size={22} weight="duotone" className="text-sky-400" />
          <p className="text-xs font-extrabold text-text-main">
            Gõ mặt lưng iPhone
          </p>
          <p className="text-[10px] text-text-sub">
            Mở ghi nhanh trong 0.5s
          </p>
        </button>
      </div>

      {/* 2. HŨ MỤC TIÊU TIẾT KIỆM (LIQUID PROGRESS) */}
      <SavingsJarsSection goals={savingsGoals} privacyMode={privacy} />

      {/* 3. SỔ NỢ CHIA TIỀN NHÓM & THẺ ĐÒI NỢ VIETQR */}
      <DebtSplitSection
        debts={debts}
        wallets={wallets}
        settings={settings}
        privacyMode={privacy}
      />

      {/* 4. QUẢN LÝ HÓA ĐƠN ĐỊNH KỲ */}
      <RecurringBillsSection
        bills={recurringBills}
        wallets={wallets}
        categories={categories}
        monthKey={selectedMonth}
        privacyMode={privacy}
      />

      {/* 5. SAO LƯU & KHÔI PHỤC 1 CHẠM ($0 VĨNH VIỄN) */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database size={19} weight="duotone" className="text-emerald-500" />
            <div>
              <h2 className="text-sm font-bold text-text-main">
                Sao lưu iCloud &amp; Xuất Excel
              </h2>
              <p className="text-[11px] text-text-dim">
                {settings.lastBackupAt
                  ? `Sao lưu gần nhất: ${format(settings.lastBackupAt, 'dd/MM HH:mm')}`
                  : isStoragePersisted
                    ? 'Bộ nhớ trình duyệt đã khóa an toàn'
                    : 'Chủ quyền dữ liệu 100% trên thiết bị'}
              </p>
            </div>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportJson}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void exportDatabaseBackupJson()}
          >
            <DownloadSimple size={15} weight="bold" />
            Sao lưu .JSON
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            <UploadSimple size={15} weight="bold" />
            Khôi phục .JSON
          </Button>
        </div>

        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          onClick={() => void handleExportCsv()}
        >
          <FileCsv size={16} weight="duotone" className="text-emerald-500" />
          Xuất báo cáo Excel (.CSV chuẩn tiếng Việt UTF-8 BOM)
        </Button>
      </Card>

      {/* 6. GIAO DIỆN OLED & DỮ LIỆU MẪU */}
      <Card className="p-4 space-y-3.5">
        <h2 className="text-sm font-bold text-text-main">
          Chế độ hiển thị iPhone 13 &amp; Dữ liệu mẫu
        </h2>

        <div className="grid grid-cols-3 gap-2">
          {(['dark', 'light', 'system'] as const).map((mode) => {
            const active = settings.theme === mode;
            const label =
              mode === 'dark'
                ? 'OLED Đen'
                : mode === 'light'
                  ? 'Sáng'
                  : 'Theo iOS';
            return (
              <button
                key={mode}
                type="button"
                onClick={() =>
                  void db.settings.update('default', { theme: mode })
                }
                className={cn(
                  'min-h-[40px] rounded-xl text-xs font-bold border transition cursor-pointer',
                  active
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                    : 'bg-elevated-bg border-subtle-border text-text-sub'
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-text-main">
              Chế độ Ẩn số tiền (Privacy Blur)
            </p>
            <p className="text-[11px] text-text-sub">
              Che mọi con số thành •••.•••đ nơi đông người
            </p>
          </div>
          <Switch
            checked={settings.privacyMode}
            onCheckedChange={(checked) =>
              void db.settings.update('default', { privacyMode: checked })
            }
          />
        </div>

        <div className="pt-2 border-t border-subtle-border grid grid-cols-1 gap-2">
          <Button variant="primary" onClick={handleSeed} disabled={busy}>
            <Sparkle size={16} weight="fill" />
            Nạp dữ liệu mẫu Sinh viên 2 tháng
          </Button>

          {totalTransactionCount > 0 && (
            <Button variant="danger" onClick={handleResetClean} disabled={busy}>
              <ArrowCounterClockwise size={16} weight="bold" />
              Xóa sạch dữ liệu mẫu để dùng thật từ 0đ
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
