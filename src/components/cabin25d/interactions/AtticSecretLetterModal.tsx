import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Delete, X } from 'lucide-react';
import type { HandLandmark21 } from '../cabinGestureTypes';
import {
  ATTIC_SECRET_PASSCODE,
  detectHandDigit,
  playSecretPasscodeSfx,
  type HandDigit,
} from '../../../utils/atticSecretVault';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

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
    throw new Error('当前浏览器暂不支持摄像头，可改用活字键入');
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

/** Whisper-subtle fine archival cotton-rag grain overlay */
function ArchivalPaperGrain({ filterId }: { filterId: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.09] mix-blend-multiply"
    >
      <defs>
        <filter id={filterId} x="0%" y="0%" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.92"
            numOctaves="3"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0.12" />
        </filter>
      </defs>
      <rect width="100%" height="100%" filter={`url(#${filterId})`} />
    </svg>
  );
}

export interface AtticSecretLetterModalProps {
  onClose: () => void;
  onUnlockSuccess: () => void;
}

type InputMode = 'gesture' | 'keypad';
type LockStatus = 'entering' | 'wrong' | 'unlocked';

/**
 * Editorial Magazine Luxury Stationery — Hidden Attic Secret Passcode Letter
 *
 * Opened only after the user clicks the wax-sealed envelope that dropped from the 1F cabin
 * ceiling onto the floor rug. Styled in Vintage Noel's quiet magazine editorial grammar:
 * archival cream cotton stock, hairline champagne rules, Cormorant Garamond italic masthead,
 * Cinzel micro-tracking metadata, Leica contact-sheet gesture viewfinder (default), and a
 * crisp letterpress numeral grid fallback.
 */
