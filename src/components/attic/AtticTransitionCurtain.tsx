import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  detectAtticVariant,
  getAtticAssets,
  type AtticViewportVariant,
} from './atticAssets';
import type { CabinLoadState } from '../cabin25d/VintageCabinPostcardLoader';
import { playCozyInteractionSfx } from '../../utils/cozyInteractionAudio';

export const INITIAL_ATTIC_LOAD_STATE: CabinLoadState = {
  status: 'loading',
  progress: 0,
  stageLabel: '正在沿着撕条拆开圣诞礼物',
};

interface AtticTransitionCurtainProps {
  loadState: CabinLoadState;
  onRetry?: () => void;
  onRevealComplete?: () => void;
}

type CurtainPhase = 'loading' | 'tearing-finish' | 'opening' | 'done' | 'error';

/**
 * Deterministic organic deckle-edge torn-paper ridge across [0..1000].
 * Multi-frequency non-uniform fiber teeth avoid robotic sawtooth triangles and
 * yield authentic interlocking upper/lower torn paper lips with raw cream pulp rim!
 */
function buildDecklePoints(samples = 84): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= samples; i++) {
    const x = (i / samples) * 1000;
    const wave =
      Math.sin(i * 0.42) * 2.5 +
      Math.sin(i * 1.17 + 0.9) * 1.9 +
      Math.cos(i * 2.63 + 0.4) * 1.3 +
      Math.sin(i * 5.31 + 1.7) * 0.8;
    pts.push({ x, y: 12 + wave }); // tight organic fiber ridge inside 28px SVG band
  }
  return pts;
}

/**
 * Festive Vintage Christmas Wrapping Paper Surface (shared cleanly by upper & lower halves
 * so the repeating botanical Christmas pattern aligns seamlessly across the center seam!).
 */
