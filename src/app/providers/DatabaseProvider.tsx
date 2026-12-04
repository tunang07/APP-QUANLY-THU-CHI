import { useEffect, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ensureDatabaseInitialized } from '@/db';
import { DEFAULT_USER_SETTINGS } from '@/db/defaults';
import { useUIStore } from '@/stores/useUIStore';

interface DatabaseProviderProps {
  children: ReactNode;
}

/**
 * Khởi tạo IndexedDB (Dexie), xin quyền Persistent Storage bảo vệ dữ liệu trên Safari iOS,
 * đồng bộ Theme (OLED Dark / Crisp Light / System) và đọc URL Deep-Link cho iOS Shortcuts.
 */
export function DatabaseProvider({ children }: DatabaseProviderProps) {
  const [ready, setReady] = useState(false);
  const { openQuickAdd, setStoragePersisted } = useUIStore();

  const settings = useLiveQuery(
    () => db.settings.get('default'),
    [],
    DEFAULT_USER_SETTINGS
  );

  // 1. Khởi tạo DB + Xin khóa bộ nhớ bền vững trên WebKit iOS + Đọc Deep-Link
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      await ensureDatabaseInitialized();

      if (navigator.storage && navigator.storage.persist) {
        try {
          const persisted = await navigator.storage.persist();
          if (mounted) setStoragePersisted(persisted);
        } catch {
          if (mounted) setStoragePersisted(false);
        }
      }

      // Hỗ trợ URL Deep-link cho iOS Back Tap Shortcut:
      // VD: /?action=quick-add&text=trà+sữa+35k+momo hoặc /?action=quick-add&amount=45000&note=Phở
      const params = new URLSearchParams(window.location.search);
      if (params.get('action') === 'quick-add') {
        const text = params.get('text') ?? undefined;
        const rawAmount = Number(params.get('amount') ?? '');
        const amount =
          Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined;
        const note = params.get('note') ?? undefined;

        openQuickAdd({ text, amount, note });

        // Xóa query khỏi thanh địa chỉ sau khi đã bắt để F5 không tự mở lại
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
      }

      if (mounted) setReady(true);
    }

    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [openQuickAdd, setStoragePersisted]);

  // 2. Đồng bộ Theme lên thẻ <html> ngay tức thì
  useEffect(() => {
    const activeTheme = settings?.theme ?? 'dark';
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const shouldBeDark =
        activeTheme === 'dark' || (activeTheme === 'system' && mq.matches);
      root.classList.toggle('dark', shouldBeDark);
    };

    applyTheme();
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings?.theme]);

  if (!ready) {
    return (
      <div className="min-h-dvh w-full bg-black flex flex-col items-center justify-center gap-3 text-zinc-400">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-2xl animate-pulse">
          💸
        </div>
        <p className="text-xs font-medium tracking-wide">
          Đang mở két dữ liệu Local-First...
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
