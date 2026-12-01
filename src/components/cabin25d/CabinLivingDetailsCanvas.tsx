import { useEffect, useRef } from 'react';
import { V4_SCENE_FEATURES } from './v4SceneFeatures';

interface SteamWisp {
  age: number;
  life: number;
  offsetX: number;
  driftX: number;
  riseH: number;
  curlAmp: number;
  curlFreq: number;
  phase: number;
  width: number;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  zone: 'hearth' | 'lamp';
}

function createRadialSprite(size: number, stops: [number, string][]): HTMLCanvasElement {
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

interface CabinLivingDetailsCanvasProps {
  variant: 'desktop' | 'mobile';
  deskLampOn: boolean;
  fireIntensity: number;
  isLite: boolean;
  prefersReducedMotion: boolean;
}

/**
 * Restrained Lived-In Micro-Atmosphere Layer (Layer 04b — Desktop & Mobile).
 * - Whisper-thin curling steam above foreground hot cocoa mug
 * - Gentle organic flame sway & micro-aura on the 4 existing V4 candles/lantern
 * - Ultra-sparse warm dust motes drifting through lamplight & hearth warmth
 */
export function CabinLivingDetailsCanvas({
  variant,
  deskLampOn,
  fireIntensity,
  isLite,
  prefersReducedMotion,
}: CabinLivingDetailsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const deskLampRef = useRef(deskLampOn);
  const fireRef = useRef(fireIntensity);
  deskLampRef.current = deskLampOn;
  fireRef.current = fireIntensity;

  const features = V4_SCENE_FEATURES[variant];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const W = variant === 'mobile' ? (isLite ? 288 : 384) : isLite ? 480 : 688;
    const H = variant === 'mobile' ? (isLite ? 512 : 682) : isLite ? 268 : 384;
    canvas.width = W;
    canvas.height = H;

    const candleHaloSprite = createRadialSprite(48, [
      [0, 'rgba(255, 234, 184, 0.72)'],
      [0.34, 'rgba(255, 182, 92, 0.36)'],
      [0.72, 'rgba(232, 126, 46, 0.10)'],
      [1, 'rgba(232, 126, 46, 0)'],
    ]);
    const flameTipSprite = createRadialSprite(32, [
      [0, 'rgba(255, 250, 226, 0.95)'],
      [0.52, 'rgba(255, 198, 98, 0.48)'],
      [1, 'rgba(255, 150, 48, 0)'],
    ]);
    const steamSprite = createRadialSprite(48, [
      [0, 'rgba(246, 236, 222, 0.85)'],
      [0.52, 'rgba(238, 224, 206, 0.38)'],
      [1, 'rgba(238, 224, 206, 0)'],
    ]);

    let seed = 773129;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed & 0xffff) / 65535;
    };

    const origin = features.cocoaSteam;
    const wispCount = isLite ? 3 : 5;
    const wisps: SteamWisp[] = Array.from({ length: wispCount }, (_, i) => {
      const life = 4.6 + rand() * 2.4;
      return {
        age: (i / wispCount) * life,
        life,
        offsetX: (rand() - 0.5) * origin.rimWidth * 0.5,
        driftX: origin.rimWidth * (0.16 + rand() * 0.32),
        riseH: origin.riseH * (0.78 + rand() * 0.42),
        curlAmp: origin.rimWidth * (0.16 + rand() * 0.2),
        curlFreq: 1.4 + rand() * 1.1,
        phase: rand() * Math.PI * 2,
        width: origin.rimWidth * (0.20 + rand() * 0.16),
      };
    });

    const dz = features.dustZones;
    const moteCount = isLite ? 6 : 12;
    const motes: DustMote[] = Array.from({ length: moteCount }, (_, i) => {
      const zone: 'hearth' | 'lamp' = i % 2 === 0 ? 'hearth' : 'lamp';
      const box = dz[zone];
      return {
        x: box.x0 + rand() * (box.x1 - box.x0),
        y: box.y0 + rand() * (box.y1 - box.y0),
        vx: (rand() - 0.45) * 0.0032,
        vy: -(0.0012 + rand() * 0.0024),
        r: 0.65 + rand() * 0.65,
        phase: rand() * Math.PI * 2,
        speed: 0.45 + rand() * 0.65,
        zone,
      };
    });

    let rafId = 0;
    let paused = document.hidden;
    let lastTime = performance.now();
    let elapsed = 3.1;
    let frameThrottle = 0;

    const renderFrame = (dt: number) => {
      elapsed += dt;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'screen';

      // 1. Existing V4 Candles & Mantel Lantern
      for (let i = 0; i < features.candles.length; i++) {
        const c = features.candles[i];
        const phase = i * 2.17 + 0.5;
        const sway = prefersReducedMotion
          ? 0
          : Math.sin(elapsed * (3.1 + i * 0.42) + phase) * 0.55 +
            Math.sin(elapsed * (5.9 + i * 0.67) + phase * 1.4) * 0.35;
        const breath = prefersReducedMotion
          ? 0.9
          : 0.88 +
            0.08 * Math.sin(elapsed * (4.3 + i * 0.5) + phase) +
            0.04 * Math.sin(elapsed * 8.1 + phase);

        const cx = c.x * W + sway * 0.9 * c.scale;
        const cy = c.y * H;
        const haloR = c.haloR * Math.min(W, H) * (0.94 + breath * 0.1);

        ctx.globalAlpha = 0.52 * breath;
        ctx.drawImage(candleHaloSprite, cx - haloR, cy - haloR, haloR * 2, haloR * 2);

        const fw = Math.max(1.2, 2.2 * c.scale);
        const fh = Math.max(2.6, 5.4 * c.scale * (0.94 + breath * 0.1));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sway * 0.14);
        ctx.globalAlpha = 0.66 * breath;
        ctx.drawImage(flameTipSprite, -fw, -fh * 1.15, fw * 2, fh * 2);
        ctx.restore();
      }

      // 2. Foreground Hot Cocoa Mug Steam
      if (!prefersReducedMotion) {
        for (let i = 0; i < wisps.length; i++) {
          const w = wisps[i];
          w.age += dt;
          if (w.age >= w.life) w.age -= w.life;
          const t = w.age / w.life;
          const env = Math.sin(t * Math.PI) * Math.pow(1.0 - t, 0.55);
          const alpha = env * 0.18;
          if (alpha <= 0.008) continue;

          const px =
            (origin.x +
              w.offsetX +
              w.driftX * t +
              Math.sin(t * Math.PI * 2 * w.curlFreq + elapsed * 0.55 + w.phase) *
                w.curlAmp *
                (0.35 + t)) *
            W;
          const py = (origin.y - w.riseH * t) * H;
          const rx = w.width * (0.75 + t * 1.9) * W;
          const ry = rx * 1.65;

          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(Math.sin(elapsed * 0.4 + w.phase) * 0.22 + 0.12);
          ctx.globalAlpha = alpha;
          ctx.drawImage(steamSprite, -rx, -ry, rx * 2, ry * 2);
          ctx.restore();
        }
      }

      // 3. Ultra-Sparse Floating Warm Dust Motes
      if (!prefersReducedMotion) {
        const fireScale = 0.35 + (fireRef.current / 100) * 0.65;
        const lampOn = deskLampRef.current;
        for (let i = 0; i < motes.length; i++) {
          const m = motes[i];
          const box = dz[m.zone];
          m.x += (m.vx + Math.sin(elapsed * m.speed + m.phase) * 0.0014) * dt;
          m.y += m.vy * dt;

          if (m.y < box.y0) m.y = box.y1;
          if (m.x < box.x0) m.x = box.x1;
          if (m.x > box.x1) m.x = box.x0;

          const zoneVis = m.zone === 'lamp' ? (lampOn ? 1.0 : 0.0) : fireScale;
          if (zoneVis <= 0.05) continue;

          const glimmer =
            0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * m.speed * 1.4 + m.phase), 2);
          const alpha = glimmer * zoneVis * 0.18;
          if (alpha <= 0.015) continue;

          ctx.globalAlpha = alpha;
          ctx.fillStyle = '#FFE4B2';
          ctx.beginPath();
          ctx.arc(m.x * W, m.y * H, m.r, 0, Math.PI * 2);
          ctx.fill();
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
  }, [variant, features, isLite, prefersReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-layer="04b-living-details"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
