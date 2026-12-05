import { useRef, useState } from 'react';
import {
  CheckCircle,
  DownloadSimple,
  FileCsv,
  GitDiff,
  LockKey,
  ShieldCheck,
  UploadSimple,
  Warning,
  X,
} from '@phosphor-icons/react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveActiveCycleFromSettings } from '@/domain/finance/cycleAnalytics';
import {
  buildCsvFileSync,
  commitStagedImport,
  isEncryptedBackupText,
  prepareVerifiedBackupFile,
  serializeLedgerBackupSync,
  shareOrDownloadFileSafe,
  stageBackupImport,
  type ConflictChoice,
  type StagedImportPreview,
} from '@/lib/backup/atomicBackup';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

/**
 * Trung tâm Sao lưu & Khôi phục Nguyên tử (HLC Merge + Verify-Then-Parse SHA-256 + AES-256-GCM):
 * - Xuất `.json` ĐỒNG BỘ đã ký sẵn SHA-256 chuẩn FIPS 180-4 trong tick-1 (Zero iOS User Gesture Loss!).
 * - Khôi phục kiểm tra Khóa ngoại (Referential Integrity) + phát hiện Xung đột HLC + cho chọn giữ bản máy / bản file!
 * - TUYỆT ĐỐI không xuất hay ghi đè `deviceConfig` (PIN, Face ID, Theme, Privacy Mode, Gemini Key).
 */
