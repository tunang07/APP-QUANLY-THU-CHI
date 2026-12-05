const PBKDF2_ITERATIONS = 310_000;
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
 * chặn đứng mọi hành vi sửa đổi header (formatVersion, kdf, iterations, salt, iv) trước khi chạm JSON/Zod!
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

/**
 * Mã băm kiểm tra toàn vẹn dữ liệu SHA-256 trên chuỗi UTF-8 nguyên bản (có fallback tất định trên HTTP LAN)
 */
export async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback FNV-1a 64-bit hex khi chạy trên HTTP LAN chưa bật HTTPS
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ (c + i), 2246822519);
  }
  return `fnv_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  if (!crypto?.subtle) {
    throw new Error('Mã hóa AES-GCM yêu cầu chạy trên HTTPS hoặc localhost');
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
 * Mã hóa chuỗi văn bản bằng AES-GCM 256-bit (AEAD + AAD) + PBKDF2 (>= 310.000 vòng)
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
 * Giải mã phong bì AES-GCM 256-bit (xác thực toàn vẹn AEAD + AAD cho formatVersion >= 2)
 */
export async function decryptWithPassphrase(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<string> {
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const iterations = Math.max(100_000, envelope.iterations || PBKDF2_ITERATIONS);
  const key = await deriveAesKey(passphrase, salt, iterations);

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
