const PBKDF2_ITERATIONS = 310_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;
export const MAX_PBKDF2_ITERATIONS = 1_000_000;
export const ENCRYPTED_ENVELOPE_FORMAT_VERSION = 2;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    view[i] = bin.charCodeAt(i);
  }
  return view;
}

export interface EncryptedEnvelope {
  encrypted: true;
  formatVersion?: number; // v2+: gắn toàn bộ siêu dữ liệu tiêu đề vào AES-GCM AAD!
  alg: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

/**
 * Xây dựng Additional Authenticated Data (AAD) cho AES-GCM 256-bit:
 * Gắn chặt toàn bộ siêu dữ liệu tiêu đề vào thẻ xác thực 128-bit GHASH,
 * chặn đứng mọi hành vi sửa đổi header trước khi chạm JSON/Zod!
 */
export function buildEnvelopeAad(envelope: {
  formatVersion: number;
  kdf: string;
  iterations: number;
  salt: string;
  iv: string;
}): Uint8Array<ArrayBuffer> {
  const raw = `${envelope.formatVersion}|${envelope.kdf}|${envelope.iterations}|${envelope.salt}|${envelope.iv}`;
  const encoded = new TextEncoder().encode(raw);
  const buf = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buf);
  out.set(encoded);
  return out;
}

// === SHA-256 THUẦN TYPESCRIPT CHUẨN FIPS 180-4 (KHỚP 100% WEBCRYPTO TRÊN CẢ HTTP LAN & HTTPS!) ===
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Cài đặt đồng bộ SHA-256 chuẩn FIPS 180-4 trên chuỗi UTF-8.
 * Bảo đảm kết quả trùng khớp bit-for-bit với `crypto.subtle.digest('SHA-256', ...)`
 * và có thể chạy ĐỒNG BỘ ngay tick-1 khi xuất JSON trên Safari iOS!
 */
export function sha256HexSync(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Mã băm kiểm tra toàn vẹn dữ liệu SHA-256 trên chuỗi UTF-8 nguyên bản.
 * Dùng WebCrypto khi có HTTPS/localhost, fallback SHA-256 thuần FIPS 180-4 trên HTTP LAN -> khớp 100%!
 */
export async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256HexSync(text);
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  if (!crypto?.subtle) {
    throw new Error('Mã hóa AES-GCM yêu cầu chạy trên HTTPS hoặc localhost');
  }
  if (iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    throw new Error(
      `Số vòng PBKDF2 không hợp lệ (${iterations}, cho phép ${MIN_PBKDF2_ITERATIONS}..${MAX_PBKDF2_ITERATIONS})`
    );
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Mã hóa chuỗi văn bản bằng AES-GCM 256-bit (AEAD + AAD) + PBKDF2 (310.000 vòng)
 */
export async function encryptWithPassphrase(
  plaintext: string,
  passphrase: string
): Promise<EncryptedEnvelope> {
  if (passphrase.length < 4) {
    throw new Error('Mật khẩu mã hóa tối thiểu 4 ký tự');
  }
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const saltB64 = bytesToBase64(salt);
  const ivB64 = bytesToBase64(iv);
  const formatVersion = ENCRYPTED_ENVELOPE_FORMAT_VERSION;
  const kdf = 'PBKDF2-SHA256' as const;

  const aad = buildEnvelopeAad({
    formatVersion,
    kdf,
    iterations: PBKDF2_ITERATIONS,
    salt: saltB64,
    iv: ivB64,
  });

  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    new TextEncoder().encode(plaintext)
  );

  return {
    encrypted: true,
    formatVersion,
    alg: 'AES-GCM-256',
    kdf,
    iterations: PBKDF2_ITERATIONS,
    salt: saltB64,
    iv: ivB64,
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
  };
}

/**
 * Giải mã phong bì AES-GCM 256-bit (xác thực toàn vẹn AEAD + AAD cho formatVersion >= 2 & giới hạn PBKDF2 chống DoS)
 */
export async function decryptWithPassphrase(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<string> {
  if (
    !Number.isSafeInteger(envelope.iterations) ||
    envelope.iterations < MIN_PBKDF2_ITERATIONS ||
    envelope.iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new Error(
      `Tham số iterations (${envelope.iterations}) vượt ngưỡng an toàn [${MIN_PBKDF2_ITERATIONS}..${MAX_PBKDF2_ITERATIONS}]`
    );
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const key = await deriveAesKey(passphrase, salt, envelope.iterations);

  const algorithm: AesGcmParams =
    typeof envelope.formatVersion === 'number' && envelope.formatVersion >= 2
      ? {
          name: 'AES-GCM',
          iv,
          additionalData: buildEnvelopeAad({
            formatVersion: envelope.formatVersion,
            kdf: envelope.kdf,
            iterations: envelope.iterations,
            salt: envelope.salt,
            iv: envelope.iv,
          }),
        }
      : { name: 'AES-GCM', iv };

  try {
    const plainBuf = await crypto.subtle.decrypt(algorithm, key, ciphertext);
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error(
      'Sai mật khẩu giải mã hoặc tiêu đề/dữ liệu file sao lưu đã bị sửa đổi'
    );
  }
}
