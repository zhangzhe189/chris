import { useEffect, useRef, useState } from 'react';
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
  stageLabel: '正在拉动阁楼暗门拉绳',
};

interface AtticTransitionCurtainProps {
  loadState: CabinLoadState;
  onRetry?: () => void;
  onRevealComplete?: () => void;
}

type HatchPhase = 'loading' | 'unlatching' | 'opening' | 'done' | 'error';

/**
 * Rich Hand-Crafted Walnut Timber Ceiling Planks Surface (matches Vintage Noel 1F &
 * Hidden Attic 2F walnut woodwork seamlessly, with plank bevels, subtle wood grain & brass nails).
 */
function WalnutCeilingPlanks({ patternId }: { patternId: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    >
      <defs>
        <pattern
          id={patternId}
          width="240"
          height="288"
          patternUnits="userSpaceOnUse"
        >
          {/* Four alternating warm dark walnut timber ceiling boards */}
          <rect x="0" y="0" width="240" height="72" fill="#2a170e" />
          <rect x="0" y="72" width="240" height="72" fill="#23120a" />
          <rect x="0" y="144" width="240" height="72" fill="#2e190f" />
          <rect x="0" y="216" width="240" height="72" fill="#211109" />

          {/* Subtle organic wood grain streaks */}
          <g stroke="rgba(128, 76, 40, 0.14)" fill="none" strokeLinecap="round">
            <path d="M0 16 Q64 11 128 17 T240 15" strokeWidth="1.4" />
            <path d="M0 38 Q80 44 160 36 T240 40" strokeWidth="1.1" />
            <path d="M0 58 Q55 54 118 60 T240 57" strokeWidth="0.9" />
            <path d="M0 92 Q70 86 142 94 T240 90" strokeWidth="1.3" />
            <path d="M0 118 Q60 124 134 116 T240 120" strokeWidth="1.0" />
            <path d="M0 164 Q76 158 152 166 T240 162" strokeWidth="1.35" />
            <path d="M0 192 Q52 198 122 190 T240 194" strokeWidth="1.0" />
            <path d="M0 236 Q84 230 166 238 T240 234" strokeWidth="1.25" />
            <path d="M0 264 Q62 270 138 262 T240 266" strokeWidth="0.95" />
          </g>

          {/* Deeper walnut growth shadow lines */}
          <g stroke="rgba(10, 4, 2, 0.32)" fill="none">
            <path d="M0 28 Q90 32 180 26 T240 29" strokeWidth="1.2" />
            <path d="M0 105 Q75 101 155 108 T240 104" strokeWidth="1.1" />
            <path d="M0 179 Q96 184 188 177 T240 181" strokeWidth="1.2" />
            <path d="M0 250 Q70 246 152 253 T240 249" strokeWidth="1.1" />
          </g>

          {/* Plank tongue-and-groove bevel seams */}
          <line x1="0" y1="0.8" x2="240" y2="0.8" stroke="rgba(164, 108, 62, 0.14)" strokeWidth="1" />
          <line x1="0" y1="71.5" x2="240" y2="71.5" stroke="rgba(6, 3, 1, 0.72)" strokeWidth="1.6" />
          <line x1="0" y1="72.8" x2="240" y2="72.8" stroke="rgba(164, 108, 62, 0.12)" strokeWidth="1" />
          <line x1="0" y1="143.5" x2="240" y2="143.5" stroke="rgba(6, 3, 1, 0.74)" strokeWidth="1.6" />
          <line x1="0" y1="144.8" x2="240" y2="144.8" stroke="rgba(164, 108, 62, 0.14)" strokeWidth="1" />
          <line x1="0" y1="215.5" x2="240" y2="215.5" stroke="rgba(6, 3, 1, 0.72)" strokeWidth="1.6" />
          <line x1="0" y1="216.8" x2="240" y2="216.8" stroke="rgba(164, 108, 62, 0.11)" strokeWidth="1" />
          <line x1="0" y1="287.5" x2="240" y2="287.5" stroke="rgba(6, 3, 1, 0.74)" strokeWidth="1.6" />

          {/* Staggered board butt-joints with tiny forged iron nail heads */}
          <line x1="112" y1="0" x2="112" y2="72" stroke="rgba(6, 3, 1, 0.52)" strokeWidth="1.2" />
          <circle cx="105" cy="18" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
          <circle cx="105" cy="54" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
          <circle cx="119" cy="18" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
          <circle cx="119" cy="54" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />

          <line x1="204" y1="144" x2="204" y2="216" stroke="rgba(6, 3, 1, 0.52)" strokeWidth="1.2" />
          <circle cx="197" cy="162" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
          <circle cx="197" cy="198" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
          <circle cx="211" cy="162" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
          <circle cx="211" cy="198" r="1.4" fill="#140a05" stroke="rgba(176,136,88,0.22)" strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

/** Forged Antique-Brass Strap Hinge Mounted Along Outer Attic Hatch Molding */
function BrassStrapHinge({ side }: { side: 'left' | 'right' }) {
  const isLeft = side === 'left';
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute ${
        isLeft ? 'left-0 rounded-r-full' : 'right-0 rounded-l-full'
      } w-[34px] sm:w-[48px] h-[14px] sm:h-[16px] flex items-center justify-around px-2 shadow-[0_4px_12px_rgba(0,0,0,0.62)] border`}
      style={{
        background:
          'linear-gradient(180deg, #9d7942 0%, #c9a35f 36%, #8f6a34 72%, #5c401c 100%)',
        borderColor: 'rgba(238, 206, 144, 0.48)',
      }}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#3a2510] shadow-[inset_0_1px_1px_rgba(255,232,182,0.45)]" />
      <span className="w-1.5 h-1.5 rounded-full bg-[#3a2510] shadow-[inset_0_1px_1px_rgba(255,232,182,0.45)]" />
    </div>
  );
}

/**
 * Hidden Christmas Attic — Pull-Down Ceiling Hatch Cord & Dual-Leaf Timber Trapdoor Loader
 *
 * - Full-bleed dark walnut timber ceiling with a recessed double-leaf attic trapdoor,
 *   forged antique-brass strap hinges, and central spring latch plate.
 * - A braided hemp pull cord with an antique-brass pull ring & burgundy-gold Christmas tassel
 *   hangs from the ceiling hatch latch and acts directly as the live loading progress indicator
 *   (`0% -> 100%` downward pull) while warm attic fairy-light glow intensifies along the door seam!
 * - On completion (`100%`), snaps the brass latch open with authentic Foley audio, retracts the
 *   pull cord, and swings both walnut ceiling doors smoothly outward in 3D perspective directly
 *   over the live 3D Gaussian Hidden Attic!
 */
export function AtticTransitionCurtain({
  loadState,
  onRetry,
  onRevealComplete,
}: AtticTransitionCurtainProps) {
  const [variant, setVariant] = useState<AtticViewportVariant>(() => detectAtticVariant());
  const [phase, setPhase] = useState<HatchPhase>('loading');
  const [reducedMotion, setReducedMotion] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const leftDoorRef = useRef<HTMLDivElement | null>(null);
  const rightDoorRef = useRef<HTMLDivElement | null>(null);
  const seamGlowRef = useRef<HTMLDivElement | null>(null);
  const cordWrapRef = useRef<HTMLDivElement | null>(null);
  const cordLineRef = useRef<HTMLDivElement | null>(null);
  const cordHandleRef = useRef<HTMLDivElement | null>(null);
  const statusPillRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);

  const pullCurRef = useRef<number>(0);
  const loadProgressRef = useRef<number>(loadState.progress);
  loadProgressRef.current = loadState.progress;
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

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
        pullCurRef.current = 0;
        setPhase('loading');
      }
    } else if (loadState.status === 'error') {
      setPhase('error');
    }
  }, [loadState.status, phase]);

  // Once live 3DGS attic is ready, finish the final pull tug -> brass latch click -> open hatch!
  useEffect(() => {
    if (loadState.status !== 'ready' || phase !== 'loading') return;

    const minVisibleMs = reducedMotion ? 160 : 500;
    const elapsed = performance.now() - mountedAtRef.current;
    const holdMs = Math.max(0, minVisibleMs - elapsed);

    const startTimer = window.setTimeout(() => {
      playCozyInteractionSfx('attic-hatch', undefined, 0.98);
      setPhase(reducedMotion ? 'opening' : 'unlatching');
    }, holdMs);

    return () => window.clearTimeout(startTimer);
  }, [loadState.status, phase, reducedMotion]);

  // 60fps zero-React-rerender driver for pull-cord extension, seam light bloom & 3D hatch opening
  useEffect(() => {
    if (phase === 'done' || reducedMotion) return;

    let rafId = 0;
    let phaseStartAt = 0;
    let pullStartVal = pullCurRef.current;
    const UNLATCH_MS = 340; // tactile final tug & brass spring release
    const OPEN_DURATION_MS = 1320; // stately outward swing of both walnut trapdoor leaves

    const applyVisuals = (pullRatio: number, openRatio: number, nowMs: number) => {
      const clampedPull = Math.max(0, Math.min(1, pullRatio));
      const clampedOpen = Math.max(0, Math.min(1, openRatio));

      if (rootRef.current) {
        rootRef.current.dataset.atticPullProgress = clampedPull.toFixed(3);
        rootRef.current.dataset.atticOpenProgress = clampedOpen.toFixed(3);
        // Keep back-compat attribute names populated cleanly for any existing QA checks
        rootRef.current.dataset.atticTearProgress = clampedPull.toFixed(3);
      }

      // Cord extends smoothly downward from top brass grommet (`16%` -> `58%` of viewport height!)
      const cordHeightVh = 13 + clampedPull * 42;
      const swayDeg =
        clampedOpen > 0
          ? 0
          : Math.sin(nowMs * 0.0024) * (1.2 + clampedPull * 0.9);

      if (cordLineRef.current) {
        cordLineRef.current.style.height = `${cordHeightVh.toFixed(2)}vh`;
      }
      if (cordHandleRef.current) {
        cordHandleRef.current.style.transform = `rotate(${swayDeg.toFixed(2)}deg)`;
      }
      if (cordWrapRef.current) {
        const retractVh = clampedOpen > 0 ? clampedOpen * 38 : 0;
        const cordOpacity =
          clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 3.6) : 1;
        cordWrapRef.current.style.transform = `translate3d(-50%, ${(-retractVh).toFixed(2)}vh, 0)`;
        cordWrapRef.current.style.opacity = cordOpacity.toFixed(3);
      }

      // Warm golden upstairs attic glow intensifies steadily along the center hatch seam as cord pulls down
      if (seamGlowRef.current) {
        const baseGlow = 0.16 + clampedPull * 0.68;
        const bloomBoost = clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 2.4) : 1;
        seamGlowRef.current.style.opacity = (baseGlow * bloomBoost).toFixed(3);
        const spreadPx = 6 + clampedPull * 22 + (clampedOpen > 0 ? clampedOpen * 60 : 0);
        seamGlowRef.current.style.width = `${spreadPx.toFixed(1)}px`;
      }

      // Double-leaf walnut ceiling trapdoors swing gracefully outward in 3D perspective!
      const slidePct = clampedOpen * 106;
      const swingDeg = Math.sin(Math.min(1, clampedOpen * 1.15) * Math.PI * 0.5) * 24;
      if (leftDoorRef.current) {
        leftDoorRef.current.style.transform =
          clampedOpen > 0
            ? `translate3d(${(-slidePct).toFixed(2)}%, 0, 0) rotateY(${swingDeg.toFixed(2)}deg)`
            : 'translate3d(0, 0, 0) rotateY(0deg)';
        leftDoorRef.current.style.boxShadow =
          clampedOpen > 0.01
            ? 'inset -1px 0 0 rgba(235, 194, 122, 0.28), 14px 0 42px rgba(0, 0, 0, 0.72)'
            : 'inset -0.5px 0 0 rgba(235, 194, 122, 0.16)';
      }
      if (rightDoorRef.current) {
        rightDoorRef.current.style.transform =
          clampedOpen > 0
            ? `translate3d(${slidePct.toFixed(2)}%, 0, 0) rotateY(${(-swingDeg).toFixed(2)}deg)`
            : 'translate3d(0, 0, 0) rotateY(0deg)';
        rightDoorRef.current.style.boxShadow =
          clampedOpen > 0.01
            ? 'inset 1px 0 0 rgba(235, 194, 122, 0.28), -14px 0 42px rgba(0, 0, 0, 0.72)'
            : 'inset 0.5px 0 0 rgba(235, 194, 122, 0.16)';
      }

      if (statusPillRef.current) {
        statusPillRef.current.style.opacity =
          clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 4.2).toFixed(3) : '1';
      }
      if (pctTextRef.current) {
        pctTextRef.current.textContent = `${Math.round(clampedPull * 100)}%`;
      }
    };

    const tick = (now: number) => {
      if (phase === 'error') {
        applyVisuals(pullCurRef.current, 0, now);
        return;
      }

      if (phase === 'loading') {
        const target = Math.min(0.94, Math.max(0.05, loadProgressRef.current * 0.94));
        pullCurRef.current += (target - pullCurRef.current) * 0.16;
        applyVisuals(pullCurRef.current, 0, now);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'unlatching') {
        if (phaseStartAt === 0) {
          phaseStartAt = now;
          pullStartVal = pullCurRef.current;
        }
        const t = Math.min(1, (now - phaseStartAt) / UNLATCH_MS);
        const eased = 1 - Math.pow(1 - t, 2.5);
        pullCurRef.current = pullStartVal + (1 - pullStartVal) * eased;
        applyVisuals(pullCurRef.current, 0, now);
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
        // Smooth weighted oak trapdoor glide: unhurried release, sweeping open reveal
        const eased =
          rawT < 0.5
            ? 2 * rawT * rawT
            : 1 - Math.pow(-2 * rawT + 2, 2.7) / 2;
        applyVisuals(1, eased, now);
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
  const pct = Math.max(0, Math.min(100, Math.round(loadState.progress * 100)));
  const previewSrc = getAtticAssets(variant).loadingPostcard;

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-label="正在拉动阁楼暗门拉绳进入秘密阁楼"
      data-attic-loader="true"
      data-attic-loader-variant={variant}
      data-attic-loader-phase={phase}
      data-attic-loader-progress={pct}
      data-attic-pull-progress="0"
      data-attic-tear-progress="0"
      data-attic-open-progress="0"
      className={`fixed inset-0 z-50 overflow-hidden select-none ${
        isOpening ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        perspective: '1400px',
        opacity: reducedMotion && isOpening ? 0 : 1,
        transition: reducedMotion ? 'opacity 340ms ease-out' : undefined,
      }}
    >
      {/* Subtle warm attic light preview behind the closed crack ONLY during loading;
          disappears on `opening` so the walnut ceiling doors open directly onto the LIVE 3DGS attic! */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: isOpening ? 0 : 1,
          transition: 'opacity 160ms ease-out',
          backgroundColor: '#130a06',
        }}
      >
        <img
          src={previewSrc}
          alt=""
          decoding="async"
          draggable={false}
          className="w-full h-full object-cover opacity-55"
          style={{ filter: 'blur(3px) saturate(1.12)' }}
        />
      </div>

      {/* =====================================================================
          LEFT WALNUT TIMBER CEILING HATCH DOOR (swings smoothly left on open!)
         ===================================================================== */}
      <div
        ref={leftDoorRef}
        data-attic-hatch-door="left"
        className="absolute inset-y-0 left-0 w-1/2 origin-left will-change-transform overflow-hidden"
        style={{
          boxShadow: 'inset -0.5px 0 0 rgba(235, 194, 122, 0.16)',
        }}
      >
        {/* Full-width walnut ceiling planks anchored left */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-[100vw]">
          <WalnutCeilingPlanks patternId="attic-hatch-wood-left" />
        </div>

        {/* Warm architectural depth vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 140% 90% at 100% 50%, rgba(255, 198, 118, 0.08) 0%, rgba(16, 8, 4, 0.42) 64%, rgba(8, 4, 2, 0.78) 100%)',
          }}
        />

        {/* Recessed Chamfered Ceiling Trapdoor Frame (Left Leaf Half) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[12%] bottom-[12%] left-[10%] sm:left-[22%] right-0 border-y-[3px] border-l-[3px] rounded-l-[3px]"
          style={{
            borderColor: 'rgba(136, 94, 52, 0.56)',
            boxShadow:
              'inset 8px 0 26px rgba(0,0,0,0.52), inset 0 8px 22px rgba(0,0,0,0.46), inset 0 -8px 22px rgba(0,0,0,0.46), -6px 0 18px rgba(0,0,0,0.45)',
          }}
        >
          {/* Inner brass-lined recessed door coffer */}
          <div
            className="absolute top-3.5 bottom-3.5 left-3.5 right-1.5 border-y border-l rounded-l-[2px]"
            style={{
              borderColor: 'rgba(218, 180, 116, 0.28)',
              background:
                'linear-gradient(90deg, rgba(14,7,4,0.22) 0%, rgba(44,24,14,0.08) 85%, rgba(255,212,138,0.08) 100%)',
            }}
          />
          {/* Two forged antique-brass strap hinges on outer left stile */}
          <div className="absolute top-[22%] left-0 -translate-x-1">
            <BrassStrapHinge side="left" />
          </div>
          <div className="absolute bottom-[22%] left-0 -translate-x-1">
            <BrassStrapHinge side="left" />
          </div>
        </div>

        {/* Left half of center antique-brass latch plate */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[16%] right-0 -translate-y-1/2 w-[26px] sm:w-[32px] h-[44px] sm:h-[50px] rounded-l-[4px] border-y border-l shadow-[0_6px_18px_rgba(0,0,0,0.6)]"
          style={{
            background:
              'linear-gradient(180deg, #8b6835 0%, #c8a25d 35%, #896432 72%, #523919 100%)',
            borderColor: 'rgba(242, 212, 150, 0.52)',
          }}
        />
      </div>

      {/* =====================================================================
          RIGHT WALNUT TIMBER CEILING HATCH DOOR (swings smoothly right on open!)
         ===================================================================== */}
      <div
        ref={rightDoorRef}
        data-attic-hatch-door="right"
        className="absolute inset-y-0 right-0 w-1/2 origin-right will-change-transform overflow-hidden"
        style={{
          boxShadow: 'inset 0.5px 0 0 rgba(235, 194, 122, 0.16)',
        }}
      >
        {/* Full-width walnut ceiling planks anchored right so planks align seamlessly across x = 50% */}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-[100vw]">
          <WalnutCeilingPlanks patternId="attic-hatch-wood-right" />
        </div>

        {/* Warm architectural depth vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 140% 90% at 0% 50%, rgba(255, 198, 118, 0.08) 0%, rgba(16, 8, 4, 0.42) 64%, rgba(8, 4, 2, 0.78) 100%)',
          }}
        />

        {/* Recessed Chamfered Ceiling Trapdoor Frame (Right Leaf Half) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[12%] bottom-[12%] right-[10%] sm:right-[22%] left-0 border-y-[3px] border-r-[3px] rounded-r-[3px]"
          style={{
            borderColor: 'rgba(136, 94, 52, 0.56)',
            boxShadow:
              'inset -8px 0 26px rgba(0,0,0,0.52), inset 0 8px 22px rgba(0,0,0,0.46), inset 0 -8px 22px rgba(0,0,0,0.46), 6px 0 18px rgba(0,0,0,0.45)',
          }}
        >
          {/* Inner brass-lined recessed door coffer */}
          <div
            className="absolute top-3.5 bottom-3.5 right-3.5 left-1.5 border-y border-r rounded-r-[2px]"
            style={{
              borderColor: 'rgba(218, 180, 116, 0.28)',
              background:
                'linear-gradient(270deg, rgba(14,7,4,0.22) 0%, rgba(44,24,14,0.08) 85%, rgba(255,212,138,0.08) 100%)',
            }}
          />
          {/* Two forged antique-brass strap hinges on outer right stile */}
          <div className="absolute top-[22%] right-0 translate-x-1">
            <BrassStrapHinge side="right" />
          </div>
          <div className="absolute bottom-[22%] right-0 translate-x-1">
            <BrassStrapHinge side="right" />
          </div>
        </div>

        {/* Right half of center antique-brass latch plate */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[16%] left-0 -translate-y-1/2 w-[26px] sm:w-[32px] h-[44px] sm:h-[50px] rounded-r-[4px] border-y border-r shadow-[0_6px_18px_rgba(0,0,0,0.6)]"
          style={{
            background:
              'linear-gradient(180deg, #8b6835 0%, #c8a25d 35%, #896432 72%, #523919 100%)',
            borderColor: 'rgba(242, 212, 150, 0.52)',
          }}
        />
      </div>

      {/* =====================================================================
          WARM GOLDEN ATTIC LIGHT LEAKING THROUGH CENTER HATCH SEAM (`x = 50%`)
          Intensifies warmly as the pull cord draws down from 0% -> 100%!
         ===================================================================== */}
      <div
        ref={seamGlowRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-[12%] bottom-[12%] left-1/2 -translate-x-1/2 z-10"
        style={{
          width: '8px',
          opacity: 0.18,
          background:
            'linear-gradient(90deg, rgba(255,204,116,0) 0%, rgba(255,222,148,0.72) 50%, rgba(255,204,116,0) 100%)',
          filter: 'blur(5px)',
        }}
      />

      {/* Quiet Brass Engraved Attic Title Mounted Above the Ceiling Hatch */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[4.2%] z-20 flex flex-col items-center text-center px-6 transition-opacity duration-300"
        style={{ opacity: isOpening ? 0 : 1 }}
      >
        <div className="font-cinzel text-[9px] sm:text-[10px] tracking-[0.32em] uppercase text-[#dfc082]/75">
          Secret Attic · Upstairs
        </div>
        <div className="mt-0.5 font-calligraphy text-[22px] sm:text-[26px] tracking-[0.14em] text-[#f5e7cb]/92 drop-shadow-[0_3px_12px_rgba(0,0,0,0.65)]">
          秘密阁楼
        </div>
      </div>

      {/* =====================================================================
          VERTICAL PULL-DOWN HEMP CORD + ANTIQUE BRASS RING & CRIMSON TASSEL
          THE PULL CORD EXTENSION IS THE LIVE LOADING PROGRESS INDICATOR!
         ===================================================================== */}
      <div
        ref={cordWrapRef}
        data-attic-pull-cord="true"
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[16%] z-30 flex flex-col items-center will-change-transform"
        style={{ transform: 'translate3d(-50%, 0, 0)' }}
      >
        {/* Top brass ceiling eyelet eyelet anchor */}
        <div
          className="w-5 h-5 rounded-full border-2 shadow-[0_4px_12px_rgba(0,0,0,0.7)] flex items-center justify-center"
          style={{
            background: 'radial-gradient(circle at 35% 32%, #f1d394 0%, #a57c3c 72%, #593e1a 100%)',
            borderColor: '#f5dc9f',
          }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#24130a]" />
        </div>

        {/* Braided Vintage Hemp Pull Cord (grows smoothly downward with real loading progress!) */}
        <div
          ref={cordLineRef}
          className="-mt-1 w-[7px] rounded-b-full shadow-[4px_6px_14px_rgba(0,0,0,0.62)]"
          style={{
            height: '13vh',
            backgroundImage: `
              repeating-linear-gradient(
                135deg,
                #d7be8f 0px,
                #d7be8f 3px,
                #8f6e42 3px,
                #8f6e42 6px
              )
            `,
            borderLeft: '1px solid rgba(255, 240, 206, 0.35)',
            borderRight: '1px solid rgba(36, 20, 9, 0.55)',
          }}
        />

        {/* Swinging Brass Pull Ring + Crimson Velvet & Gold Christmas Tassel */}
        <div
          ref={cordHandleRef}
          className="-mt-1 flex flex-col items-center origin-top will-change-transform"
        >
          {/* Brass knot collar */}
          <div
            className="w-3.5 h-3 rounded-[2px] border shadow-md"
            style={{
              background: 'linear-gradient(90deg, #735224 0%, #e5c37e 50%, #6b4b20 100%)',
              borderColor: 'rgba(248, 224, 168, 0.65)',
            }}
          />

          {/* Sculpted Antique-Brass Pull Ring */}
          <div
            className="-mt-0.5 w-[46px] h-[46px] sm:w-[52px] sm:h-[52px] rounded-full border-[5.5px] shadow-[0_10px_26px_rgba(0,0,0,0.68),0_0_22px_rgba(240,196,112,0.34)] flex items-center justify-center"
            style={{
              borderColor: '#ddb870',
              boxShadow:
                '0 10px 26px rgba(0,0,0,0.68), 0 0 24px rgba(240,196,112,0.36), inset 0 2px 4px rgba(255,246,218,0.65), inset 0 -2px 5px rgba(78,50,18,0.75)',
              background: 'radial-gradient(circle, rgba(255,222,148,0.14) 0%, transparent 66%)',
            }}
          >
            <span className="font-cinzel text-[11px] text-[#f5dc9f]/85">✦</span>
          </div>

          {/* Delicate Burgundy Velvet & Champagne-Gold Tassel */}
          <div className="-mt-1 flex flex-col items-center">
            <div
              className="w-3 h-2.5 rounded-full border"
              style={{
                background: 'linear-gradient(180deg, #ebd094 0%, #a57a38 100%)',
                borderColor: 'rgba(255, 240, 200, 0.6)',
              }}
            />
            <div
              className="w-5 h-9 sm:h-11 rounded-b-[6px] shadow-[0_8px_18px_rgba(0,0,0,0.58)]"
              style={{
                background:
                  'repeating-linear-gradient(90deg, #5d1420 0px, #8c2233 2.5px, #490d17 4.5px)',
                clipPath: 'polygon(22% 0%, 78% 0%, 100% 100%, 0% 100%)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Quiet Bottom Status Readout / Error Retry Card */}
      <div
        ref={statusPillRef}
        className="absolute inset-x-0 bottom-[5%] sm:bottom-[5.5%] z-30 flex flex-col items-center px-6 text-center"
      >
        {isError ? (
          <div
            className="handmade-cotton-paper max-w-[300px] w-full px-5 py-4 rounded-[3px] border shadow-2xl space-y-3"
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
                <span>重新拉开阁楼</span>
              </button>
            )}
          </div>
        ) : (
          <div
            className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border backdrop-blur-sm shadow-[0_8px_24px_rgba(0,0,0,0.48)]"
            style={{
              background: 'rgba(22, 11, 6, 0.78)',
              borderColor: 'rgba(224, 188, 122, 0.36)',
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
  );
}
