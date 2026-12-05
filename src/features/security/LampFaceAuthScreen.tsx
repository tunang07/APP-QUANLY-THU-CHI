import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowRight,
  CaretDown,
  EnvelopeSimple,
  Eye,
  EyeSlash,
  Fingerprint,
  Lightning,
  LockKey,
  WarningCircle,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import { verifyFaceIdPasskey } from '@/lib/security/appLock';
import {
  DEFAULT_LAMP_ACCOUNTS,
  LAMP_AUTH_CONFIG,
  ensureFaceApiModelsLoaded,
  getAccountInitials,
  loadEnrolledFaceSample,
  loadSavedAccounts,
  playLampSwitchClick,
  readFailedAttempts,
  readLampStatePref,
  resetFailedAttempts,
  saveEnrolledFaceSample,
  upsertSavedAccount,
  verifyAccountCredentials,
  writeFailedAttempts,
  writeLampStatePref,
  type FaceApiDetectionResult,
  type SavedLampAccount,
} from '@/lib/security/lampAuthStorage';
import './lampAuth.css';

type AuthFsmState =
  | 'IDLE_DARK'
  | 'FACE_INITIALIZING'
  | 'FACE_SCANNING'
  | 'FACE_VERIFYING'
  | 'FACE_FAILED_RETRY'
  | 'FACE_LOCKED_PASSWORD_ONLY'
  | 'PASSWORD_AUTH';

type OverlayTone = 'neutral' | 'error' | 'success';

interface LampFaceAuthScreenProps {
  /** Mã PIN 4 số dự phòng (nếu người dùng đã cài trong Cài đặt Bảo mật) */
  fallbackPinHash?: string;
  /** Bật nút Face ID hệ thống (WebAuthn Passkey) nếu thiết bị đã đăng ký */
  webAuthnEnabled?: boolean;
  /** Gọi khi xác thực thành công để mở khóa VibeVí (KHÔNG unmount AppShell) */
  onUnlock: (info: { username: string; method: string }) => void;
}

const CORD_REST_Y = 236;
const CORD_MAX_PULL = 52;
const CORD_TRIGGER_THRESHOLD = 20;

const LOCKOUT_MESSAGE =
  'Bạn đã quét khuôn mặt thất bại 5 lần. Vui lòng nhập mật khẩu để xác minh danh tính.';

/**
 * Màn hình Đăng nhập tương tác Đèn bàn & Xác thực Khuôn mặt ưu tiên (Face-First)
 * tích hợp trực tiếp làm cổng khóa cho VibeVí (Local-First PWA).
 *
 * State Machine (FSM):
 * 1. Mở app -> ưu tiên tự động bật Face Scan Overlay (`face-api.js` + `getUserMedia`).
 * 2. Vẽ Face Mesh 68 điểm + tia laser + tự bù sáng khi thiếu sáng (`luma < 42`).
 * 3. Hỗ trợ đăng ký khuôn mặt mẫu 1 chạm, Face ID hệ thống (WebAuthn) và Demo Mode (Thành công / Thất bại).
 * 4. Giới hạn nghiêm ngặt 5 lần thất bại -> tự ngắt mọi camera track, khóa + gắn ổ khóa nút Face ID,
 *    bắt buộc chuyển sang mật khẩu và tự động focus ô mật khẩu.
 */
