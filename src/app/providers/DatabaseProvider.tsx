import { useEffect, type ReactNode } from 'react';
import { resolveActiveCycleFromSettings } from '@/domain/finance/cycleAnalytics';
import { useLedgerStore } from '@/stores/useLedgerStore';
import { useUIStore } from '@/stores/useUIStore';

interface DatabaseProviderProps {
  children: ReactNode;
}

/**
 * Khởi tạo In-Memory Read Model từ Multi-Tenant Dexie (`vibevidb_prod` / `vibevidb_demo`),
 * xin khóa Persistent Storage chống iOS WebKit Storage Eviction + theo dõi dung lượng bộ nhớ,
 * đồng bộ Theme Sáng/Tối từ `deviceConfig` cục bộ và đọc URL Deep-Link an toàn.
 */
export function DatabaseProvider({ children }: DatabaseProviderProps) {
  const hydrated = useLedgerStore((s) => s.hydrated);
  const theme = useLedgerStore((s) => s.deviceConfig.theme);
  const hydrate = useLedgerStore((s) => s.hydrate);

  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const setStorageInfo = useUIStore((s) => s.setStorageInfo);
  const setSelectedCycle = useUIStore((s) => s.setSelectedCycle);

  // 1. Nạp In-Memory Read Model + Xin khóa Storage bền vững + Đọc Deep-Link
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      await hydrate();

      const activeSettings = useLedgerStore.getState().settings;
      setSelectedCycle(
        resolveActiveCycleFromSettings(activeSettings.cycleAnchorDay)
      );

      // Chống iOS Safari Storage Eviction + theo dõi dung lượng sử dụng
      if (navigator.storage) {
        try {
          const persisted = navigator.storage.persist
            ? await navigator.storage.persist()
            : false;
          const est = navigator.storage.estimate
            ? await navigator.storage.estimate()
            : undefined;
          if (mounted) {
            setStorageInfo({
              persisted,
              usageBytes: est?.usage,
              quotaBytes: est?.quota,
            });
          }
        } catch {
          if (mounted) setStorageInfo({ persisted: false });
        }
      }

      const params = new URLSearchParams(window.location.search);
      if (params.get('action') === 'quick-add') {
        const text = params.get('text') ?? undefined;
        const rawAmount = Number(params.get('amount') ?? '');
        const amount =
          Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined;
        const note = params.get('note') ?? undefined;

        openQuickAdd({ text, amount, note });
        window.history.replaceState({}, '', window.location.pathname);
      }
    }

    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [hydrate, openQuickAdd, setStorageInfo, setSelectedCycle]);

  // 2. Đồng bộ Theme cục bộ thiết bị lên thẻ <html> ngay tức thì
  useEffect(() => {
    const activeTheme = theme ?? 'dark';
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
  }, [theme]);

  if (!hydrated) {
    return (
      <div className="min-h-dvh w-full bg-black flex flex-col items-center justify-center gap-3 text-zinc-400">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-2xl animate-pulse">
          💸
        </div>
        <p className="text-xs font-semibold tracking-wide">
          Đang nạp Sổ cái Kép vào bộ nhớ...
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
