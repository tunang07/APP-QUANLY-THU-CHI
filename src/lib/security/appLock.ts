import { sha256HexSync } from './cryptoVault';

const WEBAUTHN_CRED_STORAGE_KEY = 'vibevi_biometric_cred_id';

/**
 * Băm mã PIN 4 số chuẩn SHA-256 đồng nhất 100% giữa HTTP LAN và HTTPS (dùng FIPS 180-4 fallback)
 */
export async function hashPinCode(pin: string): Promise<string> {
  const salted = `vibevi_salt_v1:${pin.trim()}`;

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(salted);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  return sha256HexSync(salted);
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(b64url: string): ArrayBuffer {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export function isPlatformBiometricSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== 'undefined'
  );
}

/**
 * Đăng ký xác thực Face ID / Touch ID cục bộ trên thiết bị bằng WebAuthn Platform Authenticator
 */
export async function registerFaceIdPasskey(): Promise<boolean> {
  if (!isPlatformBiometricSupported()) return false;

  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'VibeVí Local-First',
        id: window.location.hostname,
      },
      user: {
        id: userId,
        name: 'owner@vibevi.local',
        displayName: 'Chủ ví VibeVí',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },  // ES256 (chuẩn Secure Enclave của iPhone)
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 45_000,
    },
  })) as PublicKeyCredential | null;

  if (!credential) return false;
  try {
    localStorage.setItem(
      WEBAUTHN_CRED_STORAGE_KEY,
      bufferToBase64Url(credential.rawId)
    );
  } catch {
    // Ignore storage quota error
  }
  return true;
}

/**
 * Mở khóa nhanh bằng Face ID trên iPhone 13 Safari / Standalone PWA
 */
export async function verifyFaceIdPasskey(): Promise<boolean> {
  if (!isPlatformBiometricSupported()) return false;

  let savedId: string | null = null;
  try {
    savedId = localStorage.getItem(WEBAUTHN_CRED_STORAGE_KEY);
  } catch {
    savedId = null;
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: savedId
        ? [
            {
              type: 'public-key',
              id: base64UrlToBuffer(savedId),
              transports: ['internal'],
            },
          ]
        : undefined,
      userVerification: 'required',
      timeout: 45_000,
    },
  });

  return Boolean(assertion);
}
