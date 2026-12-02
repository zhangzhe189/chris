import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';

export interface CabinLoadState {
  status: 'loading' | 'ready' | 'error';
  /** True real-time progress in [0..1] derived from real network fetches & GPU initialization */
  progress: number;
  /** Concise Chinese status text for the active real loading stage */
  stageLabel: string;
  /** Human-readable error detail if loading failed completely */
  errorMessage?: string;
}

export const INITIAL_CABIN_LOAD_STATE: CabinLoadState = {
  status: 'loading',
  progress: 0,
  stageLabel: '正在准备圣诞小屋',
};

export type PostcardVariant = 'desktop' | 'mobile';

export function detectPostcardVariant(): PostcardVariant {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  const h = Math.max(1, window.innerHeight);
  return w < 768 || w / h < 0.88 ? 'mobile' : 'desktop';
}

export function getPostcardImageUrl(variant: PostcardVariant): string {
  return variant === 'mobile'
    ? './scenes/vintage25d/loading/postcard_mobile.jpg'
    : './scenes/vintage25d/loading/postcard_desktop.jpg';
}

let preloadedVariant: PostcardVariant | null = null;

/**
 * Quietly warms ONLY the viewport-matching postcard into browser image cache
 * so switching into Vintage Noel from another theme shows the postcard immediately.
 */
export function preloadVintagePostcard(): void {
  if (typeof window === 'undefined') return;
  const variant = detectPostcardVariant();
  if (preloadedVariant === variant) return;
  preloadedVariant = variant;
  const img = new Image();
  img.decoding = 'async';
  img.src = getPostcardImageUrl(variant);
}

interface VintageCabinPostcardLoaderProps {
  loadState: CabinLoadState;
  onRetry?: () => void;
  onRevealComplete?: () => void;
}

type CurtainPhase = 'loading' | 'developing' | 'done' | 'error';

/**
 * Vintage Noel — Photographic Developing Postcard Loading Curtain
 *
 * Displays the untouched landscape (desktop) or portrait (mobile) Vintage Noel
 * postcard while real 3DGS / 2.5D cabin assets load, paired with an understated
 * real progress hairline. Once the live scene has loaded and rendered its first
 * real frame, the postcard gently dims, deepens, and dissolves away like an old
 * photograph developing into the real glowing 3D cabin underneath.
 */
