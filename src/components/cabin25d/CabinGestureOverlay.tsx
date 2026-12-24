import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Camera, ChevronDown, ChevronUp, Hand, RotateCcw, X } from 'lucide-react';
import { CabinGestureClassifier } from './cabinGestureClassifier';
import type {
  CabinGestureFrame,
  CabinGestureKind,
  CabinGestureStage,
  HandLandmark21,
  PinchLockPhase,
} from './cabinGestureTypes';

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

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);

const GESTURE_STATUS_META: Record<
  CabinGestureKind,
  { zh: string; mobileZh: string; shortEn: string; dotColor: string }
> = {
  IDLE: {
    zh: '等待手部进入画面',
    mobileZh: '等待手部入画',
    shortEn: 'READY',
    dotColor: 'rgba(244, 235, 220, 0.42)',
  },
  POINT: { zh: '食指触控 · 轻移瞄准', mobileZh: '指尖轻移', shortEn: 'POINT', dotColor: '#FFF6E3' },
  PINCH: { zh: '轻捏点击 · 触发互动', mobileZh: '轻捏触发', shortEn: 'PINCH', dotColor: '#E5C380' },
  OPEN_PALM: {
    zh: '张开手掌 · 移动镜头',
    mobileZh: '张掌移镜',
    shortEn: 'PALM',
    dotColor: '#D4A86A',
  },
  FIST: { zh: '握拳停顿 · 复位手位', mobileZh: '握拳停顿', shortEn: 'FIST', dotColor: '#A9B59F' },
};

const MODAL_GESTURE_STATUS_META: Record<
  CabinGestureKind,
  { zh: string; mobileZh: string; shortEn: string; dotColor: string }
> = {
  IDLE: {
    zh: '等待手部进入画面',
    mobileZh: '等待手部入画',
    shortEn: 'READY',
    dotColor: 'rgba(244, 235, 220, 0.42)',
  },
  POINT: { zh: '食指点选 · 空白可关', mobileZh: '指尖点选', shortEn: 'POINT', dotColor: '#FFF6E3' },
  PINCH: { zh: '轻捏确认 · 点击操作', mobileZh: '轻捏确认', shortEn: 'PINCH', dotColor: '#E5C380' },
  OPEN_PALM: {
    zh: '卡片浏览中 · 握拳收起',
    mobileZh: '握拳收起',
    shortEn: 'CARD',
    dotColor: '#D4A86A',
  },
  FIST: { zh: '握拳保持 · 收起卡片', mobileZh: '握拳收起', shortEn: 'CLOSE', dotColor: '#E5C380' },
};

const MODAL_GRACE_MS = 700;
const MODAL_PINCH_GRACE_MS = 450;
const FIST_CLOSE_HOLD_MS = 450;

function resolveMediaPipeAsset(file: string): string {
  try {
    return new URL(`mediapipe/hands/${file}`, document.baseURI).href;
  } catch {
    return `./mediapipe/hands/${file}`;
  }
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function isWeChatBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /MicroMessenger/i.test(navigator.userAgent);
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
      existing.addEventListener('error', () => reject(new Error('本地手势脚本加载失败')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.mpHands = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('本地手势脚本加载失败'));
    document.body.appendChild(script);
  });
}

function waitForVideoReady(video: HTMLVideoElement, timeoutMs = 6000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
      resolve();
      return;
    }
    const deadline = performance.now() + timeoutMs;
    const cleanup = () => {
      if (timer !== null) window.clearTimeout(timer);
      video.removeEventListener('loadeddata', check);
      video.removeEventListener('loadedmetadata', check);
    };
    const check = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
        cleanup();
        resolve();
        return;
      }
      if (performance.now() > deadline) {
        cleanup();
        reject(new Error('摄像头画面初始化超时'));
        return;
      }
      timer = window.setTimeout(check, 60);
    };
    let timer: number | null = window.setTimeout(check, 60);
    video.addEventListener('loadeddata', check);
    video.addEventListener('loadedmetadata', check);
  });
}

async function openFrontCamera(mobile: boolean): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    if (isWeChatBrowser()) {
      throw new Error('微信内置浏览器暂不支持摄像头，请使用系统浏览器打开');
    }
    throw new Error('当前浏览器不支持摄像头访问（需 HTTPS 或本地环境）');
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
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error('无法打开摄像头');
}

interface CabinGestureOverlayProps {
  gestureFrameRef: RefObject<CabinGestureFrame>;
  interactionLocked: boolean;
  onDismissModal?: () => void;
  onClose: () => void;
}

/**
 * Vintage Noel — Local Browser MediaPipe Hands Controller & Editorial Overlay
 *
 * - Runs MediaPipe Hand Landmarker (`@mediapipe/hands` local WASM + TFLite) on an
 *   independent `setTimeout` schedule decoupled from Three.js's 60fps render loop.
 * - Renders a warm, understated top-right mirrored camera preview with status & close button.
 * - Renders a minimalist warm-white glowing orb cursor for POINT / PINCH with zero gamer clutter.
 * - Seamlessly supports hands-free modal control: hold FIST (0.45s) to dismiss, or POINT + PINCH
 *   on modal buttons (switch stocking/gift/photo, close) or anywhere on the backdrop to close.
 * - Completely releases every MediaStreamTrack & WASM instance when disabled or unmounted.
 */
