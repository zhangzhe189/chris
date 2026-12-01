import { useEffect, useRef } from 'react';
import type { CabinWindowBackdropMode } from '../../types';

interface Snowflake {
  x: number;
  y: number;
  /** Depth tier: 0 = far tiny slow, 1 = mid gentle sway, 2 = near-glass soft bokeh */
  depth: 0 | 1 | 2;
  r: number;
  vy: number;
  vxBase: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
}

interface DistantStar {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
}

const DISTANT_STARS: DistantStar[] = [
  { x: 0.34, y: 0.14, r: 1.0, phase: 0.4, speed: 0.85 },
  { x: 0.48, y: 0.08, r: 0.9, phase: 2.1, speed: 1.12 },
  { x: 0.62, y: 0.16, r: 1.15, phase: 3.7, speed: 0.74 },
  { x: 0.76, y: 0.09, r: 0.95, phase: 1.3, speed: 1.02 },
  { x: 0.86, y: 0.22, r: 0.85, phase: 4.9, speed: 0.91 },
  { x: 0.42, y: 0.27, r: 0.8, phase: 5.5, speed: 1.25 },
  { x: 0.68, y: 0.31, r: 0.9, phase: 2.8, speed: 0.79 },
];

interface CabinWindowCanvasProps {
  backdropMode: CabinWindowBackdropMode;
  /** Snowfall intensity [0..100] (0=clear winter sky, 48=gentle snow, 100=rich winter flurries) */
  snowIntensity: number;
  isLite: boolean;
  prefersReducedMotion: boolean;
}

/**
 * Outdoor Winter Atmosphere Canvas (Layer 01b).
 * Strictly mounted INSIDE `windowApertureClipPath` and BEHIND `cabin_desktop_mullions.webp`,
 * guaranteeing 100% realistic occlusion by wooden mullions, green velvet curtain, desk lamp & frame!
 * - Smoothly animates slow, serene Aurora Borealis silk ribbons in `aurora-night` mode.
 * - Renders 3-depth natural winter snowfall (far misty -> mid swaying -> near soft-bokeh flakes).
 */