function FestiveChristmasWrappingPattern({ patternId }: { patternId: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    >
      <defs>
        <pattern
          id={patternId}
          width="168"
          height="168"
          patternUnits="userSpaceOnUse"
        >
          {/* Subtle vintage woven tartan hairline plaid */}
          <path
            d="M0 42 H168 M0 126 H168 M42 0 V168 M126 0 V168"
            stroke="rgba(232, 198, 134, 0.085)"
            strokeWidth="1"
          />
          <path
            d="M0 84 H168 M84 0 V168"
            stroke="rgba(26, 68, 46, 0.24)"
            strokeWidth="5"
          />
          <path
            d="M0 84 H168 M84 0 V168"
            stroke="rgba(232, 198, 134, 0.14)"
            strokeWidth="0.9"
            strokeDasharray="3 4"
          />

          {/* Illustrated Layered Christmas Pine Tree (top-left tile quadrant) */}
          <g transform="translate(42, 42)">
            <path
              d="M0 -20 L8 -9 L4 -9 L12 2 L6 2 L15 13 L-15 13 L-6 2 L-12 2 L-4 -9 L-8 -9 Z"
              fill="#1c4731"
              stroke="#dfbe7e"
              strokeWidth="1.05"
              strokeLinejoin="round"
            />
            <rect x="-2.4" y="13" width="4.8" height="5.5" rx="0.8" fill="#8f6339" />
            {/* Tiny golden tree star & ornaments */}
            <path
              d="M0 -25 L1.3 -21.6 L4.6 -20.5 L1.3 -19.4 L0 -16 L-1.3 -19.4 L-4.6 -20.5 L-1.3 -21.6 Z"
              fill="#f3d699"
            />
            <circle cx="-3.5" cy="-2" r="1.4" fill="#f3d699" />
            <circle cx="4.5" cy="5.5" r="1.4" fill="#d9464f" />
            <circle cx="-5.5" cy="8.5" r="1.3" fill="#f3d699" />
          </g>

          {/* Delicate Champagne-Gold 6-Arm Snowflake (top-right tile quadrant) */}
          <g transform="translate(126, 42)" stroke="#e6c88a" strokeWidth="1.1" strokeLinecap="round">
            <line x1="0" y1="-15" x2="0" y2="15" />
            <line x1="-13" y1="-7.5" x2="13" y2="7.5" />
            <line x1="-13" y1="7.5" x2="13" y2="-7.5" />
            <path d="M-3 -11 L0 -8 L3 -11 M-3 11 L0 8 L3 11" fill="none" />
            <path d="M-9 -2 L-6 -4 L-7.5 -7 M9 2 L6 4 L7.5 7" fill="none" />
            <path d="M-9 2 L-6 4 L-7.5 7 M9 -2 L6 -4 L7.5 -7" fill="none" />
            <circle cx="0" cy="0" r="2.2" fill="#5e1722" stroke="#f3d699" strokeWidth="1" />
          </g>

          {/* Festive Holly Leaves & Crimson/Gold Berries (bottom-left tile quadrant) */}
          <g transform="translate(42, 126)">
            <path
              d="M0 0 C-7 -10, -18 -9, -19 -1 C-13 3, -7 7, 0 0 Z"
              fill="#1f4f36"
              stroke="#d9b778"
              strokeWidth="0.95"
            />
            <path
              d="M0 0 C7 -10, 18 -9, 19 -1 C13 3, 7 7, 0 0 Z"
              fill="#1f4f36"
              stroke="#d9b778"
              strokeWidth="0.95"
            />
            <path
              d="M0 1 C-4 9, -2 17, 0 18 C2 17, 4 9, 0 1 Z"
              fill="#173e2a"
              stroke="#d9b778"
              strokeWidth="0.85"
            />
            <circle cx="0" cy="-1.5" r="3" fill="#c9313d" stroke="#f4d89d" strokeWidth="0.7" />
            <circle cx="-3.6" cy="2.6" r="2.6" fill="#d9464f" stroke="#f4d89d" strokeWidth="0.65" />
            <circle cx="3.6" cy="2.6" r="2.6" fill="#b82430" stroke="#f4d89d" strokeWidth="0.65" />
          </g>

          {/* Hanging Vintage Christmas Bauble Ornament (bottom-right tile quadrant) */}
          <g transform="translate(126, 126)">
            <line x1="0" y1="-19" x2="0" y2="-11" stroke="#e4c486" strokeWidth="1" />
            <rect x="-3.2" y="-12" width="6.4" height="3.2" rx="0.8" fill="#d8b46f" />
            <circle
              cx="0"
              cy="2"
              r="11.5"
              fill="#7c1d2b"
              stroke="#e6c788"
              strokeWidth="1.1"
            />
            <path
              d="M-10.5 0 Q0 6 10.5 0 M-9.5 6 Q0 11 9.5 6"
              fill="none"
              stroke="#f2d598"
              strokeWidth="0.9"
              opacity="0.85"
            />
            <circle cx="-3.5" cy="-2" r="2" fill="rgba(255,244,218,0.28)" />
          </g>

          {/* Scattered tiny gold stars & snow dots */}
          <circle cx="84" cy="20" r="1.4" fill="#f3d89c" opacity="0.78" />
          <circle cx="84" cy="148" r="1.4" fill="#f3d89c" opacity="0.78" />
          <circle cx="20" cy="84" r="1.4" fill="#f3d89c" opacity="0.78" />
          <circle cx="148" cy="84" r="1.4" fill="#f3d89c" opacity="0.78" />
          <path
            d="M84 78 L85.4 82.6 L90 84 L85.4 85.4 L84 90 L82.6 85.4 L78 84 L82.6 82.6 Z"
            fill="#f4daa0"
            opacity="0.82"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

/**
 * Hidden Christmas Attic — Festive Christmas Wrapping Paper Center-Tear & Vertical Unfold Curtain
 *
 * - Full-bleed vintage Christmas crimson-tartan wrapping paper adorned with gold-foil pine trees,
 *   snowflakes, holly berries & bauble ornaments.
 * - Center horizontal perforation tear strip IS the live loading progress bar (`0% -> 100%` left-to-right):
 *   as real SPZ bytes stream in, the tear pull-tab zips across the middle, parting an organic
 *   jagged cream-pulp paper slit that leaks warm glowing attic light!
 * - Once loaded (`100%`), plays an authentic paper-tear + unfold cue and slowly opens the upper
 *   and lower torn wrapping-paper halves vertically upward and downward to unveil the live 3D attic!
 */
export function AtticTransitionCurtain({
  loadState,
  onRetry,
  onRevealComplete,
}: AtticTransitionCurtainProps) {
  const [variant, setVariant] = useState<AtticViewportVariant>(() => detectAtticVariant());
  const [phase, setPhase] = useState<CurtainPhase>('loading');
  const [reducedMotion, setReducedMotion] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const topHalfRef = useRef<HTMLDivElement | null>(null);
  const bottomHalfRef = useRef<HTMLDivElement | null>(null);
  const topDeckleRef = useRef<SVGSVGElement | null>(null);
  const bottomDeckleRef = useRef<SVGSVGElement | null>(null);
  const slitGlowRef = useRef<HTMLDivElement | null>(null);
  const untornSealRef = useRef<HTMLDivElement | null>(null);
  const pullTabRef = useRef<HTMLDivElement | null>(null);
  const statusLabelRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);

  const tearCurRef = useRef<number>(0);
  const loadProgressRef = useRef<number>(loadState.progress);
  loadProgressRef.current = loadState.progress;
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  // Deterministic interlocking torn paper deckle paths for upper bottom lip & lower top lip
  const deckle = useMemo(() => {
    const pts = buildDecklePoints(84);
    const upperPulp = `M 0 0 L 1000 0 L 1000 ${(pts[pts.length - 1].y + 5.2).toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${(p.y + 5.2).toFixed(1)}`)
      .join(' ')} Z`;
    const upperPaper = `M 0 0 L 1000 0 L 1000 ${pts[pts.length - 1].y.toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ')} Z`;

    const lowerPulp = `M 0 28 L 1000 28 L 1000 ${(28 - pts[pts.length - 1].y - 5.2).toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${(28 - p.y - 5.2).toFixed(1)}`)
      .join(' ')} Z`;
    const lowerPaper = `M 0 28 L 1000 28 L 1000 ${(28 - pts[pts.length - 1].y).toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${(28 - p.y).toFixed(1)}`)
      .join(' ')} Z`;

    return { upperPulp, upperPaper, lowerPulp, lowerPaper };
  }, []);

  useEffect(() => {
    const onResize = () => setVariant(detectAtticVariant());
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (loadState.status === 'loading') {
      if (phase === 'error' || phase === 'done') {
        mountedAtRef.current = performance.now();
        tearCurRef.current = 0;
        setPhase('loading');
      }
    } else if (loadState.status === 'error') {
      setPhase('error');
    }
  }, [loadState.status, phase]);

  // Once live 3DGS attic is ready, zip the tear strip smoothly to 100% before unfolding up & down!
  useEffect(() => {
    if (loadState.status !== 'ready' || phase !== 'loading') return;

    const minVisibleMs = reducedMotion ? 160 : 480;
    const elapsed = performance.now() - mountedAtRef.current;
    const holdMs = Math.max(0, minVisibleMs - elapsed);

    const startTimer = window.setTimeout(() => {
      playCozyInteractionSfx('paper-tear', undefined, 0.96);
      setPhase(reducedMotion ? 'opening' : 'tearing-finish');
    }, holdMs);

    return () => window.clearTimeout(startTimer);
  }, [loadState.status, phase, reducedMotion]);

  // 60fps zero-React-rerender driver for tear progress & vertical up/down unfolding
  useEffect(() => {
    if (phase === 'done' || reducedMotion) return;

    let rafId = 0;
    let phaseStartAt = 0;
    let tearStartVal = tearCurRef.current;
    const FINISH_TEAR_MS = 340; // crisp satisfying finish of the center tear strip to 100%
    const OPEN_DURATION_MS = 1280; // unhurried vertical opening of top & bottom torn sheets

    const applyTearVisuals = (tearRatio: number, openRatio: number) => {
      const clampedTear = Math.max(0, Math.min(1, tearRatio));
      const clampedOpen = Math.max(0, Math.min(1, openRatio));
      const pctStr = `${(clampedTear * 100).toFixed(2)}%`;

      if (rootRef.current) {
        rootRef.current.dataset.atticTearProgress = clampedTear.toFixed(3);
        rootRef.current.dataset.atticOpenProgress = clampedOpen.toFixed(3);
      }

      // While tearing across [0 -> 100%], the two sheets stay steady around the real 22px tear channel
      // (only flexing slightly once torn), then smoothly glide UP (-108%) and DOWN (+108%) on open!
      const topShift =
        clampedOpen > 0 ? `${(-clampedOpen * 108).toFixed(2)}%` : '0px';
      const botShift =
        clampedOpen > 0 ? `${(clampedOpen * 108).toFixed(2)}%` : '0px';

      if (topHalfRef.current) {
        topHalfRef.current.style.transform = `translate3d(0, ${topShift}, 0)`;
      }
      if (bottomHalfRef.current) {
        bottomHalfRef.current.style.transform = `translate3d(0, ${botShift}, 0)`;
      }

      // Clip the jagged cream-pulp torn deckle lips so they ONLY appear on the already-torn LEFT [0 -> tear%]
      // and never leak past the sealed right-hand perforation strip!
      const rightClipPct = `${((1 - clampedTear) * 100).toFixed(2)}%`;
      const deckleClip = clampedTear >= 0.995 ? 'none' : `inset(0 ${rightClipPct} 0 0)`;
      if (topDeckleRef.current) {
        topDeckleRef.current.style.clipPath = deckleClip;
      }
      if (bottomDeckleRef.current) {
        bottomDeckleRef.current.style.clipPath = deckleClip;
      }

      // Glowing warm center tear slit spans ONLY the already-torn left section [0 -> tearRatio]
      if (slitGlowRef.current) {
        slitGlowRef.current.style.width = pctStr;
        slitGlowRef.current.style.opacity =
          clampedOpen > 0.06
            ? Math.max(0, 1 - (clampedOpen - 0.06) * 3.4).toFixed(3)
            : clampedTear > 0.01
              ? '1'
              : '0';
      }

      // Untorn right-side perforation seal cleanly covers the 22px center channel on [tearRatio -> 100%]
      if (untornSealRef.current) {
        untornSealRef.current.style.left = pctStr;
        untornSealRef.current.style.opacity =
          clampedTear >= 0.994 || clampedOpen > 0.01 ? '0' : '1';
      }

      // Curled-back festive tear-strip pull-tab rides right at the active tear tip
      if (pullTabRef.current) {
        pullTabRef.current.style.left = pctStr;
        const tabFade =
          clampedOpen > 0
            ? Math.max(0, 1 - clampedOpen * 5.0)
            : clampedTear > 0.96
              ? Math.max(0, (1 - clampedTear) / 0.04)
              : 1;
        pullTabRef.current.style.opacity = tabFade.toFixed(3);
      }

      if (statusLabelRef.current) {
        statusLabelRef.current.style.opacity =
          clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 4.5).toFixed(3) : '1';
      }

      // Sync numeric percentage readout directly to the live tear strip position!
      if (pctTextRef.current) {
        pctTextRef.current.textContent = `${Math.round(clampedTear * 100)}%`;
      }
    };

    const tick = (now: number) => {
      if (phase === 'error') {
        applyTearVisuals(tearCurRef.current, 0);
        return;
      }

      if (phase === 'loading') {
        // Real streaming progress drives the center tear strip smoothly from 4% -> 94%
        const target = Math.min(0.94, Math.max(0.04, loadProgressRef.current * 0.94));
        tearCurRef.current += (target - tearCurRef.current) * 0.16;
        applyTearVisuals(tearCurRef.current, 0);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'tearing-finish') {
        if (phaseStartAt === 0) {
          phaseStartAt = now;
          tearStartVal = tearCurRef.current;
        }
        const t = Math.min(1, (now - phaseStartAt) / FINISH_TEAR_MS);
        const eased = 1 - Math.pow(1 - t, 2.4);
        tearCurRef.current = tearStartVal + (1 - tearStartVal) * eased;
        applyTearVisuals(tearCurRef.current, 0);
        if (t >= 1) {
          setPhase('opening');
          return;
        }
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'opening') {
        if (phaseStartAt === 0) {
          phaseStartAt = now;
        }
        const rawT = Math.min(1, (now - phaseStartAt) / OPEN_DURATION_MS);
        // Smooth tactile curtain opening: gentle initial parting, graceful vertical glide up & down
        const eased =
          rawT < 0.5
            ? 2 * rawT * rawT
            : 1 - Math.pow(-2 * rawT + 2, 2.8) / 2;
        applyTearVisuals(1, eased);
        if (rawT >= 1) {
          setPhase('done');
          onRevealCompleteRef.current?.();
          return;
        }
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [phase, reducedMotion]);

  // Reduced-motion graceful fade fallback
  useEffect(() => {
    if (!reducedMotion || phase !== 'opening') return;
    const doneTimer = window.setTimeout(() => {
      setPhase('done');
      onRevealCompleteRef.current?.();
    }, 360);
    return () => window.clearTimeout(doneTimer);
  }, [phase, reducedMotion]);

  if (phase === 'done') return null;

  const isOpening = phase === 'opening';
  const isError = phase === 'error';
  const pct = Math.max(0, Math.min(100, Math.round(loadState.progress * 100)));
  const previewSrc = getAtticAssets(variant).loadingPostcard;

  const wrappingPaperSurfaceStyle = {
    backgroundColor: '#561520',
    backgroundImage: `
      radial-gradient(ellipse 85% 95% at 50% 50%, rgba(128, 34, 48, 0.44) 0%, rgba(78, 18, 28, 0.72) 58%, rgba(44, 10, 16, 0.94) 100%),
      repeating-linear-gradient(0deg, rgba(255, 240, 215, 0.022) 0px, rgba(255, 240, 215, 0.022) 1px, transparent 1px, transparent 3px)
    `,
  } as const;

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-label="正在撕开圣诞礼物纸进入秘密阁楼"
      data-attic-loader="true"
      data-attic-loader-variant={variant}
      data-attic-loader-phase={phase}
      data-attic-loader-progress={pct}
      data-attic-tear-progress="0"
      data-attic-open-progress="0"
      className={`fixed inset-0 z-50 overflow-hidden select-none ${
        isOpening ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        opacity: reducedMotion && isOpening ? 0 : 1,
        transition: reducedMotion ? 'opacity 340ms ease-out' : undefined,
      }}
    >
      {/* Warm Preview Glow Behind Center Slit ONLY while loading; vanishes on `opening`
          so the upper & lower Christmas paper halves unfold directly off the LIVE 3DGS attic! */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: isOpening ? 0 : 1,
          transition: 'opacity 180ms ease-out',
          backgroundColor: '#160c08',
        }}
      >
        <img
          src={previewSrc}
          alt=""
          decoding="async"
          draggable={false}
          className="w-full h-full object-cover"
          style={{ filter: 'brightness(0.92) saturate(1.08) blur(1.5px)' }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 90% 24% at 50% 50%, rgba(255, 214, 134, 0.28) 0%, rgba(18, 10, 7, 0.36) 72%)',
          }}
        />
      </div>

      {/* =====================================================================
          UPPER TORN CHRISTMAS WRAPPING PAPER HALF (glides UPWARD on open!)
          Leaves a crisp 22px center tear-strip channel (`calc(50% - 11px)` each)
          sealed on the right by the intact tear strip and gleaming open on the left!
         ===================================================================== */}
      <div
        ref={topHalfRef}
        data-attic-paper-half="top"
        className="absolute inset-x-0 top-0 will-change-transform"
        style={{ height: 'calc(50% - 11px)' }}
      >
        <div
          className="relative w-full h-full overflow-hidden"
          style={wrappingPaperSurfaceStyle}
        >
          <FestiveChristmasWrappingPattern patternId="attic-xmas-wrap-top" />

          {/* Vertical Vintage Forest-Green & Gold-Trimmed Center Satin Ribbon */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[36px] sm:w-[44px] shadow-[0_0_24px_rgba(0,0,0,0.42)]"
            style={{
              background:
                'linear-gradient(90deg, #133122 0%, #1f4f37 28%, #286446 50%, #1d4933 74%, #102a1d 100%)',
              borderLeft: '1.5px solid rgba(235, 204, 138, 0.62)',
              borderRight: '1.5px solid rgba(235, 204, 138, 0.62)',
            }}
          />

          {/* Vintage Editorial Gift Header Stamp Resting on Upper Half */}
          <div className="pointer-events-none absolute inset-x-0 bottom-10 sm:bottom-12 flex flex-col items-center text-center px-6">
            <div
              className="vintage-paper-surface px-5 sm:px-7 py-2.5 sm:py-3 rounded-[3px] border shadow-[0_14px_38px_rgba(0,0,0,0.46)]"
              style={{ borderColor: 'rgba(208, 174, 110, 0.68)' }}
            >
              <div className="font-cinzel text-[8.5px] sm:text-[9.5px] tracking-[0.28em] uppercase text-[#7d2431]">
                Merry Christmas · For You
              </div>
              <div className="mt-0.5 font-editorial italic text-[20px] sm:text-[24px] leading-tight text-[#25150c]">
                Hidden Christmas Attic
              </div>
            </div>
          </div>
        </div>

        {/* Authentic Jagged Torn Paper Deckle Lip (clipped cleanly to already-torn left [0 -> tear%]) */}
        <svg
          ref={topDeckleRef}
          aria-hidden="true"
          viewBox="0 0 1000 28"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 right-0 -bottom-[14px] w-full h-[16px] overflow-visible"
          style={{
            clipPath: 'inset(0 100% 0 0)',
            filter: 'drop-shadow(0 6px 10px rgba(0, 0, 0, 0.54))',
          }}
        >
          <defs>
            <linearGradient id="attic-deckle-top-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3c0e16" />
              <stop offset="50%" stopColor="#611824" />
              <stop offset="100%" stopColor="#3c0e16" />
            </linearGradient>
          </defs>
          <path d={deckle.upperPulp} fill="#f2e6cf" />
          <path d={deckle.upperPaper} fill="url(#attic-deckle-top-grad)" />
        </svg>
      </div>

      {/* =====================================================================
          LOWER TORN CHRISTMAS WRAPPING PAPER HALF (glides DOWNWARD on open!)
         ===================================================================== */}
      <div
        ref={bottomHalfRef}
        data-attic-paper-half="bottom"
        className="absolute inset-x-0 bottom-0 will-change-transform"
        style={{ height: 'calc(50% - 11px)' }}
      >
        <div
          className="relative w-full h-full overflow-hidden"
          style={wrappingPaperSurfaceStyle}
        >
          <FestiveChristmasWrappingPattern patternId="attic-xmas-wrap-bottom" />

          {/* Matching Vertical Forest-Green & Gold-Trimmed Satin Ribbon */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[36px] sm:w-[44px] shadow-[0_0_24px_rgba(0,0,0,0.42)]"
            style={{
              background:
                'linear-gradient(90deg, #133122 0%, #1f4f37 28%, #286446 50%, #1d4933 74%, #102a1d 100%)',
              borderLeft: '1.5px solid rgba(235, 204, 138, 0.62)',
              borderRight: '1.5px solid rgba(235, 204, 138, 0.62)',
            }}
          />

          {/* Quiet Status Label / Error Retry Nestled Below Center Tear Seam */}
          <div
            ref={statusLabelRef}
            className="absolute inset-x-0 top-10 sm:top-12 flex flex-col items-center px-6 text-center"
          >
            {isError ? (
              <div
                className="vintage-paper-surface max-w-[300px] w-full px-5 py-4 rounded-[3px] border shadow-2xl space-y-3"
                style={{ borderColor: 'rgba(202, 169, 108, 0.68)' }}
              >
                <p className="text-[12px] text-[#7d2431] leading-relaxed">
                  {loadState.errorMessage || '阁楼空间资源加载失败，请重试'}
                </p>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.16em] text-[#25150c] hover:bg-[#8a6c4c]/12 cursor-pointer transition-colors"
                    style={{ borderColor: 'rgba(138, 108, 76, 0.48)' }}
                  >
                    <RotateCcw size={12} strokeWidth={1.6} />
                    <span>重新撕开礼物</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border backdrop-blur-sm shadow-[0_6px_20px_rgba(0,0,0,0.38)]"
                style={{
                  background: 'rgba(36, 9, 14, 0.72)',
                  borderColor: 'rgba(232, 198, 134, 0.36)',
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#f0cd84] shadow-[0_0_8px_rgba(240,205,132,0.9)]" />
                <span className="text-[11px] tracking-[0.14em] text-[#f5ebd8]">
                  {loadState.stageLabel}
                </span>
                <span
                  ref={pctTextRef}
                  className="font-cinzel text-[10.5px] tracking-[0.16em] tabular-nums text-[#ecd092]"
                >
                  {pct}%
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Matching Jagged Torn Paper Deckle Lip on Lower Half Top Edge */}
        <svg
          ref={bottomDeckleRef}
          aria-hidden="true"
          viewBox="0 0 1000 28"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 right-0 -top-[14px] w-full h-[16px] overflow-visible"
          style={{
            clipPath: 'inset(0 100% 0 0)',
            filter: 'drop-shadow(0 -6px 10px rgba(0, 0, 0, 0.54))',
          }}
        >
          <defs>
            <linearGradient id="attic-deckle-bot-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3c0e16" />
              <stop offset="50%" stopColor="#611824" />
              <stop offset="100%" stopColor="#3c0e16" />
            </linearGradient>
          </defs>
          <path d={deckle.lowerPulp} fill="#f2e6cf" />
          <path d={deckle.lowerPaper} fill="url(#attic-deckle-bot-grad)" />
        </svg>
      </div>

      {/* =====================================================================
          CENTER HORIZONTAL TEAR-STRIP PROGRESS MECHANISM (`y = 50%`)
          - Left [0 -> tear%]: Warm golden attic light gleaming out through the freshly torn crack
          - Right [tear% -> 100%]: Intact festive gold-perforated Christmas tear strip waiting to tear
          - Active Tip [tear%]: Tactile curled pull-tab + ribbon curl moving across as progress!
         ===================================================================== */}
      {/* Warm Light Spilling Through Already-Torn Left Crack */}
      <div
        ref={slitGlowRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-[28px] z-10"
        style={{
          width: '0%',
          opacity: 0,
          background:
            'linear-gradient(180deg, rgba(255,214,134,0) 0%, rgba(255,222,150,0.48) 50%, rgba(255,214,134,0) 100%)',
          filter: 'blur(4px)',
        }}
      />

      {/* Untorn Right Side: Intact Christmas Perforated Tear Strip Sealing the 22px Center Channel */}
      <div
        ref={untornSealRef}
        aria-hidden="true"
        data-attic-tear-strip="true"
        className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 h-[34px] z-20 flex flex-col justify-between overflow-hidden"
        style={{
          left: '0%',
          background:
            'linear-gradient(180deg, #4b121b 0%, #6d1c29 22%, #7d2231 50%, #681a26 78%, #471019 100%)',
          boxShadow: '0 4px 18px rgba(0, 0, 0, 0.48)',
        }}
      >
        {/* Top gold perforation line */}
        <div
          className="w-full h-[2px]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(242,216,158,0.82) 0px, rgba(242,216,158,0.82) 7px, transparent 7px, transparent 13px)',
          }}
        />
        {/* Fine festive holly-gold weave inside tear strip */}
        <div className="w-full h-px bg-[#f4daa2]/22" />
        {/* Bottom gold perforation line */}
        <div
          className="w-full h-[2px]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(242,216,158,0.82) 0px, rgba(242,216,158,0.82) 7px, transparent 7px, transparent 13px)',
          }}
        />
      </div>

      {/* Active Moving Tear Pull-Tab & Curled Back Strip Tail (dead-center on y = 50% at exact `pct%`!) */}
      <div
        ref={pullTabRef}
        aria-hidden="true"
        data-attic-tear-tab="true"
        className="pointer-events-none absolute top-1/2 z-30 flex items-center"
        style={{
          left: '0%',
          transform: 'translate(-88%, -50%)',
        }}
      >
        {/* Curled-back cream reverse-side tail of the tearing ribbon strip */}
        <div
          className="w-[54px] sm:w-[74px] h-[28px] rounded-l-full shadow-[0_6px_18px_rgba(0,0,0,0.52)] border-y border-l"
          style={{
            background:
              'linear-gradient(90deg, rgba(206, 184, 146, 0.35) 0%, #e7d6b6 36%, #f8f0df 72%, #d9c39b 100%)',
            borderColor: 'rgba(232, 198, 134, 0.65)',
          }}
        />
        {/* Embossed Burgundy & Gold Pull-Tab Handle right at the tearing edge */}
        <div
          className="-ml-2.5 w-[34px] h-[34px] rounded-full border-2 flex items-center justify-center shadow-[0_6px_22px_rgba(0,0,0,0.62)]"
          style={{
            background:
              'radial-gradient(circle at 35% 32%, #a63242 0%, #6c1a27 70%, #440e17 100%)',
            borderColor: '#ecd092',
          }}
        >
          <span className="font-cinzel text-[13px] text-[#f7e3b9] leading-none">✦</span>
        </div>
      </div>
    </div>
  );
}
