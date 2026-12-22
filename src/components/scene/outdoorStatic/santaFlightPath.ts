import type { OutdoorStaticVariant } from './outdoorStaticConfig';

export const SANTA_SLEIGH_SRC = './scenes/outdoor_static/santa_sleigh.png';

/** Aspect ratio of cropped `santa_sleigh.png` (720 x 323) */
export const SANTA_SLEIGH_ASPECT = 720 / 323;

/** Normalized anchor of sleigh rear runner stardust stream inside `santa_sleigh.png` (0..1) */
export const SANTA_TAIL_LOCAL = {
  x: 0.145,
  y: 0.845,
} as const;

export interface SantaVariantFlightSpec {
  /** Flight duration in seconds (unhurried distant glide across the night sky) */
  durationSec: number;
  /** Sleigh CSS width as a fraction of the locked-aspect stage width (small for far-sky depth!) */
  widthRatio: number;
  /** Gentle arc start/control/end points in normalized stage coordinates (0..1) */
  p0: { x: number; y: number };
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  /** Restrained perspective scale along flight (far entry -> mid-sky -> far exit) */
  scaleStart: number;
  scaleMid: number;
  scaleEnd: number;
  /** Subtle pitch rotation in degrees (reindeer art already climbs ~10deg, keep CSS pitch gentle!) */
  rotStartDeg: number;
  rotMidDeg: number;
  rotEndDeg: number;
  /** Peak atmospheric opacity so Santa blends harmoniously into dark winter sky */
  peakOpacity: number;
}

export const SANTA_FLIGHT_SPECS: Record<OutdoorStaticVariant, SantaVariantFlightSpec> = {
  desktop: {
    durationSec: 22.0,
    // ~130px wide on 1920px desktop, ~109px on 1440x900 -> truly far across the distant winter horizon!
    widthRatio: 0.068,
    // Enters far left sky -> curves behind tree crown (masked by sky_alpha!) -> glides high across open aurora sky -> exits far right
    p0: { x: -0.09, y: 0.245 },
    p1: { x: 0.48, y: 0.132 },
    p2: { x: 1.10, y: 0.140 },
    scaleStart: 0.74,
    scaleMid: 1.0,
    scaleEnd: 0.72,
    rotStartDeg: -2.6,
    rotMidDeg: -0.4,
    rotEndDeg: 1.8,
    peakOpacity: 0.88,
  },
  mobile: {
    durationSec: 16.8,
    // ~81px wide on 390x844, ~75px on 360x800 -> delicate distant sleigh far up in the starry night sky!
    widthRatio: 0.20,
    // Glides cleanly in open starry band (y=0.15..0.24) below header/nav and well above tree star (0.304)
    p0: { x: -0.20, y: 0.238 },
    p1: { x: 0.48, y: 0.154 },
    p2: { x: 1.20, y: 0.148 },
    scaleStart: 0.78,
    scaleMid: 1.0,
    scaleEnd: 0.76,
    rotStartDeg: -2.2,
    rotMidDeg: -0.3,
    rotEndDeg: 1.5,
    peakOpacity: 0.88,
  },
};

/** Calm occurrence cadence: delayed entry + generous randomized quiet gap so each pass is a surprise */
export const SANTA_CADENCE = {
  initialDelayMinMs: 7500,
  initialDelayMaxMs: 9500,
  intervalMinMs: 34000,
  intervalMaxMs: 48000,
} as const;

export interface SantaPoseSample {
  /** Normalized center X in stage coordinates */
  x: number;
  /** Normalized center Y in stage coordinates */
  y: number;
  scale: number;
  rotateDeg: number;
  opacity: number;
  /** Exact normalized sleigh rear-runner tail coordinate for subtle snow-dust wake */
  tailX: number;
  tailY: number;
}

/**
 * Evaluates Santa's exact quadratic Bezier sky arc, perspective scale, pitch, opacity,
 * and rear-runner tail coordinate at normalized progress `t in [0..1]`.
 * Shared identically by the GPU CSS `@keyframes` and the lightweight canvas snow-dust wake.
 */
export function evaluateSantaPose(
  variant: OutdoorStaticVariant,
  tRaw: number
): SantaPoseSample {
  const t = Math.max(0, Math.min(1, tRaw));
  const spec = SANTA_FLIGHT_SPECS[variant];
  const inv = 1 - t;

  // Quadratic Bezier center path
  const x = inv * inv * spec.p0.x + 2 * inv * t * spec.p1.x + t * t * spec.p2.x;
  const y = inv * inv * spec.p0.y + 2 * inv * t * spec.p1.y + t * t * spec.p2.y;

  // Smooth perspective scale swelling slightly near mid-sky, receding at horizons
  const bell = Math.sin(t * Math.PI);
  const edgeScale = spec.scaleStart + (spec.scaleEnd - spec.scaleStart) * t;
  const scale = edgeScale + (spec.scaleMid - edgeScale) * Math.pow(bell, 0.85);

  // Subtle pitch rotation following arc tangent gently
  const rotateDeg =
    t < 0.5
      ? spec.rotStartDeg + (spec.rotMidDeg - spec.rotStartDeg) * (t * 2)
      : spec.rotMidDeg + (spec.rotEndDeg - spec.rotMidDeg) * ((t - 0.5) * 2);

  // Soft horizon fade-in / fade-out
  const fadeIn = Math.min(1, t / 0.11);
  const fadeOut = Math.min(1, (1 - t) / 0.12);
  const opacity = spec.peakOpacity * Math.min(fadeIn, fadeOut);

  // Compute runner tail offset in normalized stage coordinates (respecting stage aspect)
  const stageAspect = variant === 'mobile' ? 9 / 16 : 16 / 9;
  const wNorm = spec.widthRatio * scale;
  const hNorm = (wNorm / SANTA_SLEIGH_ASPECT) * stageAspect;
  const dxLocal = (SANTA_TAIL_LOCAL.x - 0.5) * wNorm;
  const dyLocal = (SANTA_TAIL_LOCAL.y - 0.5) * hNorm;
  const rad = (rotateDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  // Convert to isotropic space for accurate rotation, then back to normalized stage space
  const dxIso = dxLocal * stageAspect;
  const dyIso = dyLocal;
  const rdxIso = dxIso * cosR - dyIso * sinR;
  const rdyIso = dxIso * sinR + dyIso * cosR;

  const tailX = x + rdxIso / stageAspect;
  const tailY = y + rdyIso;

  return { x, y, scale, rotateDeg, opacity, tailX, tailY };
}

/** Lightweight shared ref read by OutdoorStaticEffectsCanvas to emit subtle snow-dust wake */
export interface SantaFlightRuntime {
  active: boolean;
  variant: OutdoorStaticVariant;
  /** Elapsed flight time in seconds (paused cleanly when document.hidden) */
  elapsedSec: number;
  durationSec: number;
  /** Monotonic stamp of last update for smooth interpolation */
  lastPerfMs: number;
  paused: boolean;
  /** Optional frozen QA seek progress in [0..1] */
  frozenProgress: number | null;
}

export function createIdleSantaRuntime(variant: OutdoorStaticVariant): SantaFlightRuntime {
  return {
    active: false,
    variant,
    elapsedSec: 0,
    durationSec: SANTA_FLIGHT_SPECS[variant].durationSec,
    lastPerfMs: 0,
    paused: false,
    frozenProgress: null,
  };
}
