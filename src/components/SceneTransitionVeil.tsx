import { useEffect, useState } from 'react';

export type SceneTransitionDirection = 'to-cabin' | 'to-outdoor';
export type SceneTransitionPhase = 'entering' | 'holding' | 'revealing';

export interface SceneTransitionState {
  direction: SceneTransitionDirection;
  phase: SceneTransitionPhase;
  nonce: number;
}

interface SceneTransitionVeilProps {
  transition: SceneTransitionState | null;
  reducedMotion?: boolean;
}

/**
 * Cinematic Atmospheric Transition Veil for Outdoor <-> 1F Vintage Noel Cabin switches.
 *
 * - `to-cabin` (Outdoor -> 1F): Warm hearth-amber timber veil (`#120b08`, exact color match
 *   with VintageCabinPostcardLoader) eases in smoothly as the user steps through the wooden door,
 *   then hands off seamlessly into the developing vintage postcard with zero hard cut.
 * - `to-outdoor` (1F -> Outdoor): Deep midnight-blue snowy twilight veil (`#040d1b`) washes over
 *   the warm room as the user looks out the snowy window, hides the 1F WebGL unmount cleanly,
 *   and parts smoothly to reveal the starry snowy yard and glowing Christmas tree.
 */
export function SceneTransitionVeil({
  transition,
  reducedMotion: reducedMotionProp,
}: SceneTransitionVeilProps) {
  const [entered, setEntered] = useState(false);
  const reducedMotion =
    reducedMotionProp ??
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));

  useEffect(() => {
    if (!transition) {
      setEntered(false);
      return;
    }
    setEntered(false);
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [transition?.nonce]);

  if (!transition) return null;

  const isToCabin = transition.direction === 'to-cabin';
  const isRevealing = transition.phase === 'revealing';
  const isVisible = entered && (transition.phase === 'entering' || transition.phase === 'holding');

  const durationMs = reducedMotion
    ? 220
    : isRevealing
      ? isToCabin
        ? 460
        : 760
      : 420;

  return (
    <div
      aria-hidden="true"
      data-scene-transition={transition.direction}
      data-scene-transition-phase={transition.phase}
      className={`fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-hidden select-none ${
        isRevealing ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        backgroundColor: isToCabin ? '#120b08' : '#040d1b',
        backgroundImage: isToCabin
          ? 'radial-gradient(ellipse 68% 62% at 54% 52%, rgba(164, 96, 42, 0.34) 0%, rgba(44, 25, 15, 0.78) 46%, rgba(18, 11, 8, 0.98) 88%)'
          : 'radial-gradient(ellipse 74% 56% at 50% 34%, rgba(44, 112, 134, 0.28) 0%, rgba(9, 24, 48, 0.84) 52%, rgba(4, 13, 27, 0.98) 92%)',
        opacity: isVisible ? 1 : 0,
        transition: `opacity ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
    >
      {/* Atmospheric Radial Bloom Glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          transform:
            !reducedMotion && isRevealing
              ? 'scale(1.12)'
              : !reducedMotion && transition.phase === 'entering'
                ? 'scale(1.02)'
                : 'scale(1)',
          opacity: isVisible ? 0.9 : 0,
          transition: `transform ${durationMs + 140}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease-out`,
          background: isToCabin
            ? 'radial-gradient(circle at 56% 54%, rgba(246, 198, 118, 0.22) 0%, rgba(210, 140, 68, 0.08) 38%, transparent 70%)'
            : 'radial-gradient(circle at 50% 36%, rgba(154, 224, 232, 0.18) 0%, rgba(86, 148, 196, 0.07) 42%, transparent 72%)',
        }}
      />

      {/* Restrained Floating Dust / Frost Motes */}
      {!reducedMotion && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {[18, 34, 50, 66, 80].map((leftPct, idx) => (
            <span
              key={leftPct}
              className="absolute rounded-full animate-vintage-mote"
              style={{
                left: `${leftPct}%`,
                top: `${42 + (idx % 3) * 11}%`,
                width: idx % 2 === 0 ? '3px' : '2px',
                height: idx % 2 === 0 ? '3px' : '2px',
                backgroundColor: isToCabin ? '#F5DCA4' : '#CFE9FF',
                boxShadow: isToCabin
                  ? '0 0 10px rgba(245, 220, 164, 0.85)'
                  : '0 0 10px rgba(196, 232, 255, 0.85)',
                animationDelay: `${idx * 0.14}s`,
                animationDuration: `${1.8 + (idx % 3) * 0.3}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* Quiet Editorial Direction Caption */}
      <div
        className="relative z-10 flex flex-col items-center text-center px-6"
        style={{
          opacity: isVisible ? 1 : 0,
          transform: !reducedMotion && isRevealing ? 'translateY(-8px)' : 'translateY(0px)',
          transition: `opacity ${Math.max(200, durationMs - 120)}ms ease-out, transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        <span
          className="font-cinzel text-[9.5px] tracking-[0.32em] uppercase"
          style={{ color: isToCabin ? 'rgba(216, 183, 123, 0.86)' : 'rgba(176, 218, 236, 0.84)' }}
        >
          {isToCabin ? 'Stepping Inside · Vintage Noel' : 'Stepping Outside · Midnight Glow'}
        </span>
        <div
          className="my-3 h-px w-16"
          style={{
            background: isToCabin
              ? 'linear-gradient(to right, transparent, rgba(216, 183, 123, 0.65), transparent)'
              : 'linear-gradient(to right, transparent, rgba(168, 216, 238, 0.62), transparent)',
          }}
        />
        <p
          className="font-editorial italic text-[20px] sm:text-[24px] tracking-[0.12em]"
          style={{ color: isToCabin ? '#F4EBDC' : '#EAF3FC' }}
        >
          {isToCabin ? '推开木门 · 步入温暖圣诞小屋' : '推开雪窗 · 回到冬夜庭院'}
        </p>
      </div>
    </div>
  );
}