export function BackupImportSheet() {
  const portalContainer = usePortalContainer();
  const { backupImportOpen, setBackupImportOpen, setSelectedCycle } =
    useUIStore();

  const tenant = useLedgerStore((s) => s.tenant);
  const accounts = useLedgerStore((s) => s.accounts);
  const entries = useLedgerStore((s) => s.entries);
  const recurringBills = useLedgerStore((s) => s.recurringBills);
  const eventBudgets = useLedgerStore((s) => s.eventBudgets);
  const quickTemplates = useLedgerStore((s) => s.quickTemplates);
  const nlpMemory = useLedgerStore((s) => s.nlpMemory);
  const settings = useLedgerStore((s) => s.settings);
  const updateSettings = useLedgerStore((s) => s.updateSettings);
  const hydrate = useLedgerStore((s) => s.hydrate);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Xuất file mã hóa AES-GCM chuẩn bị sẵn
  const [encryptPassphrase, setEncryptPassphrase] = useState('');
  const [preparedEncFile, setPreparedEncFile] = useState<File | null>(null);

  // Staging Import + HLC Conflict state
  const [pendingRawText, setPendingRawText] = useState<string | null>(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [stagedPreview, setStagedPreview] = useState<StagedImportPreview | null>(
    null
  );
  const [conflictChoices, setConflictChoices] = useState<
    Record<string, ConflictChoice>
  >({});
  const [importError, setImportError] = useState('');
  const [committing, setCommitting] = useState(false);

  const getCurrentSnapshot = () => ({
    accounts,
    entries,
    recurringBills,
    eventBudgets,
    quickTemplates,
    nlpMemory,
    settings,
  });

  // 1. XUẤT JSON ĐỒNG BỘ ĐÃ KÝ SHA-256 (0 await trước navigator.share!)
  const handleInstantJsonExport = () => {
    const { file } = serializeLedgerBackupSync(getCurrentSnapshot());
    void shareOrDownloadFileSafe(file, 'Sao lưu Sổ cái VibeVí').then((mode) => {
      void updateSettings({ lastBackupAt: Date.now() });
      toast.success(
        mode === 'shared'
          ? 'Đã mở Share Sheet iOS — chọn "Lưu vào Tệp / iCloud Drive"!'
          : `Đã tải xuống ${file.name} (đã ký SHA-256)!`
      );
    });
  };

  // 2. XUẤT EXCEL CSV UTF-8 BOM ĐỒNG BỘ (chống Formula Injection)
  const handleInstantCsvExport = () => {
    const file = buildCsvFileSync(accounts, entries);
    void shareOrDownloadFileSafe(file, 'Báo cáo Excel CSV VibeVí').then(
      (mode) => {
        toast.success(
          mode === 'shared'
            ? 'Đã mở Share Sheet để lưu file Excel .CSV!'
            : `Đã tải xuống ${file.name} (UTF-8 BOM)!`
        );
      }
    );
  };

  // 3. CHUẨN BỊ FILE MÃ HÓA AES-GCM 256-BIT + AAD (2 bước bảo toàn User Activation trên Safari)
  const handlePrepareEncrypted = async () => {
    if (encryptPassphrase.trim().length < 4) {
      toast.error('Nhập mật khẩu mã hóa tối thiểu 4 ký tự');
      return;
    }
    try {
      const f = await prepareVerifiedBackupFile(
        getCurrentSnapshot(),
        encryptPassphrase.trim()
      );
      setPreparedEncFile(f);
      toast.success(
        'Đã mã hóa xong AES-GCM 256-bit! Bấm nút "Chia sẻ file mã hóa" ngay bên dưới.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Không mã hóa được');
    }
  };

  const handleSharePreparedEncrypted = () => {
    if (!preparedEncFile) return;
    void shareOrDownloadFileSafe(
      preparedEncFile,
      'Sao lưu mã hóa AES-256 VibeVí'
    ).then(() => {
      void updateSettings({ lastBackupAt: Date.now() });
      setPreparedEncFile(null);
      setEncryptPassphrase('');
      toast.success('Đã xuất bản sao lưu mã hóa AES-256!');
    });
  };

  // 4. ATOMIC STAGING IMPORT — Verify-Then-Parse + FK Check + HLC Conflict Detection
  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError('');
    setStagedPreview(null);
    setConflictChoices({});
    const raw = await file.text();

    if (isEncryptedBackupText(raw)) {
      setPendingRawText(raw);
      toast.info(
        'File sao lưu có mã hóa AES-256 — vui lòng nhập mật khẩu để mở xem trước'
      );
      return;
    }

    try {
      const preview = await stageBackupImport({
        rawText: raw,
        existingEntries: entries,
        existingAccounts: accounts,
      });
      setStagedPreview(preview);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'File backup không hợp lệ'
      );
    }
  };

  const handleDecryptAndStage = async () => {
    if (!pendingRawText) return;
    setImportError('');
    setConflictChoices({});
    try {
      const preview = await stageBackupImport({
        rawText: pendingRawText,
        passphrase: decryptPassphrase,
        existingEntries: entries,
        existingAccounts: accounts,
      });
      setStagedPreview(preview);
      setPendingRawText(null);
      setDecryptPassphrase('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Giải mã thất bại');
    }
  };

  const handleCommitImport = async (mode: 'merge' | 'replace') => {
    if (!stagedPreview) return;
    setCommitting(true);
    try {
      await commitStagedImport({
        tenant,
        staged: stagedPreview,
        mode,
        conflictResolutions: conflictChoices,
      });
      await hydrate(tenant);
      const nextSettings = useLedgerStore.getState().settings;
      setSelectedCycle(
        resolveActiveCycleFromSettings(nextSettings.cycleAnchorDay)
      );
      toast.success(
        mode === 'merge'
          ? `Đã gộp thông minh theo HLC (+${stagedPreview.newEntriesOnMerge} bút toán mới, giữ nguyên cài đặt PIN/Theme máy)!`
          : `Đã khôi phục toàn bộ ${stagedPreview.incomingEntries} bút toán (có snapshot rollback)!`
      );
      setStagedPreview(null);
      setConflictChoices({});
      setBackupImportOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi ghi giao dịch nhập');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Drawer.Root
      open={backupImportOpen}
      onOpenChange={(o) => {
        setBackupImportOpen(o);
        if (!o) {
          setStagedPreview(null);
          setPendingRawText(null);
          setConflictChoices({});
          setImportError('');
        }
      }}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90%] w-full max-w-[390px] flex-col rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border outline-none shadow-2xl">
          <div className="mx-auto mt-2.5 mb-2 h-1.5 w-11 rounded-full bg-zinc-400/40" />
          <div className="px-4 pb-2.5 flex items-center justify-between border-b border-subtle-border">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <ShieldCheck
                size={19}
                weight="duotone"
                className="text-tone-emerald"
              />
              Sao lưu &amp; Nhập Nguyên tử ({tenant === 'demo' ? 'Demo' : 'Sổ thật'})
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Sao lưu JSON ký SHA-256 đồng bộ cho Safari iOS, mã hóa AES-256 và nhập có xem trước xung đột HLC
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setBackupImportOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 overflow-y-auto no-scrollbar space-y-3.5 pb-[calc(var(--safe-bottom)+16px)]">
            {/* 1. Xuất nhanh đồng bộ chuẩn iOS Share Sheet */}
            <Card className="p-3.5 bg-elevated-bg space-y-2.5">
              <p className="text-xs font-extrabold text-text-main">
                1. Xuất dữ liệu tức thì (Ký SHA-256 • An toàn Safari)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" onClick={handleInstantJsonExport}>
                  <DownloadSimple size={15} weight="bold" />
                  Xuất .JSON
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleInstantCsvExport}
                >
                  <FileCsv
                    size={15}
                    weight="duotone"
                    className="text-tone-emerald"
                  />
                  Xuất Excel .CSV
                </Button>
              </div>
            </Card>

            {/* 2. Sao lưu Mã hóa AES-GCM 256-bit */}
            <Card className="p-3.5 bg-elevated-bg space-y-2.5">
              <p className="text-xs font-extrabold text-text-main flex items-center gap-1.5">
                <LockKey
                  size={15}
                  weight="duotone"
                  className="text-tone-indigo"
                />
                2. Sao lưu mã hóa AES-GCM 256-bit (Tùy chọn)
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={encryptPassphrase}
                  onChange={(e) => {
                    setEncryptPassphrase(e.target.value);
                    setPreparedEncFile(null);
                  }}
                  placeholder="Đặt mật khẩu bảo vệ file..."
                  className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-base text-text-main"
                />
                <Button
                  size="sm"
                  variant="indigo"
                  onClick={() => void handlePrepareEncrypted()}
                >
                  Mã hóa
                </Button>
              </div>
              {preparedEncFile && (
                <Button
                  size="sm"
                  className="w-full"
                  onClick={handleSharePreparedEncrypted}
                >
                  <DownloadSimple size={15} weight="bold" />
                  <span className="truncate">
                    Chia sẻ {preparedEncFile.name}
                  </span>
                </Button>
              )}
            </Card>

            {/* 3. Atomic Staging Import (Diff Preview + HLC Conflict Picker) */}
            <Card className="p-3.5 bg-elevated-bg space-y-2.5">
              <p className="text-xs font-extrabold text-text-main">
                3. Khôi phục từ file .JSON (HLC Merge &amp; Rollback)
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleFilePicked(e)}
                className="hidden"
              />
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadSimple size={15} weight="bold" />
                Chọn file sao lưu (.json / .enc.json)
              </Button>

              {pendingRawText && (
                <div className="pt-2 space-y-2 border-t border-subtle-border">
                  <p className="text-xs font-bold text-tone-amber">
                    Nhập mật khẩu giải mã file AES-256:
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={decryptPassphrase}
                      onChange={(e) => setDecryptPassphrase(e.target.value)}
                      placeholder="Mật khẩu giải mã..."
                      className="flex-1 min-h-[40px] rounded-xl bg-card-bg border border-subtle-border px-3 text-base text-text-main"
                    />
                    <Button
                      size="sm"
                      onClick={() => void handleDecryptAndStage()}
                    >
                      Giải mã
                    </Button>
                  </div>
                </div>
              )}

              {importError && (
                <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 text-xs text-tone-rose flex items-start gap-2">
                  <Warning
                    size={16}
                    weight="fill"
                    className="shrink-0 mt-0.5"
                  />
                  <span>{importError}</span>
                </div>
              )}

              {stagedPreview && (
                <div className="pt-2 border-t border-subtle-border space-y-3">
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs space-y-1">
                    <p className="font-extrabold text-tone-emerald flex items-center gap-1.5">
                      <CheckCircle size={15} weight="fill" />
                      Kiểm chứng hợp lệ 100% (
                      {stagedPreview.checksumVerified
                        ? 'SHA-256 OK'
                        : 'Cấu trúc OK'}{' '}
                      • Σ = 0)
                    </p>
                    <p className="text-text-sub">
                      Bản sao lưu lúc:{' '}
                      <strong className="text-text-main">
                        {format(stagedPreview.exportedAt, 'dd/MM/yyyy HH:mm')}
                      </strong>
                    </p>
                    <p className="text-text-sub">
                      Hiện có: <strong>{stagedPreview.existingEntries}</strong> GD →
                      File nhập: <strong>{stagedPreview.incomingEntries}</strong> GD (
                      <strong>+{stagedPreview.newEntriesOnMerge}</strong> mới nếu Gộp).
                    </p>
                  </div>

                  {/* Bộ chọn xử lý xung đột HLC nếu cùng ID nhưng sửa khác nhau giữa iPhone & Laptop */}
                  {stagedPreview.conflicts.length > 0 && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-2">
                      <p className="text-xs font-extrabold text-tone-amber flex items-center gap-1.5">
                        <GitDiff size={15} weight="bold" />
                        Phát hiện {stagedPreview.conflicts.length} bút toán sửa đồng thời (2 thiết bị)
                      </p>
                      <div className="max-h-40 overflow-y-auto space-y-2">
                        {stagedPreview.conflicts.slice(0, 8).map((c) => {
                          const choice =
                            conflictChoices[c.entryId] ?? 'hlc_auto';
                          return (
                            <div
                              key={c.entryId}
                              className="rounded-xl bg-card-bg border border-subtle-border p-2.5 text-[11px] space-y-1.5"
                            >
                              <p className="font-bold text-text-main truncate">
                                Máy: &ldquo;{c.local.note}&rdquo; ↔ File: &ldquo;{c.incoming.note}&rdquo;
                              </p>
                              <div className="grid grid-cols-3 gap-1">
                                {(
                                  [
                                    { id: 'hlc_auto', label: 'HLC mới nhất' },
                                    { id: 'keep_local', label: 'Giữ máy này' },
                                    { id: 'use_incoming', label: 'Dùng file' },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      setConflictChoices((prev) => ({
                                        ...prev,
                                        [c.entryId]: opt.id,
                                      }))
                                    }
                                    className={`py-1 rounded-lg font-bold border cursor-pointer ${
                                      choice === opt.id
                                        ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                                        : 'bg-elevated-bg border-subtle-border text-text-sub'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      disabled={committing}
                      onClick={() => void handleCommitImport('merge')}
                    >
                      Gộp theo HLC
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={committing}
                      onClick={() => void handleCommitImport('replace')}
                    >
                      Thay thế toàn bộ
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
