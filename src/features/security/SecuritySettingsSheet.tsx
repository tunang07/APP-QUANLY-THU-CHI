import { useState } from 'react';
import { Fingerprint, LockKey, ShieldCheck, Trash, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { db } from '@/db';
import type { UserSettings } from '@/db/schema';
import {
  hashPinCode,
  isPlatformBiometricSupported,
  registerFaceIdPasskey,
} from '@/lib/security/appLock';
import { useUIStore } from '@/stores/useUIStore';

interface SecuritySettingsSheetProps {
  settings: UserSettings;
}

export function SecuritySettingsSheet({
  settings,
}: SecuritySettingsSheetProps) {
  const {
    securitySheetOpen,
    setSecuritySheetOpen,
    setAppUnlocked,
  } = useUIStore();

  const [newPin, setNewPin] = useState('');
  const biometricSupported = isPlatformBiometricSupported();

  const handleSavePin = async () => {
    if (!/^\d{4}$/.test(newPin)) {
      toast.error('Mã PIN phải gồm đúng 4 chữ số (VD: 1205)');
      return;
    }
    const pinHash = await hashPinCode(newPin);
    await db.settings.update('default', { pinHash });
    setAppUnlocked(true);
    setNewPin('');
    toast.success('Đã bật khóa bảo vệ mã PIN 4 số!');
  };

  const handleRemovePin = async () => {
    await db.settings.update('default', {
      pinHash: undefined,
      biometricEnabled: false,
    });
    setAppUnlocked(true);
    toast.info('Đã tắt khóa mã PIN');
  };

  const handleToggleBiometric = async (checked: boolean) => {
    if (!settings.pinHash) {
      toast.error('Hãy thiết lập mã PIN 4 số dự phòng trước khi bật Face ID');
      return;
    }
    if (!checked) {
      await db.settings.update('default', { biometricEnabled: false });
      toast.info('Đã tắt mở khóa sinh trắc học');
      return;
    }

    try {
      const ok = await registerFaceIdPasskey();
      if (ok) {
        await db.settings.update('default', { biometricEnabled: true });
        toast.success('Đã kích hoạt Face ID / Passkey thành công!');
      } else {
        toast.error('Thiết bị chưa hỗ trợ hoặc bạn đã hủy xác thực');
      }
    } catch {
      toast.error('Face ID yêu cầu chạy trên HTTPS (Vercel) hoặc localhost');
    }
  };

  return (
    <Drawer.Root open={securitySheetOpen} onOpenChange={setSecuritySheetOpen}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[390px] rounded-t-[28px] bg-card-bg border-t border-x border-subtle-border p-4 pb-[calc(env(safe-area-inset-bottom,16px)+16px)] space-y-4 outline-none">
          <div className="mx-auto mb-1 h-1.5 w-11 rounded-full bg-zinc-400/40" />

          <div className="flex items-center justify-between">
            <Drawer.Title className="text-base font-extrabold text-text-main flex items-center gap-2">
              <ShieldCheck size={19} weight="duotone" className="text-emerald-500" />
              Khóa ứng dụng PIN &amp; Face ID
            </Drawer.Title>
            <Drawer.Description className="sr-only">
              Cài đặt mật mã 4 số và xác thực sinh trắc học Face ID cho ứng dụng
            </Drawer.Description>
            <button
              type="button"
              onClick={() => setSecuritySheetOpen(false)}
              className="w-8 h-8 rounded-full bg-elevated-bg flex items-center justify-center text-text-sub cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <Card className="p-3.5 bg-elevated-bg space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LockKey size={18} weight="duotone" className="text-emerald-500" />
                <span className="text-xs font-bold text-text-main">
                  Trạng thái mã PIN:{' '}
                  {settings.pinHash ? 'Đang bật bảo vệ' : 'Chưa đặt mã'}
                </span>
              </div>
              {settings.pinHash && (
                <button
                  type="button"
                  onClick={() => setAppUnlocked(false)}
                  className="text-[11px] font-bold text-emerald-500 underline cursor-pointer"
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
                placeholder="Nhập PIN 4 số mới"
                className="flex-1 min-h-[42px] rounded-xl bg-card-bg border border-subtle-border px-3 text-center text-base font-extrabold tracking-[0.4em] text-text-main"
              />
              <Button size="sm" onClick={handleSavePin}>
                {settings.pinHash ? 'Đổi PIN' : 'Bật PIN'}
              </Button>
            </div>

            {settings.pinHash && (
              <Button
                variant="danger"
                size="sm"
                className="w-full"
                onClick={handleRemovePin}
              >
                <Trash size={14} />
                Gỡ bỏ khóa mã PIN
              </Button>
            )}
          </Card>

          <Card className="p-3.5 bg-elevated-bg flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Fingerprint size={22} weight="duotone" className="text-indigo-400 shrink-0" />
              <div>
                <p className="text-xs font-bold text-text-main">
                  Mở khóa bằng Face ID (WebAuthn)
                </p>
                <p className="text-[11px] text-text-sub">
                  {biometricSupported
                    ? 'Sử dụng Secure Enclave trực tiếp trên iPhone 13'
                    : 'Cần mở qua HTTPS hoặc localhost để dùng sinh trắc học'}
                </p>
              </div>
            </div>

            <Switch
              checked={Boolean(settings.biometricEnabled)}
              onCheckedChange={handleToggleBiometric}
            />
          </Card>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
