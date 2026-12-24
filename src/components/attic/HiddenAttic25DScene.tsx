import { useEffect, useMemo, useRef, useState } from 'react';
import type { CabinLoadState } from '../cabin25d/VintageCabinPostcardLoader';
import {
  detectAtticVariant,
  getAtticAssets,
  type AtticViewportVariant,
} from './atticAssets';
import {
  ATTIC_CORE_ANCHORS,
  getAtticAnchorById,
  type AtticCoreTargetId,
  type AtticViewPreset,
} from './atticInteractiveData';
import {
  ATTIC_LIVING_TARGETS,
  getAtticLivingTargetById,
  isAtticLivingTarget,
  playAtticAcousticCue,
  type AtticFairyLightMode,
  type AtticLivingTargetId,
} from './atticLivingFeedback';
import { computeAttic25DStage } from './atticLayout';

interface HiddenAttic25DSceneProps {
  viewPreset: AtticViewPreset;
  showHotspots: boolean;
  activeTarget: AtticCoreTargetId | 'pillow-pine' | null;
  interactionLocked: boolean;
  soundEnabled?: boolean;
  onTriggerCoreTarget: (targetId: AtticCoreTargetId) => void;
  onTriggerHiddenLetter?: () => void;
  onCycleSoundtrack?: () => string;
  onReturnDownstairs?: () => void;
  onLoadProgress?: (state: CabinLoadState) => void;
  isLite: boolean;
}

const PRESET_PAN_X: Record<AtticViewPreset, number> = {
  overview: 0,
  desk: -0.85,
  bed: 0,
  memories: 0.85,
};

/**
 * Hidden Christmas Attic — Dual-Variant Photorealistic 2.5D Fallback (`?atticEngine=2.5d` / `?lite=1`)
 * Uses native 16:9 desktop or independent 9:16 mobile master, matching window glass mask & shared IDs.
 */
