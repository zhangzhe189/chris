import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type {
  OutdoorAtmosphereState,
  SceneState,
  SnowBurstRequest,
} from '../../../types';
import type {
  OutdoorStaticVariantConfig,
  StaticStageRect,
} from './outdoorStaticConfig';
import {
  evaluateSantaPose,
  type SantaFlightRuntime,
} from './santaFlightPath';

interface Snowflake {
  /** Normalized viewport X [0..1] */
  x: number;
  /** Normalized viewport Y [0..1] */
  y: number;
  /** 0 = far tiny slow, 1 = mid crisp gentle sway, 2 = near larger soft bokeh */
  depth: 0 | 1 | 2;
  /** Visual radius in CSS px */
  r: number;
  /** Downward velocity in CSS px/s */
  vy: number;
  /** Horizontal drift base in CSS px/s */
  vx: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
}

interface SmokePuff {
  age: number;
  life: number;
  offsetX: number;
  driftRate: number;
  riseH: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  baseR: number;
  growScale: number;
  opacityScale: number;
}

interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  r: number;
  warm: boolean;
}

interface BloomMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  alpha: number;
}

interface SantaTrailMote {
  /** Normalized stage coordinates [0..1] */
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  r: number;
  alpha: number;
  icy: boolean;
  /** Occasional tiny twinkling snow-crystal glint */
  glint: boolean;
  phase: number;
}

function createRadialSprite(size: number, stops: Array<[number, string]>): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (gCtx) {
    const half = size * 0.5;
    const g = gCtx.createRadialGradient(half, half, 0, half, half, half);
    for (const [pos, col] of stops) {
      g.addColorStop(pos, col);
    }
    gCtx.fillStyle = g;
    gCtx.fillRect(0, 0, size, size);
  }
  return c;
}

function createSeededRandom(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s & 0xffff) / 65535;
  };
}

export interface OutdoorStaticEffectsMetrics {
  fps: number;
  snowCount: number;
  smokeCount: number;
  skyMaskReady: boolean;
  running: boolean;
}

interface OutdoorStaticEffectsCanvasProps {
  config: OutdoorStaticVariantConfig;
  stageRect: StaticStageRect;
  viewport: { w: number; h: number };
  atmosphere: OutdoorAtmosphereState;
  sceneState: SceneState;
  burstQueueRef: MutableRefObject<SnowBurstRequest[]>;
  santaFlightRef?: MutableRefObject<SantaFlightRuntime>;
  isLite: boolean;
  prefersReducedMotion: boolean;
  metricsRef?: MutableRefObject<OutdoorStaticEffectsMetrics>;
}

/**
 * Unified, ultra-lightweight 2D Canvas atmospheric effects renderer for Outdoor Static Scene.
 *
 * Reuses & unifies the proven rendering recipes from `CabinWindowCanvas` (flowing aurora curtains
 * & 3-depth winter snowfall), `CabinLivingDetailsCanvas` (rising curling wispy smoke), and
 * `CabinTreeLightsCanvas` (pre-baked radial sprites with 0 per-frame gradient allocations):
 *
 * Render Order (strictly layered):
 *   1. Soft blue-green Aurora Borealis ribbons — composited through pixel-accurate `sky_mask_*.png`
 *      on a tiny low-res offscreen buffer so it NEVER touches the tree, cabin, or pine treeline.
 *   2. Restrained Tree Top Star breathing + subtle asynchronous breathing on 16-18 real painted bulbs
 *      + feather-soft cabin window fireplace warmth.
 *   3. Translucent pale-grey woodsmoke rising & drifting naturally from the exact chimney top rim.
 *   4. Full-viewport 3-depth Snowfall (far fine -> mid gentle -> near soft bokeh) + subtle Bloom
 *      golden starlight dust & hand-tracking POINT sparkle trail.
 */
