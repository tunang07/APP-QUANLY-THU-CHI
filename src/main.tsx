import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '@fontsource/be-vietnam-pro/800.css';
import { App } from './app/App';
import { recordCrashLog } from './lib/logging/crashLogger';
import './styles/globals.css';

// Bắt mọi lỗi bất đồng bộ toàn cục ghi vào Crash Ring-Buffer trên thiết bị
window.addEventListener('error', (event) => {
  recordCrashLog('window.error', event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  recordCrashLog('unhandledrejection', event.reason);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
