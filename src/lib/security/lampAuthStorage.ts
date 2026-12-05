import { hashPinCode } from './appLock';

/**
 * ============================================================================
 * LỚP LƯU TRỮ & TẢI MÔ HÌNH SINH TRẮC HỌC CỤC BỘ (LOCAL-FIRST / 0Đ)
 * ============================================================================
 * - Lưu tài khoản gợi ý & hash mật khẩu ngay trên thiết bị (SHA-256).
 * - Lưu mẫu vector khuôn mặt 128 chiều (chỉ trên thiết bị, không bao giờ gửi ra ngoài).
 * - Lưu bộ đếm số lần quét thất bại theo phiên (sessionStorage) cho khóa cứng 5 lần.
 * - Tải lười (lazy-load) thư viện @vladmandic/face-api từ CDN khi có mạng và
 *   tự hạ cấp an toàn khi chạy offline trên iPhone PWA.
 */

export const LAMP_AUTH_CONFIG = {
  MAX_ATTEMPTS: 5,
  FACE_MATCH_THRESHOLD: 0.52,
  SCAN_TIMEOUT_MS: 12_000,
  INFERENCE_INTERVAL_MS: 280,
  MISMATCH_FRAMES_REQUIRED: 4,
  LOW_LIGHT_LUMA_THRESHOLD: 42,
  FACE_API_SCRIPT_URL:
    'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js',
  FACE_API_MODEL_URL:
    'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/',
} as const;

const STORAGE_KEYS = {
  ACCOUNTS: 'vibevi_lamp_accounts_v1',
  FACE_DESCRIPTOR: 'vibevi_face_descriptor_v1',
  FAILED_ATTEMPTS: 'vibevi_face_failed_attempts_v1',
  LAMP_STATE: 'vibevi_lamp_on_v1',
} as const;

export interface SavedLampAccount {
  username: string;
  displayName: string;
  /** Mật khẩu demo hiển thị rõ cho tài khoản mẫu; tài khoản tự đăng ký chỉ lưu passwordHash */
  demoPassword?: string;
  passwordHash?: string;
  badge: string;
  lastUsed: number;
}

export interface EnrolledFaceSample {
  username: string;
  descriptor: Float32Array;
  enrolledAt: number;
}

export interface FaceApiDetectionResult {
  detection: {
    box: { x: number; y: number; width: number; height: number };
  };
  landmarks: {
    positions: Array<{ x: number; y: number }>;
  };
  descriptor: Float32Array;
}

interface FaceApiDetectTask {
  withFaceLandmarks: (useTinyModel?: boolean) => {
    withFaceDescriptor: () => Promise<FaceApiDetectionResult | undefined>;
  };
}

export interface FaceApiGlobal {
  nets: {
    tinyFaceDetector: { loadFromUri: (url: string) => Promise<void> };
    faceLandmark68TinyNet: { loadFromUri: (url: string) => Promise<void> };
    faceRecognitionNet: { loadFromUri: (url: string) => Promise<void> };
  };
  TinyFaceDetectorOptions: new (opts: {
    inputSize: number;
    scoreThreshold: number;
  }) => unknown;
  detectSingleFace: (
    input: HTMLVideoElement,
    options: unknown
  ) => FaceApiDetectTask;
  euclideanDistance: (a: Float32Array, b: Float32Array) => number;
}

declare global {
  interface Window {
    faceapi?: FaceApiGlobal;
  }
}

export const DEFAULT_LAMP_ACCOUNTS: SavedLampAccount[] = [
  {
    username: 'tuananh@vibevi.vn',
    displayName: 'Tuấn Anh',
    demoPassword: 'VibeVi@2026',
    badge: 'Chủ ví',
    lastUsed: Date.now() - 60_000,
  },
  {
    username: 'demo@vibevi.vn',
    displayName: 'Tài khoản mẫu',
    demoPassword: 'Demo@2026',
    badge: 'Demo',
    lastUsed: Date.now() - 3_600_000,
  },
];

function safeGet(storage: Storage | undefined, key: string): string | null {
  try {
    return storage ? storage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSet(storage: Storage | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Bỏ qua lỗi hạn mức hoặc chế độ ẩn danh Safari
  }
}

function safeRemove(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Bỏ qua
  }
}

