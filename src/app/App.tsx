import { Toaster } from 'sonner';
import { AppShell } from './AppShell';
import { DatabaseProvider } from './providers/DatabaseProvider';
import { IphoneSimulator } from '@/components/layout/IphoneSimulator';
import { AppLockGuard } from '@/features/security/AppLockGuard';

export function App() {
  return (
    <DatabaseProvider>
      <IphoneSimulator>
        <AppLockGuard>
          <AppShell />
        </AppLockGuard>
      </IphoneSimulator>

      {/* Thông báo Toast có nút Hoàn tác, đặt né tai thỏ Notch của iPhone 13 */}
      <Toaster
        position="top-center"
        offset="54px"
        toastOptions={{
          className:
            '!rounded-2xl !bg-zinc-900 !text-zinc-100 !border !border-white/12 !text-xs !font-medium !shadow-2xl',
        }}
      />
    </DatabaseProvider>
  );
}
