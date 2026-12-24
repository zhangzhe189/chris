import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Delete, Hand, KeyRound, RotateCcw, Sparkles, X } from 'lucide-react';
import type { HandLandmark21 } from '../cabinGestureTypes';
import {
  ATTIC_SECRET_PASSCODE,
  detectHandDigit,
  playSecretPasscodeSfx,
  type HandDigit,
} from '../../../utils/atticSecretVault';

interface HandsResults {
  multiHandLandmarks?: HandLandmark21[][];
}

interface MediaPipeHandsInstance {
  setOptions(options: {
    maxNumHands: number;
    modelComplexity: number;
    minDetectionConfidence: number;
    minTrackingConfidence: number;
    selfieMode?: boolean;
  }): void;
  initialize?: () => Promise<void>;
  onResults(cb: (results: HandsResults) => void): void;
  send(input: { image: HTMLVideoElement | HTMLCanvasElement }): Promise<void>;
  close(): Promise<void> | void;
}

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
const GESTURE_HOLD_MS = 620;
const GESTURE_COOLDOWN_MS = 850;

function resolveMediaPipeAsset(file: string): string {
  try {
    return new URL(`mediapipe/hands/${file}`, document.baseURI).href;
  } catch {
    return `./mediapipe/hands/${file}`;
  }
}

function loadHandsScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.Hands) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[data-mp-hands="1"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('本地手势引擎加载失败')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.mpHands = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('本地手势引擎加载失败'));
    document.body.appendChild(script);
  });
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

async function openFrontCamera(mobile: boolean): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前浏览器不支持摄像头，可直接用下方数字印章点击输入');
  }
  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: mobile ? 480 : 640 },
        height: { ideal: mobile ? 360 : 480 },
      },
      audio: false,
    },
    { video: { facingMode: 'user' }, audio: false },
    { video: true, audio: false },
  ];
  let lastErr: unknown;
  for (const c of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(c);
    } catch (err) {
      lastErr = err;
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error('无法打开摄像头');
}

export interface AtticSecretLetterModalProps {
  onClose: () => void;
  onUnlockSuccess: () => void;
}

type InputMode = 'keypad' | 'gesture';
type LockStatus = 'entering' | 'wrong' | 'unlocked';

/**
 * Drifting Wax-Sealed Secret Attic Invitation Letter
 *
 * - Floats gently down onto the 1F cabin once the 3-step Winter Ritual completes.
 * - Accepts the 3-digit secret code (`5 · 1 · 4`) via:
 *     1) Tactile vintage brass click keypad (instant, zero permission friction)
 *     2) Live hand-gesture digit recognition (`5` -> `1` -> `4` via local MediaPipe Hands)
 * - Cleanly stops camera & WASM instance immediately on unlock or dismiss.
 */
