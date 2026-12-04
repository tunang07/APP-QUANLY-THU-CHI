import { useEffect, useState, type ReactNode } from 'react';
import { Backspace, Fingerprint, LockKey } from '@phosphor-icons/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { db } from '@/db';
import { useHaptics } from '@/hooks/useHaptics';
import {
  hashPinCode,
  verifyFaceIdPasskey,
} from '@/lib/security/appLock';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface AppLockGuardProps {
  children: ReactNode;
}

/**
 * Màn hình Khóa PIN 4 số chuẩn iOS + Mở khóa nhanh bằng Face ID (WebAuthn)
 */
export function AppLockGuard({ children }: AppLockGuardProps) {
  const settings = useLiveQuery(() => db.settings.get('default'), []);
  const { appUnlocked, setAppUnlocked } = useUIStore();
  const { triggerLight, triggerSuccess } = useHaptics();

  const [pinInput, setPinInput] = useState('');
  const [shake, setShake] = useState(false);

  const hasPin = Boolean(settings?.pinHash);

  useEffect(() => {
    if (settings && !settings.pinHash) {
      setAppUnlocked(true);
    }
  }, [settings, setAppUnlocked]);

  const handleDigit = async (digit: string) => {
    if (pinInput.length >= 4 || !settings?.pinHash) return;
    triggerLight();
    const next = pinInput + digit;
    setPinInput(next);

    if (next.length === 4) {
      const hashed = await hashPinCode(next);
      if (hashed === settings.pinHash) {
        triggerSuccess();
        setPinInput('');
        setAppUnlocked(true);
      } else {
        setShake(true);
        setTimeout(() => {
          setShake(false);
          setPinInput('');
        }, 420);
      }
    }
  };

  const handleFaceIdUnlock = async () => {
    try {
      const ok = await verifyFaceIdPasskey();
      if (ok) {
        triggerSuccess();
        setAppUnlocked(true);
      }
    } catch {
      toast.error('Không xác thực được Face ID, vui lòng nhập mã PIN');
    }
  };

  if (!settings) return null;
  if (!hasPin || appUnlocked) return <>{children}</>;

  return (
    <div className="h-full min-h-dvh sm:min-h-0 w-full bg-black text-white flex flex-col items-center justify-between py-12 px-6 select-none">
      <div className="mt-6 text-center space-y-3">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <LockKey size={24} weight="duotone" />
        </div>
        <h1 className="text-lg font-extrabold tracking-tight">
          Nhập mật mã VibeVí
        </h1>
        <p className="text-xs text-zinc-400">
          Dữ liệu tài chính cá nhân được bảo vệ trên thiết bị
        </p>

        {/* 4 chấm tròn chuẩn khóa màn hình iOS */}
        <motion.div
          animate={shake ? { x: [-10, 10, -8, 8, 0] } : { x: 0 }}
          transition={{ duration: 0.35 }}
          className="pt-3 flex items-center justify-center gap-4"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={cn(
                'w-3.5 h-3.5 rounded-full border-2 transition-all',
                idx < pinInput.length
                  ? 'bg-emerald-400 border-emerald-400 scale-110'
                  : 'border-zinc-600 bg-transparent'
              )}
            />
          ))}
        </motion.div>
      </div>

      {/* Bàn phím tròn kính mờ chuẩn iOS Lock Screen */}
      <div className="grid grid-cols-3 gap-5 max-w-[264px] w-full mb-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
          <button
            key={num}
            type="button"
            onClick={() => void handleDigit(num)}
            className="w-[72px] h-[72px] mx-auto rounded-full bg-white/10 hover:bg-white/18 active:scale-95 transition flex items-center justify-center text-2xl font-bold tabular-money cursor-pointer"
          >
            {num}
          </button>
        ))}

        {/* Nút Face ID */}
        <div className="flex items-center justify-center">
          {settings.biometricEnabled && (
            <button
              type="button"
              onClick={handleFaceIdUnlock}
              aria-label="Mở khóa bằng Face ID"
              className="w-[72px] h-[72px] rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center active:scale-95 transition cursor-pointer"
            >
              <Fingerprint size={30} weight="duotone" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleDigit('0')}
          className="w-[72px] h-[72px] mx-auto rounded-full bg-white/10 hover:bg-white/18 active:scale-95 transition flex items-center justify-center text-2xl font-bold tabular-money cursor-pointer"
        >
          0
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => setPinInput((p) => p.slice(0, -1))}
            aria-label="Xóa số"
            className="w-[72px] h-[72px] rounded-full text-zinc-400 hover:text-white flex items-center justify-center active:scale-95 transition cursor-pointer"
          >
            <Backspace size={26} weight="duotone" />
          </button>
        </div>
      </div>
    </div>
  );
}
