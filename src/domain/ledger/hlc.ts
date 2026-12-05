/**
 * Hybrid Logical Clock (HLC) chống lỗi lệch đồng hồ (Clock Skew) giữa Laptop Windows và iPhone 13
 * khi gộp bản sao lưu .json / .enc.json hai chiều không cần server.
 *
 * Định dạng chuẩn có thể so sánh từ điển trực tiếp:
 * `${physicalMs_13digits}:${logicalCounter_4digits}:${deviceId}`
 */

export interface ParsedHlc {
  physicalMs: number;
  counter: number;
  deviceId: string;
}

const MAX_COUNTER = 9999;

export function createDeviceId(): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 6);
}

export function formatHlc(
  physicalMs: number,
  counter: number,
  deviceId: string
): string {
  const safeMs = Math.max(0, Math.floor(physicalMs));
  const safeCounter = Math.max(0, Math.min(MAX_COUNTER, Math.floor(counter)));
  const cleanDev = (deviceId || 'local').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'local';
  return `${String(safeMs).padStart(13, '0')}:${String(safeCounter).padStart(4, '0')}:${cleanDev}`;
}

export function parseHlc(hlc?: string): ParsedHlc | null {
  if (!hlc || typeof hlc !== 'string') return null;
  const parts = hlc.split(':');
  if (parts.length !== 3) return null;
  const physicalMs = Number(parts[0]);
  const counter = Number(parts[1]);
  const deviceId = parts[2];
  if (!Number.isSafeInteger(physicalMs) || !Number.isSafeInteger(counter) || !deviceId) {
    return null;
  }
  return { physicalMs, counter, deviceId };
}

/**
 * Tăng đồng hồ cục bộ khi ghi 1 thay đổi mới trên thiết bị hiện tại.
 * Bảo đảm đơn điệu tăng tuyệt đối kể cả khi đồng hồ máy tính bị lùi giờ!
 */
export function tickHlc(
  lastHlc: string | undefined,
  deviceId: string,
  nowMs = Date.now()
): string {
  const prev = parseHlc(lastHlc);
  if (!prev) {
    return formatHlc(nowMs, 0, deviceId);
  }
  if (nowMs > prev.physicalMs) {
    return formatHlc(nowMs, 0, deviceId);
  }
  return formatHlc(prev.physicalMs, prev.counter + 1, deviceId);
}

/**
 * Hợp nhất đồng hồ cục bộ với đồng hồ từ file sao lưu thiết bị khác.
 */
export function receiveHlc(
  localHlc: string | undefined,
  remoteHlc: string | undefined,
  deviceId: string,
  nowMs = Date.now()
): string {
  const local = parseHlc(localHlc);
  const remote = parseHlc(remoteHlc);
  const lMs = local?.physicalMs ?? 0;
  const rMs = remote?.physicalMs ?? 0;
  const maxMs = Math.max(nowMs, lMs, rMs);

  let nextCounter = 0;
  if (maxMs === lMs && maxMs === rMs) {
    nextCounter = Math.max(local?.counter ?? 0, remote?.counter ?? 0) + 1;
  } else if (maxMs === lMs) {
    nextCounter = (local?.counter ?? 0) + 1;
  } else if (maxMs === rMs) {
    nextCounter = (remote?.counter ?? 0) + 1;
  }
  return formatHlc(maxMs, nextCounter, deviceId);
}

/**
 * So sánh 2 mốc HLC:
 * > 0 nếu a mới hơn b, < 0 nếu a cũ hơn b, 0 nếu bằng nhau.
 * Fallback an toàn sang updatedAt khi bản ghi cũ chưa có hlc.
 */
export function compareHlc(
  a?: string,
  b?: string,
  fallbackUpdatedAtA = 0,
  fallbackUpdatedAtB = 0
): number {
  const pa = parseHlc(a);
  const pb = parseHlc(b);
  if (pa && pb) {
    if (pa.physicalMs !== pb.physicalMs) return pa.physicalMs - pb.physicalMs;
    if (pa.counter !== pb.counter) return pa.counter - pb.counter;
    if (pa.deviceId === pb.deviceId) return 0;
    return pa.deviceId < pb.deviceId ? -1 : 1;
  }
  const msA = pa?.physicalMs ?? fallbackUpdatedAtA;
  const msB = pb?.physicalMs ?? fallbackUpdatedAtB;
  if (msA !== msB) return msA - msB;
  if (pa && !pb) return 1;
  if (!pa && pb) return -1;
  return 0;
}
