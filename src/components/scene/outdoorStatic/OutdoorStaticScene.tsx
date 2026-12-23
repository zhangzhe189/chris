import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MutableRefObject } from 'react';
import type {
  AppearanceConfig,
  GalleryPhoto,
  HandData,
  OutdoorAtmosphereState,
  SceneState,
  SnowBurstRequest,
} from '../../../types';
import {
  computeStaticStageRect,
  OUTDOOR_STATIC_CONFIG,
  resolveStaticVariant,
} from './outdoorStaticConfig';
import {
  OutdoorStaticEffectsCanvas,
  type OutdoorStaticEffectsMetrics,
} from './OutdoorStaticEffectsCanvas';
import { OutdoorSantaSleigh } from './OutdoorSantaSleigh';
import { createIdleSantaRuntime, type SantaFlightRuntime } from './santaFlightPath';
import { playAtticAcousticCue } from '../../attic/atticLivingFeedback';

interface OutdoorStaticSceneProps {
  sceneState: SceneState;
  appearance: AppearanceConfig;
  atmosphere: OutdoorAtmosphereState;
  photos: GalleryPhoto[];
  handDataRef: MutableRefObject<HandData>;
  burstQueueRef: MutableRefObject<SnowBurstRequest[]>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  onTriggerSkyBurst: (nx: number, ny: number) => void;
  onEnterCabin?: () => void;
  soundEnabled?: boolean;
  isLite: boolean;
}

interface FloatingCardSlot {
  xPct: number;
  yPct: number;
  rotateDeg: number;
  delayMs: number;
}

function getPolaroidSlots(count: number, variant: 'desktop' | 'mobile'): FloatingCardSlot[] {
  const desktopSlots: FloatingCardSlot[] = [
    { xPct: 48, yPct: 30, rotateDeg: -5.5, delayMs: 40 },
    { xPct: 68, yPct: 26, rotateDeg: 4.2, delayMs: 110 },
    { xPct: 58, yPct: 54, rotateDeg: -2.6, delayMs: 180 },
    { xPct: 79, yPct: 48, rotateDeg: 5.8, delayMs: 240 },
    { xPct: 38, yPct: 46, rotateDeg: -6.2, delayMs: 300 },
    { xPct: 86, yPct: 30, rotateDeg: 3.4, delayMs: 360 },
  ];
  const mobileSlots: FloatingCardSlot[] = [
    { xPct: 28, yPct: 34, rotateDeg: -5.0, delayMs: 40 },
    { xPct: 72, yPct: 32, rotateDeg: 4.6, delayMs: 110 },
    { xPct: 30, yPct: 59, rotateDeg: 3.2, delayMs: 180 },
    { xPct: 72, yPct: 57, rotateDeg: -4.4, delayMs: 240 },
    { xPct: 50, yPct: 46, rotateDeg: 1.5, delayMs: 300 },
    { xPct: 50, yPct: 70, rotateDeg: -2.2, delayMs: 360 },
  ];
  const base = variant === 'mobile' ? mobileSlots : desktopSlots;
  return Array.from({ length: Math.min(count, base.length) }, (_, i) => base[i]);
}

function readViewportSize(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 1440, h: 900 };
  const vv = window.visualViewport;
  return {
    w: Math.round(vv?.width ?? window.innerWidth),
    h: Math.round(vv?.height ?? window.innerHeight),
  };
}

/**
 * New Default Outdoor Christmas Scene — Complete Static Master + Lightweight Dynamic Effects.
 *
 * Design architecture:
 * - Zero 3D particle tree & zero WebGL/SPZ overhead: only the real Christmas tree painted in the
 *   finalized master is shown.
 * - Independent Desktop (16:9) & Mobile (9:16) masters; downloads ONLY the active viewport asset.
 * - Aspect-ratio-locked stage frame with calibrated subject focal points (44%, 46% desktop /
 *   tall-phone zero-crop sky+snow seamless framing mobile) so neither tree nor cabin gets clipped.
 * - Single lightweight 2D Canvas renders sky-masked aurora, anchored chimney smoke, 3-depth snow,
 *   restrained star/bulb breathing, Bloom golden starlight & hand-gesture sparkle trails.
 * - Full compatibility with Bloom Polaroid memories, Album centered preview, HandTracker gestures,
 *   `?lite=1`, and `prefers-reduced-motion`.
 */