export function AtticSecretLetterModal({
  onClose,
  onUnlockSuccess,
}: AtticSecretLetterModalProps) {
  const [driftedIn, setDriftedIn] = useState(false);
  const [mode, setMode] = useState<InputMode>('keypad');
  const [code, setCode] = useState<string[]>([]);
  const [status, setStatus] = useState<LockStatus>('entering');

  // Gesture recognition UI state
  const [camStage, setCamStage] = useState<'idle' | 'starting' | 'ready' | 'error'>('idle');
  const [camError, setCamError] = useState<string>('');
  const [detectedDigit, setDetectedDigit] = useState<HandDigit | null>(null);
  const [holdProgress, setHoldProgress] = useState<number>(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const codeRef = useRef<string[]>([]);
  codeRef.current = code;
  const statusRef = useRef<LockStatus>('entering');
  statusRef.current = status;
  const unlockTimerRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);
  const onUnlockRef = useRef(onUnlockSuccess);
  onUnlockRef.current = onUnlockSuccess;

  // Trigger gentle floating descent animation on mount
  useEffect(() => {
    const r = window.requestAnimationFrame(() => setDriftedIn(true));
    return () => window.cancelAnimationFrame(r);
  }, []);

  useEffect(() => {
    return () => {
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
    };
  }, []);

  // ESC dismiss (unless already unlocking)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && statusRef.current !== 'unlocked') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const appendDigit = useCallback((digitStr: string) => {
    if (statusRef.current === 'unlocked') return;
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }

    const base = statusRef.current === 'wrong' ? [] : codeRef.current;
    if (base.length >= 3) return;
    const next = [...base, digitStr];
    setCode(next);
    setStatus('entering');
    playSecretPasscodeSfx('digit');

    if (next.length === 3) {
      const entered = next.join('');
      if (entered === ATTIC_SECRET_PASSCODE) {
        setStatus('unlocked');
        statusRef.current = 'unlocked';
        playSecretPasscodeSfx('unlock');
        unlockTimerRef.current = window.setTimeout(() => {
          unlockTimerRef.current = null;
          onUnlockRef.current();
        }, 980);
      } else {
        setStatus('wrong');
        statusRef.current = 'wrong';
        playSecretPasscodeSfx('error');
        wrongTimerRef.current = window.setTimeout(() => {
          wrongTimerRef.current = null;
          setCode([]);
          setStatus('entering');
        }, 950);
      }
    }
  }, []);

  const handleBackspace = useCallback(() => {
    if (statusRef.current === 'unlocked') return;
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    setStatus('entering');
    setCode((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    if (statusRef.current === 'unlocked') return;
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    setStatus('entering');
    setCode([]);
  }, []);

  // Keyboard 0-9 / Backspace support for desktop convenience
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (statusRef.current === 'unlocked') return;
      if (/^[0-9]$/.test(e.key)) {
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, handleBackspace]);

  // Local MediaPipe Hands 5 / 1 / 4 digit recognition lifecycle (ONLY active when mode === 'gesture')
  useEffect(() => {
    if (mode !== 'gesture') {
      setCamStage('idle');
      setDetectedDigit(null);
      setHoldProgress(0);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let hands: MediaPipeHandsInstance | null = null;
    let loopTimer: number | null = null;
    let syntheticActive = false;

    const mobile = isMobileDevice();
    const captureCanvas = document.createElement('canvas');
    const captureCtx = captureCanvas.getContext('2d', { alpha: false });

    // Temporal hold & anti-repeat state
    let stableDigit: HandDigit | null = null;
    let stableSinceMs = 0;
    let missFrames = 0;
    let cooldownUntilMs = 0;

    const drawOverlay = (landmarks: HandLandmark21[] | null, digit: HandDigit | null, cw: number, ch: number) => {
      const c = canvasRef.current;
      if (!c) return;
      if (c.width !== cw || c.height !== ch) {
        c.width = cw;
        c.height = ch;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cw, ch);
      if (!landmarks || landmarks.length < 21) return;

      ctx.save();
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
      ctx.strokeStyle = digit !== null ? 'rgba(242, 212, 146, 0.92)' : 'rgba(244, 235, 220, 0.45)';
      ctx.lineWidth = Math.max(1.6, cw / 180);
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(landmarks[a].x * cw, landmarks[a].y * ch);
        ctx.lineTo(landmarks[b].x * cw, landmarks[b].y * ch);
      }
      ctx.stroke();

      for (let i = 0; i < landmarks.length; i++) {
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.fillStyle = isTip ? '#F5DC9F' : 'rgba(255, 246, 228, 0.72)';
        ctx.beginPath();
        ctx.arc(landmarks[i].x * cw, landmarks[i].y * ch, isTip ? 3.8 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const stepLandmarks = (landmarks: HandLandmark21[] | null, cw: number, ch: number, nowMs = performance.now()) => {
      if (cancelled || statusRef.current === 'unlocked') return;

      const det = detectHandDigit(landmarks, cw / Math.max(1, ch));
      drawOverlay(landmarks, det.digit, cw, ch);

      if (nowMs < cooldownUntilMs) {
        setDetectedDigit(det.digit);
        setHoldProgress(0);
        stableDigit = null;
        return;
      }

      // Only accept digits 1..5 for hand-gesture entry
      const validDigit = det.digit !== null && det.digit >= 1 && det.digit <= 5 ? det.digit : null;

      if (validDigit === null) {
        missFrames += 1;
        if (missFrames >= 3) {
          stableDigit = null;
          setDetectedDigit(null);
          setHoldProgress(0);
        }
        return;
      }

      missFrames = 0;
      setDetectedDigit(validDigit);

      if (stableDigit !== validDigit) {
        stableDigit = validDigit;
        stableSinceMs = nowMs;
        setHoldProgress(0.05);
        return;
      }

      const ratio = Math.min(1, (nowMs - stableSinceMs) / GESTURE_HOLD_MS);
      setHoldProgress(ratio);

      if (ratio >= 1) {
        appendDigit(String(validDigit));
        stableDigit = null;
        setHoldProgress(0);
        cooldownUntilMs = nowMs + GESTURE_COOLDOWN_MS;
      }
    };

    // Deterministic QA verification hook (allows headless Chrome to feed exact 5 -> 1 -> 4 landmarks!)
    const qaHook = {
      injectDigitLandmarks: (landmarks: HandLandmark21[] | null, holdMs = 700) => {
        syntheticActive = true;
        const base = performance.now();
        stepLandmarks(landmarks, 400, 300, base);
        stepLandmarks(landmarks, 400, 300, base + holdMs);
        cooldownUntilMs = 0;
      },
      resetCooldown: () => {
        cooldownUntilMs = 0;
      },
    };
    (window as unknown as Record<string, unknown>).__atticSecretGestureDebug = qaHook;

    const startCamera = async () => {
      try {
        setCamStage('starting');
        setCamError('');
        stream = await openFrontCamera(mobile);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = videoRef.current;
        if (!v) return;
        v.setAttribute('webkit-playsinline', 'true');
        v.srcObject = stream;
        await v.play();

        await loadHandsScriptOnce(resolveMediaPipeAsset('hands.js'));
        if (cancelled) return;
        if (!window.Hands) throw new Error('手势识别模块不可用');

        hands = new window.Hands({
          locateFile: (file: string) => resolveMediaPipeAsset(file),
        }) as MediaPipeHandsInstance;
        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: mobile ? 0 : 1,
          minDetectionConfidence: mobile ? 0.48 : 0.54,
          minTrackingConfidence: mobile ? 0.45 : 0.50,
        });
        hands.onResults((results: HandsResults) => {
          if (cancelled || syntheticActive) return;
          const cw = captureCanvas.width || 320;
          const ch = captureCanvas.height || 240;
          stepLandmarks(results.multiHandLandmarks?.[0] ?? null, cw, ch);
        });
        if (typeof hands.initialize === 'function') {
          await hands.initialize();
        }
        if (cancelled) return;
        setCamStage('ready');

        const intervalMs = mobile ? 85 : 50;
        const maxDim = mobile ? 288 : 384;
        const tick = async () => {
          if (cancelled) return;
          if (document.hidden || syntheticActive || statusRef.current === 'unlocked') {
            loopTimer = window.setTimeout(tick, 180);
            return;
          }
          const vid = videoRef.current;
          if (!vid || !hands || !captureCtx || vid.paused || vid.readyState < 2 || vid.videoWidth === 0) {
            loopTimer = window.setTimeout(tick, intervalMs);
            return;
          }
          const scale = Math.min(1, maxDim / Math.max(vid.videoWidth, vid.videoHeight));
          const tw = Math.max(64, Math.round(vid.videoWidth * scale));
          const th = Math.max(64, Math.round(vid.videoHeight * scale));
          if (captureCanvas.width !== tw || captureCanvas.height !== th) {
            captureCanvas.width = tw;
            captureCanvas.height = th;
          }
          captureCtx.drawImage(vid, 0, 0, tw, th);
          try {
            await hands.send({ image: captureCanvas });
          } catch {
            // Transient frame drop
          }
          loopTimer = window.setTimeout(tick, intervalMs);
        };
        loopTimer = window.setTimeout(tick, 40);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? '未授予摄像头权限，可直接在上方切换为点击输入'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? '未检测到摄像头，可切换为点击输入'
              : err instanceof Error
                ? err.message
                : '摄像头初始化失败，可切换为点击输入';
        setCamError(msg);
        setCamStage('error');
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      delete (window as unknown as Record<string, unknown>).__atticSecretGestureDebug;
      if (loopTimer !== null) window.clearTimeout(loopTimer);
      if (hands) {
        try {
          hands.close();
        } catch {
          // ignore
        }
        hands = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.srcObject = null;
      }
    };
  }, [mode, appendDigit]);

  const isUnlocked = status === 'unlocked';
  const isWrong = status === 'wrong';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="飘落的阁楼密信"
      data-attic-secret-letter="true"
      data-attic-secret-status={status}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      style={{
        background: driftedIn ? 'rgba(11, 6, 4, 0.72)' : 'rgba(11, 6, 4, 0)',
        backdropFilter: driftedIn ? 'blur(7px)' : 'blur(0px)',
        transition: 'background 560ms ease, backdrop-filter 560ms ease',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUnlocked) onClose();
      }}
    >
      {/* Drifting Vintage Cotton-Paper Letter Card */}
      <div
        className="relative w-full max-w-[430px] rounded-[4px] border shadow-[0_32px_90px_rgba(0,0,0,0.72)] overflow-hidden"
        style={{
          background:
            'linear-gradient(165deg, #f8f1e3 0%, #f1e4cd 52%, #e8d5b5 100%)',
          borderColor: 'rgba(196, 158, 96, 0.72)',
          transform: driftedIn
            ? isWrong
              ? 'translate3d(0, 0, 0) rotate(0deg) scale(1)'
              : 'translate3d(0, 0, 0) rotate(0deg) scale(1)'
            : 'translate3d(0, -110px, 0) rotate(-4.5deg) scale(0.92)',
          opacity: driftedIn ? 1 : 0,
          transition:
            'transform 920ms cubic-bezier(0.22, 1, 0.36, 1), opacity 680ms ease-out',
        }}
      >
        {/* Inner editorial double-hairline vintage border */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[7px] rounded-[2px] border"
          style={{ borderColor: 'rgba(156, 120, 68, 0.32)' }}
        />

        {/* Top Crimson Velvet Ribbon Accent Bar */}
        <div
          aria-hidden="true"
          className="h-[4px] w-full"
          style={{
            background:
              'linear-gradient(90deg, #5e1522 0%, #8b2434 32%, #d7b26d 50%, #8b2434 68%, #5e1522 100%)',
          }}
        />

        {/* Close Button */}
        {!isUnlocked && (
          <button
            type="button"
            onClick={onClose}
            aria-label="收起密信"
            className="absolute top-3.5 right-3.5 z-10 w-8 h-8 rounded-full flex items-center justify-center text-[#6e5236]/75 hover:text-[#2c190d] hover:bg-[#8a6c4c]/12 transition-colors cursor-pointer"
          >
            <X size={16} strokeWidth={1.7} />
          </button>
        )}

        <div className="relative px-6 sm:px-8 pt-6 pb-6 text-[#2a180d]">
          {/* Wax Seal Crest */}
          <div className="flex flex-col items-center text-center">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center border-2 shadow-[0_6px_16px_rgba(92,20,32,0.34)] transition-transform duration-500"
              style={{
                background: isUnlocked
                  ? 'radial-gradient(circle at 35% 32%, #e6c174 0%, #b48335 72%, #7d561b 100%)'
                  : 'radial-gradient(circle at 35% 32%, #a22d3e 0%, #6d1926 72%, #470e17 100%)',
                borderColor: isUnlocked ? '#fff2cc' : '#e2be7b',
                transform: isUnlocked ? 'scale(1.12)' : 'scale(1)',
              }}
            >
              {isUnlocked ? (
                <Sparkles size={17} className="text-[#fff9ea]" strokeWidth={1.8} />
              ) : (
                <KeyRound size={16} className="text-[#f5dc9e]" strokeWidth={1.7} />
              )}
            </div>

            <div className="mt-2.5 font-cinzel text-[9.5px] tracking-[0.28em] uppercase text-[#7d2431]">
              Secret Invitation · 飘落自阁楼的密信
            </div>
            <h3 className="mt-1 font-editorial italic text-[24px] leading-tight text-[#25150c]">
              {isUnlocked ? '阁楼之门已为你开启' : '通往秘密阁楼的暗号'}
            </h3>
            <p className="mt-2 text-[12px] leading-[1.7] text-[#573d28] max-w-[330px]">
              {isUnlocked
                ? '暗号吻合，暖灯与私人回忆正在上方等候，马上为你撕开阁楼的圣诞礼纸…'
                : '壁炉火暖，小熊安睡，书桌灯影摇曳。请依次输入三枚专属数字，或开启手势对镜头比出数字，即可推开阁楼的门。'}
            </p>
          </div>

          {/* Three Vintage Wax-Stamp Passcode Slots */}
          <div
            className="mt-5 flex items-center justify-center gap-3.5"
            style={{
              animation: isWrong ? 'editorial-shake 360ms ease-in-out' : undefined,
            }}
          >
            {[0, 1, 2].map((idx) => {
              const val = code[idx];
              const isCurrent = !isUnlocked && !isWrong && code.length === idx;
              return (
                <div
                  key={idx}
                  data-passcode-slot={idx}
                  className="relative w-[56px] h-[62px] rounded-[4px] border-2 flex flex-col items-center justify-center transition-all duration-300 shadow-inner"
                  style={{
                    backgroundColor: isUnlocked
                      ? 'rgba(218, 178, 102, 0.24)'
                      : isWrong
                        ? 'rgba(154, 38, 52, 0.14)'
                        : val
                          ? 'rgba(130, 32, 46, 0.10)'
                          : 'rgba(255, 251, 242, 0.65)',
                    borderColor: isUnlocked
                      ? '#c6933d'
                      : isWrong
                        ? '#a82c3a'
                        : isCurrent
                          ? '#8c2434'
                          : val
                            ? 'rgba(164, 126, 70, 0.72)'
                            : 'rgba(164, 126, 70, 0.36)',
                    boxShadow: isCurrent
                      ? '0 0 0 3px rgba(140, 36, 52, 0.14)'
                      : isUnlocked
                        ? '0 0 18px rgba(214, 168, 82, 0.42)'
                        : undefined,
                  }}
                >
                  <span
                    className={`font-cinzel text-[24px] leading-none transition-all duration-200 ${
                      val ? 'scale-100 opacity-100' : 'scale-75 opacity-25'
                    }`}
                    style={{ color: isUnlocked ? '#8d5b13' : '#6f1b28' }}
                  >
                    {val ?? '·'}
                  </span>
                  <span className="mt-1 font-cinzel text-[8px] tracking-[0.18em] text-[#8a6a47]/70">
                    0{idx + 1}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Feedback Line */}
          <div className="mt-2.5 h-[18px] text-center text-[11px] tracking-[0.1em]">
            {isWrong ? (
              <span className="text-[#9e2534]">暗号似乎差了一点，请再试一次</span>
            ) : isUnlocked ? (
              <span className="text-[#8d5b13] font-medium">✦ 暗号吻合 · 正在前往秘密阁楼 ✦</span>
            ) : mode === 'gesture' ? (
              <span className="text-[#6d4f34]">
                对准镜头稳定比出每个数字约 0.6 秒自动填入
              </span>
            ) : (
              <span className="text-[#7d5e41]/80">点击下方印章数字，或切换摄像头手势输入</span>
            )}
          </div>

          {/* Mode Switcher: Click Keypad <-> Hand Gesture (5 / 1 / 4) */}
          {!isUnlocked && (
            <div
              className="mt-3.5 grid grid-cols-2 p-1 rounded-[4px] border"
              style={{
                backgroundColor: 'rgba(138, 108, 76, 0.10)',
                borderColor: 'rgba(156, 120, 68, 0.28)',
              }}
            >
              <button
                type="button"
                data-secret-mode="keypad"
                onClick={() => setMode('keypad')}
                className={`py-1.5 px-2.5 rounded-[3px] text-[11.5px] tracking-[0.1em] inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'keypad'
                    ? 'bg-[#6f1b28] text-[#f8eedb] shadow-sm'
                    : 'text-[#5b3f28] hover:text-[#2a180d]'
                }`}
              >
                <KeyRound size={12.5} strokeWidth={1.7} />
                <span>点击输入</span>
              </button>
              <button
                type="button"
                data-secret-mode="gesture"
                onClick={() => setMode('gesture')}
                className={`py-1.5 px-2.5 rounded-[3px] text-[11.5px] tracking-[0.1em] inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'gesture'
                    ? 'bg-[#1d4b33] text-[#f8eedb] shadow-sm'
                    : 'text-[#5b3f28] hover:text-[#2a180d]'
                }`}
              >
                <Hand size={12.5} strokeWidth={1.7} />
                <span>手势比划数字</span>
              </button>
            </div>
          )}

          {/* MODE A: Vintage Brass Click Keypad */}
          {!isUnlocked && mode === 'keypad' && (
            <div className="mt-4">
              <div className="grid grid-cols-5 gap-2">
                {KEYPAD_DIGITS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    data-keypad-digit={d}
                    onClick={() => appendDigit(d)}
                    className="h-[44px] rounded-[3px] border font-cinzel text-[16px] text-[#2a180d] bg-[#fdf8ee]/80 hover:bg-[#7d2431] hover:text-[#faf1df] hover:border-[#7d2431] active:scale-95 transition-all cursor-pointer shadow-[0_2px_6px_rgba(72,44,20,0.08)]"
                    style={{ borderColor: 'rgba(164, 126, 70, 0.44)' }}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#6d4f34]">
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] hover:bg-[#8a6c4c]/12 transition-colors cursor-pointer"
                >
                  <RotateCcw size={11.5} strokeWidth={1.7} />
                  <span>清空重输</span>
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] hover:bg-[#8a6c4c]/12 transition-colors cursor-pointer"
                >
                  <Delete size={12} strokeWidth={1.7} />
                  <span>退格</span>
                </button>
              </div>
            </div>
          )}

          {/* MODE B: Local MediaPipe Hand-Digit Gesture Recognition (5 / 1 / 4) */}
          {!isUnlocked && mode === 'gesture' && (
            <div className="mt-4 space-y-2.5">
              <div
                className="relative w-full aspect-[4/3] rounded-[4px] overflow-hidden border bg-[#19100b] shadow-inner"
                style={{ borderColor: 'rgba(164, 126, 70, 0.55)' }}
              >
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                  style={{ transform: 'scaleX(-1)' }}
                />
                <canvas
                  ref={canvasRef}
                  className="pointer-events-none absolute inset-0 w-full h-full"
                />

                {/* Loading / Error State Overlay */}
                {camStage !== 'ready' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center bg-[#180e0a]/88 text-[#f3e6cf]">
                    <Camera size={22} className="text-[#e3c07d] mb-2 opacity-85" strokeWidth={1.6} />
                    {camStage === 'error' ? (
                      <>
                        <p className="text-[12px] leading-relaxed text-[#f2c4c4]">{camError}</p>
                        <button
                          type="button"
                          onClick={() => setMode('keypad')}
                          className="mt-3 px-3.5 py-1.5 rounded-[3px] border border-[#e3c07d]/50 text-[11px] tracking-[0.12em] text-[#f5e7cf] hover:bg-[#e3c07d]/15 cursor-pointer"
                        >
                          切换点击输入
                        </button>
                      </>
                    ) : (
                      <p className="text-[12px] tracking-[0.1em] text-[#f3e6cf]/85">
                        正在唤醒摄像头与本地手势识别…
                      </p>
                    )}
                  </div>
                )}

                {/* Live Detected Digit Badge & Hold Progress Bar */}
                {camStage === 'ready' && (
                  <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-[#160d09]/78 border border-[#e3c07d]/40 backdrop-blur-sm">
                    <div className="flex items-center gap-2 text-[11px] text-[#f6ebd8]">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          backgroundColor: detectedDigit !== null ? '#f1cf82' : 'rgba(255,255,255,0.3)',
                          boxShadow: detectedDigit !== null ? '0 0 8px #f1cf82' : 'none',
                        }}
                      />
                      <span>
                        {detectedDigit !== null ? `识别到数字：${detectedDigit}` : '请向镜头比出数字手势'}
                      </span>
                    </div>
                    <div className="w-16 h-1.5 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full bg-[#efc97a] transition-[width] duration-75"
                        style={{ width: `${Math.round(holdProgress * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#6d4f34]">
                <span>向镜头比出 1–5 手指数字（比 4 时收起拇指）</span>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] hover:bg-[#8a6c4c]/12 cursor-pointer"
                >
                  <Delete size={11.5} strokeWidth={1.7} />
                  <span>退格</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes editorial-shake {
          0%, 100% { transform: translateX(0); }
          22% { transform: translateX(-7px); }
          48% { transform: translateX(6px); }
          74% { transform: translateX(-4px); }
        }
      `}</style>
    </div>
  );
}
