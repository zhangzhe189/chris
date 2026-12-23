import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  detectAtticVariant,
  getAtticAssets,
  type AtticViewportVariant,
} from './atticAssets';
import type { CabinLoadState } from '../cabin25d/VintageCabinPostcardLoader';

export const INITIAL_ATTIC_LOAD_STATE: CabinLoadState = {
  status: 'loading',
  progress: 0,
  stageLabel: '正在推开阁楼木门',
};

interface AtticTransitionCurtainProps {
  loadState: CabinLoadState;
  onRetry?: () => void;
  onRevealComplete?: () => void;
}

type CurtainPhase = 'loading' | 'developing' | 'done' | 'error';

/**
 * Hidden Christmas Attic — Dual-Variant Intimate Developing Transition Curtain
 * Shows the matching 16:9 desktop or 9:16 mobile attic preview card while SPZ streams,
 * then dissolves smoothly into the live 3D Gaussian attic underneath.
 */
export function AtticTransitionCurtain({
  loadState,
  onRetry,
  onRevealComplete,
}: AtticTransitionCurtainProps) {
  const [variant, setVariant] = useState<AtticViewportVariant>(() => detectAtticVariant());
  const [imageReady, setImageReady] = useState(false);
  const [phase, setPhase] = useState<CurtainPhase>('loading');
  const [reducedMotion, setReducedMotion] = useState(false);

  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  useEffect(() => {
    const onResize = () => {
      const next = detectAtticVariant();
      setVariant((prev) => {
        if (prev !== next) setImageReady(false);
        return next;
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (imageReady) return;
    const guard = window.setTimeout(() => setImageReady(true), 400);
    return () => window.clearTimeout(guard);
  }, [imageReady, variant]);

  useEffect(() => {
    if (loadState.status === 'loading') {
      if (phase === 'error' || phase === 'done') {
        mountedAtRef.current = performance.now();
        setPhase('loading');
      }
    } else if (loadState.status === 'error') {
      setPhase('error');
    }
  }, [loadState.status, phase]);

  useEffect(() => {
    if (loadState.status !== 'ready' || phase !== 'loading') return;
    if (!imageReady) return;

    const minVisibleMs = reducedMotion ? 180 : 480;
    const elapsed = performance.now() - mountedAtRef.current;
    const holdMs = Math.max(0, minVisibleMs - elapsed);

    const startTimer = window.setTimeout(() => setPhase('developing'), holdMs);
    return () => window.clearTimeout(startTimer);
  }, [loadState.status, phase, imageReady, reducedMotion]);

  useEffect(() => {
    if (phase !== 'developing') return;
    const dissolveMs = reducedMotion ? 320 : 980;
    const doneTimer = window.setTimeout(() => {
      setPhase('done');
      onRevealCompleteRef.current?.();
    }, dissolveMs);
    return () => window.clearTimeout(doneTimer);
  }, [phase, reducedMotion]);

  if (phase === 'done') return null;

  const isDeveloping = phase === 'developing';
  const isError = phase === 'error';
  const pct = Math.max(0, Math.min(100, Math.round(loadState.progress * 100)));
  const postcardSrc = getAtticAssets(variant).loadingPostcard;

  const transitionCss = reducedMotion
    ? 'opacity 320ms ease-out'
    : 'opacity 940ms cubic-bezier(0.22, 1, 0.36, 1)';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="正在进入秘密阁楼"
      data-attic-loader="true"
      data-attic-loader-variant={variant}
      data-attic-loader-phase={phase}
      data-attic-loader-progress={pct}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-4 sm:px-8 select-none overflow-hidden ${
        isDeveloping ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        backgroundColor: '#120a07',
        backgroundImage:
          'radial-gradient(ellipse at 50% 45%, rgba(46, 28, 17, 0.72) 0%, rgba(16, 10, 7, 0.96) 72%, #0c0705 100%)',
        opacity: isDeveloping ? 0 : 1,
        transition: transitionCss,
      }}
    >
      <div
        className={`relative rounded-[12px] overflow-hidden border shadow-[0_28px_88px_rgba(0,0,0,0.82)] ${
          variant === 'mobile' ? 'w-full max-w-[330px] max-h-[68dvh]' : 'w-full max-w-[680px]'
        }`}
        style={{
          borderColor: 'rgba(216, 183, 123, 0.28)',
          opacity: isDeveloping ? 0 : imageReady ? 1 : 0.04,
          transform: isDeveloping && !reducedMotion ? 'scale(1.02)' : 'scale(1)',
          transition: reducedMotion
            ? 'opacity 320ms ease-out'
            : 'opacity 900ms cubic-bezier(0.22, 1, 0.36, 1), transform 960ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <img
          key={postcardSrc}
          src={postcardSrc}
          alt="秘密圣诞阁楼预览"
          fetchPriority="high"
          decoding="sync"
          draggable={false}
          onLoad={() => setImageReady(true)}
          onError={() => setImageReady(true)}
          className={`block w-full object-cover ${
            variant === 'mobile' ? 'aspect-[9/16] max-h-[68dvh]' : 'aspect-video'
          }`}
          style={{
            filter: isError ? 'brightness(0.45) sepia(0.2)' : 'brightness(0.84) contrast(1.02)',
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(to top, rgba(14,8,5,0.74) 0%, rgba(14,8,5,0.12) 45%, rgba(14,8,5,0.34) 100%)',
          }}
        />
        <div className="absolute inset-x-0 bottom-0 px-5 sm:px-7 pb-4 sm:pb-5 flex items-end justify-between gap-4">
          <div>
            <div className="font-cinzel text-[9px] tracking-[0.28em] uppercase text-[#D8B77B]/85">
              Secret Attic · Upstairs
            </div>
            <div className="font-editorial italic text-[21px] sm:text-[26px] leading-tight text-[#F4EBDC]">
              Hidden Christmas Attic
            </div>
          </div>
          <span className="font-cinzel text-[10px] tracking-[0.2em] tabular-nums text-[#F4EBDC]/70">
            {pct}%
          </span>
        </div>
      </div>

      {/* Slim Editorial Progress Bar or Retry CTA */}
      <div className="mt-5 w-full max-w-[320px] flex flex-col items-center gap-2.5">
        {isError ? (
          <>
            <p className="text-[12px] text-[#f0c7b4] text-center">
              {loadState.errorMessage || '阁楼空间资源加载失败，请重试'}
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.16em] text-[#F4EBDC] hover:bg-white/[0.06] cursor-pointer"
                style={{ borderColor: 'rgba(216, 183, 123, 0.44)' }}
              >
                <RotateCcw size={12} strokeWidth={1.6} />
                <span>重新加载阁楼</span>
              </button>
            )}
          </>
        ) : (
          <>
            <div className="w-full h-[1.5px] bg-white/12 overflow-hidden rounded-full">
              <div
                className="h-full transition-all duration-250 ease-out"
                style={{
                  width: `${Math.max(4, pct)}%`,
                  background: 'linear-gradient(to right, #9d7a42, #e5c98e)',
                }}
              />
            </div>
            <p className="text-[11px] tracking-[0.18em] text-[#F4EBDC]/68">
              {loadState.stageLabel}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