export function CabinWindowCanvas({
  backdropMode,
  snowIntensity,
  isLite,
  prefersReducedMotion,
}: CabinWindowCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropRef = useRef(backdropMode);
  const snowRef = useRef(snowIntensity);
  backdropRef.current = backdropMode;
  snowRef.current = snowIntensity;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const W = isLite ? 180 : 360;
    const H = isLite ? 260 : 524;
    canvas.width = W;
    canvas.height = H;

    const maxFlakes = isLite ? 42 : 96;
    const flakes: Snowflake[] = [];
    let seed = 482719;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed & 0xffff) / 65535;
    };

    for (let i = 0; i < maxFlakes; i++) {
      const roll = rand();
      const depth: 0 | 1 | 2 = roll < 0.52 ? 0 : roll < 0.86 ? 1 : 2;
      flakes.push({
        x: rand() * W,
        y: rand() * H,
        depth,
        r:
          depth === 0
            ? 0.75 + rand() * 0.55
            : depth === 1
              ? 1.25 + rand() * 0.85
              : 2.25 + rand() * 1.45,
        vy: depth === 0 ? 10 + rand() * 9 : depth === 1 ? 20 + rand() * 14 : 34 + rand() * 18,
        vxBase: -(3.5 + depth * 3.5 + rand() * 5.0), // Gentle right-to-left winter breeze
        swayAmp: depth === 0 ? 4 + rand() * 4 : depth === 1 ? 8 + rand() * 8 : 12 + rand() * 10,
        swaySpeed: 0.45 + rand() * 0.75,
        phase: rand() * Math.PI * 2,
        alpha:
          depth === 0
            ? 0.24 + rand() * 0.22
            : depth === 1
              ? 0.44 + rand() * 0.28
              : 0.30 + rand() * 0.24,
      });
    }

    let rafId = 0;
    let paused = document.hidden;
    let lastTime = performance.now();
    let elapsed = 8.5;
    // Smooth aurora opacity crossfade matching CSS 900ms backdrop transition
    let auroraMix = backdropRef.current === 'aurora-night' ? 1 : 0;
    let frameThrottle = 0;

    const renderFrame = (dt: number) => {
      elapsed += dt;
      const targetAurora = backdropRef.current === 'aurora-night' ? 1 : 0;
      auroraMix += (targetAurora - auroraMix) * Math.min(1, dt * 3.2);
      const snowLevel = Math.max(0, Math.min(1, snowRef.current / 100));

      ctx.clearRect(0, 0, W, H);

      // -----------------------------------------------------------------------
      // 1. Subtle Twinkling Distant Winter Stars (Upper Night Sky Only)
      // -----------------------------------------------------------------------
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < DISTANT_STARS.length; i++) {
        const st = DISTANT_STARS[i];
        const tw = 0.45 + 0.55 * Math.sin(elapsed * st.speed + st.phase);
        const alpha = tw * (0.34 + auroraMix * 0.16);
        ctx.fillStyle = `rgba(222, 238, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(st.x * W, st.y * H, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // -----------------------------------------------------------------------
      // 2. Slow Flowing Serene Aurora Borealis Silk Curtains (`aurora-night`)
      // -----------------------------------------------------------------------
      if (auroraMix > 0.015) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // 3 overlapping translucent northern-light curtains drifting gracefully above treeline
        const ribbons = [
          {
            baseY: H * 0.24,
            ampY: H * 0.045,
            speed: 0.16,
            freq: 0.014,
            height: H * 0.26,
            colTop: [62, 198, 162],
            colBot: [88, 162, 224],
            weight: 0.28,
            phase: 0.2,
          },
          {
            baseY: H * 0.17,
            ampY: H * 0.038,
            speed: 0.11,
            freq: 0.019,
            height: H * 0.22,
            colTop: [78, 214, 178],
            colBot: [110, 152, 218],
            weight: 0.22,
            phase: 2.3,
          },
          {
            baseY: H * 0.31,
            ampY: H * 0.032,
            speed: 0.19,
            freq: 0.011,
            height: H * 0.18,
            colTop: [52, 180, 164],
            colBot: [90, 138, 198],
            weight: 0.15,
            phase: 4.1,
          },
        ];

        const stepX = isLite ? 14 : 9;
        for (let rIdx = 0; rIdx < ribbons.length; rIdx++) {
          const rb = ribbons[rIdx];
          const breath = 0.72 + 0.28 * Math.sin(elapsed * 0.26 + rb.phase);
          const ribbonAlpha = rb.weight * breath * auroraMix;
          if (ribbonAlpha <= 0.008) continue;

          for (let x = 0; x <= W; x += stepX) {
            const nx = x / W;
            // Fade softly near left curtain & right window jamb
            const edgeEnv = Math.sin(Math.min(1, Math.max(0, (nx - 0.08) / 0.88)) * Math.PI);
            if (edgeEnv <= 0.02) continue;

            const wave1 = Math.sin(x * rb.freq + elapsed * rb.speed + rb.phase);
            const wave2 = Math.sin(x * rb.freq * 1.9 - elapsed * rb.speed * 0.7 + rb.phase * 1.4);
            const yBase = rb.baseY + (wave1 * 0.65 + wave2 * 0.35) * rb.ampY;
            const localCurtainH = rb.height * (0.78 + 0.26 * (wave2 * 0.5 + 0.5));
            // Subtle vertical shimmer folds characteristic of real arctic aurora curtains
            const fold = 0.62 + 0.38 * Math.sin(x * 0.055 - elapsed * 0.42 + rb.phase);
            const a = ribbonAlpha * edgeEnv * fold;

            const grad = ctx.createLinearGradient(x, yBase - localCurtainH, x, yBase + localCurtainH * 0.32);
            grad.addColorStop(0, `rgba(${rb.colBot[0]}, ${rb.colBot[1]}, ${rb.colBot[2]}, 0)`);
            grad.addColorStop(
              0.38,
              `rgba(${rb.colTop[0]}, ${rb.colTop[1]}, ${rb.colTop[2]}, ${(a * 0.52).toFixed(3)})`
            );
            grad.addColorStop(
              0.74,
              `rgba(${rb.colTop[0]}, ${rb.colTop[1]}, ${rb.colTop[2]}, ${a.toFixed(3)})`
            );
            grad.addColorStop(1, `rgba(${rb.colBot[0]}, ${rb.colBot[1]}, ${rb.colBot[2]}, 0)`);

            ctx.fillStyle = grad;
            ctx.fillRect(x - stepX * 0.75, yBase - localCurtainH, stepX * 1.6, localCurtainH * 1.32);
          }
        }
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // 3. Three-Depth Natural Winter Snowfall Strictly Behind Mullions
      // -----------------------------------------------------------------------
      if (snowLevel > 0.01) {
        const activeCount = Math.max(4, Math.round(maxFlakes * (0.14 + snowLevel * 0.86)));
        const speedBoost = 0.72 + snowLevel * 0.55;
        ctx.globalCompositeOperation = 'source-over';

        for (let i = 0; i < activeCount; i++) {
          const fl = flakes[i];
          if (!prefersReducedMotion) {
            const sway = Math.sin(elapsed * fl.swaySpeed + fl.phase) * fl.swayAmp;
            fl.x += (fl.vxBase * speedBoost + sway * 0.35) * dt;
            fl.y += fl.vy * speedBoost * dt;

            if (fl.y > H + 8) {
              fl.y = -8;
              fl.x = ((fl.x + W * 1.35) % (W + 16)) - 8;
            }
            if (fl.x < -10) fl.x = W + 8;
            if (fl.x > W + 10) fl.x = -8;
          }

          // Subtle warm indoor-lamp reflection kiss on flakes drifting near the lower desk panes
          const lowerWarmth = Math.max(0, (fl.y / H - 0.62) / 0.38);
          const cr = Math.round(226 + lowerWarmth * 24);
          const cg = Math.round(237 + lowerWarmth * 10);
          const cb = Math.round(252 - lowerWarmth * 22);
          const alpha = fl.alpha * (0.58 + snowLevel * 0.42);

          if (fl.depth === 2) {
            // Near-glass soft-focus bokeh snowflake
            const g = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.r);
            g.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`);
            g.addColorStop(0.55, `rgba(${cr}, ${cg}, ${cb}, ${(alpha * 0.48).toFixed(3)})`);
            g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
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
  }, [isLite, prefersReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-layer="01b-window-snow-aurora"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