export function OutdoorStaticScene({
  sceneState,
  appearance,
  atmosphere,
  photos,
  handDataRef,
  burstQueueRef,
  focusedPhotoId,
  onSelectPhoto,
  onTriggerSkyBurst,
  onEnterCabin,
  soundEnabled = true,
  isLite,
}: OutdoorStaticSceneProps) {
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => readViewportSize());
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [doorHovered, setDoorHovered] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const metricsRef = useRef<OutdoorStaticEffectsMetrics>({
    fps: isLite ? 30 : 60,
    snowCount: 0,
    smokeCount: 0,
    skyMaskReady: false,
    running: false,
  });
  const bloomLayerRef = useRef<HTMLDivElement | null>(null);
  const pinchLockRef = useRef(false);
  const santaFlightRef = useRef<SantaFlightRuntime>(createIdleSantaRuntime('desktop'));
  const santaControlRef = useRef<{
    triggerNow: (frozenProgress?: number | null) => void;
    stop: () => void;
    getState: () => {
      active: boolean;
      flightCount: number;
      variant: 'desktop' | 'mobile';
      paused: boolean;
      frozenProgress: number | null;
    };
  } | null>(null);

  // Track window & iOS Safari dynamic visualViewport resizing cleanly
  useEffect(() => {
    const onResize = () => setViewport(readViewportSize());
    window.addEventListener('resize', onResize, { passive: true });
    window.visualViewport?.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, []);

  // Respect system prefers-reduced-motion preference
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (ev: MediaQueryListEvent) => setPrefersReducedMotion(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const variant = resolveStaticVariant(viewport.w, viewport.h);
  const cfg = OUTDOOR_STATIC_CONFIG[variant];
  const stageRect = useMemo(
    () => computeStaticStageRect(viewport.w, viewport.h, cfg),
    [viewport.w, viewport.h, cfg]
  );

  useEffect(() => {
    const img = imgRef.current;
    setImageLoaded(Boolean(img && img.complete && img.naturalWidth > 0));
  }, [cfg.imageSrc]);

  const isBloomed = sceneState === 'BLOOM';
  const visibleBloomPhotos = useMemo(() => photos.slice(0, 6), [photos]);
  const polaroidSlots = useMemo(
    () => getPolaroidSlots(visibleBloomPhotos.length, variant),
    [visibleBloomPhotos.length, variant]
  );
  const focusedPhoto = useMemo(
    () => (focusedPhotoId ? photos.find((p) => p.id === focusedPhotoId) ?? null : null),
    [focusedPhotoId, photos]
  );

  // Hand gesture bridge in Bloom mode:
  // - PINCH picks the nearest floating Polaroid under the hand reticle (or toggles focus)
  // - Smooth hand motion gives floating Polaroids a subtle parallax sway without touching the background
  useEffect(() => {
    if (!isBloomed || prefersReducedMotion) {
      if (bloomLayerRef.current) {
        bloomLayerRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      }
      return;
    }

    let rafId = 0;
    let curX = 0;
    let curY = 0;

    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) return;
      const hd = handDataRef.current;

      const tgtX = hd.isPresent ? (hd.x - 0.5) * -18 : 0;
      const tgtY = hd.isPresent ? (hd.y - 0.5) * -12 : 0;
      curX += (tgtX - curX) * 0.08;
      curY += (tgtY - curY) * 0.08;
      if (bloomLayerRef.current) {
        bloomLayerRef.current.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
      }

      if (hd.isPresent && hd.gesture === 'PINCH') {
        if (!pinchLockRef.current && visibleBloomPhotos.length > 0) {
          pinchLockRef.current = true;
          // Pick Polaroid slot closest to hand reticle normalized coords
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < polaroidSlots.length; i++) {
            const d = Math.hypot(
              hd.x - polaroidSlots[i].xPct / 100,
              hd.y - polaroidSlots[i].yPct / 100
            );
            if (d < bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }
          const picked = visibleBloomPhotos[bestIdx];
          if (picked) {
            onSelectPhoto(picked.id);
          }
        }
      } else {
        pinchLockRef.current = false;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isBloomed, prefersReducedMotion, handDataRef, visibleBloomPhotos, polaroidSlots, onSelectPhoto]);

  // Subtle sky tap sparkle feedback (strictly non-intrusive, skips when focused modal is open)
  const handleStageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (focusedPhotoId) {
        onSelectPhoto(null);
        return;
      }
      const nx = e.clientX / Math.max(1, viewport.w);
      const ny = e.clientY / Math.max(1, viewport.h);
      if (ny < 0.58) {
        onTriggerSkyBurst(nx, ny);
      }
    },
    [focusedPhotoId, onSelectPhoto, onTriggerSkyBurst, viewport.w, viewport.h]
  );

  // Expose lightweight telemetry handle for automated QA verification across viewports
  useEffect(() => {
    const d = cfg.cabinDoor;
    const cabinDoorScreen = {
      x: Math.round(stageRect.left + ((d.x0 + d.x1) * 0.5) * stageRect.width),
      y: Math.round(stageRect.top + ((d.y0 + d.y1) * 0.5) * stageRect.height),
      width: Math.round((d.x1 - d.x0) * stageRect.width),
      height: Math.round((d.y1 - d.y0) * stageRect.height),
    };
    const api = {
      getStats: () => ({
        engine: 'static',
        variant,
        imageSrc: cfg.imageSrc,
        skyMaskSrc: cfg.skyMaskSrc,
        imageLoaded,
        isLite,
        prefersReducedMotion,
        sceneState,
        atmosphere,
        viewport,
        stageRect,
        cabinDoorScreen,
        focusedPhotoId,
        photoCount: photos.length,
        effects: metricsRef.current,
        santa: santaControlRef.current?.getState() ?? null,
      }),
      triggerSantaFlight: (frozenProgress: number | null = null) => {
        santaControlRef.current?.triggerNow(frozenProgress);
      },
      stopSantaFlight: () => {
        santaControlRef.current?.stop();
      },
    };
    const win = window as unknown as Record<string, unknown>;
    win.__outdoorStaticDebug = api;
    return () => {
      if (win.__outdoorStaticDebug === api) {
        delete win.__outdoorStaticDebug;
      }
    };
  }, [
    variant,
    cfg.imageSrc,
    cfg.skyMaskSrc,
    imageLoaded,
    isLite,
    prefersReducedMotion,
    sceneState,
    atmosphere,
    viewport,
    stageRect,
    focusedPhotoId,
    photos.length,
  ]);

  const stageStyle: CSSProperties = {
    left: `${stageRect.left}px`,
    top: `${stageRect.top}px`,
    width: `${stageRect.width}px`,
    height: `${stageRect.height}px`,
  };

  // On tall portrait phones (e.g. 390x844, 375x812, 360x800), softly feather the top/bottom
  // borders of the 9:16 master into exact edge-matched night sky & snow tones (zero seam, zero crop!)
  const imageMaskStyle: CSSProperties = stageRect.featheredVerticalEdges
    ? {
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.72) 3.5%, #000 8%, #000 91%, rgba(0,0,0,0.72) 96.5%, transparent 100%)',
        maskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.72) 3.5%, #000 8%, #000 91%, rgba(0,0,0,0.72) 96.5%, transparent 100%)',
      }
    : {};

  return (
    <div
      data-outdoor-engine="static"
      data-outdoor-variant={variant}
      data-outdoor-lite={isLite ? '1' : '0'}
      onClick={handleStageClick}
      className="relative w-full h-full overflow-hidden select-none"
      style={{
        background: `linear-gradient(to bottom, ${cfg.topEdgeHex} 0%, ${cfg.topEdgeHex} 45%, ${cfg.bottomEdgeHex} 100%)`,
      }}
    >
      {/* Layer 1: Static Master Artwork (aspect-locked, single active variant only) */}
      <div
        className="absolute pointer-events-none"
        style={stageStyle}
      >
        <img
          ref={imgRef}
          key={cfg.imageSrc}
          src={cfg.imageSrc}
          alt="Christmas snow night with illuminated tree and wooden cabin"
          decoding="async"
          fetchPriority="high"
          draggable={false}
          onLoad={() => setImageLoaded(true)}
          className="block w-full h-full object-cover transition-opacity duration-500"
          style={{
            objectPosition: cfg.objectPosition,
            opacity: imageLoaded ? 1 : 0.96,
            ...imageMaskStyle,
          }}
        />
      </div>

      {/* Layer 1b: Distant Santa's Sleigh & 4 Reindeer (GPU CSS transform, sky-masked behind tree & snow!) */}
      <OutdoorSantaSleigh
        config={cfg}
        stageRect={stageRect}
        prefersReducedMotion={prefersReducedMotion}
        flightRuntimeRef={santaFlightRef}
        controlRef={santaControlRef}
      />

      {/* Layers 2-5: Sky-masked Aurora + Santa Snow-Dust Wake + Tree Star/Lights + Chimney Smoke + 3-Depth Snow + Bloom */}
      <OutdoorStaticEffectsCanvas
        config={cfg}
        stageRect={stageRect}
        viewport={viewport}
        atmosphere={atmosphere}
        sceneState={sceneState}
        burstQueueRef={burstQueueRef}
        santaFlightRef={santaFlightRef}
        isLite={isLite}
        prefersReducedMotion={prefersReducedMotion}
        metricsRef={metricsRef}
      />

      {/* Subtle warm golden celestial veil when Bloom mode awakens */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none transition-opacity duration-1000"
        style={{
          opacity: isBloomed ? 1 : 0,
          background:
            variant === 'mobile'
              ? 'radial-gradient(ellipse 74% 50% at 32% 31%, rgba(255, 224, 156, 0.14) 0%, rgba(216, 183, 123, 0.05) 45%, transparent 76%)'
              : 'radial-gradient(ellipse 62% 58% at 28% 24%, rgba(255, 224, 156, 0.14) 0%, rgba(216, 183, 123, 0.05) 48%, transparent 78%)',
        }}
      />

      {/* Pixel-Locked Cabin Wooden Front Door Portal (Outdoor -> 1F Vintage Noel Cabin) */}
      {onEnterCabin && !focusedPhoto && (
        <div className="absolute pointer-events-none z-[9]" style={stageStyle}>
          <button
            type="button"
            data-outdoor-cabin-door="true"
            onMouseEnter={() => setDoorHovered(true)}
            onMouseLeave={() => setDoorHovered(false)}
            onFocus={() => setDoorHovered(true)}
            onBlur={() => setDoorHovered(false)}
            onClick={(e) => {
              e.stopPropagation();
              playAtticAcousticCue('door', soundEnabled);
              onEnterCabin();
            }}
            aria-label="推开木门，进入温暖小屋"
            className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer focus:outline-none group"
            style={{
              left: `${((cfg.cabinDoor.x0 + cfg.cabinDoor.x1) * 50).toFixed(3)}%`,
              top: `${((cfg.cabinDoor.y0 + cfg.cabinDoor.y1) * 50).toFixed(3)}%`,
              width: `max(44px, ${((cfg.cabinDoor.x1 - cfg.cabinDoor.x0) * 100).toFixed(3)}%)`,
              height: `max(44px, ${((cfg.cabinDoor.y1 - cfg.cabinDoor.y0) * 100).toFixed(3)}%)`,
            }}
          >
            {/* Subtle warm invitation glow peeking around wooden door on hover */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2 rounded-full transition-opacity duration-350"
              style={{
                opacity: doorHovered ? 0.65 : 0,
                background:
                  'radial-gradient(ellipse at center, rgba(255, 206, 128, 0.72) 0%, rgba(255, 178, 86, 0.24) 48%, transparent 74%)',
                filter: 'blur(6px)',
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-[12%] rounded-[2px] border transition-opacity duration-300"
              style={{
                opacity: doorHovered ? 0.62 : 0,
                borderColor: 'rgba(246, 212, 146, 0.58)',
                boxShadow: 'inset 0 0 14px rgba(255, 204, 118, 0.32)',
              }}
            />
            {/* Editorial Floating Cue strictly on hover/focus (zero visual clutter at rest) */}
            <span
              className="pointer-events-none absolute left-1/2 bottom-full mb-2 -translate-x-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border backdrop-blur-md whitespace-nowrap transition-all duration-250 shadow-[0_8px_24px_rgba(0,0,0,0.58)]"
              style={{
                opacity: doorHovered ? 1 : 0,
                transform: doorHovered ? 'translateY(0px)' : 'translateY(4px)',
                background: 'rgba(18, 12, 9, 0.84)',
                borderColor: 'rgba(232, 196, 126, 0.48)',
                color: '#F5ECDC',
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#f0c97e] shadow-[0_0_8px_rgba(240,201,126,0.9)]" />
              <span className="text-[11px] tracking-[0.12em]">推开木门 · 进入温暖小屋</span>
            </span>
          </button>
        </div>
      )}

      {/* Bloom Floating Polaroid Memories (ONLY mounted in Bloom state; preserves gallery + gesture Pinch) */}
      {isBloomed && visibleBloomPhotos.length > 0 && (
        <div
          ref={bloomLayerRef}
          data-outdoor-bloom-memories="true"
          className="absolute inset-0 z-10 pointer-events-none transition-opacity duration-700"
          style={{ opacity: focusedPhoto ? 0.2 : 1 }}
        >
          {visibleBloomPhotos.map((photo, idx) => {
            const slot = polaroidSlots[idx];
            if (!slot) return null;
            return (
              <button
                key={photo.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPhoto(photo.id);
                }}
                className="pointer-events-auto group absolute cursor-pointer transition-transform duration-500 hover:scale-[1.07] hover:z-20 focus:outline-none"
                style={{
                  left: `${slot.xPct}%`,
                  top: `${slot.yPct}%`,
                  transform: `translate(-50%, -50%) rotate(${slot.rotateDeg}deg)`,
                }}
                title={`点击预览：${photo.caption}`}
              >
                <div
                  className="w-[96px] sm:w-[126px] md:w-[138px] p-1.5 sm:p-2 pb-4 sm:pb-5 rounded-[2px] border shadow-[0_18px_42px_rgba(2,8,20,0.62)] transition-shadow duration-300 group-hover:shadow-[0_22px_52px_rgba(216,183,123,0.28)]"
                  style={{
                    background: `linear-gradient(165deg, ${appearance.features.polaroidPaperTop}, ${appearance.features.polaroidPaperBottom})`,
                    borderColor: appearance.features.polaroidBorderTint,
                    animation: prefersReducedMotion
                      ? undefined
                      : `editorial-panel-in 620ms cubic-bezier(0.22, 1, 0.36, 1) ${slot.delayMs}ms both`,
                  }}
                >
                  <div className="w-full aspect-square overflow-hidden bg-[#101928]">
                    <img
                      src={photo.url}
                      alt={photo.caption}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div
                    className="font-handwriting text-[11px] sm:text-[13px] mt-1.5 text-center truncate px-0.5"
                    style={{ color: appearance.features.polaroidCaptionColor }}
                  >
                    {photo.caption}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Focused Polaroid Lightbox Preview (z-[15] stays cleanly below HudOverlay z-20 nav & prev/next bar) */}
      {focusedPhoto && (
        <div
          data-outdoor-focused-photo="true"
          className="fixed inset-0 z-[15] flex items-center justify-center p-6 sm:p-10 bg-[#030916]/68 backdrop-blur-md animate-editorial-panel"
          onClick={(e) => {
            e.stopPropagation();
            onSelectPhoto(null);
          }}
        >
          <figure
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-[min(84vw,420px)] max-h-[66dvh] p-3 sm:p-4 pb-8 sm:pb-10 rounded-[3px] border shadow-[0_32px_90px_rgba(0,0,0,0.75)]"
            style={{
              background: `linear-gradient(165deg, ${appearance.features.polaroidPaperTop}, ${appearance.features.polaroidPaperBottom})`,
              borderColor: appearance.features.polaroidBorderTint,
            }}
          >
            <img
              src={focusedPhoto.url}
              alt={focusedPhoto.caption}
              className="block max-w-full max-h-[48dvh] w-auto h-auto mx-auto object-contain rounded-[1px]"
            />
            <figcaption
              className="font-handwriting text-lg sm:text-xl text-center mt-3 truncate px-2"
              style={{ color: appearance.features.polaroidCaptionColor }}
            >
              {focusedPhoto.caption}
            </figcaption>
          </figure>
        </div>
      )}
    </div>
  );
}
