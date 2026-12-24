import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  ATTIC_WRAPPING_PAPER_TILE,
  detectAtticVariant,
  getAtticAssets,
  type AtticViewportVariant,
} from './atticAssets';
import type { CabinLoadState } from '../cabin25d/VintageCabinPostcardLoader';
import { playCozyInteractionSfx } from '../../utils/cozyInteractionAudio';

export const INITIAL_ATTIC_LOAD_STATE: CabinLoadState = {
  status: 'loading',
  progress: 0,
  stageLabel: '正在拉开圣诞礼物纸',
};

interface AtticTransitionCurtainProps {
  loadState: CabinLoadState;
  onRetry?: () => void;
  onRevealComplete?: () => void;
}

type CurtainPhase = 'loading' | 'tearing-finish' | 'opening' | 'done' | 'error';

/**
 * Deterministic high-frequency organic fibrous torn-paper deckle ridge across [0..1000].
 * Combines 5 incommensurate harmonics + fine paper-pulp micro-tears so the ripped edge
 * looks authentically feathery and irregular like torn matte art paper (never sawtooth).
 */
function buildOrganicTornEdge(
  samples: number,
  baseY: number,
  amplitude: number,
  seed: number
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= samples; i++) {
    const x = (i / samples) * 1000;
    const t = i * 0.1 + seed;
    const raw =
      Math.sin(t * 2.1 + seed) * 0.38 +
      Math.sin(t * 5.7 + seed * 1.7) * 0.27 +
      Math.cos(t * 11.3 + seed * 2.3) * 0.19 +
      Math.sin(t * 23.9 + seed * 3.1) * 0.11 +
      Math.cos(t * 41.7 + seed * 0.9) * 0.05;
    pts.push({ x, y: baseY + raw * amplitude });
  }
  return pts;
}