export function AtticSecretLetterModal({
  onClose,
  onUnlockSuccess,
}: AtticSecretLetterModalProps) {
  // Default directly to hand-gesture digit recognition (`5 · 1 · 4`)
  const [mode, setMode] = useState<InputMode>('gesture');
  const [code, setCode] = useState<string[]>([]);
  const [status, setStatus] = useState<LockStatus>('entering');

  // Gesture recognition state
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

  // Play crisp stationery unfold sound when picked up from the cabin floor
  useEffect(() => {
    playCozyInteractionSfx('letter-unfold', undefined, 1.03);
    return () => {
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
    };
  }, []);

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
      if (next.join('') === ATTIC_SECRET_PASSCODE) {
        setStatus('unlocked');
        statusRef.current = 'unlocked';
        playSecretPasscodeSfx('unlock');
        unlockTimerRef.current = window.setTimeout(() => {
          unlockTimerRef.current = null;
          onUnlockRef.current();
        }, 940);
      } else {
        setStatus('wrong');
        statusRef.current = 'wrong';
        playSecretPasscodeSfx('error');
        wrongTimerRef.current = window.setTimeout(() => {
          wrongTimerRef.current = null;
          setCode([]);
          setStatus('entering');
        }, 900);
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

  // Local MediaPipe Hands 5 / 1 / 4 digit recognition (auto-starts in default gesture mode)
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

    let stableDigit: HandDigit | null = null;
    let stableSinceMs = 0;
    let missFrames = 0;
    let cooldownUntilMs = 0;

    const drawOverlay = (
      landmarks: HandLandmark21[] | null,
      digit: HandDigit | null,
      cw: number,
      ch: number
    ) => {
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
      ctx.strokeStyle = digit !== null ? 'rgba(232, 200, 138, 0.88)' : 'rgba(246, 240, 228, 0.36)';
      ctx.lineWidth = Math.max(1.3, cw / 210);
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(landmarks[a].x * cw, landmarks[a].y * ch);
        ctx.lineTo(landmarks[b].x * cw, landmarks[b].y * ch);
      }
      ctx.stroke();

      for (let i = 0; i < landmarks.length; i++) {
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.fillStyle = isTip ? '#edd29a' : 'rgba(255, 249, 236, 0.68)';
        ctx.beginPath();
        ctx.arc(landmarks[i].x * cw, landmarks[i].y * ch, isTip ? 3.2 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const stepLandmarks = (
      landmarks: HandLandmark21[] | null,
      cw: number,
      ch: number,
      nowMs = performance.now()
    ) => {
      if (cancelled || statusRef.current === 'unlocked') return;

      const det = detectHandDigit(landmarks, cw / Math.max(1, ch));
      drawOverlay(landmarks, det.digit, cw, ch);

      if (nowMs < cooldownUntilMs) {
        setDetectedDigit(det.digit);
        setHoldProgress(0);
        stableDigit = null;
        return;
      }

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
        setHoldProgress(0.06);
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
        if (!window.Hands) throw new Error('手势引擎不可用');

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
            // ignore transient frame error
          }
          loopTimer = window.setTimeout(tick, intervalMs);
        };
        loopTimer = window.setTimeout(tick, 40);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? '未开启摄像头权限'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? '未检测到摄像头'
              : err instanceof Error
                ? err.message
                : '摄像头暂不可用';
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
      aria-label="冬夜阁楼密笺"
      data-attic-secret-letter="true"
      data-attic-secret-stage="letter"
      data-attic-secret-mode={mode}
      data-attic-secret-status={status}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 42%, rgba(22, 14, 10, 0.56) 0%, rgba(7, 4, 3, 0.84) 100%)',
        backdropFilter: 'blur(8px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUnlocked) onClose();
      }}
    >
      <article
        className="editorial-stationery-card relative w-full max-w-[408px] rounded-[2px] border shadow-[0_38px_100px_rgba(0,0,0,0.78)] overflow-hidden animate-editorial-letter-unfold"
        style={{ borderColor: 'rgba(170, 140, 96, 0.52)' }}
      >
        {/* Whisper-fine archival museum cotton-rag grain */}
        <ArchivalPaperGrain filterId="attic-editorial-grain" />

        {/* Architectural Hairline Inset Frame */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[9px] border"
          style={{ borderColor: 'rgba(154, 121, 74, 0.24)' }}
        />

        {/* Editorial Masthead Bar */}
        <header
          className="relative z-10 flex items-center justify-between px-7 sm:px-8 pt-5 pb-3.5 border-b"
          style={{ borderColor: 'rgba(154, 121, 74, 0.20)' }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-4 h-4 rounded-full flex items-center justify-center border shrink-0 transition-all duration-500"
              style={{
                background: isUnlocked
                  ? 'radial-gradient(circle at 35% 30%, #e0b868 0%, #9f722c 100%)'
                  : 'radial-gradient(circle at 35% 30%, #982b3b 0%, #5b1420 100%)',
                borderColor: 'rgba(232, 198, 134, 0.55)',
              }}
              aria-hidden="true"
            >
              <span className="text-[7px] text-[#f9ebd0] leading-none">✦</span>
            </span>
            <span className="font-cinzel text-[8.5px] tracking-[0.28em] uppercase text-[#7f6342]">
              No. 0514 · Private Dispatch
            </span>
          </div>

          {!isUnlocked && (
            <button
              type="button"
              onClick={onClose}
              aria-label="折回信笺"
              className="p-1 -mr-1 text-[#7d6245]/75 hover:text-[#1f130c] transition-colors cursor-pointer"
            >
              <X size={15} strokeWidth={1.4} />
            </button>
          )}
        </header>

        <div className="relative z-10 px-7 sm:px-9 pt-6 pb-6 text-[#1f140d]">
          {/* Editorial Magazine Typography Lockup */}
          <div className="text-center">
            <h3 className="font-editorial italic font-normal text-[33px] sm:text-[36px] leading-[1.04] tracking-[0.02em] text-[#1c120b]">
              {isUnlocked ? 'Upstairs Awaits' : 'The Secret Attic'}
            </h3>
            <div className="mt-2.5 flex items-center justify-center gap-3">
              <span className="w-7 h-px bg-[#9a794a]/35" aria-hidden="true" />
              <span className="text-[11px] font-light tracking-[0.34em] text-[#6d5239]">
                {isUnlocked ? '阁 楼 密 笺 已 启' : '冬 夜 阁 楼 密 笺'}
              </span>
              <span className="w-7 h-px bg-[#9a794a]/35" aria-hidden="true" />
            </div>
          </div>

          {/* Architectural Three-Column Passcode Display */}
          <div
            className="mt-6 flex items-center justify-center"
            style={{
              animation: isWrong ? 'editorial-shake 360ms ease-in-out' : undefined,
            }}
          >
            {[0, 1, 2].map((idx) => {
              const val = code[idx];
              const isCurrent = !isUnlocked && !isWrong && code.length === idx;
              return (
                <div key={idx} className="flex items-center">
                  {idx > 0 && (
                    <span
                      aria-hidden="true"
                      className="mx-3.5 w-px h-7 bg-[#9a794a]/24"
                    />
                  )}
                  <div
                    data-passcode-slot={idx}
                    className="relative w-[54px] h-[54px] flex items-center justify-center border-b transition-colors duration-300"
                    style={{
                      borderColor: isUnlocked
                        ? '#a47426'
                        : isWrong
                          ? '#9a2433'
                          : isCurrent
                            ? '#6d1c28'
                            : val
                              ? 'rgba(128, 96, 56, 0.55)'
                              : 'rgba(154, 121, 74, 0.28)',
                    }}
                  >
                    <span
                      className={`font-editorial font-light text-[38px] leading-none transition-all duration-200 ${
                        val ? 'scale-100 opacity-100' : 'scale-75 opacity-20'
                      }`}
                      style={{
                        color: isUnlocked ? '#8d5d14' : isWrong ? '#9a2433' : '#26140c',
                      }}
                    >
                      {val ?? '·'}
                    </span>
                    {isCurrent && (
                      <span
                        aria-hidden="true"
                        className="absolute -bottom-[1.5px] inset-x-2 h-[1.5px] bg-[#6d1c28] animate-pulse"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quiet Editorial Caption Line */}
          <p className="mt-3 h-[18px] text-center text-[11px] font-light tracking-[0.14em]">
            {isWrong ? (
              <span className="text-[#9a2433]">暗号有误，请再试一次</span>
            ) : isUnlocked ? (
              <span className="text-[#8a5b14]">✦ 暗号已契合 · 正在拉开阁楼礼物纸 ✦</span>
            ) : mode === 'gesture' ? (
              <span className="text-[#785e43]">向镜头比出数字，停顿片刻即自动落笔</span>
            ) : (
              <span className="text-[#785e43]">轻点下方铅字，依次填入三位数字</span>
            )}
          </p>

          {/* MODE A (DEFAULT): Editorial Contact-Sheet Hand-Gesture Frame */}
          {!isUnlocked && mode === 'gesture' && (
            <div className="mt-5">
              <div
                className="p-2 border bg-[#f1eadc]/80"
                style={{ borderColor: 'rgba(154, 121, 74, 0.28)' }}
              >
                <div className="relative w-full aspect-[4/3] overflow-hidden bg-[#17100b]">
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

                  {/* Subtle Leica / Editorial Corner Crop Hairlines */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2.5 left-2.5 w-3 h-3 border-t border-l border-[#e6c88a]/55"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2.5 right-2.5 w-3 h-3 border-t border-r border-[#e6c88a]/55"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2.5 left-2.5 w-3 h-3 border-b border-l border-[#e6c88a]/55"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2.5 right-2.5 w-3 h-3 border-b border-r border-[#e6c88a]/55"
                  />

                  {camStage !== 'ready' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center bg-[#160f0a]/90 text-[#f3ead9]">
                      <Camera
                        size={17}
                        className="text-[#d9b87a] mb-2.5 opacity-80"
                        strokeWidth={1.3}
                      />
                      {camStage === 'error' ? (
                        <>
                          <p className="text-[11.5px] font-light tracking-[0.1em] text-[#ecd0cf]">
                            {camError}
                          </p>
                          <button
                            type="button"
                            onClick={() => setMode('keypad')}
                            className="mt-3 font-cinzel text-[10px] tracking-[0.22em] uppercase text-[#e7ca8e] border-b border-[#e7ca8e]/55 pb-0.5 hover:text-white cursor-pointer"
                          >
                            Switch to Keypad · 改用键入
                          </button>
                        </>
                      ) : (
                        <p className="text-[11px] font-light tracking-[0.14em] text-[#efe5d2]/78">
                          正在开启镜头与手势识别…
                        </p>
                      )}
                    </div>
                  )}

                  {camStage === 'ready' && (
                    <>
                      <div className="pointer-events-none absolute left-3 top-2.5 font-cinzel text-[8px] tracking-[0.24em] uppercase text-[#f4e4c2]/75">
                        Fig. 01 · Gesture
                      </div>
                      {detectedDigit !== null && (
                        <div className="pointer-events-none absolute right-3.5 bottom-3 font-editorial italic text-[32px] leading-none text-[#f4da9b] drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                          {detectedDigit}
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/12">
                        <div
                          className="h-full bg-[#e6c37a] transition-[width] duration-75"
                          style={{ width: `${Math.round(holdProgress * 100)}%` }}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* MODE B: Architectural Letterpress Hairline Grid Keypad */}
          {!isUnlocked && mode === 'keypad' && (
            <div className="mt-5">
              <div
                className="grid grid-cols-5 border-t border-l"
                style={{ borderColor: 'rgba(154, 121, 74, 0.28)' }}
              >
                {KEYPAD_DIGITS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    data-keypad-digit={d}
                    onClick={() => appendDigit(d)}
                    className="h-[48px] border-r border-b font-editorial font-light text-[25px] text-[#26160d] hover:bg-[#24150e] hover:text-[#f8f3e9] active:bg-[#6c1d28] active:text-[#f8f3e9] transition-colors duration-200 cursor-pointer flex items-center justify-center"
                    style={{ borderColor: 'rgba(154, 121, 74, 0.28)' }}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quiet Editorial Magazine Colophon Footer */}
          {!isUnlocked && (
            <footer
              className="mt-6 pt-3.5 border-t flex items-center justify-between"
              style={{ borderColor: 'rgba(154, 121, 74, 0.20)' }}
            >
              <button
                type="button"
                data-secret-mode={mode === 'gesture' ? 'keypad' : 'gesture'}
                onClick={() => setMode((m) => (m === 'gesture' ? 'keypad' : 'gesture'))}
                className="editorial-link inline-flex items-baseline gap-2 text-[#5c432c] hover:text-[#1f130c] transition-colors cursor-pointer"
              >
                <span className="font-cinzel text-[8.5px] tracking-[0.22em] uppercase text-[#937146]">
                  {mode === 'gesture' ? 'Manual' : 'Camera'}
                </span>
                <span className="text-[11.5px] font-light tracking-[0.12em]">
                  {mode === 'gesture' ? '改用数字键入' : '切回手势比划'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleBackspace}
                disabled={code.length === 0}
                className="inline-flex items-center gap-1.5 text-[11px] font-light tracking-[0.14em] text-[#7a6045] hover:text-[#1f130c] disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-default"
              >
                <Delete size={12} strokeWidth={1.4} />
                <span>退格</span>
              </button>
            </footer>
          )}
        </div>
      </article>

      <style>{`
        @keyframes editorial-shake {
          0%, 100% { transform: translateX(0); }
          22% { transform: translateX(-6px); }
          48% { transform: translateX(5px); }
          74% { transform: translateX(-3px); }
        }
      `}</style>
    </div>
  );
}
