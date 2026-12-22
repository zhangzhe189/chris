import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MutableRefObject } from 'react';
import type { OutdoorStaticVariantConfig, StaticStageRect } from './outdoorStaticConfig';
import {
  evaluateSantaPose,
  SANTA_CADENCE,
  SANTA_FLIGHT_SPECS,
  SANTA_SLEIGH_ASPECT,
  SANTA_SLEIGH_SRC,
  type SantaFlightRuntime,
} from './santaFlightPath';

interface OutdoorSantaSleighProps {
  config: OutdoorStaticVariantConfig;
  stageRect: StaticStageRect;
  prefersReducedMotion: boolean;
  /** Shared lightweight runtime ref synced to OutdoorStaticEffectsCanvas for curved snow-dust trail */
  flightRuntimeRef: MutableRefObject<SantaFlightRuntime>;
  /** Optional external trigger handle (used cleanly for deterministic QA verification) */
  controlRef?: MutableRefObject<{
    triggerNow: (frozenProgress?: number | null) => void;
    stop: () => void;
    getState: () => {
      active: boolean;
      flightCount: number;
      variant: 'desktop' | 'mobile';
      paused: boolean;
      frozenProgress: number | null;
    };
  } | null>;
}

/**
 * Distant Santa's Sleigh & Four Reindeer Night-Sky Flyby.
 *
 * Key architecture & visual craft:
 * - Uses pure GPU-composited CSS `transform` (`translate3d` / `scale` / `rotate`) via pre-baked
 *   `@keyframes` for smooth, zero-jank iOS Safari / Android / Desktop playback.
 * - Mounted inside the exact locked-aspect `stageRect` and clipped with `sky_alpha_{desktop,mobile}.png`
 *   so Santa naturally passes BEHIND the Christmas tree upper branches (desktop) and stays strictly
 *   in the open winter sky (mobile & desktop), BEHIND the foreground 3-depth snowfall canvas!
 * - Subtle atmospheric night-sky color grading + whisper-soft attached ivory/icy-blue runner wake
 *   keeps Santa feeling genuinely far away in the moonlit winter sky, never like a foreground sticker.
 * - Strictly single-instance lifecycle with delayed first appearance, generous quiet cooldown,
 *   automatic visibility pause/resume, full `prefers-reduced-motion` respect, and clean timer teardown.
 */
