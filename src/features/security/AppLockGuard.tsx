import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Backspace, Fingerprint, LockKey } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { useHaptics } from '@/hooks/useHaptics';
import { hashPinCode, verifyFaceIdPasskey } from '@/lib/security/appLock';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

interface AppLockGuardProps {
  children: ReactNode;
}

/**
 * Màn chắn nhìn trộm PIN 4 số + Face ID (WebAuthn) — trị triệt để P1-16:
 * - Lắng nghe `visibilitychange`: tự khóa lại sau `pinLockTimeoutMinutes` (0 / 1 / 5 phút) khi app ẩn nền!
 * - Bật màn mờ chống nhìn trộm trong App Switcher của iOS khi `visibilityState === 'hidden'`.
 * - Khóa tạm 30 giây nếu nhập sai liên tiếp 5 lần.
 */
export function AppLockGuard({ children }: AppLockGuardProps) {
  const settings = useLedgerStore((s) => s.settings);
  const { appUnlocked, setAppUnlocked } = useUIStore();
  const { triggerLight, triggerSuccess } = useHaptics();

  const [pinInput, setPinInput] = useState('');
  const [shake, setShake] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [veilActive, setVeilActive] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);

  const hasPin = Boolean(settings.pinHash);

  useEffect(() => {
    if (!hasPin) {
      setAppUnlocked(true);
    }
  }, [hasPin, setAppUnlocked]);

  // Lắng nghe chuyển app nền trên iPhone 13 để làm mờ màn hình & tự khóa theo timeout
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (hasPin || settings.privacyMode) {
          setVeilActive(true);
        }
      } else {
        setVeilActive(false);
        if (hasPin && hiddenAtRef.current !== null) {
          const elapsedMin = (Date.now() - hiddenAtRef.current) / 60_000;
          const timeoutMin = settings.pinLockTimeoutMinutes ?? 1;
          if (elapsedMin >= timeoutMin) {
            setAppUnlocked(false);
          }
        }
        hiddenAtRef.current = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () =>
      document.removeEventListener('visibilitychange', handleVisibility);
  }, [hasPin, settings.privacyMode, settings.pinLockTimeoutMinutes, setAppUnlocked]);

  const handleDigit = async (digit: string) => {
    if (Date.now() < lockoutUntil) {
      const sec = Math.ceil((lockoutUntil - Date.now()) / 1000);
      toast.error(`Tạm khóa ${sec} giây do nhập sai nhiều lần`);
      return;
    }
    if (pinInput.length >= 4 || !settings.pinHash) return;
    triggerLight();
    const next = pinInput + digit;
    setPinInput(next);

    if (next.length === 4) {
      const hashed = await hashPinCode(next);
      if (hashed === settings.pinHash) {
        triggerSuccess();
        setPinInput('');
        setFailedAttempts(0);
        setAppUnlocked(true);
      } else {
        const nextFails = failedAttempts + 1;
        setFailedAttempts(nextFails);
        if (nextFails >= 5) {
          setLockoutUntil(Date.now() + 30_000);
          toast.error('Nhập sai 5 lần — tạm khóa 30 giây');
        }
        setShake(true);
        window.setTimeout(() => {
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

  if (veilActive) {
    return (
      <div className="h-full w-full bg-black/95 backdrop-blur-3xl flex flex-col items-center justify-center gap-2 text-zinc-400">
        <LockKey size={32} weight="duotone" className="text-emerald-400" />
        <p className="text-xs font-bold">VibeVí đang ẩn màn hình</p>
      </div>
    );
  }

  if (!hasPin || appUnlocked) return <>{children}</>;

  return (
    <div className="h-full min-h-dvh sm:min-h-0 w-full bg-black text-white flex flex-col items-center justify-between py-12 px-6 select-none">
      <div className="mt-6 text-center space-y-3">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <LockKey size={24} weight="duotone" />
        </div>
        <h1 className="text-lg font-extrabold tracking-tight">
          Mở khóa VibeVí
        </h1>
        <p className="text-xs text-zinc-400">
          Lớp chắn nhìn trộm bảo vệ sổ thu chi cá nhân
        </p>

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

        <div className="flex items-center justify-center">
          {settings.biometricEnabled && (
            <button
              type="button"
              onClick={() => void handleFaceIdUnlock()}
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