export function OutdoorStaticEffectsCanvas({
  config,
  stageRect,
  viewport,
  atmosphere,
  sceneState,
  burstQueueRef,
  santaFlightRef,
  isLite,
  prefersReducedMotion,
  metricsRef,
}: OutdoorStaticEffectsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyMaskImgRef = useRef<HTMLImageElement | null>(null);
  const skyMaskReadyRef = useRef(false);
  const skyMaskLutRef = useRef<{ w: number; h: number; data: Uint8Array } | null>(null);

  // Live reactive refs so the single RAF loop never tears down on state toggles or resizes
  const configRef = useRef(config);
  const stageRef = useRef(stageRect);
  const vpRef = useRef(viewport);
  const atmosphereRef = useRef(atmosphere);
  const sceneStateRef = useRef(sceneState);

  configRef.current = config;
  stageRef.current = stageRect;
  vpRef.current = viewport;
  atmosphereRef.current = atmosphere;
  sceneStateRef.current = sceneState;

  // Load only the active variant's lightweight sky occlusion mask (~13-21 KB)
  useEffect(() => {
    let active = true;
    skyMaskReadyRef.current = false;
    skyMaskImgRef.current = null;

    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (!active) return;
      skyMaskImgRef.current = img;
      skyMaskReadyRef.current = true;
      // Pre-sample a tiny 128x72 lookup grid once so subtle Santa snow-dust trail respects tree occlusion in O(1)
      try {
        const lw = 128;
        const lh = 72;
        const c = document.createElement('canvas');
        c.width = lw;
        c.height = lh;
        const lctx = c.getContext('2d', { willReadFrequently: true });
        if (lctx) {
          lctx.drawImage(img, 0, 0, lw, lh);
          const pixels = lctx.getImageData(0, 0, lw, lh).data;
          const lut = new Uint8Array(lw * lh);
          for (let i = 0; i < lw * lh; i++) {
            lut[i] = pixels[i * 4];
          }
          skyMaskLutRef.current = { w: lw, h: lh, data: lut };
        }
      } catch {
        skyMaskLutRef.current = null;
      }
      if (metricsRef) {
        metricsRef.current = { ...metricsRef.current, skyMaskReady: true };
      }
    };
    img.src = config.skyMaskSrc;

    return () => {
      active = false;
      skyMaskImgRef.current = null;
      skyMaskReadyRef.current = false;
      skyMaskLutRef.current = null;
    };
  }, [config.skyMaskSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    // Offscreen low-res buffer dedicated to sky-masked aurora compositing (silky soft + <0.3ms CPU!)
    const auroraCanvas = document.createElement('canvas');
    const auroraCtx = auroraCanvas.getContext('2d', { alpha: true });

    // Pre-baked radial glow / snow / smoke sprites (0 gradient allocations inside RAF loop)
    const snowCrispSprite = createRadialSprite(24, [
      [0, 'rgba(244, 249, 255, 0.96)'],
      [0.46, 'rgba(222, 236, 252, 0.62)'],
      [1, 'rgba(210, 228, 248, 0)'],
    ]);
    const snowBokehSprite = createRadialSprite(40, [
      [0, 'rgba(242, 248, 255, 0.72)'],
      [0.36, 'rgba(220, 235, 250, 0.36)'],
      [0.72, 'rgba(202, 222, 246, 0.10)'],
      [1, 'rgba(202, 222, 246, 0)'],
    ]);
    const snowWarmSprite = createRadialSprite(28, [
      [0, 'rgba(255, 243, 214, 0.94)'],
      [0.48, 'rgba(255, 218, 152, 0.52)'],
      [1, 'rgba(255, 198, 118, 0)'],
    ]);
    const smokeSprite = createRadialSprite(64, [
      [0, 'rgba(206, 218, 232, 0.62)'],
      [0.34, 'rgba(194, 209, 226, 0.36)'],
      [0.68, 'rgba(176, 194, 214, 0.12)'],
      [1, 'rgba(165, 185, 206, 0)'],
    ]);
    const starHaloSprite = createRadialSprite(96, [
      [0, 'rgba(255, 248, 224, 0.92)'],
      [0.24, 'rgba(255, 224, 154, 0.44)'],
      [0.58, 'rgba(246, 194, 102, 0.12)'],
      [1, 'rgba(246, 194, 102, 0)'],
    ]);
    const bulbHaloSprite = createRadialSprite(48, [
      [0, 'rgba(255, 244, 210, 0.88)'],
      [0.32, 'rgba(255, 206, 122, 0.38)'],
      [0.7, 'rgba(248, 178, 86, 0.09)'],
      [1, 'rgba(248, 178, 86, 0)'],
    ]);
    const windowGlowSprite = createRadialSprite(64, [
      [0, 'rgba(255, 210, 134, 0.72)'],
      [0.52, 'rgba(245, 176, 86, 0.24)'],
      [1, 'rgba(240, 156, 66, 0)'],
    ]);
    // Delicate diffused warm ivory-white & faint icy-blue wake sprites for Santa's sleigh trail
    const trailIvorySprite = createRadialSprite(32, [
      [0, 'rgba(255, 249, 236, 0.72)'],
      [0.36, 'rgba(248, 242, 228, 0.28)'],
      [0.72, 'rgba(232, 236, 242, 0.08)'],
      [1, 'rgba(232, 236, 242, 0)'],
    ]);
    const trailIceSprite = createRadialSprite(32, [
      [0, 'rgba(202, 232, 255, 0.56)'],
      [0.42, 'rgba(162, 210, 252, 0.20)'],
      [0.78, 'rgba(142, 196, 248, 0.05)'],
      [1, 'rgba(142, 196, 248, 0)'],
    ]);

    const rand = createSeededRandom(20261221);

    // 3-depth natural winter snowfall (rich cozy Christmas snow; Lite scales down ~63% cleanly)
    const maxFlakes = isLite ? 96 : 260;
    const flakes: Snowflake[] = Array.from({ length: maxFlakes }, () => {
      const roll = rand();
      const depth: 0 | 1 | 2 = roll < 0.44 ? 0 : roll < 0.86 ? 1 : 2;
      return {
        x: rand(),
        y: rand(),
        depth,
        r:
          depth === 0
            ? 1.0 + rand() * 0.72
            : depth === 1
              ? 1.8 + rand() * 1.25
              : 3.5 + rand() * 2.3,
        vy:
          depth === 0
            ? 14 + rand() * 11
            : depth === 1
              ? 26 + rand() * 18
              : 46 + rand() * 24,
        vx:
          depth === 0
            ? 3.8 + rand() * 4.2
            : depth === 1
              ? 7.5 + rand() * 7.0
              : 11.5 + rand() * 9.5,
        swayAmp:
          depth === 0
            ? 5.5 + rand() * 5.5
            : depth === 1
              ? 11 + rand() * 11
              : 17 + rand() * 13,
        swaySpeed: 0.42 + rand() * 0.68,
        phase: rand() * Math.PI * 2,
        alpha:
          depth === 0
            ? 0.30 + rand() * 0.24
            : depth === 1
              ? 0.54 + rand() * 0.28
              : 0.24 + rand() * 0.18,
      };
    });

    // Chimney smoke wisps: staggered continuous organic stream (zero pulsing or solid pillar)
    const puffCount = isLite ? 8 : 14;
    const puffs: SmokePuff[] = Array.from({ length: puffCount }, (_, idx) => {
      const life = 6.2 + rand() * 2.8;
      return {
        age: (idx / puffCount) * life,
        life,
        offsetX: (rand() - 0.5) * 0.34,
        driftRate: 0.036 + rand() * 0.026,
        riseH: 0.155 + rand() * 0.075,
        swayAmp: 0.008 + rand() * 0.01,
        swayFreq: 0.55 + rand() * 0.45,
        phase: rand() * Math.PI * 2,
        baseR: 0.46 + rand() * 0.24,
        growScale: 2.8 + rand() * 1.6,
        opacityScale: 0.72 + rand() * 0.38,
      };
    });

    // Gentle golden starlight motes revealed ONLY during Bloom state
    const bloomMoteCount = isLite ? 20 : 42;
    const bloomMotes: BloomMote[] = Array.from({ length: bloomMoteCount }, () => ({
      x: 0.06 + rand() * 0.88,
      y: 0.06 + rand() * 0.66,
      vx: (rand() - 0.42) * 0.008,
      vy: -(0.003 + rand() * 0.007),
      r: 1.4 + rand() * 2.4,
      phase: rand() * Math.PI * 2,
      speed: 0.8 + rand() * 1.1,
      alpha: 0.35 + rand() * 0.45,
    }));

    // Ephemeral hand-tracking POINT / tap snow sparkles
    const sparkles: SparkleParticle[] = [];

    // Delicate snow-dust wake trailing gently behind Santa's distant sleigh (max ~24 tiny motes)
    const santaTrail: SantaTrailMote[] = [];
    let santaEmitAccum = 0;

    const sampleSkyMask = (nx: number, ny: number): number => {
      const lut = skyMaskLutRef.current;
      if (!lut) return 1;
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return 0;
      const ix = Math.min(lut.w - 1, Math.max(0, Math.floor(nx * lut.w)));
      const iy = Math.min(lut.h - 1, Math.max(0, Math.floor(ny * lut.h)));
      return lut.data[iy * lut.w + ix] / 255;
    };

    // Pre-assign organic asynchronous phases for tree lights
    const bulbPhases = Array.from({ length: 24 }, (_, i) => {
      const r1 = (Math.sin(i * 19.13 + 0.7) * 43758.5453) % 1;
      const r2 = (Math.sin(i * 41.71 + 2.3) * 29183.1731) % 1;
      const a1 = r1 < 0 ? r1 + 1 : r1;
      const a2 = r2 < 0 ? r2 + 1 : r2;
      return {
        p1: a1 * Math.PI * 2,
        p2: a2 * Math.PI * 2,
        s1: 0.48 + a1 * 0.62,
        s2: 0.92 + a2 * 0.78,
        depth: 0.35 + a1 * 0.45,
      };
    });

    let curW = 0;
    let curH = 0;
    let curDpr = 1;
    let auroraW = 0;
    let auroraH = 0;

    const syncCanvasDimensions = () => {
      const vw = Math.max(1, Math.round(vpRef.current.w));
      const vh = Math.max(1, Math.round(vpRef.current.h));
      const maxDpr = isLite ? 1 : 1.75;
      const dpr = Math.min(maxDpr, Math.max(1, window.devicePixelRatio || 1));
      if (vw !== curW || vh !== curH || dpr !== curDpr) {
        curW = vw;
        curH = vh;
        curDpr = dpr;
        canvas.width = Math.round(vw * dpr);
        canvas.height = Math.round(vh * dpr);
      }

      // Aurora offscreen buffer matched cleanly to stage aspect (soft low-res = silky GPU bilinear blur + <0.25ms CPU!)
      const cfg = configRef.current;
      const targetAW = isLite ? 180 : cfg.variant === 'mobile' ? 216 : 300;
      const targetAH = Math.max(110, Math.round(targetAW / cfg.aspect));
      if (targetAW !== auroraW || targetAH !== auroraH) {
        auroraW = targetAW;
        auroraH = targetAH;
        auroraCanvas.width = auroraW;
        auroraCanvas.height = auroraH;
      }
    };

    let rafId = 0;
    let paused = document.hidden;
    let lastTime = performance.now();
    let elapsed = 11.4; // Start mid-cycle so aurora & smoke are immediately natural on frame 1
    let bloomMix = sceneStateRef.current === 'BLOOM' ? 1 : 0;
    let frameThrottle = 0;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let smoothedFps = isLite ? 30 : 60;

    const drawAuroraLayer = (
      aCtx: CanvasRenderingContext2D,
      aw: number,
      ah: number,
      t: number,
      variant: 'desktop' | 'mobile',
      bloomDim: number
    ) => {
      aCtx.clearRect(0, 0, aw, ah);
      aCtx.save();
      aCtx.globalCompositeOperation = 'screen';

      // Luminous, silky blue-green northern-light curtains sweeping gracefully across the dark night sky
      const ribbons =
        variant === 'desktop'
          ? [
              {
                // Primary sweeping emerald-aqua arc arching from behind the tree into the upper-right sky
                baseY: ah * 0.29,
                slopeY: -ah * 0.11,
                ampY: ah * 0.056,
                speed: 0.14,
                freq: 0.014,
                height: ah * 0.30,
                xStart: 0.12,
                xEnd: 0.97,
                colRim: [102, 246, 206],
                colCore: [64, 218, 192],
                colUpper: [66, 154, 224],
                weight: 0.56,
                phase: 0.4,
              },
              {
                // Secondary luminous teal-mint veil higher across the starry zenith
                baseY: ah * 0.20,
                slopeY: -ah * 0.07,
                ampY: ah * 0.044,
                speed: 0.10,
                freq: 0.018,
                height: ah * 0.25,
                xStart: 0.26,
                xEnd: 0.95,
                colRim: [116, 248, 214],
                colCore: [76, 224, 198],
                colUpper: [92, 146, 232],
                weight: 0.42,
                phase: 2.35,
              },
              {
                // Lower atmospheric trailing ribbon softly glowing above left-to-center forest
                baseY: ah * 0.35,
                slopeY: -ah * 0.055,
                ampY: ah * 0.036,
                speed: 0.17,
                freq: 0.011,
                height: ah * 0.20,
                xStart: 0.03,
                xEnd: 0.74,
                colRim: [84, 232, 196],
                colCore: [54, 194, 180],
                colUpper: [54, 138, 206],
                weight: 0.30,
                phase: 4.2,
              },
            ]
          : [
              {
                baseY: ah * 0.24,
                slopeY: -ah * 0.085,
                ampY: ah * 0.042,
                speed: 0.14,
                freq: 0.019,
                height: ah * 0.22,
                xStart: 0.03,
                xEnd: 0.97,
                colRim: [102, 246, 206],
                colCore: [64, 218, 192],
                colUpper: [66, 154, 224],
                weight: 0.56,
                phase: 0.5,
              },
              {
                baseY: ah * 0.15,
                slopeY: -ah * 0.055,
                ampY: ah * 0.034,
                speed: 0.10,
                freq: 0.024,
                height: ah * 0.18,
                xStart: 0.08,
                xEnd: 0.95,
                colRim: [116, 248, 214],
                colCore: [76, 224, 198],
                colUpper: [92, 146, 232],
                weight: 0.42,
                phase: 2.5,
              },
              {
                baseY: ah * 0.32,
                slopeY: -ah * 0.045,
                ampY: ah * 0.030,
                speed: 0.16,
                freq: 0.016,
                height: ah * 0.16,
                xStart: 0.28,
                xEnd: 0.97,
                colRim: [84, 232, 196],
                colCore: [54, 194, 180],
                colUpper: [54, 138, 206],
                weight: 0.32,
                phase: 4.1,
              },
            ];

      // Strict non-overlapping adjacent columns (stepX width == stepX stride -> ZERO vertical seam striping!)
      const stepX = isLite ? 3 : 2;
      for (let rIdx = 0; rIdx < ribbons.length; rIdx++) {
        const rb = ribbons[rIdx];
        const breath = 0.78 + 0.22 * Math.sin(t * 0.22 + rb.phase);
        const baseAlpha = rb.weight * breath * bloomDim;
        if (baseAlpha <= 0.006) continue;

        for (let x = 0; x < aw; x += stepX) {
          const nx = (x + stepX * 0.5) / aw;
          const spanT = (nx - rb.xStart) / Math.max(0.05, rb.xEnd - rb.xStart);
          if (spanT <= 0.0 || spanT >= 1.0) continue;
          const edgeEnv = Math.sin(spanT * Math.PI);
          const smoothEdge = Math.pow(edgeEnv, 1.55);
          if (smoothEdge <= 0.01) continue;

          const wave1 = Math.sin(x * rb.freq + t * rb.speed + rb.phase);
          const wave2 = Math.sin(x * rb.freq * 1.9 - t * rb.speed * 0.65 + rb.phase * 1.45);
          const wave3 = Math.cos(x * rb.freq * 0.62 + t * rb.speed * 0.42 - rb.phase);
          const yBase =
            rb.baseY +
            (spanT - 0.5) * rb.slopeY +
            (wave1 * 0.56 + wave2 * 0.28 + wave3 * 0.16) * rb.ampY;
          const localH = rb.height * (0.76 + 0.30 * (wave2 * 0.5 + 0.5));
          // Organic slow-drifting curtain drapery (silky polar folds, zero hard stripes)
          const fold =
            0.54 +
            0.28 * Math.sin(nx * 12.5 - t * 0.26 + rb.phase) +
            0.18 * Math.sin(nx * 23.0 + t * 0.18 + rb.phase * 1.7);
          const a = Math.min(0.68, baseAlpha * smoothEdge * fold);

          const yTop = yBase - localH;
          const yBot = yBase + localH * 0.18;
          const grad = aCtx.createLinearGradient(x, yTop, x, yBot);
          grad.addColorStop(0, `rgba(${rb.colUpper[0]}, ${rb.colUpper[1]}, ${rb.colUpper[2]}, 0)`);
          grad.addColorStop(
            0.28,
            `rgba(${rb.colUpper[0]}, ${rb.colUpper[1]}, ${rb.colUpper[2]}, ${(a * 0.38).toFixed(3)})`
          );
          grad.addColorStop(
            0.62,
            `rgba(${rb.colCore[0]}, ${rb.colCore[1]}, ${rb.colCore[2]}, ${(a * 0.78).toFixed(3)})`
          );
          // Defined luminous emerald lower ribbon rim characteristic of real northern lights
          grad.addColorStop(
            0.82,
            `rgba(${rb.colRim[0]}, ${rb.colRim[1]}, ${rb.colRim[2]}, ${a.toFixed(3)})`
          );
          grad.addColorStop(1, `rgba(${rb.colCore[0]}, ${rb.colCore[1]}, ${rb.colCore[2]}, 0)`);

          aCtx.fillStyle = grad;
          aCtx.fillRect(x, yTop, stepX, yBot - yTop);
        }
      }
      aCtx.restore();

      // Strictly mask aurora to the open sky region via precomputed feathered sky mask
      // (guarantees 0% overlap on Christmas tree, cabin roof/chimney, and dark pine treeline!)
      const maskImg = skyMaskImgRef.current;
      if (maskImg && skyMaskReadyRef.current) {
        aCtx.save();
        aCtx.globalCompositeOperation = 'destination-in';
        aCtx.drawImage(maskImg, 0, 0, aw, ah);
        aCtx.restore();
      }
    };

    const renderFrame = (dt: number) => {
      syncCanvasDimensions();
      elapsed += dt;

      const cfg = configRef.current;
      const st = stageRef.current;
      const atm = atmosphereRef.current;
      const targetBloom = sceneStateRef.current === 'BLOOM' ? 1 : 0;
      bloomMix += (targetBloom - bloomMix) * Math.min(1, dt * 2.4);

      const vw = curW;
      const vh = curH;

      ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      // -----------------------------------------------------------------------
      // LAYER 2: Sky-Masked Aurora Borealis (drawn strictly over sky region)
      // -----------------------------------------------------------------------
      if (atm.aurora && auroraCtx && skyMaskReadyRef.current) {
        const auroraDim = 1.0 - bloomMix * 0.38;
        drawAuroraLayer(auroraCtx, auroraW, auroraH, elapsed, cfg.variant, auroraDim);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 1.0;
        ctx.drawImage(auroraCanvas, st.left, st.top, st.width, st.height);
        // Subtle second luminous veil pass boosts the emerald ribbon sheen without washing out the dark sky
        ctx.globalAlpha = isLite ? 0.22 : 0.34;
        ctx.drawImage(auroraCanvas, st.left, st.top, st.width, st.height);
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // LAYER 2b: Graceful Curved Starlight Snow-Dust Trail Behind Santa's Sleigh
      //           (warm champagne-ivory -> moonlight white -> faint icy-blue, sky-masked)
      // -----------------------------------------------------------------------
      const sf = santaFlightRef?.current;
      if (sf && sf.active && !prefersReducedMotion) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        const drawCurvedGlowStream = (tHead: number) => {
          const arcSpan = sf.variant === 'mobile' ? 0.15 : 0.12;
          const isMob = sf.variant === 'mobile';
          // Sample dense overlapping Gaussian radial sprites (~0.25*R spacing) -> mathematically smooth,
          // 100% feathered atmospheric mist tube with ZERO hard polygon edges & ZERO segment beads!
          const steps = isLite ? 32 : 56;

          for (let i = 0; i <= steps; i++) {
            const frac = i / steps;
            const tPt = tHead - frac * arcSpan;
            if (tPt <= 0.005) break;
            const pose = evaluateSantaPose(sf.variant, tPt);
            const maskA = sampleSkyMask(pose.tailX, pose.tailY);
            if (maskA < 0.05) continue;

            const px = st.left + pose.tailX * st.width;
            // Gentle organic downward drift + whisper-soft wave along the starry wake
            const droop = Math.pow(frac, 1.35) * (isMob ? 8.5 : 10.5);
            const wave = Math.sin(frac * Math.PI * 2.2 - elapsed * 1.4) * (isMob ? 0.9 : 1.3) * frac;
            const py = st.top + pose.tailY * st.height + droop + wave;

            const fade = Math.pow(1 - frac, 1.55) * pose.opacity * maskA;
            if (fade < 0.015) continue;

            // 1. Wide airy atmospheric mist halo (softly widens slightly mid-wake, then dissolves cleanly)
            const mistR = (isMob ? 8.5 : 12.0) * (0.72 + Math.sin(frac * Math.PI * 0.85) * 0.58);
            const mistAlpha = fade * (isLite ? 0.072 : 0.044);
            if (mistAlpha > 0.003) {
              ctx.globalAlpha = mistAlpha;
              ctx.drawImage(
                frac > 0.36 ? trailIceSprite : trailIvorySprite,
                px - mistR,
                py - mistR,
                mistR * 2,
                mistR * 2
              );
            }

            // 2. Soft warm champagne-ivory inner runner glow tapering smoothly into moonlight stardust
            const coreR = (isMob ? 3.8 : 5.0) * (1 - frac * 0.58);
            const coreAlpha = fade * (isLite ? 0.115 : 0.072) * Math.pow(1 - frac, 0.55);
            if (coreAlpha > 0.004) {
              ctx.globalAlpha = coreAlpha;
              ctx.drawImage(
                frac > 0.55 ? trailIceSprite : trailIvorySprite,
                px - coreR,
                py - coreR,
                coreR * 2,
                coreR * 2
              );
            }
          }
        };

        const drawStarSparkle = (sx: number, sy: number, r: number, color: string, alpha: number) => {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx, sy, r * 0.58, 0, Math.PI * 2);
          ctx.fill();
          // Tiny delicate 4-point starlight cross for crisp magical glints
          if (r >= 1.25) {
            ctx.strokeStyle = color;
            ctx.lineWidth = 0.7;
            ctx.globalAlpha = alpha * 0.65;
            ctx.beginPath();
            ctx.moveTo(sx - r * 1.6, sy);
            ctx.lineTo(sx + r * 1.6, sy);
            ctx.moveTo(sx, sy - r * 1.6);
            ctx.lineTo(sx, sy + r * 1.6);
            ctx.stroke();
          }
        };

        if (sf.frozenProgress !== null) {
          drawCurvedGlowStream(sf.frozenProgress);
          const steps = isLite ? 16 : 26;
          const arcSpan = sf.variant === 'mobile' ? 0.155 : 0.125;
          for (let i = 1; i <= steps; i++) {
            const frac = i / steps;
            const tTrail = sf.frozenProgress - frac * arcSpan;
            if (tTrail <= 0.01) break;
            const pose = evaluateSantaPose(sf.variant, tTrail);
            const maskA = sampleSkyMask(pose.tailX, pose.tailY);
            if (maskA < 0.05) continue;
            const droop = Math.pow(frac, 1.35) * (sf.variant === 'mobile' ? 8.5 : 10.5);
            const fanSpread = (2.2 + frac * (sf.variant === 'mobile' ? 8.5 : 11.5));
            const px = st.left + pose.tailX * st.width + Math.cos(i * 2.3) * (1.2 + frac * 4.0);
            const py = st.top + pose.tailY * st.height + droop + Math.sin(i * 2.9) * fanSpread;
            const fade = Math.pow(1 - frac, 1.38) * pose.opacity * maskA;
            const spreadR = (isLite ? 4.4 : 6.4) * (0.64 + frac * 1.15);
            ctx.globalAlpha = fade * 0.24;
            ctx.drawImage(
              frac > 0.42 ? trailIceSprite : trailIvorySprite,
              px - spreadR,
              py - spreadR,
              spreadR * 2,
              spreadR * 2
            );
            // Scattered organic starlight crystal glints fanned softly above & below the wake
            if (i % 2 === 1 && i <= 22) {
              const spX = px + Math.cos(i * 4.1) * (3.0 + frac * 9.5);
              const spY = py + Math.sin(i * 3.7) * (2.6 + frac * 8.0);
              const sr = (i <= 8 ? 1.55 : 1.15) * (1 - frac * 0.28);
              drawStarSparkle(
                spX,
                spY,
                sr,
                frac > 0.46 ? '#d8efff' : '#fff6da',
                fade * 0.72
              );
            }
          }
        } else {
          const nowMs = performance.now();
          const liveElapsed = sf.paused
            ? sf.elapsedSec
            : sf.elapsedSec + Math.max(0, (nowMs - sf.lastPerfMs) / 1000);
          const tNow = Math.min(1, liveElapsed / Math.max(1, sf.durationSec));

          if (tNow > 0.015 && tNow < 0.99) {
            drawCurvedGlowStream(tNow);
          }

          if (!sf.paused) {
            const emitInterval = isLite ? 0.082 : 0.04;
            santaEmitAccum += dt;
            if (santaEmitAccum >= emitInterval && tNow > 0.02 && tNow < 0.97) {
              santaEmitAccum %= emitInterval;
              const pose = evaluateSantaPose(sf.variant, tNow);
              // Organic initial scatter around sleigh runners & hanging lantern height
              const jitterX = (rand() - 0.5) * 0.006;
              const jitterY = (rand() - 0.45) * 0.011;
              const maxTrail = isLite ? 22 : 44;
              if (santaTrail.length >= maxTrail) {
                santaTrail.shift();
              }
              santaTrail.push({
                x: pose.tailX + jitterX,
                y: pose.tailY + jitterY,
                vx: -(0.0022 + rand() * 0.0042),
                vy: (rand() - 0.34) * 0.0082,
                age: 0,
                life: 1.35 + rand() * 0.95,
                r: (isLite ? 3.8 : 4.8) + rand() * 4.4,
                alpha: (0.18 + rand() * 0.16) * pose.opacity,
                icy: rand() < 0.44,
                glint: rand() < 0.34,
                phase: rand() * Math.PI * 2,
              });
            }
          }

          for (let i = santaTrail.length - 1; i >= 0; i--) {
            const m = santaTrail[i];
            if (!sf.paused) {
              m.age += dt;
              if (m.age >= m.life) {
                santaTrail.splice(i, 1);
                continue;
              }
              m.x += m.vx * dt;
              m.y += m.vy * dt;
            }
            const maskA = sampleSkyMask(m.x, m.y);
            if (maskA < 0.05) continue;

            const frac = m.age / m.life;
            const env = Math.min(1, frac / 0.12) * Math.pow(Math.max(0, 1 - frac), 1.38);
            const px = st.left + m.x * st.width;
            const py = st.top + m.y * st.height;
            const drawR = m.r * (0.76 + frac * 1.12);
            const alpha = m.alpha * env * maskA;
            if (alpha > 0.006) {
              ctx.globalAlpha = alpha;
              ctx.drawImage(
                m.icy || frac > 0.48 ? trailIceSprite : trailIvorySprite,
                px - drawR,
                py - drawR,
                drawR * 2,
                drawR * 2
              );
            }

            if (m.glint) {
              const tw = 0.38 + 0.62 * Math.sin(elapsed * 7.6 + m.phase);
              const ga = env * tw * maskA * 0.76;
              if (ga > 0.04) {
                drawStarSparkle(
                  px,
                  py,
                  1.1 + (1 - frac) * 0.62,
                  m.icy ? '#d8efff' : '#fff6da',
                  ga
                );
              }
            }
          }
        }
        ctx.restore();
      } else if (santaTrail.length > 0) {
        // Gracefully finish fading any last trailing dust after sleigh exits the right edge
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = santaTrail.length - 1; i >= 0; i--) {
          const m = santaTrail[i];
          m.age += dt;
          if (m.age >= m.life) {
            santaTrail.splice(i, 1);
            continue;
          }
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          const maskA = sampleSkyMask(m.x, m.y);
          if (maskA < 0.05) continue;
          const frac = m.age / m.life;
          const env = Math.pow(Math.max(0, 1 - frac), 1.45);
          const px = st.left + m.x * st.width;
          const py = st.top + m.y * st.height;
          const drawR = m.r * (0.78 + frac * 0.95);
          ctx.globalAlpha = m.alpha * env * maskA;
          ctx.drawImage(
            m.icy ? trailIceSprite : trailIvorySprite,
            px - drawR,
            py - drawR,
            drawR * 2,
            drawR * 2
          );
        }
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // LAYER 3: Restrained Tree Star Halo, Sparse Real Bulb Breathing & Window Warmth
      // -----------------------------------------------------------------------
      if (atm.treeGlow) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // 3a. Tree Top Star soft breathing halo (brightens gracefully in Bloom)
        const starX = st.left + cfg.star.x * st.width;
        const starY = st.top + cfg.star.y * st.height;
        const starWave = prefersReducedMotion
          ? 0.85
          : 0.78 + 0.14 * Math.sin(elapsed * 1.15) + 0.08 * Math.sin(elapsed * 2.05 + 0.9);
        const starBaseR = Math.min(st.width, st.height) * (cfg.variant === 'mobile' ? 0.072 : 0.068);
        const starR = starBaseR * (0.94 + starWave * 0.14 + bloomMix * 0.52);
        ctx.globalAlpha = Math.min(0.75, (0.28 + bloomMix * 0.34) * starWave);
        ctx.drawImage(starHaloSprite, starX - starR, starY - starR, starR * 2, starR * 2);

        // 3b. Sparse authentic painted tree lights: very gentle asynchronous breathing
        const lightCount = isLite
          ? Math.min(8, cfg.treeLights.length)
          : cfg.treeLights.length;
        const bulbUnitR = Math.min(st.width, st.height) * (cfg.variant === 'mobile' ? 0.022 : 0.019);
        for (let i = 0; i < lightCount; i++) {
          const b = cfg.treeLights[i];
          const bp = bulbPhases[i % bulbPhases.length];
          const wave = prefersReducedMotion
            ? 0.55
            : 0.5 +
              0.34 * Math.sin(elapsed * bp.s1 + bp.p1) +
              0.16 * Math.sin(elapsed * bp.s2 + bp.p2);
          // Restrained: only enhances existing painted warm lights subtly (never adds bright spots)
          const alpha = (0.06 + wave * 0.16 * bp.depth) * b.strength * (1.0 + bloomMix * 0.35);
          if (alpha < 0.02) continue;

          const bx = st.left + b.x * st.width;
          const by = st.top + b.y * st.height;
          const r = bulbUnitR * (0.85 + wave * 0.32);
          ctx.globalAlpha = Math.min(0.32, alpha);
          ctx.drawImage(bulbHaloSprite, bx - r, by - r, r * 2, r * 2);
        }

        // 3c. Whisper-subtle hearth warmth breath on the two cabin windows
        for (let i = 0; i < cfg.windows.length; i++) {
          const win = cfg.windows[i];
          const hearthWave = prefersReducedMotion
            ? 0.5
            : 0.5 +
              0.3 * Math.sin(elapsed * (1.6 + i * 0.55) + i * 2.1) +
              0.2 * Math.sin(elapsed * 3.1 + i * 1.4);
          const wx = st.left + win.x * st.width;
          const wy = st.top + win.y * st.height;
          const rx = win.rx * st.width * 1.9;
          const ry = win.ry * st.height * 1.9;
          ctx.globalAlpha = 0.07 + hearthWave * 0.07;
          ctx.drawImage(windowGlowSprite, wx - rx, wy - ry, rx * 2, ry * 2);
        }

        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // LAYER 4: Chimney Woodsmoke (pixel-anchored to stone chimney top rim)
      // -----------------------------------------------------------------------
      if (atm.smoke) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        const ch = cfg.chimney;
        const originX = st.left + ch.x * st.width;
        const originY = st.top + ch.y * st.height;
        const rimPx = ch.rimWidth * st.width;

        for (let i = 0; i < puffs.length; i++) {
          const p = puffs[i];
          if (!prefersReducedMotion) {
            p.age += dt;
            if (p.age >= p.life) p.age -= p.life;
          }
          const t = p.age / p.life;
          // Smooth birth at chimney mouth -> gentle swell -> airy disappearance
          const birth = Math.min(1, t / 0.14);
          const fadeOut = Math.pow(Math.max(0, 1 - t), 1.35);
          const alpha = birth * fadeOut * 0.24 * p.opacityScale;
          if (alpha <= 0.005) continue;

          const risePx = p.riseH * st.height * Math.pow(t, 0.92);
          const driftPx = p.driftRate * st.width * Math.pow(t, 1.18);
          const swayPx =
            Math.sin(t * Math.PI * 2.2 + elapsed * p.swayFreq + p.phase) *
            p.swayAmp *
            st.width *
            (0.25 + t * 0.95);

          const px = originX + p.offsetX * rimPx + driftPx + swayPx;
          const py = originY - risePx;
          const radius = rimPx * p.baseR * (1 + t * p.growScale);

          ctx.globalAlpha = alpha;
          ctx.drawImage(smokeSprite, px - radius, py - radius * 0.86, radius * 2, radius * 1.72);
        }
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // LAYER 5: Full-Viewport 3-Depth Natural Snowfall
      // -----------------------------------------------------------------------
      const snowLevel = Math.max(0, Math.min(1, atm.snowIntensity / 100));
      if (snowLevel > 0.01) {
        const activeCount = Math.max(6, Math.round(flakes.length * (0.2 + snowLevel * 0.8)));
        const speedMul = 0.72 + snowLevel * 0.48;
        const treeCenterX = st.left + cfg.star.x * st.width;
        const treeMidY = st.top + (cfg.variant === 'mobile' ? 0.54 : 0.52) * st.height;
        const warmRadius = Math.min(st.width, st.height) * 0.28;

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < activeCount; i++) {
          const fl = flakes[i];
          if (!prefersReducedMotion) {
            const swayVx = Math.sin(elapsed * fl.swaySpeed + fl.phase) * fl.swayAmp;
            fl.x += ((fl.vx * speedMul + swayVx) * dt) / vw;
            fl.y += (fl.vy * speedMul * dt) / vh;

            if (fl.y > 1.03) {
              fl.y = -0.03;
              fl.x = ((fl.x + 0.17 + ((i * 0.137) % 1)) % 1.06) - 0.03;
            }
            if (fl.x > 1.04) fl.x = -0.04;
            if (fl.x < -0.04) fl.x = 1.04;
          }

          const px = fl.x * vw;
          const py = fl.y * vh;
          // Subtle warm golden kiss when mid snowflakes pass right in front of the warm Christmas tree
          const distTree = Math.hypot(px - treeCenterX, py - treeMidY);
          const nearWarmTree = fl.depth === 1 && distTree < warmRadius;
          const sprite =
            fl.depth === 2
              ? snowBokehSprite
              : nearWarmTree
                ? snowWarmSprite
                : snowCrispSprite;
          const drawR = fl.depth === 2 ? fl.r * 2.15 : fl.r * 1.45;
          ctx.globalAlpha = fl.alpha * (0.62 + snowLevel * 0.38);
          ctx.drawImage(sprite, px - drawR, py - drawR, drawR * 2, drawR * 2);
        }
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // LAYER 6: Bloom Golden Starlight Shimmer & Hand Gesture Sparkle Bursts
      // -----------------------------------------------------------------------
      // Drain incoming POINT gesture / tap snow bursts
      if (burstQueueRef.current.length > 0) {
        const pending = burstQueueRef.current.splice(0, burstQueueRef.current.length);
        for (const req of pending) {
          const bx = req.nx * vw;
          const by = req.ny * vh;
          const count = isLite ? 5 : 9;
          for (let k = 0; k < count; k++) {
            const ang = (Math.PI * 2 * k) / count + rand() * 0.5;
            const spd = 18 + rand() * 44;
            sparkles.push({
              x: bx,
              y: by,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 12,
              age: 0,
              life: 0.75 + rand() * 0.55,
              r: 2.0 + rand() * 2.6,
              warm: k % 2 === 0,
            });
          }
        }
        if (sparkles.length > 96) {
          sparkles.splice(0, sparkles.length - 96);
        }
      }

      if (bloomMix > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < bloomMotes.length; i++) {
          const m = bloomMotes[i];
          if (!prefersReducedMotion) {
            m.x += (m.vx + Math.sin(elapsed * m.speed + m.phase) * 0.004) * dt;
            m.y += m.vy * dt;
            if (m.y < 0.03) {
              m.y = 0.76;
              m.x = 0.06 + rand() * 0.88;
            }
            if (m.x < 0.02) m.x = 0.98;
            if (m.x > 0.98) m.x = 0.02;
          }
          const twinkle = 0.45 + 0.55 * Math.sin(elapsed * m.speed * 1.6 + m.phase);
          const alpha = m.alpha * twinkle * bloomMix * 0.65;
          if (alpha < 0.015) continue;
          const r = m.r * (1.2 + bloomMix * 0.5);
          ctx.globalAlpha = alpha;
          ctx.drawImage(bulbHaloSprite, m.x * vw - r * 2, m.y * vh - r * 2, r * 4, r * 4);
        }
        ctx.restore();
      }

      if (sparkles.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = sparkles.length - 1; i >= 0; i--) {
          const sp = sparkles[i];
          sp.age += dt;
          if (sp.age >= sp.life) {
            sparkles.splice(i, 1);
            continue;
          }
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.vy += 26 * dt;
          const t = sp.age / sp.life;
          const alpha = (1 - t) * (1 - t) * 0.82;
          const r = sp.r * (1 - t * 0.35) * 1.9;
          ctx.globalAlpha = alpha;
          ctx.drawImage(
            sp.warm ? bulbHaloSprite : snowCrispSprite,
            sp.x - r,
            sp.y - r,
            r * 2,
            r * 2
          );
        }
        ctx.restore();
      }
    };

    // Draw initial frame immediately (also covers prefers-reduced-motion static presentation)
    renderFrame(0.016);

    const updateMetrics = (running: boolean) => {
      if (!metricsRef) return;
      metricsRef.current = {
        fps: Math.round(smoothedFps * 10) / 10,
        snowCount: flakes.length,
        smokeCount: puffs.length,
        skyMaskReady: skyMaskReadyRef.current,
        running,
      };
    };
    updateMetrics(!prefersReducedMotion);

    if (prefersReducedMotion) {
      // Re-render once when sky mask finishes loading so static reduced-motion frame includes soft aurora
      const checkTimer = window.setInterval(() => {
        if (skyMaskReadyRef.current) {
          renderFrame(0);
          updateMetrics(false);
          window.clearInterval(checkTimer);
        }
      }, 120);
      return () => {
        window.clearInterval(checkTimer);
      };
    }

    const onVisibility = () => {
      paused = document.hidden;
      if (!paused) {
        lastTime = performance.now();
        fpsWindowStart = lastTime;
        fpsFrames = 0;
      }
      updateMetrics(!paused);
    };
    document.addEventListener('visibilitychange', onVisibility);

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused) return;

      // Lite mode runs cleanly at ~30fps to conserve battery on older phones
      if (isLite) {
        frameThrottle = (frameThrottle + 1) & 1;
        if (frameThrottle === 1) return;
      }

      const dt = Math.min(0.05, Math.max(0.006, (now - lastTime) / 1000));
      lastTime = now;
      renderFrame(dt);

      fpsFrames += 1;
      const elapsedWindow = now - fpsWindowStart;
      if (elapsedWindow >= 900) {
        smoothedFps = (fpsFrames * 1000) / elapsedWindow;
        fpsFrames = 0;
        fpsWindowStart = now;
        updateMetrics(true);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      updateMetrics(false);
    };
  }, [isLite, prefersReducedMotion, burstQueueRef, santaFlightRef, metricsRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-outdoor-static-canvas="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
