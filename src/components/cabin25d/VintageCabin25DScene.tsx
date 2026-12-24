import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type {
  CabinAmbienceState,
  CabinInteractiveTarget,
  CabinViewPreset,
  GalleryPhoto,
} from '../../types';
import { useFireAmbienceAudio } from '../../hooks/useFireAmbienceAudio';
import { getCabin25DAssets } from './cabin25dAssets';
import { computeStageGeometry, getCabin25DLayout } from './cabin25dLayout';
import { CabinFireCanvas } from './CabinFireCanvas';
import { CabinLivingDetailsCanvas } from './CabinLivingDetailsCanvas';
import { CabinTreeLightsCanvas } from './CabinTreeLightsCanvas';
import { CabinWindowCanvas } from './CabinWindowCanvas';
import { CABIN_INTERACTIVE_ANCHORS } from './cabinInteractiveData';
import { playCozyAcousticCue, type CabinLivingTargetId } from './cabinLivingFeedback';
import { playCozyInteractionSfx } from '../../utils/cozyInteractionAudio';
import type { Cabin25DHotspotDef, Cabin25DHotspotId } from './types';
import type { CabinLoadState } from './VintageCabinPostcardLoader';

function detectDebugHotspots(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('cabin25dDebug') === 'hotspots';
}

interface VintageCabin25DSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  onAmbiencePatch?: (patch: Partial<CabinAmbienceState>) => void;
  viewPreset: CabinViewPreset;
  onSelectViewPreset?: (view: CabinViewPreset) => void;
  showHotspots?: boolean;
  onTriggerInteractiveTarget?: (target: CabinInteractiveTarget) => void;
  onLivingInteract?: (target: CabinLivingTargetId) => void;
  activeInteractionTarget?: CabinInteractiveTarget | null;
  interactionLocked?: boolean;
  onExitToOutdoor?: () => void;
  onLoadProgress?: (state: CabinLoadState) => void;
  isLite: boolean;
}

/**
 * Vintage Noel — 2.5D Photorealistic Layered Living Christmas Cabin (V4 Final + Phase 2 Atmosphere)
 *
 * Unified locked-aspect coordinate stage guaranteeing ZERO drift across resize, Explore zoom & parallax:
 * - Layer 01: Outdoor Winter Backdrop (Classic Moonlit Snow <-> Aurora Night) + 3-depth Snowfall & Flowing Aurora Canvas
 *             strictly clipped behind Layer 02's RGBA wooden mullions, green curtain, desk lamp & frame!
 * - Layer 02: Approved V4 Natural Lived-In Cabin Interior (clean hearth firebrick cavity, zero ghost flame)
 * - Layer 02b: Continuous Volumetric FBM Fireplace Fire, Breathing Crimson Embers & Restrained Hearth Sparks
 * - Layer 03: Authentic Extracted V4 Christmas Tree Fairy Lights (118 real bulbs, slow async twinkle & smooth dimming)
 * - Layer 04: Coupled Real-Time Firelight Room Bounce (stone/armchair/rug), Desk Lamp Dimming & Lived-In Micro-Details
 *             (foreground hot cocoa steam, 4 existing V4 candle flames swaying, ultra-sparse warm dust motes)
 * - Layer 05: Restrained Depth Parallax Plane (clean warm air depth)
 * - Layer 06: Pixel-Locked Normalized [0..1] Interactive Hotspots Layer
 */
