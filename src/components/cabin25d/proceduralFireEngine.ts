/**
 * Reusable Original Phase 2 Organic 3-Octave FBM Wood-Burning Fireplace Canvas Renderer.
 * Drives a 300x316 transparent CanvasTexture directly inside Apple SHARP 3DGS (and matches
 * the exact warm sculpted flame tongues, breathing crimson ember pockets, and rising sparks
 * of `CabinFireCanvas.tsx`).
 */
import { V4_SCENE_FEATURES } from './v4SceneFeatures';

const SIM_W = 84;
const SIM_H = 96;

const NOISE_SIZE = 256;
const NOISE_MASK = NOISE_SIZE - 1;
const NOISE_TABLE = (() => {
  const arr = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let seed = 133791;
  for (let i = 0; i < arr.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    arr[i] = (seed & 0xffff) / 65535;
  }
  return arr;
})();

function sampleNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = xi & NOISE_MASK;
  const x1 = (x0 + 1) & NOISE_MASK;
  const y0 = (yi & NOISE_MASK) * NOISE_SIZE;
  const y1 = ((yi + 1) & NOISE_MASK) * NOISE_SIZE;
  const n00 = NOISE_TABLE[y0 + x0];
  const n10 = NOISE_TABLE[y0 + x1];
  const n01 = NOISE_TABLE[y1 + x0];
  const n11 = NOISE_TABLE[y1 + x1];
  return n00 + (n10 - n00) * u + (n01 + (n11 - n01) * u - (n00 + (n10 - n00) * u)) * v;
}

function fbm3(x: number, y: number): number {
  return (
    sampleNoise(x, y) * 0.54 +
    sampleNoise(x * 2.07 + 11.4, y * 2.09 + 5.1) * 0.3 +
    sampleNoise(x * 4.19 + 27.2, y * 4.11 + 19.7) * 0.16
  );
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createRadialSprite(size: number, stops: [number, string][]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (gCtx) {
    const half = size * 0.5;
    const grad = gCtx.createRadialGradient(half, half, 0, half, half, half);
    for (const [pos, col] of stops) grad.addColorStop(pos, col);
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, size, size);
  }
  return c;
}

export interface ProceduralFireInstance {
  canvas: HTMLCanvasElement;
  update: (
    dt: number,
    intensity0to100: number,
    reducedMotion: boolean,
    surge0to1?: number
  ) => number;
}