export function loadSavedAccounts(): SavedLampAccount[] {
  const raw = safeGet(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.ACCOUNTS
  );
  if (!raw) {
    saveAccountsList(DEFAULT_LAMP_ACCOUNTS);
    return [...DEFAULT_LAMP_ACCOUNTS];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return (parsed as SavedLampAccount[]).sort(
        (a, b) => (b.lastUsed || 0) - (a.lastUsed || 0)
      );
    }
  } catch {
    // Phục hồi tài khoản mặc định nếu JSON lỗi
  }
  saveAccountsList(DEFAULT_LAMP_ACCOUNTS);
  return [...DEFAULT_LAMP_ACCOUNTS];
}

export function saveAccountsList(accounts: SavedLampAccount[]): void {
  safeSet(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.ACCOUNTS,
    JSON.stringify(accounts.slice(0, 6))
  );
}

export async function upsertSavedAccount(params: {
  username: string;
  password: string;
  displayName?: string;
  badge?: string;
}): Promise<SavedLampAccount[]> {
  const cleanUser = params.username.trim();
  const hash = await hashPinCode(`${cleanUser.toLowerCase()}::${params.password}`);
  const current = loadSavedAccounts();
  const existing = current.find(
    (a) => a.username.toLowerCase() === cleanUser.toLowerCase()
  );

  const nextRecord: SavedLampAccount = {
    username: cleanUser,
    displayName:
      params.displayName?.trim() ||
      existing?.displayName ||
      cleanUser.split('@')[0] ||
      'Chủ ví',
    demoPassword: existing?.demoPassword,
    passwordHash: hash,
    badge: params.badge ?? existing?.badge ?? 'Đã lưu',
    lastUsed: Date.now(),
  };

  const merged = [
    nextRecord,
    ...current.filter(
      (a) => a.username.toLowerCase() !== cleanUser.toLowerCase()
    ),
  ];
  saveAccountsList(merged);
  return merged;
}

export async function verifyAccountCredentials(params: {
  username: string;
  password: string;
  fallbackPinHash?: string;
}): Promise<{ ok: boolean; displayName: string; reason?: string }> {
  const cleanUser = params.username.trim();
  const cleanPass = params.password;

  // Cho phép mở nhanh bằng mã PIN 4 số nếu người dùng đã cài PIN dự phòng trước đó
  if (params.fallbackPinHash && /^\d{4}$/.test(cleanPass.trim())) {
    const pinHashed = await hashPinCode(cleanPass.trim());
    if (pinHashed === params.fallbackPinHash) {
      return {
        ok: true,
        displayName: cleanUser || DEFAULT_LAMP_ACCOUNTS[0].username,
      };
    }
  }

  if (!cleanUser) {
    return { ok: false, displayName: '', reason: 'Vui lòng nhập tài khoản hoặc email.' };
  }
  if (cleanPass.length < 4) {
    return {
      ok: false,
      displayName: '',
      reason: 'Mật khẩu cần tối thiểu 4 ký tự.',
    };
  }

  const accounts = loadSavedAccounts();
  const matched = accounts.find(
    (a) => a.username.toLowerCase() === cleanUser.toLowerCase()
  );

  if (matched) {
    if (matched.passwordHash) {
      const hashed = await hashPinCode(
        `${matched.username.toLowerCase()}::${cleanPass}`
      );
      if (hashed === matched.passwordHash) {
        return { ok: true, displayName: matched.username };
      }
    }
    if (matched.demoPassword && matched.demoPassword === cleanPass) {
      return { ok: true, displayName: matched.username };
    }
    return {
      ok: false,
      displayName: '',
      reason:
        'Mật khẩu chưa đúng. Bạn có thể bấm "Điền nhanh" hoặc tạo tài khoản mới ở tab Đăng ký.',
    };
  }

  return {
    ok: false,
    displayName: '',
    reason:
      'Chưa tìm thấy tài khoản trên thiết bị này. Hãy bấm "Điền nhanh" hoặc chuyển sang tab Đăng ký.',
  };
}

export function readFailedAttempts(): number {
  const raw = Number(
    safeGet(
      typeof window !== 'undefined' ? window.sessionStorage : undefined,
      STORAGE_KEYS.FAILED_ATTEMPTS
    ) || '0'
  );
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(LAMP_AUTH_CONFIG.MAX_ATTEMPTS, Math.floor(raw)));
}

export function writeFailedAttempts(count: number): void {
  const clamped = Math.max(
    0,
    Math.min(LAMP_AUTH_CONFIG.MAX_ATTEMPTS, Math.floor(count))
  );
  safeSet(
    typeof window !== 'undefined' ? window.sessionStorage : undefined,
    STORAGE_KEYS.FAILED_ATTEMPTS,
    String(clamped)
  );
}