/**
 * Hidden Christmas Attic — Zipper Pull-Strip Wrapping Paper Unwrap Loader (拉链式撕开礼物纸)
 *
 * Faithful to physical corrugated/matte gift-box tear-strip mechanics:
 * - Full-bleed vintage forest-green gouache Christmas wrapping paper tiled seamlessly across
 *   both upper & lower sheets with pixel-locked alignment across the center horizontal axis.
 * - Across the middle runs a die-cut horizontal zipper track: rounded U-notch pull-tab on the
 *   left + dual parallel dashed perforation slits carved directly into the intact green paper
 *   (no mismatched overlaid strip on the right!).
 * - As the 3D Gaussian attic streams in (`0% -> 100%`), the zipper tears progressively from left
 *   to right, exposing the recessed warm creamy-ivory fibrous paper core framed by jagged white
 *   frayed deckle edges while a realistic 3D curled-back paper tongue rides & flutters at the
 *   active tear front casting a soft shadow onto the green wrapping paper below.
 * - Upon completion (`100%`), the zipper snaps cleanly off the right edge with tactile paper-rip
 *   Foley audio and the upper & lower wrapping paper halves glide smoothly apart vertically,
 *   unveiling the live 3D Gaussian Hidden Attic behind their frayed white torn edges!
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
  const topPartingEdgeRef = useRef<HTMLDivElement | null>(null);
  const bottomPartingEdgeRef = useRef<HTMLDivElement | null>(null);
  const zipperLayerRef = useRef<HTMLDivElement | null>(null);
  const tornChannelRef = useRef<HTMLDivElement | null>(null);
  const curlTongueRef = useRef<HTMLDivElement | null>(null);
  const statusPillRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);

  const tearCurRef = useRef<number>(0.04);
  const loadProgressRef = useRef<number>(loadState.progress);
  loadProgressRef.current = loadState.progress;
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  // Precompute ultra-detailed organic deckle paths for the torn channel & parting halves
  const deckle = useMemo(() => {
    const topOuter = buildOrganicTornEdge(180, 11, 5.2, 1.3);
    const topFiber = buildOrganicTornEdge(180, 13.5, 4.4, 2.7);
    const botOuter = buildOrganicTornEdge(180, 89, 5.2, 4.9);
    const botFiber = buildOrganicTornEdge(180, 86.5, 4.4, 6.2);

    const toLine = (pts: Array<{ x: number; y: number }>) =>
      pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    // Inner torn paper channel polygon (starts smoothly inside the left U-shaped finger pull-tab notch!)
    const channelPath =
      `M12,13 ` +
      topOuter
        .filter((p) => p.x >= 12)
        .map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ') +
      ` L1000,88 ` +
      [...botOuter]
        .reverse()
        .filter((p) => p.x >= 12)
        .map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ') +
      ` C2,80 2,20 12,13 Z`;

    // Feathery outer white paper pulp fringe overhanging top & bottom of the channel
    const topFringePath =
      `M12,14 ` +
      topOuter
        .filter((p) => p.x >= 12)
        .map((p) => `L${p.x.toFixed(1)},${(p.y - 3.0).toFixed(1)}`)
        .join(' ') +
      ` L1000,19 ` +
      [...topFiber]
        .reverse()
        .filter((p) => p.x >= 12)
        .map((p) => `L${p.x.toFixed(1)},${(p.y + 3.2).toFixed(1)}`)
        .join(' ') +
      ' Z';

    const botFringePath =
      `M12,86 ` +
      botFiber
        .filter((p) => p.x >= 12)
        .map((p) => `L${p.x.toFixed(1)},${(p.y - 3.2).toFixed(1)}`)
        .join(' ') +
      ` L1000,92 ` +
      [...botOuter]
        .reverse()
        .filter((p) => p.x >= 12)
        .map((p) => `L${p.x.toFixed(1)},${(p.y + 3.0).toFixed(1)}`)
        .join(' ') +
      ' Z';

    // Parting deckle strips attached to the bottom of topHalf and top of bottomHalf during `opening`
    const partTopPts = buildOrganicTornEdge(160, 12, 6.2, 1.3);
    const partBotPts = buildOrganicTornEdge(160, 12, 6.2, 4.9);

    const partTopPaperFill =
      `M0,0 L1000,0 L1000,${partTopPts[partTopPts.length - 1].y.toFixed(1)} ` +
      [...partTopPts]
        .reverse()
        .map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ') +
      ' Z';

    const partBotPaperFill =
      `M0,24 L1000,24 L1000,${partBotPts[partBotPts.length - 1].y.toFixed(1)} ` +
      [...partBotPts]
        .reverse()
        .map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ') +
      ' Z';

    return {
      channelPath,
      topFringePath,
      botFringePath,
      topShadowStroke: toLine(topFiber),
      partTopPaperFill,
      partBotPaperFill,
      partTopStroke: toLine(partTopPts),
      partBotStroke: toLine(partBotPts),
    };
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
        tearCurRef.current = 0.04;
        setPhase('loading');
      }
    } else if (loadState.status === 'error') {
      setPhase('error');
    }
  }, [loadState.status, phase]);

  // Once live 3DGS attic is ready, zip the tear cleanly off the right edge -> split vertically!
  useEffect(() => {
    if (loadState.status !== 'ready' || phase !== 'loading') return;

    const minVisibleMs = reducedMotion ? 160 : 480;
    const elapsed = performance.now() - mountedAtRef.current;
    const holdMs = Math.max(0, minVisibleMs - elapsed);

    const startTimer = window.setTimeout(() => {
      playCozyInteractionSfx('paper-tear', undefined, 1.0);
      setPhase(reducedMotion ? 'opening' : 'tearing-finish');
    }, holdMs);

    return () => window.clearTimeout(startTimer);
  }, [loadState.status, phase, reducedMotion]);

  // 60fps zero-React-rerender driver for zipper progress, curling paper tongue & vertical parting
  useEffect(() => {
    if (phase === 'done' || reducedMotion) return;

    let rafId = 0;
    let phaseStartAt = 0;
    let tearStartVal = tearCurRef.current;
    const FINISH_TEAR_MS = 430;
    const OPEN_DURATION_MS = 1280;

    // Horizontal coordinate mapping: left U-tab sits at 4.5%, torn cream channel begins cleanly inside at 9.2%
    const TAB_LEFT_PCT = 9.2;

    const applyVisuals = (tearRatio: number, openRatio: number, nowMs: number) => {
      const clampedTear = Math.max(0, Math.min(1.08, tearRatio));
      const clampedOpen = Math.max(0, Math.min(1, openRatio));

      if (rootRef.current) {
        rootRef.current.dataset.atticTearProgress = Math.min(1, clampedTear).toFixed(3);
        rootRef.current.dataset.atticOpenProgress = clampedOpen.toFixed(3);
      }

      const tearXPct = TAB_LEFT_PCT + clampedTear * (100 - TAB_LEFT_PCT);

      // Progressive left-to-right clip of the torn cream fibrous channel (container itself spans left 9.2% -> 100%)
      if (tornChannelRef.current) {
        const channelFrac = Math.max(0, Math.min(1, clampedTear));
        const rightClipPct = Math.max(0, (1 - channelFrac) * 100);
        tornChannelRef.current.style.clipPath = `inset(0 ${rightClipPct.toFixed(2)}% 0 0)`;
      }

      // Sculpted curled torn-back paper tongue rides smoothly right at the active tear head!
      if (curlTongueRef.current) {
        const startRamp = Math.min(1, clampedTear / 0.10);
        const exitFade = clampedTear > 0.96 ? Math.max(0, 1 - (clampedTear - 0.96) / 0.11) : 1;
        const flutterDeg = Math.sin(nowMs * 0.011) * 1.45;
        const scaleX = 0.45 + 0.55 * startRamp;
        const scaleY = 0.65 + 0.35 * startRamp;
        curlTongueRef.current.style.left = `${tearXPct.toFixed(2)}%`;
        curlTongueRef.current.style.opacity = (startRamp * exitFade * (1 - clampedOpen * 3)).toFixed(3);
        curlTongueRef.current.style.transform = `translate3d(-12px, -62%, 0) rotate(${flutterDeg.toFixed(2)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
      }

      // Hide center zipper track smoothly the instant vertical parting begins so live 3DGS shows!
      if (zipperLayerRef.current) {
        zipperLayerRef.current.style.opacity =
          clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 6.0).toFixed(3) : '1';
      }

      // Show frayed torn deckle lips along the parting edges ONLY once vertical split begins
      const edgeVis = clampedOpen > 0.005 ? '1' : '0';
      if (topPartingEdgeRef.current) {
        topPartingEdgeRef.current.style.opacity = edgeVis;
      }
      if (bottomPartingEdgeRef.current) {
        bottomPartingEdgeRef.current.style.opacity = edgeVis;
      }

      // Upper & lower halves glide cleanly apart vertically with realistic depth shadow!
      const slidePct = clampedOpen * 112;
      if (topHalfRef.current) {
        topHalfRef.current.style.transform =
          clampedOpen > 0 ? `translate3d(0, ${(-slidePct).toFixed(2)}%, 0)` : 'translate3d(0, 0, 0)';
        topHalfRef.current.style.filter =
          clampedOpen > 0.01 ? 'drop-shadow(0 18px 34px rgba(0, 0, 0, 0.72))' : 'none';
      }
      if (bottomHalfRef.current) {
        bottomHalfRef.current.style.transform =
          clampedOpen > 0 ? `translate3d(0, ${slidePct.toFixed(2)}%, 0)` : 'translate3d(0, 0, 0)';
        bottomHalfRef.current.style.filter =
          clampedOpen > 0.01 ? 'drop-shadow(0 -18px 34px rgba(0, 0, 0, 0.72))' : 'none';
      }

      if (statusPillRef.current) {
        statusPillRef.current.style.opacity =
          clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 4.5).toFixed(3) : '1';
      }
      if (pctTextRef.current) {
        pctTextRef.current.textContent = `${Math.round(Math.min(1, clampedTear) * 100)}%`;
      }
    };

    const tick = (now: number) => {
      if (phase === 'error') {
        applyVisuals(tearCurRef.current, 0, now);
        return;
      }

      if (phase === 'loading') {
        const target = Math.min(0.93, Math.max(0.05, loadProgressRef.current * 0.93));
        tearCurRef.current += (target - tearCurRef.current) * 0.16;
        applyVisuals(tearCurRef.current, 0, now);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'tearing-finish') {
        if (phaseStartAt === 0) {
          phaseStartAt = now;
          tearStartVal = tearCurRef.current;
        }
        const t = Math.min(1, (now - phaseStartAt) / FINISH_TEAR_MS);
        const eased = 1 - Math.pow(1 - t, 2.2);
        tearCurRef.current = tearStartVal + (1.06 - tearStartVal) * eased;
        applyVisuals(tearCurRef.current, 0, now);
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
        const eased =
          rawT < 0.5
            ? 2 * rawT * rawT
            : 1 - Math.pow(-2 * rawT + 2, 2.8) / 2;
        applyVisuals(1.06, eased, now);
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
  const isMobile = variant === 'mobile';
  const pct = Math.max(0, Math.min(100, Math.round(loadState.progress * 100)));
  const previewSrc = getAtticAssets(variant).loadingPostcard;

  // Responsive physical gouache illustration scale (crisp & proportional on both 16:9 & 9:16)
  const tileBgStyle = {
    backgroundImage: `url(${ATTIC_WRAPPING_PAPER_TILE})`,
    backgroundRepeat: 'repeat' as const,
    backgroundSize: isMobile ? '540px 283px' : '920px 481px',
    backgroundPosition: 'center top',
    backgroundColor: '#193628',
  };

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-label="正在沿拉链撕开圣诞礼物纸进入秘密阁楼"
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
      {/* Hidden warm attic preview behind the closed paper during initial load;
          clears immediately on `opening` so the two halves part directly over the LIVE 3DGS attic! */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: isOpening ? 0 : 1,
          transition: 'opacity 140ms ease-out',
          backgroundColor: '#150c07',
        }}
      >
        <img
          src={previewSrc}
          alt=""
          decoding="async"
          draggable={false}
          className="w-full h-full object-cover opacity-50"
          style={{ filter: 'blur(3px)' }}
        />
      </div>

      {/* =====================================================================
          UPPER WRAPPING PAPER HALF (glides smoothly UPWARD on `opening`!)
         ===================================================================== */}
      <div
        ref={topHalfRef}
        data-attic-wrap-half="top"
        className="absolute inset-x-0 top-0 h-1/2 will-change-transform overflow-visible"
      >
        <div className="relative w-full h-full overflow-hidden">
          {/* Full-100vh seamless gouache wrapping paper anchored TOP so seam aligns pixel-for-pixel */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[100vh]"
            style={tileBgStyle}
          />
          {/* Ultra-subtle matte paper edge vignette (preserves vibrant natural gouache colors) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 115% 120% at 50% 100%, transparent 56%, rgba(8, 20, 14, 0.32) 100%)',
            }}
          />
        </div>

        {/* Organic Frayed White-Pulp Torn Paper Lip Revealed Along Bottom Edge During Vertical Open */}
        <div
          ref={topPartingEdgeRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-[-14px] h-[22px] opacity-0"
        >
          <svg
            viewBox="0 0 1000 24"
            preserveAspectRatio="none"
            className="w-full h-full block"
          >
            <path d={deckle.partTopPaperFill} fill="#efe7d6" />
            <path
              d={deckle.partTopStroke}
              fill="none"
              stroke="rgba(255, 252, 244, 0.85)"
              strokeWidth="1.6"
            />
          </svg>
        </div>
      </div>

      {/* =====================================================================
          LOWER WRAPPING PAPER HALF (glides smoothly DOWNWARD on `opening`!)
         ===================================================================== */}
      <div
        ref={bottomHalfRef}
        data-attic-wrap-half="bottom"
        className="absolute inset-x-0 bottom-0 h-1/2 will-change-transform overflow-visible"
      >
        <div className="relative w-full h-full overflow-hidden">
          {/* Full-100vh seamless gouache wrapping paper anchored BOTTOM so seam aligns pixel-for-pixel */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[100vh]"
            style={tileBgStyle}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 115% 120% at 50% 0%, transparent 56%, rgba(8, 20, 14, 0.34) 100%)',
            }}
          />
        </div>

        {/* Organic Frayed White-Pulp Torn Paper Lip Revealed Along Top Edge During Vertical Open */}
        <div
          ref={bottomPartingEdgeRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-[-14px] h-[22px] opacity-0"
        >
          <svg
            viewBox="0 0 1000 24"
            preserveAspectRatio="none"
            className="w-full h-full block"
          >
            <path d={deckle.partBotPaperFill} fill="#efe7d6" />
            <path
              d={deckle.partBotStroke}
              fill="none"
              stroke="rgba(255, 252, 244, 0.85)"
              strokeWidth="1.6"
            />
          </svg>
        </div>
      </div>

      {/* =====================================================================
          CENTER HORIZONTAL ZIPPER PULL-STRIP TRACK (拉链式易撕条)
          1. Intact die-cut double perforation lines + left U-shaped finger notch
          2. Progressively torn recessed creamy-ivory fibrous paper channel
          3. Realistic 3D curled-back torn paper tongue riding at tear head!
         ===================================================================== */}
      <div
        ref={zipperLayerRef}
        data-attic-zipper-track="true"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 h-[62px] sm:h-[76px]"
      >
        {/* 1. INTACT DIE-CUT DOUBLE PERFORATION SLITS + LEFT U-NOTCH TAB
            Carved directly into the forest-green paper — ZERO solid sticker on the right! */}
        <div className="absolute inset-0">
          {/* Left semi-circular die-cut finger pull-tab notch (matches reference left tab cleanly!) */}
          <div
            className="absolute left-[4.4%] top-[6px] bottom-[6px] w-[5.8%] min-w-[38px] max-w-[106px] rounded-l-full"
            style={{
              borderLeft: '2px solid rgba(5, 16, 10, 0.82)',
              borderTop: '2px solid rgba(5, 16, 10, 0.78)',
              borderBottom: '2px solid rgba(5, 16, 10, 0.78)',
              boxShadow:
                'inset 1.5px 1.5px 0 rgba(182, 218, 194, 0.24), 0 0 8px rgba(4, 14, 9, 0.34)',
            }}
          />

          {/* Top horizontal die-cut zipper perforation track */}
          <div
            className="absolute top-[6px] left-[9.8%] right-0 h-[3px]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(90deg, rgba(4, 14, 9, 0.84) 0px, rgba(4, 14, 9, 0.84) 15px, transparent 15px, transparent 22px)',
              boxShadow: '0 1px 0 rgba(188, 224, 198, 0.22)',
            }}
          />

          {/* Bottom horizontal die-cut zipper perforation track */}
          <div
            className="absolute bottom-[6px] left-[9.8%] right-0 h-[3px]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(90deg, rgba(4, 14, 9, 0.84) 0px, rgba(4, 14, 9, 0.84) 15px, transparent 15px, transparent 22px)',
              boxShadow: '0 1px 0 rgba(188, 224, 198, 0.22)',
            }}
          />
        </div>

        {/* 2. ALREADY-TORN RECESSED CREAMY FIBROUS PAPER CHANNEL (nested right behind left finger tab!) */}
        <div
          ref={tornChannelRef}
          className="absolute inset-y-0 left-[9.2%] right-0"
          style={{ clipPath: 'inset(0 96% 0 0)' }}
        >
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            className="w-full h-full block overflow-visible"
          >
            <defs>
              <linearGradient id="attic-torn-core-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#cfc3ad" />
                <stop offset="16%" stopColor="#e8dfd0" />
                <stop offset="56%" stopColor="#f1eadb" />
                <stop offset="88%" stopColor="#e6dcc9" />
                <stop offset="100%" stopColor="#d6cab4" />
              </linearGradient>
              <filter id="attic-torn-pulp-noise" x="0%" y="0%" width="100%" height="100%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.65"
                  numOctaves="4"
                  stitchTiles="stitch"
                />
                <feColorMatrix type="saturate" values="0.15" />
              </filter>
              <clipPath id="attic-torn-channel-clip">
                <path d={deckle.channelPath} />
              </clipPath>
            </defs>

            {/* Outer feathery white-pulp torn fiber fringe along upper & lower green edges */}
            <path d={deckle.topFringePath} fill="#f4eee2" opacity="0.92" />
            <path d={deckle.botFringePath} fill="#f4eee2" opacity="0.90" />

            {/* Recessed warm creamy-ivory raw paper substrate */}
            <path d={deckle.channelPath} fill="url(#attic-torn-core-grad)" />

            {/* Fine tactile matte paper-fiber grain clipped strictly inside torn channel */}
            <rect
              x="0"
              y="0"
              width="1000"
              height="100"
              filter="url(#attic-torn-pulp-noise)"
              opacity="0.24"
              clipPath="url(#attic-torn-channel-clip)"
              style={{ mixBlendMode: 'multiply' }}
            />

            {/* Soft cast shadow along the top ripped paper lip for genuine physical depth */}
            <path
              d={deckle.topShadowStroke}
              fill="none"
              stroke="rgba(16, 30, 22, 0.34)"
              strokeWidth="4.2"
              clipPath="url(#attic-torn-channel-clip)"
            />
          </svg>
        </div>

        {/* 3. HERO SHOWSTOPPER: 3D CURLED-BACK TORN PAPER TONGUE RIDING AT THE ACTIVE TEAR HEAD */}
        <div
          ref={curlTongueRef}
          data-attic-zipper-curl="true"
          className="absolute top-1/2 w-[124px] h-[118px] sm:w-[172px] sm:h-[162px] origin-left will-change-transform"
          style={{
            left: '11%',
            transform: 'translate3d(-12px, -62%, 0)',
          }}
        >
          <svg
            viewBox="0 0 160 156"
            className="w-full h-full block overflow-visible"
            fill="none"
          >
            <defs>
              {/* Soft curved drop shadow cast by the lifted curled paper onto the green wrapping paper */}
              <filter id="attic-curl-shadow" x="-30%" y="-25%" width="170%" height="170%">
                <feDropShadow
                  dx="8"
                  dy="16"
                  stdDeviation="9"
                  floodColor="#06120b"
                  floodOpacity="0.62"
                />
              </filter>

              {/* 3D cylindrical matte paper shading across the arched curl */}
              <linearGradient id="attic-curl-paper-grad" x1="8%" y1="92%" x2="88%" y2="18%">
                <stop offset="0%" stopColor="#bfb29a" />
                <stop offset="22%" stopColor="#e5dccb" />
                <stop offset="48%" stopColor="#f8f3e8" />
                <stop offset="72%" stopColor="#ebe2d1" />
                <stop offset="100%" stopColor="#cfc3ad" />
              </linearGradient>

              {/* Inner fold highlight along the peeling crease */}
              <linearGradient id="attic-curl-crease" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#142d20" stopOpacity="0.88" />
                <stop offset="55%" stopColor="#1e4230" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#1e4230" stopOpacity="0" />
              </linearGradient>

              <filter id="attic-curl-grain" x="0%" y="0%" width="100%" height="100%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.88"
                  numOctaves="3"
                  stitchTiles="stitch"
                />
                <feColorMatrix type="saturate" values="0.1" />
              </filter>

              <clipPath id="attic-curl-shape-clip">
                <path d="M16,134 C12,118 11,100 18,84 C27,62 49,49 74,40 C98,31 118,22 135,16 L139,20 L134,26 L142,33 L137,40 L144,47 L139,55 L146,62 L139,71 C119,77 99,85 82,96 C66,106 54,120 42,135 L35,131 L29,136 L22,131 Z" />
              </clipPath>
            </defs>

            {/* Ambient contact shadow hugging the lower fold root */}
            <ellipse
              cx="56"
              cy="128"
              rx="42"
              ry="14"
              fill="rgba(5, 16, 10, 0.44)"
              transform="rotate(-14 56 128)"
            />

            {/* Tiny authentic glimpse of the dark green printed outer face tucked inside the curl fold */}
            <path
              d="M14,132 C18,116 28,104 42,96 C54,90 64,96 50,114 C39,127 28,136 16,136 Z"
              fill="url(#attic-curl-crease)"
            />

            {/* Main Curled-Back Matte Fibrous Torn Paper Ribbon with organic jagged torn edges */}
            <g filter="url(#attic-curl-shadow)">
              <path
                d="M16,134
                   C11,122 10,108 13,95
                   L17,91 L14,85 L20,78 L19,73 L27,66 L29,61 L39,55 L43,50 L54,46 L60,41 L73,38 L81,33 L95,30 L104,25 L118,22 L127,16 L136,16
                   L139,22 L135,27 L142,34 L138,41 L144,48 L139,56 L146,63 L139,71
                   L131,73 L123,78 L113,80 L104,85 L94,88 L85,95 L75,100 L66,109 L56,117 L48,128 L41,135
                   L34,131 L28,136 L22,132 Z"
                fill="url(#attic-curl-paper-grad)"
                stroke="#f9f5eb"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              {/* Matte handmade cotton-paper micro-texture across the curled ribbon */}
              <rect
                x="8"
                y="10"
                width="144"
                height="134"
                filter="url(#attic-curl-grain)"
                opacity="0.22"
                clipPath="url(#attic-curl-shape-clip)"
                style={{ mixBlendMode: 'multiply' }}
              />
              {/* Soft specular crest catchlight along the 3D paper curve */}
              <path
                d="M28,106 C38,83 59,68 88,57 C107,50 123,44 137,38"
                stroke="rgba(255, 253, 248, 0.58)"
                strokeWidth="5.5"
                strokeLinecap="round"
                opacity="0.65"
                clipPath="url(#attic-curl-shape-clip)"
              />
            </g>
          </svg>
        </div>
      </div>

      {/* Quiet Editorial Progress Readout / Error Retry Card */}
      <div
        ref={statusPillRef}
        className="absolute inset-x-0 bottom-[6%] sm:bottom-[6.5%] z-30 flex flex-col items-center px-6 text-center"
      >
        {isError ? (
          <div
            className="editorial-stationery-card max-w-[300px] w-full px-5 py-4 rounded-[2px] border shadow-2xl space-y-3"
            style={{ borderColor: 'rgba(182, 148, 96, 0.65)' }}
          >
            <p className="text-[12px] text-[#7d2431] leading-relaxed">
              {loadState.errorMessage || '阁楼空间资源加载失败，请重试'}
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.16em] text-[#1f140d] hover:bg-[#8a6c4c]/12 cursor-pointer transition-colors"
                style={{ borderColor: 'rgba(138, 108, 76, 0.48)' }}
              >
                <RotateCcw size={12} strokeWidth={1.5} />
                <span>重新拆开礼物</span>
              </button>
            )}
          </div>
        ) : (
          <div
            className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border backdrop-blur-sm shadow-[0_8px_24px_rgba(0,0,0,0.44)]"
            style={{
              background: 'rgba(13, 30, 22, 0.78)',
              borderColor: 'rgba(232, 206, 152, 0.36)',
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#efd291] shadow-[0_0_8px_rgba(239,210,145,0.9)]" />
            <span className="text-[11px] font-light tracking-[0.16em] text-[#f5eedf]">
              {loadState.stageLabel}
            </span>
            <span
              ref={pctTextRef}
              className="font-cinzel text-[10.5px] tracking-[0.16em] tabular-nums text-[#edd094]"
            >
              {pct}%
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