export function createProceduralFireEngine(
  isLite: boolean,
  variant: 'desktop' | 'mobile' = 'desktop'
): ProceduralFireInstance {
  const features = V4_SCENE_FEATURES[variant];
  const { x0: boxX0, y0: boxY0, x1: boxX1, y1: boxY1 } = features.fireboxCrop;
  const boxW = boxX1 - boxX0;
  const boxH = boxY1 - boxY0;

  const canvasW = isLite || variant === 'mobile' ? 192 : 300;
  const canvasH = isLite || variant === 'mobile' ? 204 : 316;
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d', { alpha: true })!;

  const simCanvas = document.createElement('canvas');
  simCanvas.width = SIM_W;
  simCanvas.height = SIM_H;
  const simCtx = simCanvas.getContext('2d', { alpha: true })!;
  const imgData = simCtx.createImageData(SIM_W, SIM_H);
  const px = imgData.data;

  const emberSprite = createRadialSprite(32, [
    [0, 'rgba(255, 165, 58, 1)'],
    [0.42, 'rgba(208, 48, 12, 0.72)'],
    [1, 'rgba(90, 12, 4, 0)'],
  ]);
  const backGlowSprite = createRadialSprite(96, [
    [0, 'rgba(255, 148, 48, 0.92)'],
    [0.42, 'rgba(196, 62, 16, 0.44)'],
    [1, 'rgba(60, 14, 4, 0)'],
  ]);

  const toLocalX = (nx: number) => ((nx - boxX0) / boxW) * canvasW;
  const toLocalY = (ny: number) => ((ny - boxY0) / boxH) * canvasH;

  const fb = features.fireboxBounds;
  const fireDrawX = toLocalX(fb.x0 - 0.002);
  const fireDrawY = toLocalY(fb.y0 - 0.004);
  const fireDrawW = toLocalX(fb.x1 + 0.002) - fireDrawX;
  const fireDrawH = toLocalY(fb.y1 + 0.002) - fireDrawY;

  const [ex0, ex1] = features.emberSpanX;
  const [ey0, ey1] = features.emberSpanY;
  const emberPockets = Array.from({ length: 20 }, (_, i) => {
    const t = i / 19;
    const j1 = Math.sin(i * 12.7 + 1.3);
    const j2 = Math.cos(i * 7.9 + 0.5);
    return {
      nx: ex0 + t * (ex1 - ex0) + j1 * (ex1 - ex0) * 0.06,
      ny: ey0 + Math.abs(j2) * (ey1 - ey0),
      rx: (ex1 - ex0) * (0.095 + (i % 4) * 0.025),
      phase: i * 1.37,
      freq: 0.48 + (i % 5) * 0.21,
      warmth: 0.55 + ((i * 37) % 10) * 0.045,
    };
  });

  // Full smooth arched firebox cavity polygon (3DGS stone arch & leather armrest sit in front!)
  const fullArchPoly: [number, number][] =
    variant === 'mobile'
      ? (features.fireboxCavity.map((p) => [p[0], p[1]]) as [number, number][])
      : [
          [0.27, 0.517],
          [0.296, 0.525],
          [0.314, 0.548],
          [0.322, 0.58],
          [0.322, 0.722],
          [0.27, 0.73],
          [0.22, 0.726],
          [0.22, 0.57],
          [0.238, 0.532],
        ];

  const applyFireboxClip = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    const pts = fullArchPoly.map(([x, y]) => [toLocalX(x), toLocalY(y)] as const);
    const last = pts[pts.length - 1];
    const first = pts[0];
    c.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const next = pts[(i + 1) % pts.length];
      c.quadraticCurveTo(cur[0], cur[1], (cur[0] + next[0]) * 0.5, (cur[1] + next[1]) * 0.5);
    }
    c.closePath();
    c.clip();
  };

  let sparkSeed = 918273;
  const nextRand = () => {
    sparkSeed = (sparkSeed * 1664525 + 1013904223) >>> 0;
    return (sparkSeed & 0xffff) / 65535;
  };

  const baseMaxSparks = isLite || variant === 'mobile' ? 6 : 11;
  const maxSparks = isLite || variant === 'mobile' ? 12 : 22;
  const sparks = Array.from({ length: maxSparks }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    life: 1,
    size: 1,
    phase: 0,
  }));

  const spawnSpark = (sp: (typeof sparks)[number], staggerAge: boolean) => {
    sp.x = toLocalX(ex0 + nextRand() * (ex1 - ex0));
    sp.y = toLocalY(ey0 - (ey1 - ey0) * 0.4 + nextRand() * (ey1 - ey0));
    sp.vx = (nextRand() - 0.48) * 14;
    sp.vy = -(26 + nextRand() * 38);
    sp.life = 0.8 + nextRand() * 1.35;
    sp.age = staggerAge ? nextRand() * sp.life : 0;
    sp.size = 0.8 + nextRand() * 1.1;
    sp.phase = nextRand() * Math.PI * 2;
  };
  for (const sp of sparks) spawnSpark(sp, true);

  let simTime = 16.8;
  let smoothedEnergy = 0.62;

  const update = (
    dt: number,
    intensity0to100: number,
    reducedMotion: boolean,
    surge0to1 = 0
  ): number => {
    const surge = Math.max(0, Math.min(1, surge0to1));
    const effectiveIntensity = Math.min(100, intensity0to100 + surge * 28);
    const level = Math.max(0, Math.min(1, effectiveIntensity / 100));
    const flamePower = Math.pow(level, 0.82);
    if (!reducedMotion) {
      // Calm, organic wood-fire pace even during warm hearth surge (never frantic!)
      simTime += dt * (0.82 + level * 0.32 + surge * 0.04);
    }

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();
    applyFireboxClip(ctx);

    const flickerWave =
      Math.sin(simTime * 3.3) * 0.35 +
      Math.sin(simTime * 6.1 + 1.2) * 0.35 +
      Math.sin(simTime * 9.7 + 2.4) * 0.3;
    const cavityPulse = 0.88 + flickerWave * 0.12;

    const glowCx = toLocalX(fb.centerX);
    const glowCy = toLocalY(fb.centerY + (fb.y1 - fb.y0) * 0.06);
    const glowR = canvasW * 0.56;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = (0.14 + flamePower * 0.46) * cavityPulse;
    ctx.drawImage(backGlowSprite, glowCx - glowR, glowCy - glowR * 1.08, glowR * 2, glowR * 2);

    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < emberPockets.length; i++) {
      const ep = emberPockets[i];
      const breath = 0.55 + 0.45 * Math.sin(simTime * ep.freq + ep.phase);
      ctx.globalAlpha = (0.2 + level * 0.38) * breath * ep.warmth;
      const ex = toLocalX(ep.nx);
      const ey = toLocalY(ep.ny);
      const er = Math.max(3, ((ep.rx * 1.45) / boxW) * canvasW);
      ctx.drawImage(emberSprite, ex - er, ey - er * 0.62, er * 2, er * 1.24);
    }
    ctx.globalAlpha = 1.0;

    let flameSum = 0;
    if (flamePower > 0.02) {
      const swayGlobal =
        Math.sin(simTime * 1.65) * 0.055 + Math.sin(simTime * 3.1 + 0.9) * 0.028;
      const heightScale = 0.44 + flamePower * 0.46;
      const scrollY = simTime * (3.15 + flamePower * 1.25);

      const jet0X = 0.25 + Math.sin(simTime * 2.4 + 0.3) * 0.032;
      const jet1X = 0.46 + Math.sin(simTime * 1.9 + 1.4) * 0.036;
      const jet2X = 0.66 + Math.cos(simTime * 2.2 + 0.8) * 0.032;
      const jet3X = 0.81 + Math.sin(simTime * 2.7 + 2.1) * 0.024;

      for (let y = 0; y < SIM_H; y++) {
        const v = 1.0 - y / (SIM_H - 1);
        const rise = Math.max(0, (v - 0.07) / Math.max(0.22, heightScale));
        if (rise > 1.18 || v < 0.04) {
          const rowOff = y * SIM_W * 4;
          px.fill(0, rowOff, rowOff + SIM_W * 4);
          continue;
        }
        const widthEnv = Math.max(0.11, Math.pow(1.0 - Math.min(1, rise) * 0.78, 0.85));
        const sway = swayGlobal * rise * rise;
        const bottomFade = smoothstep(0.045, 0.16, v);
        const verticalDecay = Math.pow(Math.max(0, 1.0 - rise * 0.88), 1.05);

        for (let x = 0; x < SIM_W; x++) {
          const u = x / (SIM_W - 1);
          const idx = (y * SIM_W + x) * 4;
          const warpX =
            (fbm3(u * 3.4 + 3.7, v * 2.5 - scrollY * 0.78) - 0.5) * 0.36 * (0.28 + rise * 1.15);
          const uw = u + sway + warpX;

          const d0 = (uw - jet0X) / (0.145 * widthEnv);
          const d1 = (uw - jet1X) / (0.175 * widthEnv);
          const d2 = (uw - jet2X) / (0.145 * widthEnv);
          const d3 = (uw - jet3X) / (0.115 * widthEnv);

          const fuel0 = Math.exp(-d0 * d0) * Math.max(0, 1.0 - rise * 0.36) * 0.88;
          const fuel1 = Math.exp(-d1 * d1) * 1.08;
          const fuel2 = Math.exp(-d2 * d2) * Math.max(0, 1.0 - rise * 0.24) * 0.94;
          const fuel3 = Math.exp(-d3 * d3) * Math.max(0, 1.0 - rise * 0.48) * 0.76;
          const baseFuel = Math.max(fuel0, fuel1, fuel2, fuel3);

          if (baseFuel < 0.08) {
            px[idx] = 0;
            px[idx + 1] = 0;
            px[idx + 2] = 0;
            px[idx + 3] = 0;
            continue;
          }

          const turb = fbm3(uw * 4.8, v * 3.3 - scrollY);
          const fineTongue = sampleNoise(uw * 11.5 + 2.1, v * 5.8 - scrollY * 1.62);
          const rawTemp =
            (baseFuel * verticalDecay * (0.64 + turb * 0.76 + fineTongue * 0.26) - rise * 0.16) *
            bottomFade *
            (0.84 + flamePower * 0.32);

          const alpha = smoothstep(0.24, 0.44, rawTemp);
          if (alpha <= 0.01) {
            px[idx] = 0;
            px[idx + 1] = 0;
            px[idx + 2] = 0;
            px[idx + 3] = 0;
            continue;
          }

          const h = Math.min(1.0, Math.max(0, (rawTemp - 0.24) / 0.72));
          flameSum += h * alpha;

          let r = 0;
          let g = 0;
          let b = 0;
          if (h < 0.24) {
            const t = h / 0.24;
            r = 165 + t * 65;
            g = 34 + t * 52;
            b = 6 + t * 8;
          } else if (h < 0.56) {
            const t = (h - 0.24) / 0.32;
            r = 230 + t * 25;
            g = 86 + t * 94;
            b = 14 + t * 38;
          } else if (h < 0.84) {
            const t = (h - 0.56) / 0.28;
            r = 255;
            g = 180 + t * 50;
            b = 52 + t * 102;
          } else {
            const t = (h - 0.84) / 0.16;
            r = 255;
            g = 230 + t * 20;
            b = 154 + t * 72;
          }

          px[idx] = r;
          px[idx + 1] = g;
          px[idx + 2] = b;
          px[idx + 3] = Math.round(alpha * 244);
        }
      }

      simCtx.putImageData(imgData, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.94;
      ctx.drawImage(simCanvas, fireDrawX, fireDrawY, fireDrawW, fireDrawH);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.34 * flamePower;
      ctx.drawImage(simCanvas, fireDrawX, fireDrawY, fireDrawW, fireDrawH);
      ctx.globalAlpha = 1.0;
    }

    if (!reducedMotion && (level > 0.12 || surge > 0.05)) {
      ctx.globalCompositeOperation = 'lighter';
      const baseCount = Math.max(2, Math.round(baseMaxSparks * level));
      const bonusCount = Math.round((maxSparks - baseMaxSparks) * surge);
      const activeCount = Math.min(maxSparks, baseCount + bonusCount);
      for (let i = 0; i < activeCount; i++) {
        const sp = sparks[i];
        sp.age += dt * (0.86 + surge * 0.05);
        if (sp.age >= sp.life) spawnSpark(sp, false);
        const progress = sp.age / sp.life;
        const curl = Math.sin(simTime * 3.4 + sp.phase + progress * 5.4) * (15 + surge * 4);
        sp.x += (sp.vx * 0.85 + curl) * dt;
        sp.y += sp.vy * (0.68 + level * 0.34 + surge * 0.06) * dt;
        const fade = Math.sin(progress * Math.PI);
        const twinkle = 0.68 + 0.32 * Math.sin(simTime * 14 + sp.phase);
        const alpha = fade * twinkle * (0.48 + level * 0.44 + surge * 0.16);
        if (alpha <= 0.02) continue;
        ctx.fillStyle = `rgba(255, 214, 128, ${Math.min(1, alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size * (1.0 + surge * 0.18), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    const normalizedHeat = Math.min(1.0, flameSum / (SIM_W * SIM_H * 0.11));
    const targetEnergy = level < 0.02 ? 0.1 : 0.24 + normalizedHeat * 0.76;
    smoothedEnergy += (targetEnergy - smoothedEnergy) * 0.18;
    return smoothedEnergy;
  };

  return { canvas, update };
}

