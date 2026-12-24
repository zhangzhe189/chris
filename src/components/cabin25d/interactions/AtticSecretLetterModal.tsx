import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Delete, Hand, KeyRound, Sparkles, X } from 'lucide-react';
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
    throw new Error('当前浏览器暂不支持摄像头，可点击下方改用数字轻点');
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

/** Subtle SVG fractal-noise cotton-fiber overlay giving real tactile handmade paper grain */
function CottonPaperFiberOverlay({ filterId }: { filterId: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.17] mix-blend-multiply"
    >
      <defs>
        <filter id={filterId} x="0%" y="0%" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.82"
            numOctaves="4"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0.18" />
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

type EnvelopeStage = 'drifting' | 'unsealing' | 'letter';
type InputMode = 'gesture' | 'keypad';
type LockStatus = 'entering' | 'wrong' | 'unlocked';

/**
 * Drifting Wax-Sealed Envelope -> Minimalist Cotton-Paper Secret Passcode Note
 *
 * Beat 1 (`drifting`): A real wax-sealed cotton-rag envelope floats gently down along an S-curve
 *   from the upper cabin with warm floating stardust motes.
 * Beat 2 (`unsealing`): The crimson wax seal gleams and the triangular envelope flap opens cleanly.
 * Beat 3 (`letter`): A serene, tactile handmade cotton-paper card rises out — defaulting directly
 *   to live MediaPipe hand-gesture digit recognition (`5 · 1 · 4`), with an understated one-tap
 *   fallback to letterpress click numerals.
 */
export function AtticSecretLetterModal({
  onClose,
  onUnlockSuccess,
}: AtticSecretLetterModalProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const [stage, setStage] = useState<EnvelopeStage>(prefersReducedMotion ? 'letter' : 'drifting');
  // Default to hand-gesture digit input as requested!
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

  // Orchestrate Beat 1 (drifting envelope) -> Beat 2 (3D flap unsealing) -> Beat 3 (cotton letter)
  useEffect(() => {
    if (prefersReducedMotion) return;
    const tUnseal = window.setTimeout(() => {
      setStage((cur) => {
        if (cur !== 'drifting') return cur;
        playCozyInteractionSfx('letter-unseal', undefined, 1.04);
        return 'unsealing';
      });
    }, 1360);
    const tLetter = window.setTimeout(() => {
      setStage((cur) => {
        if (cur === 'letter') return cur;
        playCozyInteractionSfx('letter-unfold', undefined, 1.02);
        return 'letter';
      });
    }, 1960);
    return () => {
      window.clearTimeout(tUnseal);
      window.clearTimeout(tLetter);
    };
  }, [prefersReducedMotion]);

  const handleTapEnvelope = useCallback(() => {
    if (stage === 'drifting') {
      playCozyInteractionSfx('letter-unseal', undefined, 1.04);
      setStage('unsealing');
      window.setTimeout(() => {
        playCozyInteractionSfx('letter-unfold', undefined, 1.02);
        setStage('letter');
      }, 420);
    } else if (stage === 'unsealing') {
      playCozyInteractionSfx('letter-unfold', undefined, 1.02);
      setStage('letter');
    }
  }, [stage]);

  useEffect(() => {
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
        }, 980);
      } else {
        setStatus('wrong');
        statusRef.current = 'wrong';
        playSecretPasscodeSfx('error');
        wrongTimerRef.current = window.setTimeout(() => {
          wrongTimerRef.current = null;
          setCode([]);
          setStatus('entering');
        }, 920);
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
    if (stage !== 'letter') return;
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
  }, [stage, appendDigit, handleBackspace]);

  // Local MediaPipe Hands 5 / 1 / 4 digit recognition (auto-starts once the letter unfolds!)
  useEffect(() => {
    if (stage !== 'letter' || mode !== 'gesture') {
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
      ctx.strokeStyle = digit !== null ? 'rgba(244, 214, 148, 0.90)' : 'rgba(245, 236, 220, 0.42)';
      ctx.lineWidth = Math.max(1.5, cw / 190);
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
        ctx.arc(landmarks[i].x * cw, landmarks[i].y * ch, isTip ? 3.6 : 1.9, 0, Math.PI * 2);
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
  }, [stage, mode, appendDigit]);

  const isUnlocked = status === 'unlocked';
  const isWrong = status === 'wrong';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="飘落的阁楼密信"
      data-attic-secret-letter="true"
      data-attic-secret-stage={stage}
      data-attic-secret-mode={mode}
      data-attic-secret-status={status}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-vintage-backdrop"
      style={{
        background:
          'radial-gradient(ellipse at 50% 42%, rgba(26, 15, 10, 0.56) 0%, rgba(9, 5, 3, 0.82) 100%)',
        backdropFilter: 'blur(7px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUnlocked) onClose();
      }}
    >
      {/* =====================================================================
          BEAT 1 & 2: DRIFTING WAX-SEALED COTTON ENVELOPE (S-curve float-down)
         ===================================================================== */}
      {stage !== 'letter' && (
        <div
          className="relative flex flex-col items-center animate-envelope-drift"
          style={{ perspective: '900px' }}
        >
          {/* Subtle warm golden motes drifting softly around the descending envelope */}
          <div aria-hidden="true" className="pointer-events-none absolute -inset-12">
            {[
              { l: '12%', t: '18%', d: '0ms' },
              { l: '84%', t: '14%', d: '260ms' },
              { l: '22%', t: '82%', d: '480ms' },
              { l: '78%', t: '76%', d: '180ms' },
            ].map((m, i) => (
              <span
                key={i}
                className="absolute w-1.5 h-1.5 rounded-full bg-[#f4d799] animate-vintage-mote"
                style={{
                  left: m.l,
                  top: m.t,
                  animationDelay: m.d,
                  boxShadow: '0 0 10px rgba(244, 215, 153, 0.85)',
                }}
              />
            ))}
          </div>

          <button
            type="button"
            data-attic-drifting-envelope="true"
            onClick={handleTapEnvelope}
            className="handmade-cotton-paper relative w-[296px] sm:w-[336px] h-[192px] sm:h-[214px] rounded-[3px] border shadow-[0_32px_84px_rgba(0,0,0,0.72)] cursor-pointer focus:outline-none overflow-visible"
            style={{ borderColor: 'rgba(176, 138, 84, 0.62)' }}
            aria-label="启封飘落的秘密信封"
          >
            <div className="absolute inset-0 overflow-hidden rounded-[3px]">
              <CottonPaperFiberOverlay filterId="attic-env-fiber" />
              {/* Inner envelope diagonal paper folds */}
              <svg
                aria-hidden="true"
                viewBox="0 0 336 214"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 w-full h-full"
                fill="none"
              >
                <path
                  d="M2 212 L132 108 M334 212 L204 108"
                  stroke="rgba(130, 96, 58, 0.22)"
                  strokeWidth="1.1"
                />
                <path
                  d="M12 12 H324 V202 H12 Z"
                  stroke="rgba(164, 126, 70, 0.22)"
                  strokeWidth="0.9"
                />
              </svg>
            </div>

            {/* 3D Animated Top Triangular Envelope Flap */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[58%] origin-top"
              style={{
                transformStyle: 'preserve-3d',
                transform: stage === 'unsealing' ? 'rotateX(-162deg)' : 'rotateX(0deg)',
                transition: 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <svg
                viewBox="0 0 336 124"
                preserveAspectRatio="none"
                className="w-full h-full drop-shadow-[0_6px_12px_rgba(48,26,12,0.22)]"
              >
                <path
                  d="M1 1 L168 118 L335 1 Z"
                  fill="#efe3cc"
                  stroke="rgba(160, 122, 70, 0.45)"
                  strokeWidth="1.2"
                />
              </svg>
            </div>

            {/* Embossed Burgundy Wax Seal Resting at Flap Tip */}
            <div
              className="absolute left-1/2 top-[53%] -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border flex items-center justify-center shadow-[0_8px_20px_rgba(68,14,22,0.52)] transition-all duration-400"
              style={{
                background:
                  'radial-gradient(circle at 34% 30%, #a52e3f 0%, #6d1926 70%, #440d16 100%)',
                borderColor: 'rgba(235, 202, 138, 0.56)',
                opacity: stage === 'unsealing' ? 0 : 1,
                transform:
                  stage === 'unsealing'
                    ? 'translate(-50%, -50%) scale(0.72)'
                    : 'translate(-50%, -50%) scale(1)',
              }}
            >
              <span className="font-cinzel text-[15px] text-[#f7e2b6]">✦</span>
            </div>

            {/* Minimal Handwritten Label on Lower Envelope */}
            <div className="pointer-events-none absolute inset-x-0 bottom-5 text-center">
              <div className="font-calligraphy text-[20px] tracking-[0.14em] text-[#4c2e1c]/88">
                给特别的你
              </div>
              <div className="mt-0.5 font-editorial italic text-[11px] tracking-[0.18em] text-[#836243]/80">
                {stage === 'unsealing' ? 'Unsealing…' : 'A Note from Upstairs'}
              </div>
            </div>
          </button>
        </div>
      )}

      {/* =====================================================================
          BEAT 3: MINIMALIST HANDMADE COTTON-PAPER PASSCODE LETTER
         ===================================================================== */}
      {stage === 'letter' && (
        <article
          className="handmade-cotton-paper relative w-full max-w-[388px] rounded-[3px] border shadow-[0_34px_92px_rgba(0,0,0,0.74)] overflow-hidden animate-secret-letter-rise"
          style={{ borderColor: 'rgba(178, 140, 86, 0.66)' }}
        >
          {/* Real handmade cotton paper fiber texture */}
          <CottonPaperFiberOverlay filterId="attic-letter-fiber" />

          {/* Delicate double-hairline stationery frame + corner flourishes */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[8px] rounded-[2px] border"
            style={{ borderColor: 'rgba(154, 118, 68, 0.28)' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[11px] rounded-[1px] border"
            style={{ borderColor: 'rgba(154, 118, 68, 0.12)' }}
          />

          {/* Quiet Close Button */}
          {!isUnlocked && (
            <button
              type="button"
              onClick={onClose}
              aria-label="收起密信"
              className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full flex items-center justify-center text-[#75573a]/70 hover:text-[#2a180d] hover:bg-[#8a6c4c]/10 transition-colors cursor-pointer"
            >
              <X size={15} strokeWidth={1.6} />
            </button>
          )}

          <div className="relative z-10 px-7 sm:px-8 pt-6 pb-6 text-[#2a180d]">
            {/* Minimalist Wax Seal & Calligraphic Header */}
            <div className="flex flex-col items-center text-center">
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center border shadow-[0_5px_14px_rgba(88,20,30,0.34)] transition-all duration-500"
                style={{
                  background: isUnlocked
                    ? 'radial-gradient(circle at 34% 30%, #e6c174 0%, #b58436 72%, #7d561b 100%)'
                    : 'radial-gradient(circle at 34% 30%, #a22d3e 0%, #6d1926 72%, #470e17 100%)',
                  borderColor: isUnlocked ? '#fff2cc' : 'rgba(232, 198, 134, 0.62)',
                  transform: isUnlocked ? 'scale(1.12)' : 'scale(1)',
                }}
              >
                {isUnlocked ? (
                  <Sparkles size={15} className="text-[#fff9ea]" strokeWidth={1.8} />
                ) : (
                  <span className="font-cinzel text-[13px] text-[#f6dfae]">✦</span>
                )}
              </div>

              <h3 className="mt-2.5 font-calligraphy text-[30px] sm:text-[32px] leading-none tracking-[0.12em] text-[#28160c]">
                {isUnlocked ? '阁楼已启' : '阁楼暗号'}
              </h3>
              <p className="mt-1 font-editorial italic text-[13px] tracking-[0.14em] text-[#7c5c3e]">
                {isUnlocked ? 'Opening the Hidden Attic…' : 'Whisper Three Numbers'}
              </p>
            </div>

            {/* Minimalist Ink-on-Paper Three-Digit Underline Slots */}
            <div
              className="mt-5 flex items-center justify-center gap-5"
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
                    className="relative w-[48px] h-[52px] flex items-center justify-center border-b-[1.5px] transition-all duration-300"
                    style={{
                      borderColor: isUnlocked
                        ? '#b8832c'
                        : isWrong
                          ? '#a42b3a'
                          : isCurrent
                            ? '#7d202e'
                            : val
                              ? 'rgba(138, 102, 58, 0.72)'
                              : 'rgba(146, 114, 74, 0.34)',
                    }}
                  >
                    <span
                      className={`font-editorial text-[34px] leading-none transition-all duration-200 ${
                        val ? 'scale-100 opacity-100' : 'scale-75 opacity-22'
                      }`}
                      style={{
                        color: isUnlocked ? '#8d5b13' : isWrong ? '#9e2534' : '#4a1720',
                      }}
                    >
                      {val ?? '·'}
                    </span>
                    {isCurrent && (
                      <span
                        aria-hidden="true"
                        className="absolute -bottom-[2px] inset-x-1 h-[2px] bg-[#7d202e] animate-pulse rounded-full"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Single Quiet Whisper Feedback Line */}
            <div className="mt-2.5 h-[18px] text-center text-[11.5px] tracking-[0.1em]">
              {isWrong ? (
                <span className="text-[#9e2534]">暗号差了一点，再试一次</span>
              ) : isUnlocked ? (
                <span className="text-[#8a5812]">✦ 正在为你拉开阁楼暗门 ✦</span>
              ) : mode === 'gesture' ? (
                <span className="text-[#6f5236]">向镜头比出数字，保持片刻即自动落笔</span>
              ) : (
                <span className="text-[#6f5236]">轻点下方铅字，依次填入三枚数字</span>
              )}
            </div>

            {/* MODE A (DEFAULT): Refined Vintage-Framed Hand-Gesture Viewfinder */}
            {!isUnlocked && mode === 'gesture' && (
              <div className="mt-4">
                <div
                  className="relative w-full aspect-[4/3] rounded-[3px] overflow-hidden border bg-[#19100b] shadow-[inset_0_0_24px_rgba(0,0,0,0.45)]"
                  style={{ borderColor: 'rgba(154, 118, 68, 0.55)' }}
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

                  {/* Subtle warm paper-mount inner vignette */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{ boxShadow: 'inset 0 0 26px rgba(16, 9, 5, 0.45)' }}
                  />

                  {camStage !== 'ready' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center bg-[#180f0a]/86 text-[#f2e6cf]">
                      <Camera size={20} className="text-[#dfc082] mb-2 opacity-80" strokeWidth={1.5} />
                      {camStage === 'error' ? (
                        <>
                          <p className="text-[12px] text-[#f0c7c7]">{camError}</p>
                          <button
                            type="button"
                            onClick={() => setMode('keypad')}
                            className="mt-2.5 text-[11.5px] tracking-[0.14em] text-[#ecd092] border-b border-[#ecd092]/50 pb-0.5 hover:text-white cursor-pointer"
                          >
                            改用数字轻点
                          </button>
                        </>
                      ) : (
                        <p className="text-[11.5px] tracking-[0.12em] text-[#f2e6cf]/80">
                          正在轻启镜头与手势识别…
                        </p>
                      )}
                    </div>
                  )}

                  {/* Minimalist live readout pill + hairline hold progress along bottom edge */}
                  {camStage === 'ready' && (
                    <>
                      <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-3 px-3 py-1 rounded-full bg-[#150d09]/74 border border-[#e3c07d]/36 backdrop-blur-sm text-[11px] tracking-[0.12em] text-[#f5ead6] whitespace-nowrap">
                        {detectedDigit !== null ? (
                          <span>
                            手势数字{' '}
                            <strong className="font-editorial text-[14px] text-[#f4d794] ml-0.5">
                              {detectedDigit}
                            </strong>
                          </span>
                        ) : (
                          <span className="opacity-80">伸出手比出数字</span>
                        )}
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/10">
                        <div
                          className="h-full bg-[#efc97a] transition-[width] duration-75"
                          style={{ width: `${Math.round(holdProgress * 100)}%` }}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* MODE B: Minimalist Letterpress-on-Paper Click Numerals */}
            {!isUnlocked && mode === 'keypad' && (
              <div className="mt-4 pt-1">
                <div className="grid grid-cols-5 gap-y-2.5 gap-x-2">
                  {KEYPAD_DIGITS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      data-keypad-digit={d}
                      onClick={() => appendDigit(d)}
                      className="h-[44px] rounded-full font-editorial text-[24px] text-[#3a1f12] hover:bg-[#7d2431] hover:text-[#faf1df] active:scale-95 transition-all cursor-pointer flex items-center justify-center border border-transparent hover:border-[#7d2431]"
                      style={{ backgroundColor: 'rgba(138, 106, 68, 0.08)' }}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quiet Minimalist Footer Bar: Switch Gesture <-> Click & Backspace */}
            {!isUnlocked && (
              <div
                className="mt-5 pt-3.5 border-t flex items-center justify-between text-[11.5px] text-[#6d4f34]"
                style={{ borderColor: 'rgba(148, 114, 72, 0.24)' }}
              >
                <button
                  type="button"
                  data-secret-mode={mode === 'gesture' ? 'keypad' : 'gesture'}
                  onClick={() => setMode((m) => (m === 'gesture' ? 'keypad' : 'gesture'))}
                  className="inline-flex items-center gap-1.5 text-[#5b3822] hover:text-[#7d202e] transition-colors cursor-pointer"
                >
                  {mode === 'gesture' ? (
                    <>
                      <KeyRound size={12.5} strokeWidth={1.6} />
                      <span>改用数字轻点</span>
                    </>
                  ) : (
                    <>
                      <Hand size={12.5} strokeWidth={1.6} />
                      <span>切回手势比划</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleBackspace}
                  disabled={code.length === 0}
                  className="inline-flex items-center gap-1 text-[#6d4f34] hover:text-[#2a180d] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
                >
                  <Delete size={12.5} strokeWidth={1.6} />
                  <span>退格</span>
                </button>
              </div>
            )}
          </div>
        </article>
      )}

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
