import { useEffect, useRef } from 'react';
import { V4_SCENE_FEATURES } from './v4SceneFeatures';

function createSprite(size: number, stops: [number, string][]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (gCtx) {
    const half = size * 0.5;
    const g = gCtx.createRadialGradient(half, half, 0, half, half, half);
    for (const [pos, col] of stops) g.addColorStop(pos, col);
    gCtx.fillStyle = g;
    gCtx.fillRect(0, 0, size, size);
  }
  return c;
}

interface CabinTreeLightsCanvasProps {
  variant: 'desktop' | 'mobile';
  brightness: number;
  mode: 'twinkle' | 'steady';
  isLite: boolean;
  prefersReducedMotion: boolean;
}

/**
 * Authentic V4 Christmas Tree Fairy Lights Layer (Layer 03 — Desktop 118 bulbs & Mobile 67 bulbs).
 * - Animates ONLY real warm-white bulb coordinates extracted directly from each V4 master.
 * - Uses pre-baked radial glow & pine-shadow sprites (0 gradient allocations/frame -> < 0.3ms CPU!).
 */
export function CabinTreeLightsCanvas({
  variant,
  brightness,
  mode,
  isLite,
  prefersReducedMotion,
}: CabinTreeLightsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const brightnessRef = useRef(brightness);
  const modeRef = useRef(mode);
  brightnessRef.current = brightness;
  modeRef.current = mode;

  const features = V4_SCENE_FEATURES[variant];
  const { x0: treeX0, y0: treeY0, x1: treeX1, y1: treeY1 } = features.treeCrop;
  const treeW = treeX1 - treeX0;
  const treeH = treeY1 - treeY0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const canvasW = isLite ? 220 : variant === 'mobile' ? 420 : 560;
    const canvasH = isLite ? 280 : variant === 'mobile' ? 630 : 708;
    canvas.width = canvasW;
    canvas.height = canvasH;

    const dimSprite = createSprite(32, [
      [0, 'rgba(18, 22, 14, 0.94)'],
      [0.55, 'rgba(18, 22, 14, 0.45)'],
      [1, 'rgba(18, 22, 14, 0)'],
    ]);
    const ivorySprite = createSprite(40, [
      [0, 'rgba(255, 245, 220, 0.92)'],
      [0.26, 'rgba(255, 212, 148, 0.44)'],
      [0.65, 'rgba(255, 198, 124, 0.11)'],
      [1, 'rgba(255, 198, 124, 0)'],
    ]);
    const goldSprite = createSprite(40, [
      [0, 'rgba(255, 234, 186, 0.92)'],
      [0.26, 'rgba(255, 190, 108, 0.44)'],
      [0.65, 'rgba(248, 174, 88, 0.11)'],
      [1, 'rgba(248, 174, 88, 0)'],
    ]);
    const starSprite = createSprite(64, [
      [0, 'rgba(255, 242, 206, 0.95)'],
      [0.42, 'rgba(255, 212, 132, 0.36)'],
      [1, 'rgba(255, 212, 132, 0)'],
    ]);

    const toLocalX = (nx: number) => ((nx - treeX0) / treeW) * canvasW;
    const toLocalY = (ny: number) => ((ny - treeY0) / treeH) * canvasH;

    const prepared = features.treeBulbs.map((b, i) => {
      const s1 = Math.sin(i * 19.13 + 0.7) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const s2 = Math.sin(i * 41.71 + 2.3) * 29183.1731;
      const r2 = s2 - Math.floor(s2);
      const s3 = Math.cos(i * 13.37 + 1.1) * 19283.713;
      const r3 = s3 - Math.floor(s3);
      const twinkleDepth = r3 < 0.3 ? 0.42 + r1 * 0.24 : 0.14 + r1 * 0.18;

      const lx = toLocalX(b.x);
      const ly = toLocalY(b.y);
      const coreR = Math.max(1.15, (b.r / treeH) * canvasH * 1.05);
      const haloR = coreR * 3.15;
      return {
        lx,
        ly,
        haloR,
        strength: b.s,
        phase1: r1 * Math.PI * 2,
        phase2: r2 * Math.PI * 2,
        speed1: 0.72 + r1 * 1.15,
        speed2: 1.55 + r2 * 1.45,
        twinkleDepth,
        sprite: b.w > 0.52 ? goldSprite : ivorySprite,
      };
    });

    const star = features.starTopper;
    const starX = star ? toLocalX(star.x) : 0;
    const starY = star ? toLocalY(star.y) : 0;
    const starR = canvasW * 0.068;

    let rafId = 0;
    let paused = document.hidden;
    let lastTime = performance.now();
    let elapsed = 4.2;
    let frameThrottle = 0;

    const renderFrame = (dt: number) => {
      elapsed += dt;
      const bright = Math.max(0, Math.min(1, brightnessRef.current / 100));
      const isTwinkle = modeRef.current === 'twinkle' && !prefersReducedMotion;

      ctx.clearRect(0, 0, canvasW, canvasH);

      const dimAmount = Math.max(0, (0.64 - bright) / 0.64);
      const glowGain = Math.max(0, Math.min(1.2, (bright - 0.14) / 0.86));

      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < prepared.length; i++) {
        const b = prepared[i];
        const wave = isTwinkle
          ? 0.5 +
            0.34 * Math.sin(elapsed * b.speed1 + b.phase1) +
            0.16 * Math.sin(elapsed * b.speed2 + b.phase2)
          : 0.88 + 0.04 * Math.sin(elapsed * 0.7 + b.phase1);

        const dipDim = isTwinkle
          ? (1.0 - wave) * b.twinkleDepth * 0.55 * Math.min(1, bright * 1.4)
          : 0;
        const totalDim = Math.min(0.86, dimAmount * 0.82 + dipDim);
        if (totalDim > 0.04) {
          const rDim = b.haloR * 0.82;
          ctx.globalAlpha = totalDim;
          ctx.drawImage(dimSprite, b.lx - rDim, b.ly - rDim, rDim * 2, rDim * 2);
        }
      }

      if (glowGain > 0.02) {
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < prepared.length; i++) {
          const b = prepared[i];
          const wave = isTwinkle
            ? 0.5 +
              0.34 * Math.sin(elapsed * b.speed1 + b.phase1) +
              0.16 * Math.sin(elapsed * b.speed2 + b.phase2)
            : 0.86 + 0.04 * Math.sin(elapsed * 0.65 + b.phase1);

          const twinkleFactor = 1.0 - b.twinkleDepth + wave * b.twinkleDepth * 1.32;
          const amp = glowGain * b.strength * twinkleFactor;
          if (amp < 0.08) continue;

          const hr = b.haloR * (0.92 + amp * 0.24);
          ctx.globalAlpha = Math.min(0.84, amp * 0.78);
          ctx.drawImage(b.sprite, b.lx - hr, b.ly - hr, hr * 2, hr * 2);
        }

        if (star) {
          const starBreath = isTwinkle ? 0.78 + 0.22 * Math.sin(elapsed * 0.95) : 0.85;
          const starAlpha = glowGain * 0.24 * starBreath;
          if (starAlpha > 0.02) {
            ctx.globalAlpha = starAlpha;
            ctx.drawImage(starSprite, starX - starR, starY - starR, starR * 2, starR * 2);
          }
        }
      }

      ctx.globalAlpha = 1.0;
    };

    renderFrame(0.016);
    if (prefersReducedMotion) return;

    const onVisibility = () => {
      paused = document.hidden;
      if (!paused) lastTime = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused) return;
      if (isLite) {
        frameThrottle = (frameThrottle + 1) & 1;
        if (frameThrottle === 1) return;
      }
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;
      renderFrame(dt);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [variant, features, treeX0, treeY0, treeW, treeH, isLite, prefersReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-layer="03-tree-fairy-lights"
      className="absolute pointer-events-none"
      style={{
        left: `${(treeX0 * 100).toFixed(3)}%`,
        top: `${(treeY0 * 100).toFixed(3)}%`,
        width: `${(treeW * 100).toFixed(3)}%`,
        height: `${(treeH * 100).toFixed(3)}%`,
      }}
    />
  );
}
