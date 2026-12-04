export interface CrashLogEntry {
  timestamp: number;
  source: string;
  message: string;
  stack?: string;
}

const CRASH_LOG_KEY = 'vibevi_crash_ring_buffer_v1';
const MAX_LOGS = 50;

/**
 * Ring-Buffer Crash Logger (lưu tối đa 50 lỗi gần nhất vào localStorage)
 * Giúp đọc stack trace trực tiếp ngay trên iPhone 13 mà không cần cắm cáp Safari Web Inspector.
 */
export function recordCrashLog(source: string, error: unknown): void {
  try {
    const existing = readCrashLogs();
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : JSON.stringify(error);
    const stack = error instanceof Error ? error.stack?.slice(0, 1200) : undefined;

    const next: CrashLogEntry[] = [
      { timestamp: Date.now(), source, message, stack },
      ...existing,
    ].slice(0, MAX_LOGS);

    localStorage.setItem(CRASH_LOG_KEY, JSON.stringify(next));
  } catch {
    // Tuyệt đối không ném thêm lỗi từ logger
  }
}

export function readCrashLogs(): CrashLogEntry[] {
  try {
    const raw = localStorage.getItem(CRASH_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CrashLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function clearCrashLogs(): void {
  try {
    localStorage.removeItem(CRASH_LOG_KEY);
  } catch {
    // Ignore
  }
}