export function VintageCabinPostcardLoader({
  loadState,
  onRetry,
  onRevealComplete,
}: VintageCabinPostcardLoaderProps) {
  const [variant, setVariant] = useState<PostcardVariant>(() => detectPostcardVariant());
  const [imageReady, setImageReady] = useState(false);
  const [phase, setPhase] = useState<CurtainPhase>('loading');
  const [reducedMotion, setReducedMotion] = useState(false);

  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  // Keep orientation strictly synced with viewport size (never crop landscape for mobile!)
  useEffect(() => {
    const handleResize = () => {
      const next = detectPostcardVariant();
      setVariant((prev) => {
        if (prev !== next) {
          setImageReady(false);
        }
        return next;
      });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Safety guard: never stall indefinitely if the postcard JPEG itself fails or decodes slowly
  useEffect(() => {
    if (imageReady) return;
    const guard = window.setTimeout(() => setImageReady(true), 420);
    return () => window.clearTimeout(guard);
  }, [imageReady, variant]);

  // Reset phase cleanly when entering a fresh retry or reload cycle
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

  // Trigger smooth photographic "developing" dissolve once real scene is ready
  useEffect(() => {
    if (loadState.status !== 'ready' || phase !== 'loading') return;
    if (!imageReady) return;

    const minVisibleMs = reducedMotion ? 200 : 620;
    const elapsed = performance.now() - mountedAtRef.current;
    const holdMs = Math.max(0, minVisibleMs - elapsed);

    const startTimer = window.setTimeout(() => {
      setPhase('developing');
    }, holdMs);

    return () => window.clearTimeout(startTimer);
  }, [loadState.status, phase, imageReady, reducedMotion]);

  // Unmount curtain cleanly after photographic dissolve finishes
  useEffect(() => {
    if (phase !== 'developing') return;
    const dissolveMs = reducedMotion ? 380 : 1220;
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
  const postcardSrc = getPostcardImageUrl(variant);

  const backdropTransition = reducedMotion
    ? 'opacity 360ms ease-out'
    : 'opacity 1180ms cubic-bezier(0.22, 1, 0.36, 1)';
  const cardTransition = reducedMotion
    ? 'opacity 360ms ease-out'
    : 'opacity 1120ms cubic-bezier(0.22, 1, 0.36, 1), filter 1120ms cubic-bezier(0.22, 1, 0.36, 1), transform 1180ms cubic-bezier(0.22, 1, 0.36, 1)';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="正在加载 Vintage Noel 圣诞小屋"
      data-postcard-loader="true"
      data-postcard-variant={variant}
      data-postcard-phase={phase}
      data-postcard-progress={pct}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-3 sm:px-6 select-none overflow-hidden ${
        isDeveloping ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        backgroundColor: '#120b08',
        backgroundImage:
          'radial-gradient(ellipse at 50% 46%, rgba(44, 28, 18, 0.72) 0%, rgba(16, 10, 7, 0.96) 72%, #0c0705 100%)',
        opacity: isDeveloping ? 0 : 1,
        transition: backdropTransition,
        paddingTop: 'max(0.9rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Complete Untouched Vintage Postcard Frame (all 4 airmail borders preserved!) */}
      <div
        className="relative flex items-center justify-center max-w-full"
        style={{
          opacity: isDeveloping ? 0 : imageReady ? 1 : 0.02,
          transform: isDeveloping && !reducedMotion ? 'scale(1.024)' : 'scale(1)',
          transition: cardTransition,
        }}
      >
        <div
          className={`overflow-hidden shadow-[0_28px_88px_rgba(0,0,0,0.78)] ${
            variant === 'mobile' ? 'rounded-[18px]' : 'rounded-[18px] sm:rounded-[22px]'
          } ${phase === 'loading' && imageReady ? 'animate-postcard-breath' : ''}`}
          style={{
            filter: isDeveloping
              ? 'brightness(0.64) contrast(1.06) sepia(0.24)'
              : isError
                ? 'brightness(0.46) sepia(0.18)'
                : 'brightness(1) contrast(1) sepia(0)',
            transition: cardTransition,
          }}
        >
          <img
            key={postcardSrc}
            src={postcardSrc}
            alt="Vintage Noel 复古圣诞明信片"
            fetchPriority="high"
            decoding="sync"
            draggable={false}
            onLoad={() => setImageReady(true)}
            onError={() => setImageReady(true)}
            className={`block object-contain ${
              variant === 'mobile'
                ? 'max-w-[92vw] max-h-[78dvh]'
                : 'max-w-[92vw] max-h-[82dvh]'
            }`}
          />
        </div>

        {/* Serene Error Overlay (ONLY displayed when loading fails completely) */}
        {isError && (
          <div
            data-postcard-error="true"
            className="absolute inset-0 flex items-center justify-center p-4"
          >
            <div
              className="max-w-[316px] w-full px-5 py-4 rounded-[3px] border backdrop-blur-md text-center space-y-3 shadow-2xl"
              style={{
                background: 'rgba(20, 13, 9, 0.88)',
                borderColor: 'rgba(216, 183, 123, 0.38)',
              }}
            >
              <div className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase text-[#C7A972]">
                Vintage Noel
              </div>
              <p className="text-[12px] leading-relaxed text-[#F4EBDC]/92">
                {loadState.errorMessage || '圣诞小屋资源加载遇到波动，请检查网络后重试'}
              </p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  data-postcard-retry="true"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-[2px] border text-[11px] tracking-[0.14em] text-[#F4EBDC] hover:bg-white/[0.08] transition-colors cursor-pointer"
                  style={{ borderColor: 'rgba(216, 183, 123, 0.48)' }}
                >
                  <RotateCcw size={12} strokeWidth={1.5} />
                  <span>重新加载</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Restrained Real Progress Indicator Nestled Quietly Below the Postcard */}
      <div
        className="mt-4 sm:mt-5 w-52 sm:w-64 flex flex-col items-center gap-2"
        style={{
          opacity: isDeveloping || isError ? 0 : 1,
          transition: 'opacity 280ms ease-out',
        }}
      >
        <div
          className="w-full h-[1.5px] rounded-full overflow-hidden"
          style={{ backgroundColor: 'rgba(232, 220, 196, 0.16)' }}
        >
          <div
            className="h-full rounded-full transition-[width] duration-250 ease-out"
            style={{
              width: `${Math.max(pct, loadState.progress > 0 ? 2 : 0)}%`,
              background:
                'linear-gradient(90deg, rgba(199, 169, 114, 0.72) 0%, rgba(244, 235, 220, 0.95) 100%)',
              boxShadow: '0 0 8px rgba(216, 183, 123, 0.55)',
            }}
          />
        </div>

        <div className="flex items-center justify-center gap-2 text-[10.5px] tracking-[0.14em] text-[#E8DCC4]/78">
          <span className="truncate">{loadState.stageLabel}</span>
          {loadState.progress > 0 && (
            <span className="font-cinzel text-[9.5px] tracking-[0.16em] tabular-nums text-[#C7A972]">
              {pct}%
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