export function HiddenAttic25DScene({
  viewPreset,
  showHotspots,
  activeTarget,
  interactionLocked,
  soundEnabled = true,
  onTriggerCoreTarget,
  onTriggerHiddenLetter,
  onCycleSoundtrack,
  onReturnDownstairs,
  onLoadProgress,
  isLite,
}: HiddenAttic25DSceneProps) {
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [panX, setPanX] = useState(() => PRESET_PAN_X[viewPreset]);
  const [hoveredId, setHoveredId] = useState<AtticCoreTargetId | AtticLivingTargetId | null>(null);
  const [floorExitGlowVisible, setFloorExitGlowVisible] = useState(false);
  const [deskLampOn, setDeskLampOn] = useState(true);
  const [sillLanternOn, setSillLanternOn] = useState(true);
  const [sillCandleOn, setSillCandleOn] = useState(true);
  const [nookCandleOn, setNookCandleOn] = useState(true);
  const [rightLanternOn, setRightLanternOn] = useState(true);
  const [curtainsClosed, setCurtainsClosed] = useState(false); // Default OPEN
  const [fairyMode, setFairyMode] = useState<AtticFairyLightMode>('breathe');
  const [livingToast, setLivingToast] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flurryUntilRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const onLoadProgressRef = useRef(onLoadProgress);
  onLoadProgressRef.current = onLoadProgress;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (hoveredId !== 'floor-exit' || interactionLocked) {
      setFloorExitGlowVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setFloorExitGlowVisible(true), 680);
    return () => window.clearTimeout(timer);
  }, [hoveredId, interactionLocked]);

  const showToast = (msg: string) => {
    if (!msg) return;
    setLivingToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setLivingToast(null);
    }, 2400);
  };

  const handleLivingClick = (id: AtticLivingTargetId) => {
    if (id === 'pillow-pine') {
      playAtticAcousticCue('pillow-secret', soundEnabled);
      onTriggerHiddenLetter?.();
    } else if (id === 'pillow-burgundy-left' || id === 'pillow-burgundy-right') {
      playAtticAcousticCue('pillow', soundEnabled, id === 'pillow-burgundy-left' ? 0.96 : 1.06);
      showToast(
        id === 'pillow-burgundy-right'
          ? '右侧丝绒抱枕 · 轻轻拍松了床尾靠枕'
          : '酒红丝绒抱枕 · 轻轻拍松了床头靠枕'
      );
    } else if (id === 'wall-wreath') {
      playAtticAcousticCue('wreath', soundEnabled);
      showToast('圣诞花环 · 松枝在暖风中轻晃');
    } else if (id === 'desk-lamp') {
      setDeskLampOn((prev) => {
        const next = !prev;
        playAtticAcousticCue('lamp', soundEnabled, next ? 1.08 : 0.88);
        showToast(next ? '黄铜台灯 · 暖光已点亮' : '黄铜台灯 · 调至柔和微光');
        return next;
      });
    } else if (id === 'sill-lantern') {
      setSillLanternOn((prev) => {
        const next = !prev;
        playAtticAcousticCue('lantern', soundEnabled, next ? 1.06 : 0.88);
        showToast(next ? '窗台煤油灯 · 烛火柔和摇曳' : '窗台煤油灯 · 调至静谧微火');
        return next;
      });
    } else if (id === 'sill-candle') {
      setSillCandleOn((prev) => {
        const next = !prev;
        playAtticAcousticCue(next ? 'candle-on' : 'candle-off', soundEnabled, 1.04);
        showToast(next ? '窗台蜡烛 · 温暖烛火重新燃起' : '窗台蜡烛 · 轻吹熄灭烛火');
        return next;
      });
    } else if (id === 'left-nook-candle') {
      setNookCandleOn((prev) => {
        const next = !prev;
        playAtticAcousticCue(next ? 'candle-on' : 'candle-off', soundEnabled, 0.94);
        showToast(next ? '壁龛暖烛 · 温暖烛火重新燃起' : '壁龛暖烛 · 轻吹熄灭烛火');
        return next;
      });
    } else if (id === 'right-lantern') {
      setRightLanternOn((prev) => {
        const next = !prev;
        playAtticAcousticCue(next ? 'candle-on' : 'candle-off', soundEnabled, 0.88);
        showToast(next ? '柜角风灯 · 温暖烛火重新燃起' : '柜角风灯 · 轻吹熄灭烛火');
        return next;
      });
    } else if (id === 'fairy-lights') {
      setFairyMode((prev) => {
        const next: AtticFairyLightMode =
          prev === 'breathe' ? 'wave' : prev === 'wave' ? 'dim' : 'breathe';
        playAtticAcousticCue(
          'fairy-lights',
          soundEnabled,
          next === 'wave' ? 1.08 : next === 'dim' ? 0.84 : 1.0
        );
        showToast(
          next === 'wave'
            ? '暖黄灯带 · 切换为星光流波'
            : next === 'dim'
              ? '暖黄灯带 · 调至静谧微亮'
              : '暖黄灯带 · 恢复柔和呼吸'
        );
        return next;
      });
    } else if (id === 'jewelry-box') {
      playAtticAcousticCue('music-box', soundEnabled);
      const nextTitle = onCycleSoundtrack?.();
      showToast(
        nextTitle
          ? `复古唱片音乐盒 · 已切换《${nextTitle}》`
          : (getAtticLivingTargetById('jewelry-box').toastZh ?? '')
      );
    } else if (id === 'bench-book') {
      playAtticAcousticCue('book', soundEnabled);
      showToast(getAtticLivingTargetById('bench-book').toastZh ?? '');
    } else if (id === 'window-view') {
      setCurtainsClosed((prev) => {
        const next = !prev;
        playAtticAcousticCue(next ? 'curtain-close' : 'curtain-open', soundEnabled);
        if (!next) {
          flurryUntilRef.current = performance.now() + 5000;
        }
        showToast(
          next
            ? '酒红窗帘 · 轻轻合上，阁楼更显私密温暖'
            : '酒红窗帘 · 缓缓拉开，窗外冬夜飞雪静谧'
        );
        return next;
      });
    } else if (id === 'floor-exit') {
      playAtticAcousticCue('floor-exit', soundEnabled);
      onReturnDownstairs?.();
    }
  };

  const variant: AtticViewportVariant =
    viewport.w < 768 || viewport.w / Math.max(1, viewport.h) < 0.88 ? 'mobile' : 'desktop';
  const assets = useMemo(() => getAtticAssets(variant), [variant]);
  const baseSrc = isLite ? assets.base25dLite : assets.base25dFull;

  useEffect(() => {
    setPanX(PRESET_PAN_X[viewPreset]);
  }, [viewPreset]);

  useEffect(() => {
    if (!activeTarget) return;
    if (activeTarget === 'pillow-pine') {
      setPanX(PRESET_PAN_X.bed);
      return;
    }
    const anchor = getAtticAnchorById(activeTarget);
    setPanX(PRESET_PAN_X[anchor.focusPreset]);
  }, [activeTarget]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Report true image load progress to AtticTransitionCurtain
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    onLoadProgressRef.current?.({
      status: 'loading',
      progress: 0.15,
      stageLabel: '正在加载阁楼 2.5D 画卷',
    });

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setReady(true);
      onLoadProgressRef.current?.({
        status: 'ready',
        progress: 1,
        stageLabel: '秘密阁楼已就绪',
      });
    };
    img.onerror = () => {
      if (cancelled) return;
      onLoadProgressRef.current?.({
        status: 'error',
        progress: 0.3,
        stageLabel: '场景加载失败',
        errorMessage: '无法加载阁楼 2.5D 图像资源',
      });
    };
    img.src = baseSrc;
    return () => {
      cancelled = true;
    };
  }, [baseSrc]);

  const stage = useMemo(
    () => computeAttic25DStage(viewport.w, viewport.h, variant, panX),
    [viewport.w, viewport.h, variant, panX]
  );

  // Subtle window-masked 2D snowfall strictly inside the 4 glass panes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let disposed = false;
    let rafId = 0;
    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const maskImg = new Image();
    let maskReady = false;
    maskImg.onload = () => {
      maskReady = true;
    };
    maskImg.src = assets.windowMask;

    const count = isLite ? 34 : 62;
    const flakes = Array.from({ length: count }, (_, i) => {
      const tier = i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0;
      return {
        x: ((i * 73.1) % 100) / 100,
        y: ((i * 41.7) % 100) / 100,
        r: tier === 2 ? 1.55 + (i % 2) * 0.3 : tier === 1 ? 1.15 + (i % 2) * 0.25 : 0.8 + (i % 2) * 0.2,
        vy: tier === 2 ? 0.088 + (i % 3) * 0.015 : tier === 1 ? 0.064 + (i % 3) * 0.014 : 0.044 + (i % 3) * 0.012,
        alpha: tier === 2 ? 0.74 : tier === 1 ? 0.62 : 0.48,
        phase: i * 1.7,
      };
    });

    const cw = 256;
    const ch = 256;
    canvas.width = cw;
    canvas.height = ch;

    let last = performance.now();
    const tick = (now: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden || reducedMotion) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      ctx.clearRect(0, 0, cw, ch);
      ctx.globalCompositeOperation = 'source-over';
      const flurryMul = now < flurryUntilRef.current ? 1.95 : 1.0;
      for (const f of flakes) {
        f.y = (f.y + f.vy * flurryMul * dt) % 1;
        const fx = (f.x + Math.sin(now * 0.0006 + f.phase) * 0.032 + 1) % 1;
        const a = Math.min(1, f.alpha * (flurryMul > 1 ? 1.15 : 1.0));
        ctx.fillStyle = `rgba(232, 242, 255, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(fx * cw, f.y * ch, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (maskReady) {
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(maskImg, 0, 0, cw, ch);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [isLite, assets.windowMask]);

  // Expose QA telemetry handle matching Gaussian scene schema
  useEffect(() => {
    const debugHandle = {
      getStats: () => ({
        engine: '2.5d',
        variant: detectAtticVariant(),
        loaded: ready,
        isLite,
        isPortrait: variant === 'mobile',
        activeTarget,
        locked: interactionLocked,
        curtainClosed: curtainsClosed,
      }),
      triggerTarget: (id: AtticCoreTargetId) => onTriggerCoreTarget(id),
      toggleCurtain: () => handleLivingClick('window-view'),
    };
    (window as unknown as { __atticDebug?: typeof debugHandle }).__atticDebug = debugHandle;
    return () => {
      delete (window as unknown as { __atticDebug?: unknown }).__atticDebug;
    };
  }, [ready, isLite, variant, activeTarget, interactionLocked, curtainsClosed, onTriggerCoreTarget]);

  const dragRef = useRef({ active: false, startX: 0, startPan: 0, dragged: false });
  const effectiveHoveredId =
    hoveredId === 'floor-exit' && !floorExitGlowVisible ? null : hoveredId;
  const hoveredDef = effectiveHoveredId
    ? effectiveHoveredId === 'window-view'
      ? {
          ...getAtticLivingTargetById('window-view'),
          hintZh: curtainsClosed
            ? '拉开酒红窗帘，重赏冬夜雪林'
            : '轻拉酒红窗帘，收起冬夜雪景',
        }
      : isAtticLivingTarget(effectiveHoveredId)
        ? getAtticLivingTargetById(effectiveHoveredId)
        : getAtticAnchorById(effectiveHoveredId)
    : null;
  const [wx0, wy0, wx1, wy1] = assets.windowRect;
  const [cx0, cy0, cx1, cy1] = assets.curtainRect;
  const seamPct = assets.curtainSeamU * 100;

  return (
    <div
      data-attic-scene="2.5d"
      data-attic-variant={variant}
      data-attic-ready={ready}
      className="relative w-full h-full overflow-hidden select-none bg-[#120a07]"
      onPointerDown={(e) => {
        if (interactionLocked) return;
        dragRef.current = { active: true, startX: e.clientX, startPan: panX, dragged: false };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active || interactionLocked) return;
        const dx = e.clientX - dragRef.current.startX;
        if (Math.abs(dx) > 8) dragRef.current.dragged = true;
        if (dragRef.current.dragged && stage.width > viewport.w + 8) {
          const next =
            dragRef.current.startPan - (dx / Math.max(120, stage.width - viewport.w)) * 1.8;
          setPanX(Math.max(-1, Math.min(1, next)));
        }
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerCancel={() => {
        dragRef.current.active = false;
      }}
    >
      {/* Locked-Aspect Native 16:9 or 9:16 Stage (zero stretching!) */}
      <div
        className="absolute transition-[left] duration-500 ease-out"
        style={{
          left: `${stage.left}px`,
          top: `${stage.top}px`,
          width: `${stage.width}px`,
          height: `${stage.height}px`,
        }}
      >
        <img
          src={baseSrc}
          alt="秘密圣诞阁楼"
          draggable={false}
          className="block w-full h-full object-cover"
        />

        {/* Window-Pane-Masked 2D Snowfall strictly inside the 4 glass panes */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute mix-blend-screen transition-opacity duration-700"
          style={{
            left: `${wx0 * 100}%`,
            top: `${wy0 * 100}%`,
            width: `${(wx1 - wx0) * 100}%`,
            height: `${(wy1 - wy0) * 100}%`,
            opacity: curtainsClosed ? 0 : 0.78,
          }}
        />

        {/* Dual-Panel Sliding Burgundy Velvet Curtains (2.5D Fallback Parity, Pillow-Occluded!) */}
        <div
          aria-hidden="true"
          data-attic-25d-curtains={curtainsClosed ? 'closed' : 'open'}
          className="pointer-events-none absolute"
          style={{
            left: `${cx0 * 100}%`,
            top: `${cy0 * 100}%`,
            width: `${(cx1 - cx0) * 100}%`,
            height: `${(cy1 - cy0) * 100}%`,
          }}
        >
          {/* Left Panel draws smoothly rightward from 0 -> seamPct */}
          <img
            src={assets.curtainClosedRgba}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-fill transition-[clip-path,opacity] duration-[860ms] ease-in-out"
            style={{
              clipPath: curtainsClosed
                ? `inset(0 ${(100 - seamPct).toFixed(2)}% 0 0)`
                : 'inset(0 100% 0 0)',
              opacity: curtainsClosed ? 1 : 0,
            }}
          />
          {/* Right Panel draws smoothly leftward from 100% -> seamPct */}
          <img
            src={assets.curtainClosedRgba}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-fill transition-[clip-path,opacity] duration-[860ms] ease-in-out"
            style={{
              clipPath: curtainsClosed
                ? `inset(0 0 0 ${seamPct.toFixed(2)}%)`
                : 'inset(0 0 0 100%)',
              opacity: curtainsClosed ? 1 : 0,
            }}
          />
        </div>

        {/* Subtle Desk Lamp & Sill Lantern Dimming Overlays in 2.5D Fallback */}
        {!deskLampOn && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                'radial-gradient(ellipse 36% 42% at 11% 56%, rgba(8, 5, 3, 0.44) 0%, transparent 72%)',
            }}
          />
        )}
        {!sillLanternOn && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                'radial-gradient(ellipse 14% 18% at 57% 46%, rgba(8, 5, 3, 0.42) 0%, transparent 72%)',
            }}
          />
        )}
        {!sillCandleOn && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                variant === 'mobile'
                  ? 'radial-gradient(ellipse 12% 10% at 43.6% 55%, rgba(8, 5, 3, 0.44) 0%, transparent 72%)'
                  : 'radial-gradient(ellipse 10% 14% at 45.1% 46.6%, rgba(8, 5, 3, 0.44) 0%, transparent 72%)',
            }}
          />
        )}
        {!nookCandleOn && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                variant === 'mobile'
                  ? 'radial-gradient(ellipse 12% 10% at 19.2% 52%, rgba(8, 5, 3, 0.44) 0%, transparent 72%)'
                  : 'radial-gradient(ellipse 10% 14% at 25.5% 41.5%, rgba(8, 5, 3, 0.44) 0%, transparent 72%)',
            }}
          />
        )}
        {!rightLanternOn && variant === 'desktop' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                'radial-gradient(ellipse 12% 18% at 96.2% 64.8%, rgba(8, 5, 3, 0.44) 0%, transparent 72%)',
            }}
          />
        )}
        {fairyMode === 'dim' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                'linear-gradient(to bottom, rgba(10, 6, 4, 0.34) 0%, rgba(10, 6, 4, 0.14) 36%, transparent 56%)',
            }}
          />
        )}
        {fairyMode === 'wave' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 animate-pulse"
            style={{
              background:
                'radial-gradient(ellipse 58% 22% at 50% 22%, rgba(255, 214, 134, 0.14) 0%, transparent 72%)',
            }}
          />
        )}

        {/* Living Light-Interaction Regions (window below foreground props) */}
        {!interactionLocked &&
          ATTIC_LIVING_TARGETS.map((living) => {
            if (curtainsClosed && (living.id === 'sill-candle' || living.id === 'sill-lantern')) {
              return null;
            }
            const rect = variant === 'mobile' ? living.mobileUvRect : living.desktopUvRect;
            if (!rect) return null;
            const [u0, v0, u1, v1] = rect;
            const isFloorExit = living.id === 'floor-exit';
            const isHovered = isFloorExit ? floorExitGlowVisible : hoveredId === living.id;
            return (
              <button
                key={living.id}
                type="button"
                data-attic-living={living.id}
                onMouseEnter={() => setHoveredId(living.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === living.id ? null : prev))}
                onClick={(e) => {
                  if (dragRef.current.dragged) return;
                  e.stopPropagation();
                  handleLivingClick(living.id);
                }}
                className={`absolute min-w-[36px] min-h-[36px] focus:outline-none ${
                  isFloorExit && !floorExitGlowVisible ? 'cursor-grab' : 'cursor-pointer'
                }`}
                style={{
                  left: `${u0 * 100}%`,
                  top: `${v0 * 100}%`,
                  width: `${(u1 - u0) * 100}%`,
                  height: `${(v1 - v0) * 100}%`,
                  zIndex: living.isBackgroundSurface ? 1 : 2,
                }}
                aria-label={`${living.labelZh}：${living.hintZh}`}
              >
                <span
                  className="pointer-events-none absolute inset-0 rounded-full transition-opacity duration-500"
                  style={{
                    opacity: isHovered
                      ? isFloorExit
                        ? 0.28
                        : living.isBackgroundSurface
                          ? 0.18
                          : 0.36
                      : 0,
                    background:
                      'radial-gradient(ellipse at center, rgba(255, 214, 134, 0.65) 0%, transparent 72%)',
                    filter: 'blur(8px)',
                  }}
                />
                {isFloorExit && showHotspots && (
                  <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border backdrop-blur-md shadow-[0_6px_18px_rgba(0,0,0,0.55)] bg-[#1b100b]/80 border-[#d8b77b]/50 text-[#f4ebdc] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#e6c585]" />
                    <span className="text-[10.5px] tracking-[0.1em]">返回一楼</span>
                  </span>
                )}
              </button>
            );
          })}

        {/* Interactive Anchors matching current viewport composition */}
        {!interactionLocked &&
          ATTIC_CORE_ANCHORS.map((anchor) => {
            const rect = variant === 'mobile' ? anchor.mobileUvRect : anchor.uvRect;
            if (!rect) return null;
            const [u0, v0, u1, v1] = rect;
            const isHovered = hoveredId === anchor.id;
            return (
              <button
                key={anchor.id}
                type="button"
                data-attic-hotspot={anchor.id}
                onMouseEnter={() => setHoveredId(anchor.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === anchor.id ? null : prev))}
                onClick={(e) => {
                  if (dragRef.current.dragged) return;
                  e.stopPropagation();
                  onTriggerCoreTarget(anchor.id);
                }}
                className="absolute z-[3] min-w-[44px] min-h-[44px] cursor-pointer focus:outline-none group"
                style={{
                  left: `${u0 * 100}%`,
                  top: `${v0 * 100}%`,
                  width: `${(u1 - u0) * 100}%`,
                  height: `${(v1 - v0) * 100}%`,
                }}
                aria-label={`${anchor.labelZh}：${anchor.hintZh}`}
              >
                <span
                  className="pointer-events-none absolute inset-0 rounded-full transition-opacity duration-300"
                  style={{
                    opacity: isHovered ? 0.42 : 0,
                    background:
                      'radial-gradient(ellipse at center, rgba(255, 214, 134, 0.72) 0%, transparent 72%)',
                    filter: 'blur(8px)',
                  }}
                />
                {showHotspots && (
                  <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border backdrop-blur-md shadow-[0_6px_18px_rgba(0,0,0,0.55)] bg-[#1b100b]/80 border-[#d8b77b]/50 text-[#f4ebdc] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#e6c585]" />
                    <span className="text-[10.5px] tracking-[0.1em]">{anchor.labelZh}</span>
                  </span>
                )}
              </button>
            );
          })}
      </div>

      {/* Hover Tooltip */}
      {hoveredDef && !interactionLocked && !showHotspots && !livingToast && (
        <div
          className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full border backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.52)] animate-editorial-panel"
          style={{
            background: 'rgba(22, 13, 9, 0.78)',
            borderColor: 'rgba(216, 183, 123, 0.36)',
          }}
        >
          <div className="flex items-center gap-2 text-[11px] tracking-[0.12em] text-[#f4ebdc]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#e5c585]" />
            <span>{hoveredDef.labelZh}</span>
            <span className="opacity-35">·</span>
            <span className="text-[#f4ebdc]/68">{hoveredDef.hintZh}</span>
          </div>
        </div>
      )}

      {livingToast && !interactionLocked && (
        <div
          data-attic-living-toast="true"
          className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full border backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.55)] animate-editorial-panel"
          style={{
            background: 'rgba(20, 12, 8, 0.84)',
            borderColor: 'rgba(229, 197, 133, 0.44)',
          }}
        >
          <div className="flex items-center gap-2 text-[11.5px] tracking-[0.1em] text-[#f6eee0] whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#e5c585] shadow-[0_0_8px_rgba(229,197,133,0.85)]" />
            <span>{livingToast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
