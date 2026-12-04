/**
 * Bộ sinh mã định danh chuẩn RFC 9562 UUIDv7 (sắp xếp tự nhiên theo thời gian).
 * Thuần TypeScript, 0 dependency, hoạt động cả trên ngữ cảnh HTTP nội bộ và HTTPS.
 */
let lastMs = 0;
let seqCounter = 0;

export function uuidv7(nowMs = Date.now()): string {
  let ms = Math.floor(nowMs);
  if (ms === lastMs) {
    seqCounter = (seqCounter + 1) & 0xfff;
    if (seqCounter === 0) {
      ms += 1;
    }
  } else {
    lastMs = ms;
    seqCounter = Math.floor(Math.random() * 0x100);
  }

  const bytes = new Uint8Array(16);

  // 48-bit Unix timestamp in milliseconds
  bytes[0] = (ms / 0x10000000000) & 0xff;
  bytes[1] = (ms / 0x100000000) & 0xff;
  bytes[2] = (ms >>> 24) & 0xff;
  bytes[3] = (ms >>> 16) & 0xff;
  bytes[4] = (ms >>> 8) & 0xff;
  bytes[5] = ms & 0xff;

  // 4-bit version (7) + 12-bit monotonic sequence
  bytes[6] = 0x70 | ((seqCounter >>> 8) & 0x0f);
  bytes[7] = seqCounter & 0xff;

  // 64-bit random payload + RFC 4122 variant (10xx)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const rand = new Uint8Array(8);
    crypto.getRandomValues(rand);
    bytes.set(rand, 8);
  } else {
    for (let i = 8; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