export function CabinGestureOverlay({
  gestureFrameRef,
  interactionLocked,
  onDismissModal,
  onClose,
}: CabinGestureOverlayProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorWrapRef = useRef<HTMLDivElement | null>(null);
  const cursorCoreRef = useRef<HTMLDivElement | null>(null);
  const cursorLockRingRef = useRef<HTMLDivElement | null>(null);
  const cursorHaloRef = useRef<HTMLDivElement | null>(null);
  const cursorRippleRef = useRef<HTMLDivElement | null>(null);
  const fistProgressBarRef = useRef<HTMLDivElement | null>(null);
  const interactionLockedRef = useRef(interactionLocked);
  const onDismissModalRef = useRef(onDismissModal);
  onDismissModalRef.current = onDismissModal;

  const modalOpenedAtRef = useRef(0);
  const fistHoldStartRef = useRef<number | null>(null);
  const modalHoveredElRef = useRef<HTMLElement | null>(null);

  const [stage, setStage] = useState<CabinGestureStage>('camera');
  const [errorText, setErrorText] = useState('摄像头不可用');
  const [gesture, setGesture] = useState<CabinGestureKind>('IDLE');
  const [pinchLockPhase, setPinchLockPhase] = useState<PinchLockPhase>('FREE');
  const [fistClosing, setFistClosing] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const [inferenceFps, setInferenceFps] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);

  // Sync modal lock transitions cleanly: stamp anti-misfire grace period & clear hover highlights
  useEffect(() => {
    interactionLockedRef.current = interactionLocked;
    fistHoldStartRef.current = null;
    setFistClosing(false);
    if (fistProgressBarRef.current) {
      fistProgressBarRef.current.style.width = '0%';
    }
    if (modalHoveredElRef.current) {
      modalHoveredElRef.current.removeAttribute('data-gesture-hovered');
      modalHoveredElRef.current = null;
    }
    if (interactionLocked) {
      modalOpenedAtRef.current = performance.now();
      gestureFrameRef.current.consumedPinchSequence = gestureFrameRef.current.pinchSequence;
    }
  }, [interactionLocked, gestureFrameRef]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let hands: MediaPipeHandsInstance | null = null;
    let loopTimer: number | null = null;
    let rippleResetTimer: number | null = null;
    let syntheticOverrideActive = false;

    const mobile = isMobileDevice();
    const classifier = new CabinGestureClassifier();
    const captureCanvas = document.createElement('canvas');
    const captureCtx = captureCanvas.getContext('2d', { alpha: false });

    const frame = gestureFrameRef.current;
    frame.enabled = true;
    frame.isPresent = false;
    frame.gesture = 'IDLE';
    frame.palmDx = 0;
    frame.palmDy = 0;
    frame.hoveredTargetId = null;

    let resultsCount = 0;
    let fpsStamp = performance.now();

    const drawSkeleton = (
      landmarks: HandLandmark21[] | null,
      kind: CabinGestureKind,
      lockPhase: PinchLockPhase,
      cw: number,
      ch: number
    ) => {
      const canvas = skeletonCanvasRef.current;
      if (!canvas) return;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!landmarks || landmarks.length < 21) return;

      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);

      ctx.strokeStyle =
        kind === 'PINCH' || lockPhase === 'LOCKED'
          ? 'rgba(244, 214, 152, 0.92)'
          : kind === 'POINT'
            ? 'rgba(255, 246, 227, 0.88)'
            : kind === 'OPEN_PALM'
              ? 'rgba(212, 168, 106, 0.85)'
              : 'rgba(182, 190, 174, 0.65)';
      ctx.lineWidth = Math.max(1.5, cw / 180);
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const p1 = landmarks[a];
        const p2 = landmarks[b];
        ctx.moveTo(p1.x * canvas.width, p1.y * canvas.height);
        ctx.lineTo(p2.x * canvas.width, p2.y * canvas.height);
      }
      ctx.stroke();

      if (kind === 'PINCH' || lockPhase === 'LOCKED') {
        ctx.strokeStyle =
          kind === 'PINCH' ? 'rgba(255, 244, 214, 0.98)' : 'rgba(229, 195, 128, 0.72)';
        ctx.lineWidth = Math.max(kind === 'PINCH' ? 2.4 : 1.6, cw / (kind === 'PINCH' ? 120 : 170));
        ctx.beginPath();
        ctx.moveTo(landmarks[4].x * canvas.width, landmarks[4].y * canvas.height);
        ctx.lineTo(landmarks[8].x * canvas.width, landmarks[8].y * canvas.height);
        ctx.stroke();
      }

      for (let i = 0; i < landmarks.length; i++) {
        const pt = landmarks[i];
        const isTip = FINGERTIP_INDICES.has(i);
        const isPrimary =
          (kind === 'POINT' && (i === 8 || (lockPhase === 'LOCKED' && i === 4))) ||
          (kind === 'PINCH' && (i === 4 || i === 8));
        ctx.fillStyle = isPrimary
          ? '#FFF9EE'
          : isTip
            ? '#D8B77B'
            : 'rgba(244, 235, 220, 0.72)';
        ctx.beginPath();
        ctx.arc(
          pt.x * canvas.width,
          pt.y * canvas.height,
          isPrimary ? 4.2 : isTip ? 2.9 : 1.8,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.restore();
    };

    const clearModalHover = () => {
      if (modalHoveredElRef.current) {
        modalHoveredElRef.current.removeAttribute('data-gesture-hovered');
        modalHoveredElRef.current = null;
      }
    };

    const setModalHoverEl = (el: HTMLElement | null) => {
      if (modalHoveredElRef.current === el) return;
      clearModalHover();
      if (el) {
        el.setAttribute('data-gesture-hovered', 'true');
        modalHoveredElRef.current = el;
      }
    };

    const dismissActiveModal = (nowMs: number) => {
      fistHoldStartRef.current = null;
      setFistClosing(false);
      if (fistProgressBarRef.current) {
        fistProgressBarRef.current.style.width = '0%';
      }
      clearModalHover();
      gestureFrameRef.current.consumedPinchSequence = gestureFrameRef.current.pinchSequence;
      gestureFrameRef.current.sceneCooldownUntil = nowMs + 420;
      onDismissModalRef.current?.();
    };

    const findLandedFloorEnvelope = (
      clientX: number,
      clientY: number,
      holdLock: boolean
    ): { el: HTMLElement; cx: number; cy: number } | null => {
      const layer = document.querySelector('[data-attic-floor-envelope-layer="true"]');
      if (!layer || layer.getAttribute('data-attic-envelope-landed') !== 'true') return null;
      const el = layer.querySelector('[data-attic-fallen-envelope="true"]') as HTMLElement | null;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      const dx = Math.max(r.left - clientX, 0, clientX - r.right);
      const dy = Math.max(r.top - clientY, 0, clientY - r.bottom);
      const edgeDist = Math.hypot(dx, dy);
      const captureR = holdLock ? 180 : mobile ? 98 : 136;
      if (edgeDist <= captureR) {
        return { el, cx, cy };
      }
      return null;
    };

    const findNearbyModalButton = (
      clientX: number,
      clientY: number,
      hitEl: HTMLElement | null
    ): HTMLElement | null => {
      if (!hitEl || hitEl.getAttribute('role') === 'dialog') return null;
      const dialog = hitEl.closest('[role="dialog"]');
      if (!dialog) return null;
      const directBtn = hitEl.closest('button, a, label, [role="button"]') as HTMLElement | null;
      if (
        directBtn &&
        !directBtn.hasAttribute('disabled') &&
        !directBtn.closest('[data-cabin-gesture-panel="true"]')
      ) {
        return directBtn;
      }
      // Generous 36px magnetic proximity assist for buttons inside modal cards (never steals outer backdrop close!)
      const candidates = dialog.querySelectorAll('button, a, label, [role="button"]');
      let best: HTMLElement | null = null;
      let bestDist = 36;
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i] as HTMLElement;
        if (el.hasAttribute('disabled')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const dx = Math.max(r.left - clientX, 0, clientX - r.right);
        const dy = Math.max(r.top - clientY, 0, clientY - r.bottom);
        const d = Math.hypot(dx, dy);
        if (d <= bestDist) {
          bestDist = d;
          best = el;
        }
      }
      return best;
    };

    const updateMinimalCursorDom = (
      kind: CabinGestureKind,
      lockPhase: PinchLockPhase,
      present: boolean,
      px: number,
      py: number,
      pinchFired: boolean,
      modalHovering: boolean,
      modalSnapPx?: { x: number; y: number } | null
    ) => {
      const wrap = cursorWrapRef.current;
      if (!wrap) return;
      const showCursor = present && (kind === 'POINT' || kind === 'PINCH');
      if (!showCursor) {
        wrap.style.opacity = '0';
        wrap.dataset.gestureMagnet = 'false';
        wrap.dataset.pinchLock = 'free';
        return;
      }
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;

      const gf = gestureFrameRef.current;
      const useSceneMagnet = !interactionLockedRef.current && gf.isMagnetSnapped;
      let drawPxX = (useSceneMagnet ? gf.snappedX : px) * vw;
      let drawPxY = (useSceneMagnet ? gf.snappedY : py) * vh;
      if (modalSnapPx) {
        const pullWeight = interactionLockedRef.current ? 0.74 : 0.80;
        drawPxX = px * vw + (modalSnapPx.x - px * vw) * pullWeight;
        drawPxY = py * vh + (modalSnapPx.y - py * vh) * pullWeight;
      }

      wrap.style.transform = `translate3d(${drawPxX.toFixed(1)}px, ${drawPxY.toFixed(1)}px, 0)`;
      wrap.style.opacity = '1';
      wrap.dataset.gestureMagnet = useSceneMagnet || Boolean(modalSnapPx) ? 'true' : 'false';
      wrap.dataset.pinchLock = lockPhase.toLowerCase();

      const hovering = interactionLockedRef.current
        ? modalHovering
        : Boolean(gf.hoveredTargetId);
      const isLockedIntent = lockPhase === 'LOCKED';
      const isPinchedActive = lockPhase === 'PINCHED' || kind === 'PINCH';

      const isMagnet = useSceneMagnet || Boolean(modalSnapPx);
      if (cursorCoreRef.current) {
        const scale = isPinchedActive
          ? 0.78
          : isLockedIntent
            ? 1.18
            : isMagnet
              ? 1.38
              : hovering
                ? 1.24
                : 1.0;
        cursorCoreRef.current.style.transform = `translate(-50%, -50%) scale(${scale})`;
        cursorCoreRef.current.style.backgroundColor = isPinchedActive
          ? '#FFF4D2'
          : isMagnet
            ? '#FFEAB8'
            : isLockedIntent
              ? '#FFFDF6'
              : '#FFF9EE';
      }
      if (cursorLockRingRef.current) {
        const ring = cursorLockRingRef.current;
        if (isPinchedActive) {
          ring.style.opacity = '1';
          ring.style.transform = 'translate(-50%, -50%) scale(0.84)';
          ring.style.borderColor = 'rgba(255, 242, 204, 0.98)';
          ring.style.boxShadow = '0 0 14px rgba(255, 236, 180, 0.78)';
        } else if (isLockedIntent) {
          ring.style.opacity = '0.96';
          ring.style.transform = 'translate(-50%, -50%) scale(1.0)';
          ring.style.borderColor = 'rgba(232, 201, 136, 0.94)';
          ring.style.boxShadow = '0 0 12px rgba(229, 195, 128, 0.55)';
        } else if (isMagnet) {
          // Subtle warm-gold magnetic acquisition halo so the user instantly sees lock-on!
          ring.style.opacity = '0.68';
          ring.style.transform = 'translate(-50%, -50%) scale(1.16)';
          ring.style.borderColor = 'rgba(232, 201, 136, 0.72)';
          ring.style.boxShadow = '0 0 12px rgba(229, 195, 128, 0.38)';
        } else {
          ring.style.opacity = '0';
          ring.style.transform = 'translate(-50%, -50%) scale(1.38)';
          ring.style.boxShadow = 'none';
        }
      }
      if (cursorHaloRef.current) {
        const haloScale = isPinchedActive ? 1.44 : isLockedIntent ? 1.16 : hovering ? 1.30 : 1.0;
        cursorHaloRef.current.style.transform = `translate(-50%, -50%) scale(${haloScale})`;
        cursorHaloRef.current.style.opacity = isPinchedActive
          ? '0.96'
          : isLockedIntent
            ? '0.92'
            : hovering
              ? '0.88'
              : '0.68';
      }
      if (pinchFired && cursorRippleRef.current) {
        const rip = cursorRippleRef.current;
        rip.style.transition = 'none';
        rip.style.opacity = '0.92';
        rip.style.transform = 'translate(-50%, -50%) scale(0.42)';
        void rip.offsetWidth;
        rip.style.transition = 'transform 440ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 440ms ease-out';
        rip.style.opacity = '0';
        rip.style.transform = 'translate(-50%, -50%) scale(2.15)';
        if (rippleResetTimer !== null) window.clearTimeout(rippleResetTimer);
        rippleResetTimer = window.setTimeout(() => {
          rippleResetTimer = null;
        }, 460);
      }
    };

    const processLandmarks = (landmarks: HandLandmark21[] | null, cw: number, ch: number) => {
      if (cancelled) return;
      const nowMs = performance.now();
      resultsCount += 1;
      if (nowMs - fpsStamp >= 1000) {
        setInferenceFps(Math.round((resultsCount * 1000) / (nowMs - fpsStamp)));
        resultsCount = 0;
        fpsStamp = nowMs;
      }

      const aspect = cw / Math.max(1, ch);
      const out = classifier.step(landmarks, aspect, nowMs, gestureFrameRef.current);

      let modalHovering = false;
      let modalSnapPx: { x: number; y: number } | null = null;
      if (interactionLockedRef.current) {
        const elapsedSinceModalOpen = nowMs - modalOpenedAtRef.current;

        // Channel 1: Hold FIST for 0.45s (after 0.7s open grace period) -> gently close card!
        if (out.isPresent && out.gesture === 'FIST' && elapsedSinceModalOpen >= MODAL_GRACE_MS) {
          clearModalHover();
          if (fistHoldStartRef.current === null) {
            fistHoldStartRef.current = nowMs;
          }
          const holdPct = Math.min(1, (nowMs - fistHoldStartRef.current) / FIST_CLOSE_HOLD_MS);
          if (fistProgressBarRef.current) {
            fistProgressBarRef.current.style.width = `${(holdPct * 100).toFixed(1)}%`;
          }
          setFistClosing((prev) => (prev ? prev : true));
          if (holdPct >= 1) {
            dismissActiveModal(nowMs);
          }
        } else {
          if (fistHoldStartRef.current !== null) {
            fistHoldStartRef.current = null;
            setFistClosing(false);
            if (fistProgressBarRef.current) {
              fistProgressBarRef.current.style.width = '0%';
            }
          }

          // Channel 2: Keep warm-white cursor active over modals -> hover & pinch DOM buttons (with 14px assist) or backdrop!
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 720;

          if (out.isPresent && out.gesture === 'POINT') {
            const cx = out.pointerX * vw;
            const cy = out.pointerY * vh;
            const hitEl = document.elementFromPoint(cx, cy) as HTMLElement | null;
            const btn = findNearbyModalButton(cx, cy, hitEl);
            if (btn) {
              setModalHoverEl(btn);
              modalHovering = true;
              const r = btn.getBoundingClientRect();
              modalSnapPx = { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
            } else if (hitEl && hitEl.getAttribute('role') === 'dialog') {
              clearModalHover();
              modalHovering = true;
            } else {
              clearModalHover();
            }
          } else if (out.gesture !== 'PINCH') {
            clearModalHover();
          }

          if (out.isPresent && out.pinchFired) {
            gestureFrameRef.current.consumedPinchSequence = gestureFrameRef.current.pinchSequence;
            if (elapsedSinceModalOpen >= MODAL_PINCH_GRACE_MS) {
              const px = out.pinchX * vw;
              const py = out.pinchY * vh;
              const target = document.elementFromPoint(px, py) as HTMLElement | null;
              const btn = findNearbyModalButton(px, py, target);
              if (btn) {
                gestureFrameRef.current.sceneCooldownUntil = nowMs + 420;
                btn.click();
              } else if (target && target.getAttribute('role') === 'dialog') {
                dismissActiveModal(nowMs);
              }
            }
          }
        }
      } else {
        if (fistHoldStartRef.current !== null) {
          fistHoldStartRef.current = null;
          setFistClosing(false);
          if (fistProgressBarRef.current) {
            fistProgressBarRef.current.style.width = '0%';
          }
        }
        // Allow hand-gesture POINT + strong magnetic PINCH directly onto the fallen 1F floor envelope!
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;
        if (out.isPresent && (out.gesture === 'POINT' || out.gesture === 'PINCH')) {
          const hitEnv = findLandedFloorEnvelope(
            (out.pinchFired ? out.pinchX : out.pointerX) * vw,
            (out.pinchFired ? out.pinchY : out.pointerY) * vh,
            out.pinchLockPhase !== 'FREE' || Boolean(modalHoveredElRef.current?.hasAttribute('data-attic-fallen-envelope'))
          );
          if (hitEnv) {
            setModalHoverEl(hitEnv.el);
            modalHovering = true;
            modalSnapPx = { x: hitEnv.cx, y: hitEnv.cy };
            gestureFrameRef.current.isMagnetSnapped = true;
            gestureFrameRef.current.snappedX = hitEnv.cx / vw;
            gestureFrameRef.current.snappedY = hitEnv.cy / vh;
            gestureFrameRef.current.hoveredTargetId = 'attic-floor-envelope';
            if (out.pinchFired) {
              gestureFrameRef.current.consumedPinchSequence = gestureFrameRef.current.pinchSequence;
              gestureFrameRef.current.sceneCooldownUntil = nowMs + 420;
              clearModalHover();
              hitEnv.el.click();
            }
          } else {
            clearModalHover();
          }
        } else {
          clearModalHover();
        }
      }

      drawSkeleton(out.isPresent ? landmarks : null, out.gesture, out.pinchLockPhase, cw, ch);
      updateMinimalCursorDom(
        out.gesture,
        out.pinchLockPhase,
        out.isPresent,
        out.pointerX,
        out.pointerY,
        out.pinchFired,
        modalHovering,
        modalSnapPx
      );
      setGesture((prev) => (prev === out.gesture ? prev : out.gesture));
      setPinchLockPhase((prev) => (prev === out.pinchLockPhase ? prev : out.pinchLockPhase));
    };

    const handleResults = (results: HandsResults) => {
      if (cancelled || syntheticOverrideActive) return;
      const cw = captureCanvas.width || 320;
      const ch = captureCanvas.height || 240;
      processLandmarks(results.multiHandLandmarks?.[0] ?? null, cw, ch);
    };

    // Expose live diagnostic + deterministic landmark injection hook for QA verification
    const debugHandle = {
      getStage: () => stageRef.current,
      getFrame: () => ({ ...gestureFrameRef.current }),
      getStreamTracks: () =>
        stream ? stream.getTracks().map((t) => ({ kind: t.kind, readyState: t.readyState })) : [],
      injectLandmarks: (landmarks: HandLandmark21[] | null, aspectW = 400, aspectH = 300) => {
        syntheticOverrideActive = true;
        processLandmarks(landmarks, aspectW, aspectH);
      },
      setCursorPosition: (nx: number, ny: number) => {
        classifier.setCursor(nx, ny);
        gestureFrameRef.current.pointerX = nx;
        gestureFrameRef.current.pointerY = ny;
        gestureFrameRef.current.pinchX = nx;
        gestureFrameRef.current.pinchY = ny;
      },
      clearInjectedLandmarks: () => {
        syntheticOverrideActive = false;
        processLandmarks(null, 400, 300);
      },
    };
    const stageRef = { current: 'camera' as CabinGestureStage };
    const updateStage = (next: CabinGestureStage) => {
      stageRef.current = next;
      setStage(next);
    };
    (window as unknown as Record<string, unknown>).__vintageGestureDebug = debugHandle;

    const start = async () => {
      try {
        updateStage('camera');
        stream = await openFrontCamera(mobile);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.setAttribute('webkit-playsinline', 'true');
        video.srcObject = stream;
        await video.play();
        await waitForVideoReady(video);
        if (cancelled) return;

        updateStage('model');
        await loadHandsScriptOnce(resolveMediaPipeAsset('hands.js'));
        if (cancelled) return;
        if (!window.Hands) {
          throw new Error('本地 MediaPipe 手势引擎加载失败');
        }

        hands = new window.Hands({
          locateFile: (file: string) => resolveMediaPipeAsset(file),
        }) as MediaPipeHandsInstance;
        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: mobile ? 0 : 1,
          minDetectionConfidence: mobile ? 0.45 : 0.52,
          minTrackingConfidence: mobile ? 0.42 : 0.48,
        });
        hands.onResults(handleResults);

        if (typeof hands.initialize === 'function') {
          await hands.initialize();
        }
        if (cancelled) return;

        updateStage('ready');

        // Strictly decoupled from Three.js requestAnimationFrame via setTimeout scheduler!
        const intervalMs = mobile ? 82 : 45;
        const maxCaptureDim = mobile ? 288 : 400;
        let consecutiveErrors = 0;

        const scheduleNext = (delayMs: number) => {
          if (cancelled) return;
          loopTimer = window.setTimeout(runInferenceTick, delayMs);
        };

        const runInferenceTick = async () => {
          if (cancelled) return;
          if (document.hidden || syntheticOverrideActive) {
            scheduleNext(180);
            return;
          }

          const v = videoRef.current;
          if (!v || !hands || !captureCtx || v.paused || v.readyState < 2 || v.videoWidth === 0) {
            scheduleNext(intervalMs);
            return;
          }

          const t0 = performance.now();
          const scale = Math.min(1, maxCaptureDim / Math.max(v.videoWidth, v.videoHeight));
          const targetW = Math.max(64, Math.round(v.videoWidth * scale));
          const targetH = Math.max(64, Math.round(v.videoHeight * scale));
          if (captureCanvas.width !== targetW || captureCanvas.height !== targetH) {
            captureCanvas.width = targetW;
            captureCanvas.height = targetH;
          }

          captureCtx.drawImage(v, 0, 0, targetW, targetH);

          try {
            await hands.send({ image: captureCanvas });
            consecutiveErrors = 0;
          } catch (err) {
            consecutiveErrors += 1;
            console.warn('[CabinGestureOverlay] inference error:', err);
            if (!cancelled && consecutiveErrors >= 5) {
              const detail = err instanceof Error ? err.message : String(err);
              setErrorText(`手势识别异常：${detail.slice(0, 32)}`);
              updateStage('error');
              return;
            }
          }

          const elapsed = performance.now() - t0;
          scheduleNext(Math.max(14, intervalMs - elapsed));
        };

        scheduleNext(20);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? '未授予摄像头权限，请在浏览器地址栏允许访问'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? '未检测到可用摄像头设备'
              : err instanceof Error
                ? err.message
                : '摄像头或手势识别初始化失败';
        setErrorText(msg);
        updateStage('error');
      }
    };

    start();

    return () => {
      cancelled = true;
      if (loopTimer !== null) window.clearTimeout(loopTimer);
      if (rippleResetTimer !== null) window.clearTimeout(rippleResetTimer);
      if (hands) {
        try {
          hands.close();
        } catch {
          // Ignore close errors
        }
        hands = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.srcObject = null;
      }
      clearModalHover();
      classifier.reset();
      const cur = gestureFrameRef.current;
      cur.enabled = false;
      cur.isPresent = false;
      cur.gesture = 'IDLE';
      cur.palmDx = 0;
      cur.palmDy = 0;
      cur.hoveredTargetId = null;
      cur.pinchLockPhase = 'FREE';
      cur.isMagnetSnapped = false;
      cur.timestamp = performance.now();
      if (cursorWrapRef.current) {
        cursorWrapRef.current.style.opacity = '0';
      }
      delete (window as unknown as Record<string, unknown>).__vintageGestureDebug;
    };
  }, [gestureFrameRef, retryNonce]);

  const baseStatusMeta = interactionLocked
    ? MODAL_GESTURE_STATUS_META[gesture]
    : GESTURE_STATUS_META[gesture];
  const statusMeta =
    gesture === 'POINT' && pinchLockPhase === 'LOCKED'
      ? {
          zh: '点击锁定 · 轻捏确认',
          mobileZh: '锁定目标',
          shortEn: 'LOCK',
          dotColor: '#E5C380',
        }
      : baseStatusMeta;
  const isLoading = stage === 'camera' || stage === 'model';

  return (
    <>
      {/* =====================================================================
          MINIMALIST WARM-WHITE GESTURE CURSOR (Floats cleanly above modals at z-[65]!)
         ===================================================================== */}
      <div
        ref={cursorWrapRef}
        aria-hidden="true"
        data-gesture-cursor="true"
        data-gesture-state={gesture}
        data-pinch-lock={pinchLockPhase.toLowerCase()}
        className="fixed left-0 top-0 pointer-events-none z-[65] will-change-transform"
        style={{
          opacity: 0,
          transform: 'translate3d(50vw, 50vh, 0)',
          transition: 'transform 58ms linear, opacity 180ms ease-out',
        }}
      >
        {/* Soft outer warm candlelit halo */}
        <div
          ref={cursorHaloRef}
          className="absolute left-0 top-0 w-9 h-9 rounded-full transition-all duration-200"
          style={{
            transform: 'translate(-50%, -50%) scale(1)',
            background:
              'radial-gradient(circle, rgba(255, 245, 220, 0.36) 0%, rgba(216, 183, 123, 0.16) 48%, transparent 74%)',
          }}
        />
        {/* Delicate champagne-gold Pinch Lock intent ring (visible while LOCKED / PINCHED) */}
        <div
          ref={cursorLockRingRef}
          className="absolute left-0 top-0 w-5 h-5 rounded-full border-[1.25px] transition-all duration-150"
          style={{
            opacity: 0,
            transform: 'translate(-50%, -50%) scale(1.38)',
            borderColor: 'rgba(232, 201, 136, 0.90)',
          }}
        />
        {/* Crisp single-shot click confirmation ripple */}
        <div
          ref={cursorRippleRef}
          className="absolute left-0 top-0 w-8 h-8 rounded-full border-[1.25px]"
          style={{
            opacity: 0,
            transform: 'translate(-50%, -50%) scale(0.42)',
            borderColor: 'rgba(255, 240, 194, 0.92)',
            boxShadow: '0 0 10px rgba(255, 232, 168, 0.55)',
          }}
        />
        {/* Warm ivory core light point */}
        <div
          ref={cursorCoreRef}
          className="absolute left-0 top-0 w-2 h-2 rounded-full transition-transform duration-150"
          style={{
            transform: 'translate(-50%, -50%) scale(1)',
            backgroundColor: '#FFF9EE',
            boxShadow:
              '0 0 8px rgba(255, 245, 222, 0.95), 0 0 18px rgba(216, 183, 123, 0.62)',
          }}
        />
      </div>

      {/* =====================================================================
          SUBTLE HANDS-FREE MODAL WHISPER BAR (Only shown while a modal is open!)
         ===================================================================== */}
      {interactionLocked && stage === 'ready' && (
        <div
          data-gesture-modal-hint="true"
          data-fist-closing={fistClosing ? 'true' : 'false'}
          className="fixed left-1/2 -translate-x-1/2 z-[60] pointer-events-none animate-editorial-panel"
          style={{
            bottom: 'max(0.85rem, env(safe-area-inset-bottom))',
          }}
        >
          <div
            className="relative overflow-hidden px-3.5 py-1.5 rounded-[2px] border sm:backdrop-blur-md shadow-[0_10px_30px_rgba(0,0,0,0.55)] flex items-center gap-2 whitespace-nowrap"
            style={{
              background: 'rgba(18, 12, 8, 0.90)',
              borderColor: fistClosing
                ? 'rgba(229, 195, 128, 0.62)'
                : 'rgba(216, 183, 123, 0.28)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: fistClosing ? '#E5C380' : 'rgba(244, 235, 220, 0.62)',
                boxShadow: fistClosing ? '0 0 8px rgba(229, 195, 128, 0.85)' : 'none',
              }}
            />
            <span className="text-[10.5px] tracking-[0.08em] text-[#F4EBDC]/90">
              {fistClosing ? (
                '保持握拳 · 正在收起卡片…'
              ) : (
                <>
                  <span className="sm:hidden">握拳轻停收起 · 捏合空白或按钮</span>
                  <span className="hidden sm:inline">握拳轻停收起卡片 · 捏合空白处或按钮操作</span>
                </>
              )}
            </span>
            {/* Delicate antique-gold hairline progress bar filling during 0.45s fist hold */}
            <div
              className="absolute inset-x-0 bottom-0 h-[2px]"
              style={{ backgroundColor: 'rgba(232, 220, 196, 0.08)' }}
            >
              <div
                ref={fistProgressBarRef}
                className="h-full transition-[width] duration-75 ease-linear"
                style={{
                  width: '0%',
                  background:
                    'linear-gradient(90deg, rgba(199, 169, 114, 0.82), rgba(255, 244, 214, 0.96))',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TOP-RIGHT VINTAGE NOEL MIRRORED CAMERA PREVIEW & STATUS CARD
         ===================================================================== */}
      <aside
        aria-label="手势识别预览"
        data-cabin-gesture-panel="true"
        data-gesture-stage={stage}
        data-gesture-kind={gesture}
        className="fixed z-30 sm:z-[55] pointer-events-auto flex flex-col items-end gap-1.5 right-3 sm:right-8 md:right-11 top-[166px] sm:top-[76px] animate-editorial-panel"
        style={{
          marginTop: 'env(safe-area-inset-top)',
        }}
      >
        <div
          className="overflow-hidden rounded-[3px] border sm:backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.58)] transition-all duration-300 w-[124px] sm:w-[208px]"
          style={{
            background: 'rgba(20, 14, 10, 0.88)',
            borderColor: 'rgba(216, 183, 123, 0.30)',
          }}
        >
          {/* Compact Editorial Header: Status Dot + Label + Collapse + Close */}
          <div
            className="flex items-center justify-between gap-1 px-2 sm:px-2.5 py-1.5 border-b"
            style={{ borderColor: 'rgba(232, 220, 196, 0.12)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  stage === 'error'
                    ? 'bg-red-400'
                    : isLoading
                      ? 'bg-amber-300 animate-pulse'
                      : ''
                }`}
                style={stage === 'ready' ? { backgroundColor: statusMeta.dotColor } : undefined}
              />
              <span className="font-cinzel text-[8px] sm:text-[8.5px] tracking-[0.12em] sm:tracking-[0.2em] uppercase text-[#E8DCC4] whitespace-nowrap">
                Gesture
              </span>
              {stage === 'ready' && inferenceFps > 0 && (
                <span className="hidden sm:inline font-mono text-[8px] text-[#C7A972]/65">
                  {inferenceFps}fps
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewExpanded((v) => !v)}
                className="p-0.5 text-[#E8DCC4]/60 hover:text-[#FFF8EC] transition-colors cursor-pointer"
                title={previewExpanded ? '折叠预览画面' : '展开预览画面'}
                aria-label={previewExpanded ? '折叠预览画面' : '展开预览画面'}
              >
                {previewExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              <button
                type="button"
                onClick={onClose}
                data-gesture-close="true"
                className="p-0.5 text-[#E8DCC4]/65 hover:text-[#FFF8EC] transition-colors cursor-pointer"
                title="关闭手势控制"
                aria-label="关闭手势控制"
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* Mirrored Local Camera Feed + Restrained Hand Skeleton */}
          <div
            className={`relative w-full overflow-hidden transition-all duration-300 ${
              previewExpanded ? 'h-[86px] sm:h-[138px] opacity-100' : 'h-0 opacity-0'
            }`}
            style={{ background: '#110b08' }}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="absolute inset-0 w-full h-full object-cover opacity-80 -scale-x-100"
            />
            {/* Warm Vintage Vignette Veil */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 48%, transparent 52%, rgba(16, 10, 7, 0.56) 100%)',
              }}
            />
            <canvas
              ref={skeletonCanvasRef}
              className="pointer-events-none absolute inset-0 w-full h-full object-cover"
            />

            {stage !== 'ready' && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 px-2.5 text-center bg-[#120b08]/80 backdrop-blur-xs">
                <Camera size={14} strokeWidth={1.4} className="text-[#C7A972]/85" />
                <span className="text-[10.5px] leading-snug text-[#F4EBDC]/90">
                  {stage === 'camera'
                    ? '正在请求摄像头…'
                    : stage === 'model'
                      ? '加载本地手势模型…'
                      : errorText}
                </span>
                {stage === 'error' ? (
                  <button
                    type="button"
                    onClick={() => setRetryNonce((n) => n + 1)}
                    className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[9.5px] text-[#F4EBDC] hover:bg-white/10 transition-colors cursor-pointer"
                    style={{ borderColor: 'rgba(216, 183, 123, 0.42)' }}
                  >
                    <RotateCcw size={10} />
                    重试
                  </button>
                ) : (
                  <span className="text-[8.5px] tracking-wider text-[#C7A972]/65">
                    仅浏览器本地识别 · 不上传画面
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Live Gesture Recognition Status Strip */}
          <div
            className="px-2 sm:px-2.5 py-1.5 flex items-center justify-between gap-1.5"
            style={{ background: 'rgba(14, 9, 6, 0.72)' }}
          >
            <span className="text-[10px] sm:text-[10.5px] tracking-[0.05em] text-[#F4EBDC]/92 truncate">
              {stage === 'ready' ? (
                <>
                  <span className="sm:hidden">{statusMeta.mobileZh}</span>
                  <span className="hidden sm:inline">{statusMeta.zh}</span>
                </>
              ) : stage === 'camera' ? (
                '等待授权'
              ) : stage === 'model' ? (
                '加载模型…'
              ) : (
                '未就绪'
              )}
            </span>
            {stage === 'ready' && (
              <span className="font-cinzel text-[7.5px] sm:text-[8px] tracking-[0.14em] sm:tracking-[0.16em] text-[#C7A972] shrink-0">
                {statusMeta.shortEn}
              </span>
            )}
          </div>

          {/* Subtle Desktop 4-Gesture Whisper Guide */}
          {previewExpanded && stage === 'ready' && (
            <div
              className="hidden sm:grid grid-cols-2 gap-x-2 gap-y-0.5 px-2.5 py-1.5 border-t text-[9px] tracking-[0.04em] text-[#E8DCC4]/62"
              style={{ borderColor: 'rgba(232, 220, 196, 0.10)' }}
            >
              {interactionLocked ? (
                <>
                  <span>食指 · 点选按钮</span>
                  <span>捏合 · 确认/空白关</span>
                  <span>张掌 · 浏览卡片</span>
                  <span>握拳 · 保持收起</span>
                </>
              ) : (
                <>
                  <span>食指 · 轻移控光点</span>
                  <span>捏合 · 触发互动</span>
                  <span>张掌 · 移镜/停顿切锚点</span>
                  <span>握拳 · 保持回全景</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Quick Close Pill when preview is collapsed */}
        {!previewExpanded && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border backdrop-blur-md text-[10px] tracking-[0.1em] text-[#F4EBDC]/85 hover:text-white cursor-pointer"
            style={{
              background: 'rgba(20, 14, 10, 0.78)',
              borderColor: 'rgba(216, 183, 123, 0.30)',
            }}
          >
            <Hand size={11} className="text-[#C7A972]" />
            <span>关闭手势</span>
          </button>
        )}
      </aside>
    </>
  );
}
