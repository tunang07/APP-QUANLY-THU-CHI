import { useState } from 'react';
import {
  Fingerprint,
  Lamp,
  LockKey,
  ShieldCheck,
  SignOut,
  Trash,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { usePortalContainer } from '@/components/layout/PortalContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  hashPinCode,
  isPlatformBiometricSupported,
  registerFaceIdPasskey,
} from '@/lib/security/appLock';
import {
  clearEnrolledFaceSample,
  loadEnrolledFaceSample,
  resetFailedAttempts,
} from '@/lib/security/lampAuthStorage';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

export function SecuritySettingsSheet() {
  const portalContainer = usePortalContainer();
  const { securitySheetOpen, setSecuritySheetOpen, setAppUnlocked } =
    useUIStore();
  const deviceConfig = useLedgerStore((s) => s.deviceConfig);
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);

  const [newPin, setNewPin] = useState('');
  const [hasFaceSample, setHasFaceSample] = useState(() =>
    Boolean(loadEnrolledFaceSample())
  );
  const biometricSupported = isPlatformBiometricSupported();
  const lampAuthEnabled = deviceConfig.lampAuthEnabled ?? true;

  const handleToggleLampAuth = async (checked: boolean) => {
    await updateDeviceConfig({ lampAuthEnabled: checked });
    if (!checked && !deviceConfig.pinHash) {
      setAppUnlocked(true);
    }
    toast.success(
      checked
        ? 'Đã bật màn hình Đèn bàn & Face ID'
        : 'Đã tắt màn hình đăng nhập Đèn bàn'
    );
  };

  const handleLockNow = () => {
    resetFailedAttempts();
    setSecuritySheetOpen(false);
    setAppUnlocked(false);
  };

  const handleClearFaceSample = () => {
    clearEnrolledFaceSample();
    resetFailedAttempts();
    setHasFaceSample(false);
    toast.info('Đã xóa mẫu khuôn mặt đã lưu trên máy');
  };

  const handleSavePin = async () => {
    if (!/^\d{4}$/.test(newPin)) {
      toast.error('Mã PIN phải gồm đúng 4 chữ số');
      return;
    }
    const pinHash = await hashPinCode(newPin);
    await updateDeviceConfig({ pinHash });
    setAppUnlocked(true);
    setNewPin('');
    toast.success('Đã lưu mã PIN 4 số dự phòng');
  };

  const handleRemovePin = async () => {
    await updateDeviceConfig({ pinHash: undefined, biometricEnabled: false });
    if (!lampAuthEnabled) {
      setAppUnlocked(true);
    }
    toast.info('Đã gỡ mã PIN dự phòng');
  };

  const handleToggleBiometric = async (checked: boolean) => {
    if (!checked) {
      await updateDeviceConfig({ biometricEnabled: false });
      return;
    }
    try {
      const ok = await registerFaceIdPasskey();
      if (ok) {
        await updateDeviceConfig({ biometricEnabled: true });
        toast.success('Đã kích hoạt Face ID hệ thống!');
      } else {
        toast.error('Thiết bị chưa hỗ trợ hoặc bạn đã hủy xác thực');
      }
    } catch {
      toast.error('Face ID hệ thống yêu cầu chạy trên HTTPS hoặc localhost');
    }
  };

  return (
    <Drawer.Root
      open={securitySheetOpen}
      onOpenChange={(open) => {
        if (open) setHasFaceSample(Boolean(loadEnrolledFaceSample()));
        setSecuritySheetOpen(open);
      }}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] max-h-[88dvh] overflow-y-auto rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-3.5 outline-none">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="flex items-center justify-between">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <ShieldCheck
                size={19}
                weight="duotone"
                className="text-tone-emerald"
              />
              Khóa &amp; Đăng nhập
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Thiết lập màn hình Đèn bàn, Face ID, thời gian tự khóa và mã PIN dự phòng
            </Drawer.Description>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setSecuritySheetOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {/* Màn hình Đèn bàn & Face ID ưu tiên */}
          <Card className="p-3.5 bg-elevated-bg space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Lamp
                  size={21}
                  weight="duotone"
                  className="text-tone-rose shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-text-main">
                    Màn hình Đèn bàn &amp; Face ID
                  </p>
                  <p className="text-[11px] text-text-sub">
                    Quét khuôn mặt ưu tiên, khóa sau 5 lần sai
                  </p>
                </div>
              </div>
              <Switch
                checked={lampAuthEnabled}
                onCheckedChange={(c) => void handleToggleLampAuth(c)}
              />
            </div>

            {(lampAuthEnabled || deviceConfig.pinHash) && (
              <>
                <Button
                  size="sm"
                  className="w-full"
                  onClick={handleLockNow}
                >
                  <SignOut size={15} weight="bold" />
                  Khóa &amp; mở màn hình Đèn bàn ngay
                </Button>

                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-bold text-text-sub">
                    Tự động khóa khi rời ứng dụng:
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { val: 0, label: 'Ngay lập tức' },
                      { val: 1, label: 'Sau 1 phút' },
                      { val: 5, label: 'Sau 5 phút' },
                      { val: -1, label: 'Khi mở lại app' },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() =>
                          void updateDeviceConfig({
                            pinLockTimeoutMinutes: opt.val,
                          })
                        }
                        className={cn(
                          'py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer',
                          (deviceConfig.pinLockTimeoutMinutes ?? 1) === opt.val
                            ? 'bg-emerald-500/15 border-emerald-500 text-tone-emerald'
                            : 'bg-card-bg border-subtle-border text-text-sub'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {hasFaceSample && (
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={handleClearFaceSample}
              >
                <Trash size={14} />
                Xóa mẫu khuôn mặt để đăng ký lại
              </Button>
            )}
          </Card>

          {/* Mã PIN 4 số dự phòng */}
          <Card className="p-3.5 bg-elevated-bg space-y-3">
            <div className="flex items-center gap-2">
              <LockKey
                size={18}
                weight="duotone"
                className="text-tone-emerald"
              />
              <span className="text-xs font-bold text-text-main">
                {deviceConfig.pinHash
                  ? 'Đã cài mã PIN 4 số dự phòng'
                  : 'Mã PIN 4 số dự phòng (tùy chọn)'}
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(e) =>
                  setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
                placeholder="PIN 4 số"
                className="flex-1 min-h-[44px] rounded-xl bg-card-bg border border-subtle-border px-3 text-center text-base font-extrabold tracking-[0.35em] text-text-main"
              />
              <Button size="sm" onClick={() => void handleSavePin()}>
                {deviceConfig.pinHash ? 'Đổi PIN' : 'Lưu PIN'}
              </Button>
            </div>

            {deviceConfig.pinHash && (
              <Button
                variant="danger"
                size="sm"
                className="w-full"
                onClick={() => void handleRemovePin()}
              >
                <Trash size={14} />
                Gỡ bỏ mã PIN
              </Button>
            )}

            <p className="text-[11px] text-text-dim leading-relaxed">
              Dữ liệu khóa và mẫu khuôn mặt chỉ lưu cục bộ trên máy này, không xuất vào tệp sao lưu.
            </p>
          </Card>

          {/* Face ID hệ thống (WebAuthn Passkey của iPhone) */}
          <Card className="p-3.5 bg-elevated-bg flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Fingerprint
                size={22}
                weight="duotone"
                className="text-tone-indigo shrink-0"
              />
              <div>
                <p className="text-xs font-bold text-text-main">
                  Face ID hệ thống (iPhone)
                </p>
                <p className="text-[11px] text-text-sub">
                  {biometricSupported
                    ? 'Mở nhanh bằng Face ID / Touch ID của máy'
                    : 'Yêu cầu kết nối HTTPS'}
                </p>
              </div>
            </div>
            <Switch
              checked={Boolean(deviceConfig.biometricEnabled)}
              onCheckedChange={(c) => void handleToggleBiometric(c)}
            />
          </Card>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
