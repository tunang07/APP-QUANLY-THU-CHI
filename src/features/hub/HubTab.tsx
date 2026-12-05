import { useState } from 'react';
import {
  Briefcase,
  Bug,
  CalendarBlank,
  Camera,
  Database,
  DeviceMobileCamera,
  Flask,
  PlayCircle,
  Scales,
  ShieldCheck,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import confetti from 'canvas-confetti';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { resolveActiveCycleFromSettings } from '@/domain/finance/cycleAnalytics';
import { EventBudgetsSection } from '@/features/salaried-tools/EventBudgetsSection';
import { WhatIfSimulatorSection } from '@/features/salaried-tools/WhatIfSimulatorSection';
import { DebtSplitSection } from '@/features/tools/DebtSplitSection';
import { RecurringBillsSection } from '@/features/tools/RecurringBillsSection';
import { SavingsJarsSection } from '@/features/tools/SavingsJarsSection';
import type { CycleViewModel } from '@/hooks/useCycleViewModel';
import { clearCrashLogs, readCrashLogs } from '@/lib/logging/crashLogger';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface HubTabProps {
  vm: CycleViewModel;
}

/**
 * Tab Tiện ích tổ chức theo 3 tầng tần suất rõ ràng cho người đi làm:
 * - Tầng 1 (Hằng tháng): Phân bổ lương, Đối soát 5 phút, Hóa đơn định kỳ, Hũ tích lũy
 * - Tầng 2 (Khi cần): Giả lập What-If, Ngân sách Sự kiện #Tag, Sổ nợ & Chia bill nhóm, Wrapped & AI
 * - Tầng 3 (Hệ thống & Sao lưu): Chu kỳ lương, Sao lưu HLC/AES-256, Multi-Tenant Sandbox, Bảo mật & Giao diện
 */
export function HubTab({ vm }: HubTabProps) {
  const [busy, setBusy] = useState(false);
  const [confirmExitDemo, setConfirmExitDemo] = useState(false);
  const [showCrashLogs, setShowCrashLogs] = useState(false);

  const {
    isStoragePersisted,
    storageUsageBytes,
    setWrappedModalOpen,
    setAiSheetOpen,
    setSecuritySheetOpen,
    setShortcutGuideOpen,
    setBackupImportOpen,
    setPaydayWizardOpen,
    setMonthEndCloseOpen,
    setSelectedCycle,
  } = useUIStore();

  const updateSettings = useLedgerStore((s) => s.updateSettings);
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);
  const switchTenant = useLedgerStore((s) => s.switchTenant);
  const rebuildDemoAndSwitch = useLedgerStore((s) => s.rebuildDemoAndSwitch);
  const exitAndDeleteDemo = useLedgerStore((s) => s.exitAndDeleteDemo);

  const { tenant, settings, deviceConfig, allActiveEntries, derived } = vm;
  const crashLogs = showCrashLogs ? readCrashLogs() : [];

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches);

  const handleOpenDemo = async () => {
    setBusy(true);
    try {
      const res = await rebuildDemoAndSwitch();
      confetti({ particleCount: 60, spread: 60, origin: { y: 0.75 } });
      toast.success(
        `Đã chuyển sang Sandbox Minh họa (${res.entryCount} bút toán) — Dữ liệu thật an toàn 100%!`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDemo = async () => {
    setBusy(true);
    try {
      await exitAndDeleteDemo();
      setConfirmExitDemo(false);
      toast.success(
        'Đã xóa sạch Sandbox Minh họa và quay về Sổ thật (vibevidb_prod)!'
      );
    } finally {
      setBusy(false);
    }
  };

  const usageKb =
    storageUsageBytes !== null
      ? `${(storageUsageBytes / 1024).toFixed(1)} KB`
      : 'Rất nhẹ';

  return (
    <div className="px-4 space-y-4 pb-safe-dock">
      {/* TẦNG 1: QUY TRÌNH HẰNG THÁNG */}
      <div className="space-y-2.5">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-text-dim px-0.5">
          Quy trình hằng tháng
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setPaydayWizardOpen(true)}
            className="p-3.5 rounded-[22px] bg-gradient-to-br from-emerald-600/20 via-card-bg to-sky-500/12 border border-emerald-500/35 text-left space-y-1 active:scale-[0.98] transition cursor-pointer"
          >
            <Briefcase size={22} weight="duotone" className="text-tone-emerald" />
            <p className="text-xs font-extrabold text-text-main">
              Phân bổ Lương
            </p>
            <p className="text-[11px] text-text-sub">VietinBank → Hũ &amp; Agri</p>
          </button>

          <button
            type="button"
            onClick={() => setMonthEndCloseOpen(true)}
            className="p-3.5 rounded-[22px] bg-gradient-to-br from-amber-500/15 via-card-bg to-indigo-500/10 border border-amber-500/30 text-left space-y-1 active:scale-[0.98] transition cursor-pointer"
          >
            <Scales size={22} weight="duotone" className="text-tone-amber" />
            <p className="text-xs font-extrabold text-text-main">
              Đối soát 5 phút
            </p>
            <p className="text-[11px] text-text-sub">Khớp App NH &amp; Khóa sổ</p>
          </button>
        </div>

        <RecurringBillsSection vm={vm} />
        <SavingsJarsSection vm={vm} />
      </div>

      {/* TẦNG 2: CÔNG CỤ KHI CẦN */}
      <div className="space-y-2.5">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-text-dim px-0.5">
          Quản trị mục tiêu &amp; Phân tích mở rộng
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setWrappedModalOpen(true)}
            className="p-3.5 rounded-[22px] bg-gradient-to-br from-indigo-600/20 via-card-bg to-emerald-500/12 border border-indigo-500/30 text-left space-y-1 active:scale-[0.98] transition cursor-pointer"
          >
            <PlayCircle size={22} weight="fill" className="text-tone-indigo" />
            <p className="text-xs font-extrabold text-text-main">
              Finance Wrapped
            </p>
            <p className="text-[11px] text-text-sub">Story 5 slide + Share PNG</p>
          </button>

          <button
            type="button"
            onClick={() => setAiSheetOpen(true)}
            className="p-3.5 rounded-[22px] bg-gradient-to-br from-teal-600/20 via-card-bg to-emerald-500/10 border border-teal-500/30 text-left space-y-1 active:scale-[0.98] transition cursor-pointer"
          >
            <Camera size={22} weight="duotone" className="text-tone-emerald" />
            <p className="text-xs font-extrabold text-text-main">
              AI Text-to-Query
            </p>
            <p className="text-[11px] text-text-sub">Quét bill &amp; Hỏi số liệu</p>
          </button>
        </div>

        <WhatIfSimulatorSection vm={vm} />
        <EventBudgetsSection vm={vm} />
        <DebtSplitSection vm={vm} />
      </div>

      {/* TẦNG 3: HỆ THỐNG, SAO LƯU & BẢO MẬT */}
      <div className="space-y-3">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-text-dim px-0.5">
          Hệ thống, Bảo mật &amp; Sao lưu
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setSecuritySheetOpen(true)}
            className="p-3.5 rounded-[22px] bg-card-bg border border-subtle-border text-left space-y-1 active:scale-[0.98] transition cursor-pointer"
          >
            <ShieldCheck size={22} weight="duotone" className="text-tone-amber" />
            <p className="text-xs font-extrabold text-text-main">
              PIN &amp; Tự khóa nền
            </p>
            <p className="text-[11px] text-text-sub">
              {deviceConfig.pinHash
                ? 'Đang bật chắn nhìn trộm'
                : 'Chưa thiết lập'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setShortcutGuideOpen(true)}
            className="p-3.5 rounded-[22px] bg-card-bg border border-subtle-border text-left space-y-1 active:scale-[0.98] transition cursor-pointer"
          >
            <DeviceMobileCamera
              size={22}
              weight="duotone"
              className="text-sky-500"
            />
            <p className="text-xs font-extrabold text-text-main">
              Back Tap &amp; SMS
            </p>
            <p className="text-[11px] text-text-sub">
              VietinBank, Agri &amp; [VIBEVÍ]
            </p>
          </button>
        </div>

        {/* Chu kỳ Lương & Ngân sách linh hoạt */}
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <CalendarBlank
              size={19}
              weight="duotone"
              className="text-tone-indigo"
            />
            <div>
              <h2 className="text-sm font-bold text-text-main">
                Chu kỳ Lương &amp; Ngân sách linh hoạt
              </h2>
              <p className="text-[11px] text-text-dim">
                Chọn ngày nhận lương hằng tháng thay vì ép cố định mùng 1
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-elevated-bg">
            {(
              [
                { id: 'fixed_day', label: 'Ngày chốt cố định' },
                { id: 'payday_event', label: 'Theo ngày nhận Lương' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => void updateSettings({ budgetCycleMode: m.id })}
                className={cn(
                  'min-h-[36px] rounded-xl text-xs font-bold cursor-pointer',
                  settings.budgetCycleMode === m.id
                    ? 'bg-indigo-500 text-white'
                    : 'text-text-sub'
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="text-xs font-bold text-text-sub">
              Ngày bắt đầu chu kỳ (1–28):
            </label>
            <select
              value={settings.cycleAnchorDay}
              onChange={(e) => {
                const day = Number(e.target.value);
                void updateSettings({ cycleAnchorDay: day });
                setSelectedCycle(resolveActiveCycleFromSettings(day));
                toast.success(
                  `Đã đổi chu kỳ bắt đầu từ ngày ${day} hằng tháng!`
                );
              }}
              className="min-h-[40px] rounded-xl bg-elevated-bg border border-subtle-border px-3 text-base font-bold tabular-money text-text-main"
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Ngày {d}
                </option>
              ))}
            </select>
          </div>
        </Card>

        {/* Sao lưu Nguyên tử, Multi-Tenant Sandbox & Sức khỏe Bộ nhớ */}
        <Card className="p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Database
                size={19}
                weight="duotone"
                className="text-tone-emerald shrink-0"
              />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-text-main">
                  Dữ liệu, Sao lưu &amp; Chế độ Minh họa
                </h2>
                <p className="text-[11px] text-text-dim truncate">
                  {tenant === 'prod' ? 'Sổ thật (prod)' : 'Sandbox (demo)'} •{' '}
                  {allActiveEntries.length} bút toán ({usageKb})
                </p>
              </div>
            </div>
            <span
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[11px] font-bold shrink-0',
                isStoragePersisted || isStandalonePwa
                  ? 'bg-emerald-500/12 border-emerald-500/25 text-tone-emerald'
                  : 'bg-amber-500/12 border-amber-500/30 text-tone-amber'
              )}
            >
              {isStoragePersisted ? 'Khóa Storage' : isStandalonePwa ? 'PWA Độc lập' : 'Chưa khóa'}
            </span>
          </div>

          {!isStoragePersisted && !isStandalonePwa && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-text-sub flex items-start gap-2">
              <WarningCircle
                size={15}
                weight="fill"
                className="text-tone-amber shrink-0 mt-0.5"
              />
              <span>
                Đang chạy trên tab trình duyệt — nên cài ra Màn hình chính iPhone và sao lưu cuối tháng để bảo toàn dữ liệu dài hạn.
              </span>
            </div>
          )}

          <div className="text-[11px] text-text-sub flex items-center justify-between rounded-xl bg-elevated-bg px-3 py-2 border border-subtle-border">
            <span>Kiểm chứng Sổ cái Kép (Σ Postings):</span>
            <strong
              className={
                derived.accountingBalanceCheck === 0
                  ? 'text-tone-emerald'
                  : 'text-tone-rose'
              }
            >
              {derived.accountingBalanceCheck === 0
                ? '0đ (Cân bằng 100% ✓)'
                : `Lệch ${derived.accountingBalanceCheck}đ`}
            </strong>
          </div>

          <Button className="w-full" onClick={() => setBackupImportOpen(true)}>
            <ShieldCheck size={17} weight="bold" />
            Sao lưu, Khôi phục &amp; Xuất CSV
          </Button>

          {settings.lastBackupAt && (
            <p className="text-[11px] text-text-dim text-center">
              Sao lưu gần nhất:{' '}
              {format(settings.lastBackupAt, 'dd/MM/yyyy HH:mm')}
            </p>
          )}

          {/* Chuyển đổi Multi-Tenant an toàn */}
          <div className="pt-2 border-t border-subtle-border space-y-2">
            <p className="text-xs font-bold text-text-main flex items-center gap-1.5">
              <Flask size={15} weight="duotone" className="text-tone-amber" />
              Sandbox Minh họa độc lập (Tách DB 100%)
            </p>

            {tenant === 'prod' ? (
              <Button
                variant="secondary"
                className="w-full"
                disabled={busy}
                onClick={() => void handleOpenDemo()}
              >
                🧪 Mở Sandbox Minh họa
              </Button>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    onClick={() => void switchTenant('prod')}
                  >
                    Quay về Sổ thật
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setConfirmExitDemo(true)}
                  >
                    <Trash size={14} />
                    Xóa DB Demo
                  </Button>
                </div>
                {confirmExitDemo && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 space-y-2 text-xs">
                    <p className="font-bold text-tone-rose">
                      Xác nhận xóa database minh họa{' '}
                      <code className="font-mono">vibevidb_demo</code>? (Sổ thật{' '}
                      <code className="font-mono">vibevidb_prod</code> vẫn còn nguyên 100%!)
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setConfirmExitDemo(false)}
                      >
                        Hủy
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => void handleDeleteDemo()}
                      >
                        Xác nhận xóa Demo
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>

        {/* Giao diện cục bộ thiết bị & Nhật ký sự cố */}
        <Card className="p-4 space-y-3">
          <h2 className="text-sm font-bold text-text-main">
            Giao diện iPhone 13 &amp; Chẩn đoán
          </h2>

          <div className="grid grid-cols-3 gap-2">
            {(['dark', 'light', 'system'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void updateDeviceConfig({ theme: mode })}
                className={cn(
                  'min-h-[40px] rounded-xl text-xs font-bold border transition cursor-pointer',
                  deviceConfig.theme === mode
                    ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                    : 'bg-elevated-bg border-subtle-border text-text-sub'
                )}
              >
                {mode === 'dark'
                  ? 'OLED Đen'
                  : mode === 'light'
                    ? 'Sáng'
                    : 'Theo iOS'}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-text-main">
                Chế độ Ẩn số tiền (Privacy Mode)
              </p>
              <p className="text-[11px] text-text-sub">
                Khóa toàn bộ con số tài chính, biểu đồ &amp; thẻ chia sẻ
              </p>
            </div>
            <Switch
              checked={deviceConfig.privacyMode}
              onCheckedChange={(checked) =>
                void updateDeviceConfig({ privacyMode: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-text-main">
                Che số tiền trong Ghi chú tự do
              </p>
              <p className="text-[11px] text-text-sub">
                Tự ẩn &ldquo;45k&rdquo;, &ldquo;500.000đ&rdquo;, &ldquo;22 củ&rdquo; khi bật Privacy Mode
              </p>
            </div>
            <Switch
              checked={deviceConfig.redactNotesInPrivacyMode ?? true}
              onCheckedChange={(checked) =>
                void updateDeviceConfig({ redactNotesInPrivacyMode: checked })
              }
            />
          </div>

          <button
            type="button"
            onClick={() => setShowCrashLogs((v) => !v)}
            className="w-full pt-2 border-t border-subtle-border flex items-center justify-between text-xs font-semibold text-text-sub cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Bug size={15} />
              Nhật ký sự cố trên thiết bị (Ring-Buffer)
            </span>
            <span>{showCrashLogs ? 'Ẩn' : 'Xem'}</span>
          </button>

          {showCrashLogs && (
            <div className="space-y-2 text-[11px]">
              {crashLogs.length === 0 ? (
                <p className="text-tone-emerald font-semibold">
                  Không có lỗi runtime nào được ghi nhận ✓
                </p>
              ) : (
                <>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 font-mono">
                    {crashLogs.slice(0, 10).map((log, i) => (
                      <div
                        key={i}
                        className="p-2 rounded-lg bg-elevated-bg border border-subtle-border"
                      >
                        <p className="text-tone-amber font-bold">{log.source}</p>
                        <p className="text-text-main break-words">
                          {log.message}
                        </p>
                      </div>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      clearCrashLogs();
                      setShowCrashLogs(false);
                      toast.success('Đã xóa nhật ký sự cố');
                    }}
                  >
                    Xóa nhật ký lỗi
                  </Button>
                </>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