export function VintageCabin25DScene({
  ambience,
  onAmbiencePatch,
  viewPreset,
  onSelectViewPreset,
  showHotspots = false,
  onTriggerInteractiveTarget,
  onLivingInteract,
  interactionLocked = false,
  onExitToOutdoor,
  onLoadProgress,
  isLite,
}: VintageCabin25DSceneProps) {
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [hoveredHotspotId, setHoveredHotspotId] = useState<Cabin25DHotspotId | null>(null);
  const [hoveredObjectId, setHoveredObjectId] = useState<CabinInteractiveTarget | null>(null);

  const debugHotspots = useMemo(() => detectDebugHotspots(), []);
  const hotspotsVisible = showHotspots || debugHotspots;

  // Independent procedural wood-burning hearth soundscape (auto-stops when switching theme or hiding tab)
  useFireAmbienceAudio({
    enabled: ambience.fireAmbienceEnabled,
    volume: ambience.fireAmbienceVolume,
    fireIntensity: ambience.fireIntensity,
  });

  // Zero-React-rerender DOM refs for 60fps parallax & photometric firelight bounce coupling
  const stageRef = useRef<HTMLDivElement | null>(null);
  const outdoorGroupRef = useRef<HTMLDivElement | null>(null);
  const fgParallaxRef = useRef<HTMLDivElement | null>(null);
  const lightBounceRef = useRef<HTMLDivElement | null>(null);
  const pointerTargetRef = useRef({ nx: 0, ny: 0 });
  const pointerCurrentRef = useRef({ nx: 0, ny: 0 });
  const stageGeomRef = useRef<ReturnType<typeof computeStageGeometry> | null>(null);

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (ev: MediaQueryListEvent) => setPrefersReducedMotion(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const isPortrait = viewport.w / Math.max(1, viewport.h) < 0.88;
  const layoutVariant: 'desktop' | 'mobile' = isPortrait ? 'mobile' : 'desktop';
  const assets = useMemo(() => getCabin25DAssets(layoutVariant), [layoutVariant]);
  const layout = getCabin25DLayout(layoutVariant);
  const baseSrc = isLite ? assets.baseLite : assets.baseFull;
  const onLoadProgressRef = useRef(onLoadProgress);
  onLoadProgressRef.current = onLoadProgress;

  // Report true real-time layer loading progress to VintageCabinPostcardLoader (for ?lite, 2.5D, and Gaussian fallback)
  useEffect(() => {
    if (!onLoadProgressRef.current) return;
    let cancelled = false;
    let raf1 = 0;

    const urls = [baseSrc, assets.mullionsOverlay, assets.outdoorMoonlit, assets.outdoorAurora].filter(
      (u): u is string => Boolean(u)
    );
    const total = urls.length;
    let settled = 0;
    let baseFailed = false;

    onLoadProgressRef.current({
      status: 'loading',
      progress: 0.08,
      stageLabel: '正在加载圣诞小屋画卷',
    });

    const loadOne = (url: string, isBase: boolean) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (cancelled) return resolve();
          settled += 1;
          onLoadProgressRef.current?.({
            status: 'loading',
            progress: Math.min(0.95, 0.08 + (settled / Math.max(1, total)) * 0.87),
            stageLabel: settled < total ? '正在加载圣诞小屋画卷' : '小屋光影显影中…',
          });
          resolve();
        };
        img.onerror = () => {
          if (cancelled) return resolve();
          if (isBase) baseFailed = true;
          settled += 1;
          resolve();
        };
        img.src = url;
      });

    Promise.all(urls.map((u, i) => loadOne(u, i === 0))).then(() => {
      if (cancelled) return;
      if (baseFailed) {
        onLoadProgressRef.current?.({
          status: 'error',
          progress: 0.25,
          stageLabel: '场景加载失败',
          errorMessage: '无法加载圣诞小屋画面资源，请检查网络后重试',
        });
        return;
      }
      raf1 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        onLoadProgressRef.current?.({
          status: 'ready',
          progress: 1,
          stageLabel: '圣诞小屋已就绪',
        });
      });
    });

    return () => {
      cancelled = true;
      if (raf1) window.cancelAnimationFrame(raf1);
    };
  }, [baseSrc, assets.mullionsOverlay, assets.outdoorMoonlit, assets.outdoorAurora]);

  const allowParallax =
    ambience.parallaxEnabled && !isLite && !prefersReducedMotion && !interactionLocked;

  const geom = useMemo(
    () => computeStageGeometry(viewport.w, viewport.h, layout, viewPreset, allowParallax),
    [viewport.w, viewport.h, layout, viewPreset, allowParallax]
  );
  stageGeomRef.current = geom;

  // Restrained clamped 2.5D pointer depth parallax (pauses automatically when tab is hidden)
  useEffect(() => {
    if (!allowParallax) {
      if (stageRef.current) {
        stageRef.current.style.setProperty('--px', '0px');
        stageRef.current.style.setProperty('--py', '0px');
      }
      if (outdoorGroupRef.current) {
        outdoorGroupRef.current.style.transform = 'translate3d(0px, 0px, 0) scale(1.06)';
      }
      if (fgParallaxRef.current) {
        fgParallaxRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      }
      return;
    }

    let rafId = 0;
    let paused = document.hidden;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTargetRef.current.nx = Math.max(-1, Math.min(1, nx));
      pointerTargetRef.current.ny = Math.max(-1, Math.min(1, ny));
    };

    const onPointerLeave = () => {
      pointerTargetRef.current.nx = 0;
      pointerTargetRef.current.ny = 0;
    };

    const onVisibility = () => {
      paused = document.hidden;
    };

    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      if (paused) return;

      const cur = pointerCurrentRef.current;
      const tgt = pointerTargetRef.current;
      cur.nx += (tgt.nx - cur.nx) * 0.055;
      cur.ny += (tgt.ny - cur.ny) * 0.055;

      const g = stageGeomRef.current;
      if (!g) return;

      // Snap subtle parallax onto physical device pixels so crisp HD textures never soften mid-motion!
      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const snapPx = (v: number) => Math.round(v * dpr) / dpr;

      const midX = snapPx(-cur.nx * g.maxParallaxX * 0.85);
      const midY = snapPx(-cur.ny * g.maxParallaxY * 0.85);

      if (stageRef.current) {
        stageRef.current.style.setProperty('--px', `${midX}px`);
        stageRef.current.style.setProperty('--py', `${midY}px`);
      }
      if (outdoorGroupRef.current) {
        const farCounterX = snapPx(cur.nx * Math.min(6.5, g.maxParallaxX * 0.48));
        const farCounterY = snapPx(cur.ny * Math.min(4.2, g.maxParallaxY * 0.44));
        outdoorGroupRef.current.style.transform = `translate3d(${farCounterX}px, ${farCounterY}px, 0) scale(1.065)`;
      }
      if (fgParallaxRef.current) {
        const fgExtraX = snapPx(-cur.nx * Math.min(10, g.maxParallaxX * 0.68));
        const fgExtraY = snapPx(-cur.ny * Math.min(6, g.maxParallaxY * 0.6));
        fgParallaxRef.current.style.transform = `translate3d(${fgExtraX}px, ${fgExtraY}px, 0)`;
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [allowParallax]);

  const handleHotspotClick = useCallback(
    (spot: Cabin25DHotspotDef) => {
      if (spot.id === 'window') {
        if (onExitToOutdoor) {
          playCozyInteractionSfx('window-exit');
          onExitToOutdoor();
          return;
        }
        if (onAmbiencePatch) {
          onAmbiencePatch({
            windowBackdrop:
              ambience.windowBackdrop === 'aurora-night' ? 'classic-moon' : 'aurora-night',
          });
        }
      }
      if (onSelectViewPreset) {
        const nextView = viewPreset === spot.focusPreset ? 'overview' : spot.focusPreset;
        onSelectViewPreset(nextView);
      }
    },
    [ambience.windowBackdrop, onAmbiencePatch, onExitToOutdoor, onSelectViewPreset, viewPreset]
  );

  const wc = layout.windowCrop;
  const windowCropStyle = {
    left: `${(wc.x0 * 100).toFixed(3)}%`,
    top: `${(wc.y0 * 100).toFixed(3)}%`,
    width: `${((wc.x1 - wc.x0) * 100).toFixed(3)}%`,
    height: `${((wc.y1 - wc.y0) * 100).toFixed(3)}%`,
  };

  const isAurora = ambience.windowBackdrop === 'aurora-night';
  const lampDimOpacity = ambience.deskLampOn ? 0.0 : 0.44;
  // Base warm room modulation scaled cleanly by live `--fire-glow` from CabinFireCanvas
  const fireLevelNorm = Math.max(0, Math.min(1, ambience.fireIntensity / 100));

  return (
    <div
      className="relative w-full h-full overflow-hidden select-none"
      style={{ backgroundColor: '#120b08' }}
      data-cabin-engine="2.5d"
      data-cabin-art="v4"
      data-cabin-variant={layoutVariant}
      data-window-backdrop={ambience.windowBackdrop}
    >
      {/* LOCKED-ASPECT 2.5D SCENE STAGE
          Avoids permanent nested will-change bitmap caching so Chrome/Safari rasterize HD WebPs at full native Retina DPI! */}
      <div
        className="absolute left-1/2 top-1/2"
        style={{
          width: `${geom.stageW}px`,
          height: `${geom.stageH}px`,
          marginLeft: `${-geom.stageW * 0.5}px`,
          marginTop: `${-geom.stageH * 0.5}px`,
          transform:
            geom.scale === 1 && Math.abs(geom.tx) < 0.5 && Math.abs(geom.ty) < 0.5
              ? 'none'
              : `translate3d(${Math.round(geom.tx)}px, ${Math.round(geom.ty)}px, 0) scale(${geom.scale.toFixed(4)})`,
          transition: prefersReducedMotion
            ? 'none'
            : 'transform 820ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Inner parallax carrier driven via CSS custom properties (only promoted when parallax is active) */}
        <div
          ref={stageRef}
          className="relative w-full h-full"
          style={{
            transform: allowParallax ? 'translate3d(var(--px, 0px), var(--py, 0px), 0)' : 'none',
          }}
        >
          {/* =================================================================
              LAYER 02 — CABIN INTERIOR MASTER ARTWORK (V4 Natural Lived-In Default)
             ================================================================= */}
          <img
            src={baseSrc}
            alt="Vintage Noel Cozy Christmas Cabin"
            draggable={false}
            decoding="async"
            fetchPriority="high"
            className="absolute inset-0 w-full h-full object-fill pointer-events-none"
          />

          {/* =================================================================
              LAYER 01 — OUTDOOR WINTER ENVIRONMENT (Classic Moonlit <-> Aurora Night)
              Strictly clipped inside right window glass panes, BEHIND wooden mullions,
              emerald velvet curtain, brass desk lamp, wooden frame & desk books!
             ================================================================= */}
          <div
            className="absolute overflow-hidden pointer-events-none"
            style={windowCropStyle}
            data-layer="01-outdoor-window"
          >
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: layout.windowApertureClipPath }}
            >
              {/* Parallax-coupled outdoor vista container */}
              <div
                ref={outdoorGroupRef}
                className="relative w-full h-full will-change-transform"
                style={{ transform: 'translate3d(0px, 0px, 0) scale(1.06)' }}
              >
                {/* Classic Moonlit Winter Night (V4 inpainted mullion-free snowy pines & full moon) */}
                <img
                  src={assets.outdoorMoonlit}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-fill transition-opacity duration-900"
                  style={{ opacity: isAurora ? 0 : 1 }}
                />

                {/* Aurora Winter Night Vista */}
                <img
                  src={assets.outdoorAurora}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover transition-opacity duration-900"
                  style={{ opacity: isAurora ? 1 : 0 }}
                />

                {/* Live 3-Depth Winter Snowfall & Slow Flowing Aurora Ribbons strictly behind mullions */}
                <CabinWindowCanvas
                  backdropMode={ambience.windowBackdrop}
                  snowIntensity={ambience.snowIntensity}
                  isLite={isLite}
                  prefersReducedMotion={prefersReducedMotion}
                />
              </div>
            </div>

            {/* Razor-sharp RGBA Wooden Mullions, Curtain Edge, Desk Lamp, Frame & Books Occlusion */}
            <img
              src={assets.mullionsOverlay}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              className="absolute inset-0 w-full h-full object-fill pointer-events-none"
            />
          </div>

          {/* =================================================================
              LAYER 02b — ORGANIC PROCEDURAL WOOD FIRE, EMBERS & SPARKS (V4 Desktop & Mobile)
             ================================================================= */}
          <CabinFireCanvas
            variant={layoutVariant}
            intensity={ambience.fireIntensity}
            lightBounceRef={lightBounceRef}
            isLite={isLite}
            prefersReducedMotion={prefersReducedMotion}
          />

          {/* =================================================================
              LAYER 03 — AUTHENTIC EXTRACTED V4 CHRISTMAS TREE FAIRY LIGHTS
             ================================================================= */}
          <CabinTreeLightsCanvas
            variant={layoutVariant}
            brightness={ambience.treeLightBrightness}
            mode={ambience.treeLightsMode}
            isLite={isLite}
            prefersReducedMotion={prefersReducedMotion}
          />

          {/* =================================================================
              LAYER 04 — COUPLED FIRELIGHT ROOM BOUNCE, DESK LAMP & WINDOW SPILL
              Uses `--fire-glow` driven directly from CabinFireCanvas (0 React re-renders!)
             ================================================================= */}
          <div
            ref={lightBounceRef}
            className="absolute inset-0 pointer-events-none"
            data-layer="04-dynamic-lighting"
            style={{ '--fire-glow': String(0.3 + fireLevelNorm * 0.5) } as CSSProperties}
            aria-hidden="true"
          >
            {/* 1. Localized breathing warm firelight bounce onto stone arch, hearthstone & nearby armchair/rug */}
            <div
              className="absolute inset-0"
              style={{
                opacity: 'calc((var(--fire-glow, 0.55) - 0.12) * 0.34)',
                mixBlendMode: 'screen',
                background:
                  layoutVariant === 'desktop'
                    ? 'radial-gradient(ellipse 17% 22% at 30.5% 66%, rgba(242, 146, 62, 0.68) 0%, rgba(224, 114, 38, 0.22) 52%, transparent 82%), radial-gradient(ellipse 15% 18% at 21.5% 68%, rgba(244, 152, 66, 0.50) 0%, rgba(215, 108, 36, 0.14) 55%, transparent 84%), radial-gradient(ellipse 19% 13% at 36.5% 79%, rgba(236, 134, 54, 0.42) 0%, transparent 78%)'
                    : 'radial-gradient(ellipse 34% 18% at 24% 53%, rgba(242, 146, 62, 0.64) 0%, rgba(224, 114, 38, 0.20) 52%, transparent 82%), radial-gradient(ellipse 32% 14% at 18% 64%, rgba(236, 134, 54, 0.44) 0%, transparent 78%)',
              }}
            />

            {/* 2. Subtle dimming of hearth-side stone/rug when fireplace intensity is dialed near embers-only */}
            <div
              className="absolute inset-0 transition-opacity duration-700"
              style={{
                opacity: Math.max(0, (0.48 - fireLevelNorm) / 0.48) * 0.44,
                background:
                  layoutVariant === 'desktop'
                    ? 'radial-gradient(ellipse 25% 28% at 27.5% 66%, rgba(16, 10, 8, 0.72) 0%, rgba(16, 10, 8, 0.28) 56%, transparent 85%)'
                    : 'radial-gradient(ellipse 38% 22% at 12% 53%, rgba(16, 10, 8, 0.72) 0%, rgba(16, 10, 8, 0.28) 56%, transparent 85%)',
              }}
            />

            {/* 3. Subtle cool aurora/moonlight rim tint softly kissing the window sill & curtain fold */}
            <div
              className="absolute inset-0 transition-opacity duration-1000"
              style={{
                opacity: isAurora ? 0.22 : 0.06,
                mixBlendMode: 'screen',
                background:
                  layoutVariant === 'desktop'
                    ? 'radial-gradient(ellipse 18% 28% at 91% 34%, rgba(92, 198, 178, 0.36) 0%, rgba(84, 142, 206, 0.12) 56%, transparent 82%)'
                    : 'radial-gradient(ellipse 26% 24% at 86% 29%, rgba(92, 198, 178, 0.36) 0%, rgba(84, 142, 206, 0.12) 56%, transparent 82%)',
              }}
            />

            {/* 4. Localized desk lamp dimming pool when Desk Lamp = Off */}
            <div
              className="absolute inset-0 transition-opacity duration-700"
              style={{
                opacity: lampDimOpacity,
                background:
                  layoutVariant === 'desktop'
                    ? 'radial-gradient(ellipse 21% 29% at 85% 54%, rgba(10, 14, 24, 0.84) 0%, rgba(10, 14, 24, 0.38) 55%, transparent 86%)'
                    : 'radial-gradient(ellipse 28% 20% at 87% 44%, rgba(10, 14, 24, 0.84) 0%, rgba(10, 14, 24, 0.38) 55%, transparent 86%)',
              }}
            />
          </div>

          {/* =================================================================
              LAYER 04b — LIVED-IN MICRO-DETAILS (Cocoa Steam, Candle Sway & Dust)
             ================================================================= */}
          <CabinLivingDetailsCanvas
            variant={layoutVariant}
            deskLampOn={ambience.deskLampOn}
            fireIntensity={ambience.fireIntensity}
            isLite={isLite}
            prefersReducedMotion={prefersReducedMotion}
          />

          {/* =================================================================
              LAYER 05 — RESTRAINED FOREGROUND DEPTH PARALLAX PLANE
             ================================================================= */}
          {!isLite && (
            <div
              ref={fgParallaxRef}
              className="absolute inset-0 pointer-events-none will-change-transform"
              data-layer="05-foreground-depth"
              aria-hidden="true"
            >
              {/* Whisper-soft optical foreground vignette corners moving subtly for tactile 2.5D depth without adding objects */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse 24% 22% at 6% 94%, rgba(255, 198, 122, 0.05) 0%, transparent 72%), radial-gradient(ellipse 20% 18% at 96% 96%, rgba(14, 10, 8, 0.22) 0%, transparent 72%)',
                }}
              />
            </div>
          )}

          {/* =================================================================
              LAYER 06 — PRECISION NORMALIZED INTERACTIVE OBJECTS & HOTSPOTS
              Individual clickable Gifts (4), Stockings (3), Desk Letter, Photo Frame & Tree Star
              with generous mobile touch zones (>= 44px) and clean hover/hint cues.
             ================================================================= */}
          <div
            className={`absolute inset-0 z-10 ${interactionLocked ? 'pointer-events-none' : ''}`}
            data-layer="06-interaction-hotspots"
          >
            {/* Subtle 2.5D living interaction hotspots supporting the 3-step Secret Attic Ritual */}
            {[
              {
                id: 'fireplace-hearth' as CabinLivingTargetId,
                label: '壁炉暖火',
                rect:
                  layoutVariant === 'mobile'
                    ? [0.005, 0.448, 0.242, 0.148]
                    : [0.218, 0.515, 0.110, 0.228],
              },
              {
                id: 'tree-lights' as CabinLivingTargetId,
                label: '圣诞树彩灯',
                rect:
                  layoutVariant === 'mobile'
                    ? [0.340, 0.340, 0.310, 0.205]
                    : [0.435, 0.255, 0.185, 0.385],
              },
              {
                id: 'teddy-bear' as CabinLivingTargetId,
                label: '圣诞泰迪熊',
                rect:
                  layoutVariant === 'mobile'
                    ? [0.352, 0.556, 0.110, 0.088]
                    : [0.422, 0.692, 0.056, 0.102],
              },
              {
                id: 'desk-lamp' as CabinLivingTargetId,
                label: '书桌台灯',
                rect:
                  layoutVariant === 'mobile'
                    ? [0.858, 0.415, 0.125, 0.082]
                    : [0.888, 0.432, 0.085, 0.132],
              },
            ].map((liv) => (
              <button
                key={liv.id}
                type="button"
                data-cabin-25d-living={liv.id}
                onClick={() => {
                  if (interactionLocked) return;
                  if (liv.id === 'desk-lamp') {
                    const nextOn = !ambience.deskLampOn;
                    onAmbiencePatch?.({ deskLampOn: nextOn });
                    playCozyAcousticCue('lamp', nextOn ? 1.08 : 0.88);
                  } else if (liv.id === 'fireplace-hearth') {
                    playCozyAcousticCue('fireplace');
                  } else if (liv.id === 'tree-lights') {
                    playCozyAcousticCue('tree');
                  } else if (liv.id === 'teddy-bear') {
                    playCozyAcousticCue('teddy');
                  }
                  onLivingInteract?.(liv.id);
                }}
                aria-label={liv.label}
                className="absolute cursor-pointer focus:outline-none min-w-[44px] min-h-[44px]"
                style={{
                  left: `${(liv.rect[0] * 100).toFixed(3)}%`,
                  top: `${(liv.rect[1] * 100).toFixed(3)}%`,
                  width: `${(liv.rect[2] * 100).toFixed(3)}%`,
                  height: `${(liv.rect[3] * 100).toFixed(3)}%`,
                }}
              />
            ))}

            {/* Window exit-to-outdoor portal hotspot (back to Midnight Glow snow night) */}
            {layout.hotspots
              .filter((spot) => spot.id === 'window')
              .map((spot) => {
                const isHovered = hoveredHotspotId === spot.id;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    data-cabin-window-exit="true"
                    onClick={() => handleHotspotClick(spot)}
                    onMouseEnter={() => setHoveredHotspotId(spot.id)}
                    onMouseLeave={() => setHoveredHotspotId((cur) => (cur === spot.id ? null : cur))}
                    aria-label={onExitToOutdoor ? '轻触雪窗，回到冬夜庭院' : `${spot.zh} (${spot.en})`}
                    className="absolute group cursor-pointer focus:outline-none"
                    style={{
                      left: `${(spot.rect.x * 100).toFixed(3)}%`,
                      top: `${(spot.rect.y * 100).toFixed(3)}%`,
                      width: `${(spot.rect.w * 100).toFixed(3)}%`,
                      height: `${(spot.rect.h * 100).toFixed(3)}%`,
                      border: debugHotspots
                        ? '1px dashed rgba(245, 199, 123, 0.85)'
                        : isHovered
                          ? '1px solid rgba(185, 151, 91, 0.34)'
                          : '1px solid transparent',
                      borderRadius: '2px',
                    }}
                  >
                    {onExitToOutdoor && isHovered && (
                      <span
                        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-[2px] border backdrop-blur-md whitespace-nowrap text-[10.5px] tracking-[0.12em] shadow-[0_6px_20px_rgba(0,0,0,0.48)]"
                        style={{
                          backgroundColor: 'rgba(20, 13, 9, 0.86)',
                          borderColor: 'rgba(216, 183, 123, 0.46)',
                          color: '#F4EBDC',
                        }}
                      >
                        <span className="font-cinzel text-[8px] uppercase tracking-[0.16em] mr-1.5 text-[#D8B77B]">
                          Step Outside
                        </span>
                        <span>冬夜雪窗 · 回庭院</span>
                      </span>
                    )}
                  </button>
                );
              })}

            {/* Phase 2 Individual Interactive Cabin Objects (Desktop 2.5D & Mobile Portrait) */}
            {CABIN_INTERACTIVE_ANCHORS.map((obj) => {
              const [rx, ry, rw, rh] =
                layoutVariant === 'mobile' ? obj.mobileRect : obj.desktop25dRect;
              const isHovered = hoveredObjectId === obj.id && !interactionLocked;
              const showPin = (hotspotsVisible || isHovered) && !interactionLocked;
              const cx = rx + rw * 0.5;
              const labelShiftX = cx < 0.22 ? '-8px' : cx > 0.78 ? 'calc(-100% + 8px)' : '-50%';

              return (
                <button
                  key={obj.id}
                  type="button"
                  data-anchor-id={obj.id}
                  onClick={() => {
                    if (!interactionLocked) {
                      onTriggerInteractiveTarget?.(obj.id);
                    }
                  }}
                  onMouseEnter={() => setHoveredObjectId(obj.id)}
                  onMouseLeave={() => setHoveredObjectId((cur) => (cur === obj.id ? null : cur))}
                  aria-label={`${obj.labelZh} (${obj.labelEn})`}
                  className="absolute group cursor-pointer focus:outline-none min-w-[44px] min-h-[44px]"
                  style={{
                    left: `${(rx * 100).toFixed(3)}%`,
                    top: `${(ry * 100).toFixed(3)}%`,
                    width: `${(rw * 100).toFixed(3)}%`,
                    height: `${(rh * 100).toFixed(3)}%`,
                    border: debugHotspots
                      ? '1px dashed rgba(245, 199, 123, 0.85)'
                      : isHovered
                        ? '1px solid rgba(216, 183, 123, 0.36)'
                        : '1px solid transparent',
                    backgroundColor: isHovered ? 'rgba(245, 199, 123, 0.08)' : 'transparent',
                    borderRadius: '4px',
                    transition: 'border-color 240ms ease, background-color 240ms ease',
                  }}
                >
                  <span
                    className="absolute left-1/2 top-1/2 flex flex-col items-center pointer-events-none transition-opacity duration-250"
                    style={{
                      opacity: showPin ? 1 : 0,
                      transform: `translate(${labelShiftX}, -50%)`,
                    }}
                  >
                    <span
                      className="w-2.5 h-2.5 rotate-45 border shadow-lg shrink-0"
                      style={{
                        borderColor: '#F4EBDC',
                        backgroundColor: isHovered
                          ? 'rgba(232, 196, 124, 0.96)'
                          : 'rgba(110, 30, 43, 0.85)',
                        boxShadow: '0 0 12px rgba(245, 199, 123, 0.72)',
                      }}
                    />
                    {isHovered && (
                      <span
                        className="mt-1.5 px-2 py-0.5 rounded-[2px] border backdrop-blur-md whitespace-nowrap text-[10px] tracking-[0.12em]"
                        style={{
                          backgroundColor: 'rgba(20, 13, 9, 0.86)',
                          borderColor: 'rgba(216, 183, 123, 0.45)',
                          color: '#F4EBDC',
                        }}
                      >
                        <span className="font-cinzel text-[8px] uppercase tracking-[0.16em] mr-1.5 text-[#D8B77B]">
                          {obj.labelEn}
                        </span>
                        <span>{obj.labelZh}</span>
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* EDITORIAL READABILITY EDGE VIGNETTES */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-36"
        style={{
          background:
            'linear-gradient(to bottom, rgba(12, 9, 7, 0.50) 0%, rgba(12, 9, 7, 0.14) 54%, transparent 100%)',
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32"
        style={{
          background:
            'linear-gradient(to top, rgba(12, 9, 7, 0.60) 0%, rgba(12, 9, 7, 0.18) 56%, transparent 100%)',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
