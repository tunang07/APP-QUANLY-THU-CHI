import { IphoneSimulator } from '@/components/layout/IphoneSimulator';
import { RootErrorBoundary } from '@/components/shared/ErrorBoundaries';
import { AppLockGuard } from '@/features/security/AppLockGuard';
import { AppShell } from './AppShell';
import { DatabaseProvider } from './providers/DatabaseProvider';

export function App() {
  return (
    <RootErrorBoundary>
      <DatabaseProvider>
        <IphoneSimulator>
          <AppLockGuard>
            <AppShell />
          </AppLockGuard>
        </IphoneSimulator>
      </DatabaseProvider>
    </RootErrorBoundary>
  );
}
