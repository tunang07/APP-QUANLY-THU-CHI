import { useState } from 'react';
import { Fingerprint, LockKey, ShieldCheck, Trash, X } from '@phosphor-icons/react';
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
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

export function SecuritySettingsSheet() {
  const portalContainer = usePortalContainer();
  const { securitySheetOpen, setSecuritySheetOpen, setAppUnlocked } = useUIStore();
  const deviceConfig = useLedgerStore((s) => s.deviceConfig);
  const updateDeviceConfig = useLedgerStore((s) => s.updateDeviceConfig);

  const [newPin, setNewPin] = useState('');
  const biometricSupported = isPlatformBiometricSupported();

  const handleSavePin = async () => {
    if (!/^\d{4}$/.test(newPin)) {
      toast.error('Mã PIN phải gồm đúng 4 chữ số');
      return;
    }
    const pinHash = await hashPinCode(newPin);
    await updateDeviceConfig({ pinHash });
    setAppUnlocked(true);
    setNewPin('');
    toast.success('Đã bật màn chắn PIN 4 số cục bộ trên thiết bị này!');
  };

  const handleRemovePin = async () => {
    await updateDeviceConfig({ pinHash: undefined, biometricEnabled: false });
    setAppUnlocked(true);
    toast.info('Đã tắt khóa mã PIN');
  };

  const handleToggleBiometric = async (checked: boolean) => {
    if (!deviceConfig.pinHash) {
      toast.error('Hãy đặt mã PIN 4 số dự phòng trước khi bật Face ID');
      return;
    }
    if (!checked) {
      await updateDeviceConfig({ biometricEnabled: false });
      return;
    }
    try {
      const ok = await registerFaceIdPasskey();
      if (ok) {
        await updateDeviceConfig({ biometricEnabled: true });
        toast.success('Đã kích hoạt Face ID thành công!');
      } else {
        toast.error('Thiết bị chưa hỗ trợ hoặc bạn đã hủy xác thực');
      }
    } catch {
      toast.error('Face ID yêu cầu chạy trên HTTPS hoặc localhost');
    }
  };

  return (
    <Drawer.Root
      open={securitySheetOpen}
      onOpenChange={setSecuritySheetOpen}
      shouldScaleBackground={!portalContainer}
    >
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(var(--safe-bottom)+16px)] space-y-4 outline-none">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="flex items-center justify-between">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <ShieldCheck size={19} weight="duotone" className="text-tone-emerald" />
              Màn chắn PIN &amp; Tự khóa nền
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Thiết lập mã PIN chắn nhìn trộm, thời gian tự khóa khi ẩn app và Face ID WebAuthn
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

          <Card className="p-3.5 bg-elevated-bg space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LockKey size={18} weight="duotone" className="text-tone-emerald" />
                <span className="text-xs font-bold text-text-main">
                  {deviceConfig.pinHash
                    ? 'Đang bật PIN chắn nhìn trộm'
                    : 'Chưa đặt PIN'}
                </span>
              </div>
              {deviceConfig.pinHash && (
                <button
                  type="button"
                  onClick={() => {
                    setSecuritySheetOpen(false);
                    setAppUnlocked(false);
                  }}
                  className="text-xs font-bold text-tone-emerald underline cursor-pointer"
                >
                  Khóa thử ngay
                </button>
              )}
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
                {deviceConfig.pinHash ? 'Đổi PIN' : 'Bật PIN'}
              </Button>
            </div>

            {deviceConfig.pinHash && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-bold text-text-sub">
                  Tự động khóa lại khi thoát ra màn hình chính:
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { val: 0, label: 'Ngay lập tức' },
                    { val: 1, label: 'Sau 1 phút' },
                    { val: 5, label: 'Sau 5 phút' },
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
            )}

            {deviceConfig.pinHash && (
              <Button
                variant="danger"
                size="sm"
                className="w-full"
                onClick={() => void handleRemovePin()}
              >
                <Trash size={14} />
                Gỡ bỏ khóa PIN
              </Button>
            )}

            <p className="text-[11px] text-text-dim leading-relaxed">
              Mã PIN &amp; cấu hình bảo mật được lưu riêng ở tầng thiết bị (không đi kèm file sao lưu `.json` nên khôi phục dữ liệu sẽ không làm thay đổi mã PIN máy này).
            </p>
          </Card>

          <Card className="p-3.5 bg-elevated-bg flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Fingerprint
                size={22}
                weight="duotone"
                className="text-tone-indigo shrink-0"
              />
              <div>
                <p className="text-xs font-bold text-text-main">
                  Mở khóa nhanh Face ID (WebAuthn)
                </p>
                <p className="text-[11px] text-text-sub">
                  {biometricSupported
                    ? 'Xác thực Secure Enclave ngay trên iPhone 13'
                    : 'Chỉ hoạt động trên HTTPS hoặc localhost'}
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