export function LampFaceAuthScreen({
  fallbackPinHash,
  webAuthnEnabled = false,
  onUnlock,
}: LampFaceAuthScreenProps) {
  // === 1. Trạng thái FSM & Đèn bàn ===
  const initialFails = useMemo(() => readFailedAttempts(), []);
  const initialLocked = initialFails >= LAMP_AUTH_CONFIG.MAX_ATTEMPTS;

  const [lampOn, setLampOn] = useState<boolean>(() =>
    initialLocked ? true : readLampStatePref()
  );
  const [authState, setAuthState] = useState<AuthFsmState>(() =>
    initialLocked ? 'FACE_LOCKED_PASSWORD_ONLY' : 'FACE_INITIALIZING'
  );
  const [failedAttempts, setFailedAttempts] = useState<number>(initialFails);
  const isFaceLocked = failedAttempts >= LAMP_AUTH_CONFIG.MAX_ATTEMPTS;

  const [faceOverlayOpen, setFaceOverlayOpen] = useState<boolean>(
    () => !initialLocked && readLampStatePref()
  );
  const [overlayStatus, setOverlayStatus] = useState<string>(
    'Đang tìm kiếm khuôn mặt...'
  );
  const [overlaySubstatus, setOverlaySubstatus] = useState<string>(
    'Đang kết nối camera và tải mô hình nhận diện khuôn mặt'
  );
  const [overlayTone, setOverlayTone] = useState<OverlayTone>('neutral');
  const [isLaserScanning, setIsLaserScanning] = useState<boolean>(false);
  const [isLowLight, setIsLowLight] = useState<boolean>(false);
  const [cameraUnavailable, setCameraUnavailable] = useState<boolean>(false);
  const [canEnrollFace, setCanEnrollFace] = useState<boolean>(false);
  const [canRetryScan, setCanRetryScan] = useState<boolean>(false);
  const [demoBusy, setDemoBusy] = useState<boolean>(false);

  // === 2. Trạng thái Form đăng nhập & Tự điền thông minh ===
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [savedAccounts, setSavedAccounts] = useState<SavedLampAccount[]>(() =>
    loadSavedAccounts()
  );
  const [suggestionsOpen, setSuggestionsOpen] = useState<boolean>(false);
  const [usernameError, setUsernameError] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string>('');
  const [securityBanner, setSecurityBanner] = useState<string>(() =>
    initialLocked ? LOCKOUT_MESSAGE : ''
  );

  // === 3. Vật lý kéo dây đèn SVG ===
  const [cordPullY, setCordPullY] = useState<number>(0);
  const [cordSwayX, setCordSwayX] = useState<number>(0);
  const draggingRef = useRef<boolean>(false);
  const dragStartYRef = useRef<number>(0);
  const currentPullRef = useRef<number>(0);
  const springRafRef = useRef<number | null>(null);

  // === 4. Refs phần cứng Camera / Canvas / Timers ===
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const meshCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const usernameFieldRef = useRef<HTMLDivElement | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scanLoopTimerRef = useRef<number | null>(null);
  const scanTimeoutTimerRef = useRef<number | null>(null);
  const syntheticRafRef = useRef<number | null>(null);
  const lastDescriptorRef = useRef<Float32Array | null>(null);
  const mismatchFramesRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const authStateRef = useRef<AuthFsmState>(authState);
  const failedAttemptsRef = useRef<number>(failedAttempts);

  useEffect(() => {
    authStateRef.current = authState;
  }, [authState]);

  useEffect(() => {
    failedAttemptsRef.current = failedAttempts;
  }, [failedAttempts]);

  // === 5. Giải phóng Camera & Timer an toàn 100% ===
  const clearScanTimers = useCallback(() => {
    if (scanLoopTimerRef.current !== null) {
      window.clearTimeout(scanLoopTimerRef.current);
      scanLoopTimerRef.current = null;
    }
    if (scanTimeoutTimerRef.current !== null) {
      window.clearTimeout(scanTimeoutTimerRef.current);
      scanTimeoutTimerRef.current = null;
    }
    if (syntheticRafRef.current !== null) {
      cancelAnimationFrame(syntheticRafRef.current);
      syntheticRafRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    clearScanTimers();
    const stream = mediaStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Bỏ qua lỗi dừng track trình duyệt
        }
      });
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const canvas = meshCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setIsLaserScanning(false);
    setIsLowLight(false);
  }, [clearScanTimers]);

  // === 6. Vẽ Lưới Khuôn Mặt 68 Điểm & Lưới Mô Phỏng ===
  const drawBiometricMesh = useCallback(
    (detection: FaceApiDetectionResult | undefined, videoW: number, videoH: number) => {
      const canvas = meshCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);
      if (!detection || !videoW || !videoH) return;

      const scale = Math.max(cw / videoW, ch / videoH);
      const offsetX = (cw - videoW * scale) / 2;
      const offsetY = (ch - videoH * scale) / 2;

      const pts = detection.landmarks.positions.map((p) => ({
        x: cw - (p.x * scale + offsetX), // Soi gương khớp với video selfie
        y: p.y * scale + offsetY,
      }));

      const drawPath = (indices: number[], close = false) => {
        ctx.beginPath();
        indices.forEach((idx, i) => {
          const p = pts[idx];
          if (!p) return;
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        if (close) ctx.closePath();
        ctx.stroke();
      };

      ctx.strokeStyle = 'rgba(255, 158, 125, 0.78)';
      ctx.lineWidth = 1.25;
      drawPath(Array.from({ length: 17 }, (_, i) => i));
      drawPath([17, 18, 19, 20, 21]);
      drawPath([22, 23, 24, 25, 26]);
      drawPath([27, 28, 29, 30]);
      drawPath([31, 32, 33, 34, 35]);
      drawPath([36, 37, 38, 39, 40, 41], true);
      drawPath([42, 43, 44, 45, 46, 47], true);
      drawPath([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59], true);

      ctx.fillStyle = '#FF4D79';
      [0, 8, 16, 27, 30, 36, 39, 42, 45, 48, 54].forEach((idx) => {
        const p = pts[idx];
        if (!p) return;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    },
    []
  );

  const startSyntheticMesh = useCallback(() => {
    const canvas = meshCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (syntheticRafRef.current !== null) {
      cancelAnimationFrame(syntheticRafRef.current);
    }

    let t = 0;
    const renderFrame = () => {
      t += 0.03;
      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);
      const cx = cw / 2;
      const cy = ch / 2;
      const r = 56 + Math.sin(t) * 2.5;

      ctx.strokeStyle = 'rgba(255, 158, 125, 0.32)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, t, t + Math.PI * 1.45);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 77, 121, 0.28)';
      ctx.beginPath();
      ctx.arc(cx, cy, r - 11, -t * 1.2, -t * 1.2 + Math.PI * 1.1);
      ctx.stroke();

      syntheticRafRef.current = requestAnimationFrame(renderFrame);
    };
    syntheticRafRef.current = requestAnimationFrame(renderFrame);
  }, []);

  const measureLuminance = useCallback((): number => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return 128;
    try {
      if (!lumaCanvasRef.current) {
        const c = document.createElement('canvas');
        c.width = 32;
        c.height = 32;
        lumaCanvasRef.current = c;
      }
      const ctx = lumaCanvasRef.current.getContext('2d', {
        willReadFrequently: true,
      });
      if (!ctx) return 128;
      ctx.drawImage(video, 0, 0, 32, 32);
      const data = ctx.getImageData(0, 0, 32, 32).data;
      let sum = 0;
      const count = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      }
      return sum / count;
    } catch {
      return 128;
    }
  }, []);

  // === 7. Hoàn tất mở khóa & Khóa cứng 5 lần thất bại ===
  const finishUnlock = useCallback(
    (identity: string, method: string) => {
      stopCamera();
      resetFailedAttempts();
      setFailedAttempts(0);
      setSecurityBanner('');
      setFaceOverlayOpen(false);
      onUnlock({ username: identity, method });
    },
    [onUnlock, stopCamera]
  );

  const enforceFiveAttemptLockout = useCallback(() => {
    writeFailedAttempts(LAMP_AUTH_CONFIG.MAX_ATTEMPTS);
    failedAttemptsRef.current = LAMP_AUTH_CONFIG.MAX_ATTEMPTS;
    setFailedAttempts(LAMP_AUTH_CONFIG.MAX_ATTEMPTS);

    // 1. Ngắt toàn bộ camera stream ngay lập tức
    stopCamera();
    // 2. Đóng overlay quét khuôn mặt
    setFaceOverlayOpen(false);
    // 3. Bật đèn sáng & chuyển sang chế độ mật khẩu truyền thống
    setLampOn(true);
    writeLampStatePref(true);
    setAuthTab('signin');
    setAuthState('FACE_LOCKED_PASSWORD_ONLY');
    // 4. Hiện thông báo bảo mật bắt buộc
    setSecurityBanner(LOCKOUT_MESSAGE);
    toast.error(LOCKOUT_MESSAGE, { duration: 5000 });
    // 5. Tự động focus vào ô nhập mật khẩu
    window.requestAnimationFrame(() => {
      passwordInputRef.current?.focus();
    });
  }, [stopCamera]);

  const recordFaceFailure = useCallback(
    (reasonPrefix = 'Nhận diện không khớp') => {
      const nextFails = Math.min(
        LAMP_AUTH_CONFIG.MAX_ATTEMPTS,
        failedAttemptsRef.current + 1
      );
      failedAttemptsRef.current = nextFails;
      writeFailedAttempts(nextFails);
      setFailedAttempts(nextFails);

      if (nextFails >= LAMP_AUTH_CONFIG.MAX_ATTEMPTS) {
        enforceFiveAttemptLockout();
        return;
      }

      const remaining = LAMP_AUTH_CONFIG.MAX_ATTEMPTS - nextFails;
      const warn = `${reasonPrefix}. Còn ${remaining} lần thử`;
      setAuthState('FACE_FAILED_RETRY');
      setIsLaserScanning(false);
      setOverlayTone('error');
      setOverlayStatus(warn);
      setOverlaySubstatus(
        'Nhấn "Quét lại" hoặc kiểm thử nhanh bằng các nút Demo bên dưới.'
      );
      setCanRetryScan(true);
      toast.warning(warn);
    },
    [enforceFiveAttemptLockout]
  );

  // === 8. Khởi chạy luồng Face-First (Webcam + face-api.js) ===
  const startFaceFlow = useCallback(async () => {
    if (failedAttemptsRef.current >= LAMP_AUTH_CONFIG.MAX_ATTEMPTS) {
      enforceFiveAttemptLockout();
      return;
    }

    setLampOn(true);
    writeLampStatePref(true);
    stopCamera();
    mismatchFramesRef.current = 0;
    lastDescriptorRef.current = null;
    setCanEnrollFace(false);
    setCanRetryScan(false);
    setCameraUnavailable(false);
    setFaceOverlayOpen(true);
    setAuthState('FACE_INITIALIZING');
    setIsLaserScanning(true);
    setOverlayTone('neutral');
    setOverlayStatus('Đang tìm kiếm khuôn mặt...');
    setOverlaySubstatus('Đang khởi động camera & cảm biến nhận diện');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraUnavailable(true);
      startSyntheticMesh();
      setAuthState('FACE_SCANNING');
      setOverlayStatus('Camera chưa khả dụng trên kết nối này');
      setOverlaySubstatus(
        'Dùng "Giả lập quét khuôn mặt (Demo Mode)" hoặc chuyển sang nhập mật khẩu.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 480 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      const modelsReady = await ensureFaceApiModelsLoaded();
      if (!mountedRef.current || !mediaStreamRef.current) return;

      setAuthState('FACE_SCANNING');

      if (!modelsReady) {
        startSyntheticMesh();
        setOverlayStatus('Đang chạy ngoại tuyến (Offline)');
        setOverlaySubstatus(
          'Không tải được mô hình khuôn mặt từ mạng — hãy dùng Demo Mode, Face ID hệ thống hoặc mật khẩu.'
        );
        return;
      }

      setOverlayStatus('Đang tìm kiếm khuôn mặt...');
      setOverlaySubstatus('Đưa khuôn mặt vào giữa khung tròn');

      // Hẹn giờ timeout 12 giây cho phiên quét thực tế
      scanTimeoutTimerRef.current = window.setTimeout(() => {
        if (
          authStateRef.current === 'FACE_SCANNING' ||
          authStateRef.current === 'FACE_VERIFYING'
        ) {
          clearScanTimers();
          recordFaceFailure('Quá thời gian nhận diện khuôn mặt');
        }
      }, LAMP_AUTH_CONFIG.SCAN_TIMEOUT_MS);

      // Vòng lặp nhận diện 68 điểm + vector 128 chiều
      const runStep = async () => {
        if (
          !mountedRef.current ||
          !mediaStreamRef.current ||
          (authStateRef.current !== 'FACE_SCANNING' &&
            authStateRef.current !== 'FACE_VERIFYING')
        ) {
          return;
        }

        const luma = measureLuminance();
        const lowLightNow = luma < LAMP_AUTH_CONFIG.LOW_LIGHT_LUMA_THRESHOLD;
        setIsLowLight(lowLightNow);

        const video = videoRef.current;
        if (window.faceapi && video && video.readyState >= 2) {
          try {
            const detection = await window.faceapi
              .detectSingleFace(
                video,
                new window.faceapi.TinyFaceDetectorOptions({
                  inputSize: 224,
                  scoreThreshold: 0.5,
                })
              )
              .withFaceLandmarks(true)
              .withFaceDescriptor();

            drawBiometricMesh(
              detection,
              video.videoWidth || 320,
              video.videoHeight || 240
            );

            if (detection) {
              lastDescriptorRef.current = detection.descriptor;
              const enrolled = loadEnrolledFaceSample();

              if (!enrolled) {
                // Tạm dừng phạt timeout khi người dùng mới đang xem hướng dẫn lưu mẫu khuôn mặt
                if (scanTimeoutTimerRef.current !== null) {
                  window.clearTimeout(scanTimeoutTimerRef.current);
                  scanTimeoutTimerRef.current = null;
                }
                setCanEnrollFace(true);
                setOverlayTone('neutral');
                setOverlayStatus(
                  lowLightNow
                    ? 'Ánh sáng yếu — đã bật vòng bù sáng'
                    : 'Đã phát hiện khuôn mặt'
                );
                setOverlaySubstatus(
                  'Bấm "Lưu khuôn mặt mẫu" để dùng Face ID thật hoặc thử bằng Demo Mode.'
                );
              } else {
                setCanEnrollFace(false);
                setAuthState('FACE_VERIFYING');
                setOverlayTone('neutral');
                setOverlayStatus('Đang đối chiếu dữ liệu sinh trắc học...');
                setOverlaySubstatus('So khớp khuôn mặt với mẫu đã lưu trên máy');

                const dist = window.faceapi.euclideanDistance(
                  detection.descriptor,
                  enrolled.descriptor
                );
                if (dist < LAMP_AUTH_CONFIG.FACE_MATCH_THRESHOLD) {
                  clearScanTimers();
                  const confidence = Math.round(
                    Math.max(72, Math.min(99, (1 - dist) * 100))
                  );
                  setOverlayTone('success');
                  setOverlayStatus(`Xác thực thành công (${confidence}%)`);
                  setOverlaySubstatus('Đang mở khóa VibeVí...');
                  window.setTimeout(() => {
                    if (mountedRef.current) {
                      finishUnlock(
                        enrolled.username,
                        `Face ID (${confidence}%)`
                      );
                    }
                  }, 600);
                  return;
                }

                mismatchFramesRef.current += 1;
                if (
                  mismatchFramesRef.current >=
                  LAMP_AUTH_CONFIG.MISMATCH_FRAMES_REQUIRED
                ) {
                  mismatchFramesRef.current = 0;
                  clearScanTimers();
                  recordFaceFailure('Nhận diện không khớp');
                  return;
                }
              }
            } else if (lowLightNow) {
              setOverlayStatus('Ánh sáng yếu — đang bật vòng bù sáng');
              setOverlaySubstatus('Di chuyển tới nơi đủ sáng hơn để quét chính xác');
            } else {
              setOverlayStatus('Đang tìm kiếm khuôn mặt...');
              setOverlaySubstatus('Đặt khuôn mặt vào giữa khung tròn');
            }
          } catch {
            // Bỏ qua khung hình lỗi tạm thời
          }
        }

        scanLoopTimerRef.current = window.setTimeout(
          () => void runStep(),
          LAMP_AUTH_CONFIG.INFERENCE_INTERVAL_MS
        );
      };

      void runStep();
    } catch (err) {
      if (!mountedRef.current) return;
      setCameraUnavailable(true);
      startSyntheticMesh();
      setAuthState('FACE_SCANNING');

      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setOverlayStatus('Chưa cấp quyền truy cập Camera');
        setOverlaySubstatus(
          'Bạn có thể cấp quyền camera, dùng Demo Mode hoặc chuyển sang mật khẩu.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setOverlayStatus('Không tìm thấy Camera trước');
        setOverlaySubstatus(
          'Hãy dùng "Giả lập quét khuôn mặt (Demo Mode)" hoặc mật khẩu bên dưới.'
        );
      } else {
        setOverlayStatus('Camera đang bận hoặc chưa sẵn sàng');
        setOverlaySubstatus(
          'Hãy dùng "Giả lập quét khuôn mặt (Demo Mode)" hoặc mật khẩu.'
        );
      }
    }
  }, [
    clearScanTimers,
    drawBiometricMesh,
    enforceFiveAttemptLockout,
    finishUnlock,
    measureLuminance,
    recordFaceFailure,
    startSyntheticMesh,
    stopCamera,
  ]);

  // Tự động kích hoạt Face-First khi vừa mở màn hình khóa (nếu chưa khóa 5 lần và đèn đang bật)
  useEffect(() => {
    mountedRef.current = true;
    if (initialLocked) {
      window.requestAnimationFrame(() => {
        passwordInputRef.current?.focus();
      });
    } else if (readLampStatePref()) {
      const bootTimer = window.setTimeout(() => {
        if (mountedRef.current) void startFaceFlow();
      }, 220);
      return () => {
        mountedRef.current = false;
        window.clearTimeout(bootTimer);
        stopCamera();
      };
    }

    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [initialLocked, startFaceFlow, stopCamera]);

  // Đóng dropdown tài khoản khi chạm ra ngoài
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        usernameFieldRef.current &&
        !usernameFieldRef.current.contains(e.target as Node)
      ) {
        setSuggestionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // === 9. Tương tác Đèn bàn & Vật lý dây kéo lò xo ===
  const animateSpringBack = useCallback(() => {
    if (springRafRef.current !== null) {
      cancelAnimationFrame(springRafRef.current);
    }
    let pos = currentPullRef.current;
    let vel = 0;

    const step = () => {
      vel = (vel - 0.24 * pos) * 0.72;
      pos += vel;
      if (Math.abs(pos) < 0.35 && Math.abs(vel) < 0.35) {
        currentPullRef.current = 0;
        setCordPullY(0);
        setCordSwayX(0);
        springRafRef.current = null;
        return;
      }
      setCordPullY(Math.max(0, pos));
      setCordSwayX(0);
      springRafRef.current = requestAnimationFrame(step);
    };
    springRafRef.current = requestAnimationFrame(step);
  }, []);

  const toggleLamp = useCallback(() => {
    const nextOn = !lampOn;
    setLampOn(nextOn);
    writeLampStatePref(nextOn);
    playLampSwitchClick(nextOn);

    if (!nextOn) {
      stopCamera();
      setFaceOverlayOpen(false);
      setAuthState('IDLE_DARK');
    } else if (failedAttemptsRef.current >= LAMP_AUTH_CONFIG.MAX_ATTEMPTS) {
      setAuthState('FACE_LOCKED_PASSWORD_ONLY');
      setSecurityBanner(LOCKOUT_MESSAGE);
      window.requestAnimationFrame(() => passwordInputRef.current?.focus());
    } else {
      void startFaceFlow();
    }
  }, [lampOn, startFaceFlow, stopCamera]);

  const pulseCordAndToggle = useCallback(() => {
    currentPullRef.current = 28;
    setCordPullY(28);
    window.setTimeout(() => {
      toggleLamp();
      animateSpringBack();
    }, 90);
  }, [animateSpringBack, toggleLamp]);

  const handleCordPointerDown = (e: ReactPointerEvent<SVGGElement>) => {
    e.preventDefault();
    if (springRafRef.current !== null) {
      cancelAnimationFrame(springRafRef.current);
    }
    draggingRef.current = true;
    dragStartYRef.current = e.clientY;
    currentPullRef.current = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCordPointerMove = (e: ReactPointerEvent<SVGGElement>) => {
    if (!draggingRef.current) return;
    const dy = Math.max(0, e.clientY - dragStartYRef.current);
    const pull = Math.min(CORD_MAX_PULL, dy * 0.72);
    currentPullRef.current = pull;
    setCordPullY(pull);
    setCordSwayX(Math.max(-6, Math.min(6, (e.movementX || 0) * 0.35)));
  };

  const handleCordPointerEnd = (e: ReactPointerEvent<SVGGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (currentPullRef.current < 6) {
      pulseCordAndToggle();
    } else {
      if (currentPullRef.current >= CORD_TRIGGER_THRESHOLD) {
        toggleLamp();
      }
      animateSpringBack();
    }
  };

  // === 10. Các hành động trong Face Scan Overlay ===
  const handleDismissFaceToPassword = () => {
    stopCamera();
    setFaceOverlayOpen(false);
    setAuthState(
      isFaceLocked ? 'FACE_LOCKED_PASSWORD_ONLY' : 'PASSWORD_AUTH'
    );
    window.requestAnimationFrame(() => {
      if (username) passwordInputRef.current?.focus();
    });
  };

  const handleEnrollCurrentFace = () => {
    if (!lastDescriptorRef.current) {
      toast.warning('Đưa khuôn mặt vào giữa khung tròn để lưu mẫu.');
      return;
    }
    const targetUser =
      username.trim() ||
      savedAccounts[0]?.username ||
      DEFAULT_LAMP_ACCOUNTS[0].username;
    saveEnrolledFaceSample(targetUser, lastDescriptorRef.current);
    setCanEnrollFace(false);
    toast.success(`Đã lưu mẫu khuôn mặt cho ${targetUser}`);
    void startFaceFlow();
  };

  const handleWebAuthnFaceId = async () => {
    try {
      const ok = await verifyFaceIdPasskey();
      if (ok) {
        finishUnlock(
          savedAccounts[0]?.username || DEFAULT_LAMP_ACCOUNTS[0].username,
          'Face ID hệ thống (iPhone)'
        );
      }
    } catch {
      recordFaceFailure('Xác thực Face ID hệ thống thất bại');
    }
  };

  const handleDemoScan = (shouldPass: boolean) => {
    if (demoBusy || isFaceLocked) return;
    setDemoBusy(true);
    clearScanTimers();
    setCanRetryScan(false);
    setIsLaserScanning(true);
    setAuthState('FACE_VERIFYING');
    setOverlayTone('neutral');
    setOverlayStatus('Đang đối chiếu dữ liệu sinh trắc học...');
    setOverlaySubstatus('Kiểm tra khớp mẫu khuôn mặt...');

    window.setTimeout(() => {
      if (!mountedRef.current) return;
      setDemoBusy(false);
      if (shouldPass) {
        setOverlayTone('success');
        setOverlayStatus('Xác thực khuôn mặt thành công (99%)');
        setOverlaySubstatus('Đang mở khóa VibeVí...');
        window.setTimeout(() => {
          if (mountedRef.current) {
            finishUnlock(
              username.trim() ||
                savedAccounts[0]?.username ||
                DEFAULT_LAMP_ACCOUNTS[0].username,
              'Face ID (Demo)'
            );
          }
        }, 480);
      } else {
        recordFaceFailure('Nhận diện không khớp');
      }
    }, 520);
  };

  // === 11. Xử lý Form Mật khẩu & Gợi ý tài khoản thông minh ===
  const handleSelectAccount = (acc: SavedLampAccount) => {
    setUsername(acc.username);
    if (acc.demoPassword) {
      setPassword(acc.demoPassword);
    }
    setUsernameError('');
    setPasswordError('');
    setSuggestionsOpen(false);
    passwordInputRef.current?.focus();
    toast.info(`Đã điền tài khoản ${acc.displayName}`);
  };

  const handleQuickFillDemo = () => {
    const primary = savedAccounts[0] ?? DEFAULT_LAMP_ACCOUNTS[0];
    setAuthTab('signin');
    setUsername(primary.username);
    setPassword(primary.demoPassword || 'VibeVi@2026');
    setUsernameError('');
    setPasswordError('');
    setSuggestionsOpen(false);
    passwordInputRef.current?.focus();
    toast.info(`Đã điền nhanh ${primary.username}`);
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    setUsernameError('');
    setPasswordError('');

    const cleanUser = username.trim();
    if (!cleanUser) {
      setUsernameError('Vui lòng nhập tài khoản hoặc email.');
      return;
    }
    if (password.length < 4) {
      setPasswordError('Mật khẩu cần tối thiểu 4 ký tự.');
      passwordInputRef.current?.focus();
      return;
    }

    if (authTab === 'signup') {
      const updated = await upsertSavedAccount({
        username: cleanUser,
        password,
        badge: 'Cá nhân',
      });
      setSavedAccounts(updated);
      finishUnlock(cleanUser, 'Tài khoản mới trên thiết bị');
      return;
    }

    const res = await verifyAccountCredentials({
      username: cleanUser,
      password,
      fallbackPinHash,
    });

    if (!res.ok) {
      setPasswordError(res.reason || 'Thông tin đăng nhập chưa chính xác.');
      passwordInputRef.current?.focus();
      return;
    }

    if (rememberMe) {
      const updated = await upsertSavedAccount({
        username: cleanUser,
        password,
      });
      setSavedAccounts(updated);
    }

    finishUnlock(
      res.displayName || cleanUser,
      isFaceLocked ? 'Mật khẩu (Fallback sau khóa Face ID)' : 'Mật khẩu'
    );
  };

  const handleSocialQuickAccess = (provider: string) => {
    const fallbackUser =
      savedAccounts[0]?.username || DEFAULT_LAMP_ACCOUNTS[0].username;
    finishUnlock(fallbackUser, `${provider} (Đăng nhập nhanh)`);
  };

  const filteredAccounts = savedAccounts.filter((acc) => {
    const q = username.trim().toLowerCase();
    if (!q) return true;
    return (
      acc.username.toLowerCase().includes(q) ||
      acc.displayName.toLowerCase().includes(q)
    );
  });

  const cordTipX = 232 + cordSwayX;
  const cordTipY = CORD_REST_Y + cordPullY;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mở khóa VibeVí"
      data-auth-state={authState}
      className={`lamp-auth-root ${lampOn ? 'is-lamp-on' : 'is-lamp-off'}`}
    >
      {/* Nền tối sâu & vùng ánh sáng lan tỏa */}
      <div className="lamp-auth-backdrop" aria-hidden="true">
        <div className="lamp-auth-grid" />
        <div className="lamp-auth-spill" />
      </div>

      <main className="lamp-auth-stage">
        {/* KHU VỰC ĐÈN BÀN TƯƠNG TÁC */}
        <section className="lamp-panel" aria-label="Đèn bàn tương tác">
          <div className="lamp-brand">
            <div className="lamp-brand-mark">
              <span className="lamp-brand-dot" />
            </div>
            <div>
              <p className="lamp-brand-title">
                Vibe<span>Ví</span>
              </p>
              <p className="lamp-brand-sub">Khóa bảo mật cá nhân</p>
            </div>
          </div>

          <div className="lamp-svg-wrap">
            <svg
              className="lamp-svg"
              viewBox="0 0 360 360"
              xmlns="http://www.w3.org/2000/svg"
              role="img"
              aria-label="Đèn bàn tương tác có dây kéo bật tắt ánh sáng"
            >
              <defs>
                <linearGradient id="vibeLampConeGrad" x1="50%" y1="0%" x2="50%" y2="100%">
                  <stop offset="0%" stopColor="#FF9E7D" stopOpacity="0.62" />
                  <stop offset="35%" stopColor="#FF4D79" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#FF4D79" stopOpacity="0" />
                </linearGradient>
                <radialGradient id="vibeBulbGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FFF7ED" stopOpacity="1" />
                  <stop offset="45%" stopColor="#FF9E7D" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#FF4D79" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="vibeDeskPool" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FF9E7D" stopOpacity="0.34" />
                  <stop offset="55%" stopColor="#FF4D79" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#FF4D79" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="vibeMetalGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#353B52" />
                  <stop offset="50%" stopColor="#1E2334" />
                  <stop offset="100%" stopColor="#121521" />
                </linearGradient>
                <linearGradient id="vibeShadeGrad" x1="15%" y1="0%" x2="85%" y2="100%">
                  <stop offset="0%" stopColor="#2F364C" />
                  <stop offset="65%" stopColor="#1B2030" />
                  <stop offset="100%" stopColor="#121521" />
                </linearGradient>
                <linearGradient id="vibeRimGlow" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FF4D79" stopOpacity="0.9" />
                  <stop offset="50%" stopColor="#FF9E7D" stopOpacity="1" />
                  <stop offset="100%" stopColor="#FF4D79" stopOpacity="0.9" />
                </linearGradient>
              </defs>

              <ellipse
                className="lamp-desk-pool"
                cx="196"
                cy="332"
                rx="132"
                ry="22"
                fill="url(#vibeDeskPool)"
              />
              <polygon
                className="lamp-light-cone"
                points="146,120 250,120 332,334 62,334"
                fill="url(#vibeLampConeGrad)"
              />
              <ellipse
                cx="126"
                cy="336"
                rx="64"
                ry="11"
                fill="rgba(0,0,0,0.58)"
              />

              <path
                d="M126 322 L92 184 L164 108"
                fill="none"
                stroke="url(#vibeMetalGrad)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx="92"
                cy="184"
                r="10"
                fill="#1D2233"
                stroke="#3A425E"
                strokeWidth="2.5"
              />
              <circle cx="92" cy="184" r="3.5" fill="#FF708D" />

              <rect
                x="78"
                y="318"
                width="98"
                height="16"
                rx="8"
                fill="url(#vibeMetalGrad)"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="1.2"
              />

              <circle
                className="lamp-bulb-glow"
                cx="198"
                cy="124"
                r="34"
                fill="url(#vibeBulbGlow)"
              />
              <ellipse
                cx="198"
                cy="122"
                rx="15"
                ry="9"
                fill={lampOn ? '#FFE6D6' : '#32384D'}
              />

              <path
                d="M140 120 C140 70 166 56 198 56 C230 56 256 70 256 120 Z"
                fill="url(#vibeShadeGrad)"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="1.4"
              />
              <ellipse
                cx="198"
                cy="120"
                rx="58"
                ry="8"
                fill="#151826"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="1"
              />
              <ellipse
                className="lamp-shade-rim"
                cx="198"
                cy="120"
                rx="56"
                ry="7"
                fill="none"
                stroke="url(#vibeRimGlow)"
                strokeWidth="2.2"
              />

              {/* Dây kéo vật lý tương tác kéo thả */}
              <g
                className="lamp-pull-cord"
                role="switch"
                tabIndex={0}
                aria-checked={lampOn}
                aria-label="Kéo dây để bật hoặc tắt đèn bàn"
                onPointerDown={handleCordPointerDown}
                onPointerMove={handleCordPointerMove}
                onPointerUp={handleCordPointerEnd}
                onPointerCancel={handleCordPointerEnd}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    pulseCordAndToggle();
                  }
                }}
              >
                <rect x="206" y="120" width="52" height="190" fill="transparent" />
                <line
                  x1="232"
                  y1="124"
                  x2={cordTipX}
                  y2={cordTipY}
                  stroke="#A8B1CE"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <g transform={`translate(${cordSwayX.toFixed(1)}, ${cordPullY.toFixed(1)})`}>
                  <rect
                    className="lamp-cord-handle-pill"
                    x="222"
                    y="234"
                    width="20"
                    height="32"
                    rx="10"
                    fill="#1D2234"
                    stroke="#FF9E7D"
                    strokeWidth="2"
                  />
                  <line
                    x1="229"
                    y1="246"
                    x2="235"
                    y2="246"
                    stroke="#FF9E7D"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <line
                    x1="229"
                    y1="254"
                    x2="235"
                    y2="254"
                    stroke="#FF4D79"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </g>
              </g>
            </svg>
          </div>

          <button
            type="button"
            className="lamp-switch-pill"
            aria-pressed={lampOn}
            onClick={pulseCordAndToggle}
          >
            <span className="lamp-switch-dot" />
            <span>
              {lampOn
                ? 'Đèn đang bật — Kéo dây để tắt'
                : 'Đèn đang tắt — Kéo dây để bật'}
            </span>
          </button>
        </section>

        {/* THẺ ĐĂNG NHẬP GLASSMORPHISM */}
        <section className="lamp-auth-card" aria-label="Biểu mẫu xác thực">
          <div className="lamp-card-top">
            <div className={`lamp-mode-chip ${isFaceLocked ? 'is-locked' : ''}`}>
              <span className="lamp-chip-dot" />
              <span>
                {isFaceLocked
                  ? 'Face ID đã khóa'
                  : !lampOn
                    ? 'Đèn đang tắt'
                    : 'Face ID ưu tiên'}
              </span>
            </div>

            <div className="lamp-top-right">
              {failedAttempts > 0 && (
                <span className="lamp-attempt-badge" aria-live="polite">
                  {failedAttempts} / {LAMP_AUTH_CONFIG.MAX_ATTEMPTS}
                </span>
              )}

              {/* Nút Biometric Face ID góc trên bên phải */}
              <button
                type="button"
                id="lamp-face-id-trigger"
                disabled={isFaceLocked}
                aria-disabled={isFaceLocked}
                aria-label={
                  isFaceLocked
                    ? 'Face ID đã bị khóa sau 5 lần thất bại'
                    : 'Mở quét khuôn mặt Face ID'
                }
                title={
                  isFaceLocked
                    ? 'Face ID đã bị khóa sau 5 lần thất bại'
                    : 'Quét khuôn mặt Face ID'
                }
                className={`lamp-face-btn ${
                  isFaceLocked ? 'is-locked' : lampOn ? 'is-pulsing' : ''
                }`}
                onClick={() => {
                  if (!isFaceLocked) void startFaceFlow();
                }}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 8V6a2 2 0 0 1 2-2h2" />
                  <path d="M4 16v2a2 2 0 0 0 2 2h2" />
                  <path d="M16 4h2a2 2 0 0 1 2 2v2" />
                  <path d="M16 20h2a2 2 0 0 0 2-2v-2" />
                  <path d="M9 10h.01" />
                  <path d="M15 10h.01" />
                  <path d="M12 10v2.5a1 1 0 0 1-1 1" />
                  <path d="M9.2 15.6c.8.8 1.8 1.2 2.8 1.2s2-.4 2.8-1.2" />
                </svg>

                {isFaceLocked && (
                  <span className="lamp-padlock-badge" aria-hidden="true">
                    <LockKey size={10} weight="fill" />
                  </span>
                )}
              </button>
            </div>
          </div>

          <h1 className="lamp-heading">
            {authTab === 'signup' ? 'Tạo tài khoản mới' : 'Chào mừng trở lại'}
          </h1>
          <p className="lamp-subtext">
            {authTab === 'signup'
              ? 'Lưu tài khoản ngay trên thiết bị này (cục bộ 0đ)'
              : 'Quét khuôn mặt hoặc đăng nhập bằng mật khẩu'}
          </p>

          {/* Tab Sign In / Sign Up */}
          <div className="lamp-tabs" role="tablist" aria-label="Chế độ xác thực">
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'signin'}
              className={`lamp-tab-btn ${authTab === 'signin' ? 'is-active' : ''}`}
              onClick={() => {
                setAuthTab('signin');
                setUsernameError('');
                setPasswordError('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'signup'}
              className={`lamp-tab-btn ${authTab === 'signup' ? 'is-active' : ''}`}
              onClick={() => {
                setAuthTab('signup');
                setUsernameError('');
                setPasswordError('');
              }}
            >
              Sign Up
            </button>
          </div>

          {/* Cảnh báo khóa cứng sau 5 lần thất bại */}
          {securityBanner && (
            <div className="lamp-alert-banner" role="alert" aria-live="assertive">
              <WarningCircle size={17} weight="fill" className="shrink-0 mt-0.5" />
              <span>{securityBanner}</span>
            </div>
          )}

          {/* Form Đăng nhập chuẩn HTML5 Autocomplete */}
          <form
            className="lamp-form"
            autoComplete="on"
            noValidate
            onSubmit={(e) => void handleSubmitForm(e)}
          >
            <div className="lamp-field" ref={usernameFieldRef}>
              <div className="lamp-label-row">
                <label htmlFor="lamp-username-input" className="lamp-label">
                  Username or Email
                </label>
                <button
                  type="button"
                  className="lamp-quick-demo-btn"
                  onClick={handleQuickFillDemo}
                >
                  <Lightning size={12} weight="fill" />
                  Điền nhanh
                </button>
              </div>

              <div className="lamp-input-wrap">
                <span className="lamp-input-icon" aria-hidden="true">
                  <EnvelopeSimple size={17} weight="duotone" />
                </span>
                <input
                  id="lamp-username-input"
                  name="username"
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="tuananh@vibevi.vn"
                  className="lamp-input"
                  value={username}
                  onFocus={() => setSuggestionsOpen(true)}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setUsernameError('');
                    setSuggestionsOpen(true);
                  }}
                />
                <button
                  type="button"
                  className="lamp-input-action"
                  aria-label="Hiện danh sách tài khoản đã lưu"
                  onClick={() => setSuggestionsOpen((v) => !v)}
                >
                  <CaretDown size={15} weight="bold" />
                </button>
              </div>

              {/* Dropdown gợi ý tài khoản đã lưu trên thiết bị */}
              {suggestionsOpen && filteredAccounts.length > 0 && (
                <div
                  className="lamp-suggestions"
                  role="listbox"
                  aria-label="Tài khoản đã lưu gần đây"
                >
                  <div className="lamp-suggestions-head">
                    <span>Tài khoản gần đây</span>
                    <span style={{ color: '#FF9E7D' }}>Chọn nhanh</span>
                  </div>
                  {filteredAccounts.map((acc) => (
                    <button
                      key={acc.username}
                      type="button"
                      role="option"
                      aria-selected={username === acc.username}
                      className="lamp-suggestion-item"
                      onClick={() => handleSelectAccount(acc)}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="lamp-suggestion-avatar">
                          {getAccountInitials(acc.displayName)}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-bold truncate">
                            {acc.username}
                          </span>
                          <span className="block text-[11px] text-[#9ea7c2] truncate">
                            {acc.displayName}
                          </span>
                        </span>
                      </span>
                      <span className="lamp-suggestion-badge">{acc.badge}</span>
                    </button>
                  ))}
                </div>
              )}

              {usernameError && (
                <span className="lamp-field-error">{usernameError}</span>
              )}
            </div>

            <div className="lamp-field">
              <div className="lamp-label-row">
                <label htmlFor="lamp-password-input" className="lamp-label">
                  Password{fallbackPinHash ? ' (hoặc PIN 4 số)' : ''}
                </label>
                <button
                  type="button"
                  className="lamp-forgot-btn"
                  onClick={() => {
                    handleQuickFillDemo();
                    toast.info(
                      'Mật khẩu mặc định đã được điền sẵn để bạn mở khóa ngay.'
                    );
                  }}
                >
                  Forgot?
                </button>
              </div>

              <div className="lamp-input-wrap">
                <span className="lamp-input-icon" aria-hidden="true">
                  <LockKey size={17} weight="duotone" />
                </span>
                <input
                  ref={passwordInputRef}
                  id="lamp-password-input"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    authTab === 'signup' ? 'new-password' : 'current-password'
                  }
                  placeholder="••••••••"
                  className="lamp-input"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPasswordError('');
                  }}
                />
                <button
                  type="button"
                  className="lamp-input-action"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? (
                    <EyeSlash size={17} weight="duotone" />
                  ) : (
                    <Eye size={17} weight="duotone" />
                  )}
                </button>
              </div>

              {passwordError && (
                <span className="lamp-field-error">{passwordError}</span>
              )}
            </div>

            <div className="lamp-remember-row">
              <label className="lamp-checkbox-label">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>Remember me</span>
              </label>
              <span className="text-[11px] text-[#69728f]">
                Hỗ trợ iCloud / Bitwarden
              </span>
            </div>

            <button type="submit" className="lamp-cta-btn">
              <span>{authTab === 'signup' ? 'Create Account' : 'Sign In'}</span>
              <ArrowRight size={17} weight="bold" />
            </button>
          </form>

          <div className="lamp-divider">
            <span>hoặc vào nhanh</span>
          </div>

          <div className="lamp-social-grid">
            <button
              type="button"
              className="lamp-social-btn"
              onClick={() => handleSocialQuickAccess('Google')}
            >
              Google
            </button>
            <button
              type="button"
              className="lamp-social-btn"
              onClick={() => handleSocialQuickAccess('GitHub')}
            >
              GitHub
            </button>
            <button
              type="button"
              className="lamp-social-btn"
              onClick={() => handleSocialQuickAccess('Apple')}
            >
              Apple
            </button>
          </div>

          {/* ================================================================
              FACE-FIRST BIOMETRIC SCAN OVERLAY (TÍCH HỢP NGAY TRONG THẺ)
              ================================================================ */}
          {faceOverlayOpen && !isFaceLocked && (
            <div
              className="lamp-face-overlay"
              role="region"
              aria-label="Quét khuôn mặt Face ID"
            >
              <div className="lamp-face-overlay-head">
                <span className="lamp-face-badge">
                  <span className="lamp-face-dot" />
                  <span>Face ID Biometric</span>
                </span>
                <button
                  type="button"
                  className="lamp-ghost-btn"
                  onClick={handleDismissFaceToPassword}
                >
                  Dùng mật khẩu
                </button>
              </div>

              <div
                className={`lamp-viewfinder-stage ${
                  isLowLight ? 'is-low-light' : ''
                }`}
              >
                <div className="lamp-fill-ring" aria-hidden="true" />
                <div className="lamp-viewfinder-circle">
                  <video
                    ref={videoRef}
                    className="lamp-webcam-video"
                    autoPlay
                    muted
                    playsInline
                  />
                  <canvas
                    ref={meshCanvasRef}
                    className="lamp-mesh-canvas"
                    width={260}
                    height={260}
                  />
                  {cameraUnavailable && (
                    <div className="lamp-camera-fallback" aria-hidden="true">
                      <Fingerprint size={58} weight="duotone" />
                    </div>
                  )}
                  <div className="lamp-scan-corners" aria-hidden="true">
                    <span className="lamp-corner tl" />
                    <span className="lamp-corner tr" />
                    <span className="lamp-corner bl" />
                    <span className="lamp-corner br" />
                  </div>
                  <div
                    className={`lamp-scan-laser ${
                      isLaserScanning ? 'is-scanning' : ''
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="lamp-status-block" aria-live="polite">
                <p
                  className={`lamp-status-title ${
                    overlayTone === 'error'
                      ? 'is-error'
                      : overlayTone === 'success'
                        ? 'is-success'
                        : ''
                  }`}
                >
                  {overlayStatus}
                </p>
                <p className="lamp-status-sub">{overlaySubstatus}</p>

                <div
                  className="lamp-attempt-dots"
                  aria-label={`Đã thất bại ${failedAttempts} trên ${LAMP_AUTH_CONFIG.MAX_ATTEMPTS} lần`}
                >
                  {Array.from(
                    { length: LAMP_AUTH_CONFIG.MAX_ATTEMPTS },
                    (_, i) => (
                      <span
                        key={i}
                        className={`lamp-attempt-dot ${
                          i < failedAttempts ? 'is-failed' : ''
                        }`}
                      />
                    )
                  )}
                </div>
              </div>

              {(canEnrollFace || canRetryScan || webAuthnEnabled) && (
                <div className="lamp-face-actions">
                  {canEnrollFace && (
                    <button
                      type="button"
                      className="lamp-secondary-btn"
                      onClick={handleEnrollCurrentFace}
                    >
                      Lưu khuôn mặt mẫu
                    </button>
                  )}
                  {canRetryScan && (
                    <button
                      type="button"
                      className="lamp-secondary-btn"
                      onClick={() => void startFaceFlow()}
                    >
                      Quét lại ngay
                    </button>
                  )}
                  {webAuthnEnabled && (
                    <button
                      type="button"
                      className="lamp-secondary-btn"
                      onClick={() => void handleWebAuthnFaceId()}
                    >
                      Face ID iPhone
                    </button>
                  )}
                </div>
              )}

              <div className="lamp-demo-box">
                <p className="lamp-demo-title">
                  Giả lập quét khuôn mặt (Demo Mode)
                </p>
                <div className="lamp-demo-row">
                  <button
                    type="button"
                    disabled={demoBusy}
                    className="lamp-demo-btn lamp-demo-pass"
                    onClick={() => handleDemoScan(true)}
                  >
                    ✓ Quét thành công
                  </button>
                  <button
                    type="button"
                    disabled={demoBusy}
                    className="lamp-demo-btn lamp-demo-fail"
                    onClick={() => handleDemoScan(false)}
                  >
                    ✕ Quét thất bại
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