export function resetFailedAttempts(): void {
  safeRemove(
    typeof window !== 'undefined' ? window.sessionStorage : undefined,
    STORAGE_KEYS.FAILED_ATTEMPTS
  );
}

export function readLampStatePref(): boolean {
  const raw = safeGet(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.LAMP_STATE
  );
  return raw !== 'false';
}

export function writeLampStatePref(isOn: boolean): void {
  safeSet(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.LAMP_STATE,
    String(isOn)
  );
}

export function loadEnrolledFaceSample(): EnrolledFaceSample | null {
  const raw = safeGet(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.FACE_DESCRIPTOR
  );
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      username?: string;
      descriptor?: number[];
      enrolledAt?: number;
    };
    if (Array.isArray(parsed.descriptor) && parsed.descriptor.length === 128) {
      return {
        username: parsed.username || DEFAULT_LAMP_ACCOUNTS[0].username,
        descriptor: new Float32Array(parsed.descriptor),
        enrolledAt: parsed.enrolledAt || Date.now(),
      };
    }
  } catch {
    // Dữ liệu lỗi -> xem như chưa đăng ký
  }
  return null;
}

export function saveEnrolledFaceSample(
  username: string,
  descriptor: Float32Array
): void {
  safeSet(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.FACE_DESCRIPTOR,
    JSON.stringify({
      username,
      descriptor: Array.from(descriptor),
      enrolledAt: Date.now(),
    })
  );
}

export function clearEnrolledFaceSample(): void {
  safeRemove(
    typeof window !== 'undefined' ? window.localStorage : undefined,
    STORAGE_KEYS.FACE_DESCRIPTOR
  );
}

// Singleton tải lười thư viện @vladmandic/face-api từ CDN (0 ảnh hưởng bundle PWA khởi chạy)
let faceApiScriptPromise: Promise<boolean> | null = null;
let faceApiModelsLoaded = false;
let faceApiModelsPromise: Promise<boolean> | null = null;

function loadFaceApiScriptOnce(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.faceapi) return Promise.resolve(true);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.resolve(false);
  }
  if (faceApiScriptPromise) return faceApiScriptPromise;

  faceApiScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-vibevi-faceapi="true"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.faceapi)), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = LAMP_AUTH_CONFIG.FACE_API_SCRIPT_URL;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.vibeviFaceapi = 'true';

    const timeout = window.setTimeout(() => resolve(Boolean(window.faceapi)), 8_000);
    script.onload = () => {
      window.clearTimeout(timeout);
      resolve(Boolean(window.faceapi));
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      faceApiScriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return faceApiScriptPromise;
}

export async function ensureFaceApiModelsLoaded(): Promise<boolean> {
  if (faceApiModelsLoaded && window.faceapi) return true;
  if (faceApiModelsPromise) return faceApiModelsPromise;

  faceApiModelsPromise = (async () => {
    const scriptReady = await loadFaceApiScriptOnce();
    if (!scriptReady || !window.faceapi) {
      faceApiModelsPromise = null;
      return false;
    }
    try {
      await Promise.all([
        window.faceapi.nets.tinyFaceDetector.loadFromUri(
          LAMP_AUTH_CONFIG.FACE_API_MODEL_URL
        ),
        window.faceapi.nets.faceLandmark68TinyNet.loadFromUri(
          LAMP_AUTH_CONFIG.FACE_API_MODEL_URL
        ),
        window.faceapi.nets.faceRecognitionNet.loadFromUri(
          LAMP_AUTH_CONFIG.FACE_API_MODEL_URL
        ),
      ]);
      faceApiModelsLoaded = true;
      return true;
    } catch {
      faceApiModelsPromise = null;
      return false;
    }
  })();

  return faceApiModelsPromise;
}

export function playLampSwitchClick(isOn: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isOn ? 620 : 420, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      isOn ? 180 : 120,
      ctx.currentTime + 0.045
    );
    gain.gain.setValueAtTime(0.07, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.055);
    window.setTimeout(() => void ctx.close().catch(() => {}), 120);
  } catch {
    // Bỏ qua nếu Web Audio chưa sẵn sàng
  }
}

export function getAccountInitials(label: string): string {
  const clean = String(label || 'V').trim();
  const parts = clean.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}