export function OutdoorSantaSleigh({
  config,
  stageRect,
  prefersReducedMotion,
  flightRuntimeRef,
  controlRef,
}: OutdoorSantaSleighProps) {
  const [flightKey, setFlightKey] = useState(0);
  const [isFlying, setIsFlying] = useState(false);
  const [isPaused, setIsPaused] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [frozenProgress, setFrozenProgress] = useState<number | null>(null);
  const [imageReady, setImageReady] = useState(false);

  const variant = config.variant;
  const spec = SANTA_FLIGHT_SPECS[variant];

  const flightCountRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const remainingEndMsRef = useRef(0);
  const activeStartPerfRef = useRef(0);
  const activeElapsedBeforePauseRef = useRef(0);
  const isFlyingRef = useRef(false);
  const frozenRef = useRef<number | null>(null);

  isFlyingRef.current = isFlying;
  frozenRef.current = frozenProgress;

  // Quietly preload sleigh PNG once on idle so first delayed flight never pops in late
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (active) setImageReady(true);
    };
    img.src = SANTA_SLEIGH_SRC;
    return () => {
      active = false;
    };
  }, []);

  // Build exact 21-stop CSS @keyframes synced 1:1 with `evaluateSantaPose`
  const keyframesCss = useMemo(() => {
    const steps = 20;
    const animName = `santa-sky-arc-${variant}`;
    const blocks: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const pct = Math.round((i / steps) * 100);
      const t = i / steps;
      const pose = evaluateSantaPose(variant, t);
      blocks.push(
        `${pct}% { opacity: ${pose.opacity.toFixed(3)}; transform: translate3d(calc(var(--santa-sw) * ${pose.x.toFixed(4)}), calc(var(--santa-sh) * ${pose.y.toFixed(4)}), 0) translate(-50%, -50%) scale(${pose.scale.toFixed(4)}) rotate(${pose.rotateDeg.toFixed(2)}deg); }`
      );
    }
    return `@keyframes ${animName} {\n  ${blocks.join('\n  ')}\n}`;
  }, [variant]);

  // Core single-instance flight scheduler with clean visibility pause & unmount teardown
  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const stopFlight = () => {
      clearTimer();
      setIsFlying(false);
      setFrozenProgress(null);
      flightRuntimeRef.current = {
        active: false,
        variant,
        elapsedSec: 0,
        durationSec: spec.durationSec,
        lastPerfMs: performance.now(),
        paused: false,
        frozenProgress: null,
      };
    };

    if (prefersReducedMotion) {
      stopFlight();
      if (controlRef) {
        controlRef.current = {
          triggerNow: () => {},
          stop: stopFlight,
          getState: () => ({
            active: false,
            flightCount: flightCountRef.current,
            variant,
            paused: false,
            frozenProgress: null,
          }),
        };
      }
      return clearTimer;
    }

    const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);

    const scheduleNext = (delayMs: number) => {
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        if (document.hidden) {
          // Wait cleanly until tab becomes visible again
          return;
        }
        launchFlight(null);
      }, delayMs);
    };

    const launchFlight = (seekProgress: number | null) => {
      clearTimer();
      const now = performance.now();
      flightCountRef.current += 1;

      if (seekProgress !== null) {
        const clamped = Math.max(0, Math.min(1, seekProgress));
        setFrozenProgress(clamped);
        setIsFlying(true);
        setFlightKey((k) => k + 1);
        flightRuntimeRef.current = {
          active: true,
          variant,
          elapsedSec: clamped * spec.durationSec,
          durationSec: spec.durationSec,
          lastPerfMs: now,
          paused: true,
          frozenProgress: clamped,
        };
        return;
      }

      setFrozenProgress(null);
      setIsFlying(true);
      setFlightKey((k) => k + 1);
      activeStartPerfRef.current = now;
      activeElapsedBeforePauseRef.current = 0;
      remainingEndMsRef.current = spec.durationSec * 1000;

      flightRuntimeRef.current = {
        active: true,
        variant,
        elapsedSec: 0,
        durationSec: spec.durationSec,
        lastPerfMs: now,
        paused: document.hidden,
        frozenProgress: null,
      };

      timerRef.current = window.setTimeout(() => {
        setIsFlying(false);
        flightRuntimeRef.current.active = false;
        flightRuntimeRef.current.elapsedSec = spec.durationSec;
        scheduleNext(randomBetween(SANTA_CADENCE.intervalMinMs, SANTA_CADENCE.intervalMaxMs));
      }, spec.durationSec * 1000 + 180);
    };

    // Initial calm wait — NEVER appears immediately on page load!
    scheduleNext(randomBetween(SANTA_CADENCE.initialDelayMinMs, SANTA_CADENCE.initialDelayMaxMs));

    const onVisibility = () => {
      const hidden = document.hidden;
      setIsPaused(hidden);

      if (frozenRef.current !== null) return;

      if (hidden) {
        clearTimer();
        if (isFlyingRef.current) {
          const ranMs = performance.now() - activeStartPerfRef.current;
          activeElapsedBeforePauseRef.current += ranMs;
          remainingEndMsRef.current = Math.max(
            200,
            spec.durationSec * 1000 - activeElapsedBeforePauseRef.current
          );
          flightRuntimeRef.current.elapsedSec = activeElapsedBeforePauseRef.current / 1000;
          flightRuntimeRef.current.paused = true;
        }
      } else {
        const now = performance.now();
        if (isFlyingRef.current) {
          activeStartPerfRef.current = now;
          flightRuntimeRef.current.lastPerfMs = now;
          flightRuntimeRef.current.paused = false;
          timerRef.current = window.setTimeout(() => {
            setIsFlying(false);
            flightRuntimeRef.current.active = false;
            scheduleNext(randomBetween(SANTA_CADENCE.intervalMinMs, SANTA_CADENCE.intervalMaxMs));
          }, remainingEndMsRef.current + 180);
        } else {
          // Tab returned while idle -> schedule a calm delay before next pass
          scheduleNext(randomBetween(6000, 12000));
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibility);

    if (controlRef) {
      controlRef.current = {
        triggerNow: (seek = null) => launchFlight(seek),
        stop: stopFlight,
        getState: () => ({
          active: isFlyingRef.current,
          flightCount: flightCountRef.current,
          variant,
          paused: document.hidden,
          frozenProgress: frozenRef.current,
        }),
      };
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopFlight();
      if (controlRef) controlRef.current = null;
    };
  }, [variant, spec.durationSec, prefersReducedMotion, flightRuntimeRef, controlRef]);

  if (prefersReducedMotion || !isFlying || !imageReady) {
    return null;
  }

  const sleighWidthPx = Math.round(stageRect.width * spec.widthRatio);
  const sleighHeightPx = Math.round(sleighWidthPx / SANTA_SLEIGH_ASPECT);

  const stageVars = {
    left: `${stageRect.left}px`,
    top: `${stageRect.top}px`,
    width: `${stageRect.width}px`,
    height: `${stageRect.height}px`,
    '--santa-sw': `${stageRect.width}px`,
    '--santa-sh': `${stageRect.height}px`,
    // Universal alpha-channel sky mask (works across iOS Safari, Android Chrome & Desktop):
    // keeps Santa naturally behind the Christmas tree upper boughs and strictly inside open sky!
    WebkitMaskImage: `url(${config.skyAlphaMaskSrc})`,
    maskImage: `url(${config.skyAlphaMaskSrc})`,
    WebkitMaskSize: '100% 100%',
    maskSize: '100% 100%',
    WebkitMaskRepeat: 'no-repeat',
    maskRepeat: 'no-repeat',
  } as CSSProperties;

  const frozenPose =
    frozenProgress !== null ? evaluateSantaPose(variant, frozenProgress) : null;

  const flightStyle: CSSProperties = frozenPose
    ? {
        width: `${sleighWidthPx}px`,
        height: `${sleighHeightPx}px`,
        opacity: frozenPose.opacity,
        transform: `translate3d(${(stageRect.width * frozenPose.x).toFixed(2)}px, ${(stageRect.height * frozenPose.y).toFixed(2)}px, 0) translate(-50%, -50%) scale(${frozenPose.scale.toFixed(4)}) rotate(${frozenPose.rotateDeg.toFixed(2)}deg)`,
      }
    : {
        width: `${sleighWidthPx}px`,
        height: `${sleighHeightPx}px`,
        animation: `santa-sky-arc-${variant} ${spec.durationSec}s linear 1 forwards`,
        animationPlayState: isPaused ? 'paused' : 'running',
      };

  return (
    <div
      aria-hidden="true"
      data-santa-sleigh-layer="true"
      data-santa-variant={variant}
      className="absolute pointer-events-none overflow-hidden"
      style={stageVars}
    >
      <style>{keyframesCss}</style>

      {/* GPU-composited flight trajectory wrapper (single rigid unit: Santa + sleigh + 4 reindeer) */}
      <div
        key={flightKey}
        data-santa-sleigh-active="true"
        className="absolute left-0 top-0 will-change-transform"
        style={flightStyle}
      >
        {/* Subtle vertical flying buoyancy + tiny natural pitch sway */}
        <div
          className="relative w-full h-full will-change-transform santa-sleigh-bob"
          style={{
            animationPlayState: isPaused || frozenProgress !== null ? 'paused' : 'running',
          }}
        >
          {/* Whisper-delicate diffused ivory-white & faint icy-blue wake directly behind runners */}
          <div
            aria-hidden="true"
            className="absolute pointer-events-none"
            style={{
              left: '-44%',
              top: '77%',
              width: '54%',
              height: '18%',
              transform: 'rotate(-7deg)',
              transformOrigin: 'right center',
              background:
                'linear-gradient(to left, rgba(255, 248, 232, 0.30) 0%, rgba(196, 228, 255, 0.16) 44%, rgba(164, 212, 255, 0.05) 76%, transparent 100%)',
              filter: 'blur(3.5px)',
              borderRadius: '999px',
            }}
          />

          {/* Painterly transparent PNG — subtly moonlit-graded to harmonize with the winter night sky */}
          <img
            src={SANTA_SLEIGH_SRC}
            alt=""
            draggable={false}
            className="relative block w-full h-full object-contain"
            style={{
              filter:
                'brightness(0.88) contrast(0.98) saturate(0.88) drop-shadow(0 0 8px rgba(188, 224, 255, 0.22))',
            }}
          />
        </div>
      </div>
    </div>
  );
}
