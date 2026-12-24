import { useEffect, useState } from 'react';
import { playCozyInteractionSfx } from '../../../utils/cozyInteractionAudio';

export interface AtticFloorEnvelopeProps {
  /** Whether this mount should play the ceiling-to-floor flutter drop animation */
  animateDrop: boolean;
  /** Called once the drop animation settles onto the cabin floor */
  onLanded?: () => void;
  /** User clicked / tapped the fallen envelope to pick it up & unfold the editorial letter */
  onPickUp: () => void;
}

/**
 * Physical Wax-Sealed Envelope That Drops From the 1F Cabin Ceiling & Rests on the Floor Rug.
 *
 * Triggered after the 3-step winter cipher (`fireplace-hearth -> tree-lights -> teddy-bear`):
 * 1. Flutters gently down from the ceiling along a natural S-curve with air-banking tilt and
 *    a synchronized floor contact shadow tightening underneath.
 * 2. Lands quietly in perspective on the woven hearth rug (safely above the bottom editorial HUD,
 *    calibrated independently for 16:9 desktop and 9:16 mobile).
 * 3. Waits patiently on the floor with a restrained champagne-gold wax-seal glint until the user
 *    clicks/taps it — only then lifting & unfolding into the editorial magazine secret letter!
 */
export function AtticFloorEnvelope({
  animateDrop,
  onLanded,
  onPickUp,
}: AtticFloorEnvelopeProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const shouldAnimate = animateDrop && !prefersReducedMotion;
  const [landed, setLanded] = useState(!shouldAnimate);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!shouldAnimate) {
      setLanded(true);
      onLanded?.();
      return;
    }
    playCozyInteractionSfx('letter-drop', undefined, 1.0);
    const timer = window.setTimeout(() => {
      setLanded(true);
      onLanded?.();
    }, 1480);
    return () => window.clearTimeout(timer);
  }, [shouldAnimate, onLanded]);

  return (
    <div
      data-attic-floor-envelope-layer="true"
      data-attic-envelope-landed={landed ? 'true' : 'false'}
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
    >
      {/* Anchored directly on the wide-open woven Persian hearth rug:
          - Desktop (16:9): center-left open crimson rug cleanly below teddy bear & above bottom HUD
          - Mobile (9:16): lower-right open crimson rug cleanly clear of leather armchair & throw */}
      <div className="pointer-events-none absolute left-[68%] sm:left-[39%] bottom-[19%] sm:bottom-[11.2%] -translate-x-1/2">
        {/* Grounded tight contact shadow on the woven hearth rug */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 bottom-[2px] w-[134px] sm:w-[162px] h-[24px] sm:h-[28px] rounded-full transition-all duration-300 ${
            shouldAnimate ? 'animate-attic-shadow-drop' : ''
          }`}
          style={{
            transform: `translateX(-50%) rotate(-7deg) scale(${hovered ? 1.1 : 1})`,
            background:
              'radial-gradient(ellipse at 50% 50%, rgba(8, 3, 1, 0.84) 0%, rgba(14, 6, 3, 0.46) 58%, transparent 84%)',
            filter: 'blur(4.5px)',
          }}
        />

        {/* Delicate floating warm dust motes rising once the letter rests on the floor */}
        {landed && (
          <div aria-hidden="true" className="pointer-events-none absolute -inset-x-6 -top-10 bottom-2">
            {[
              { l: '24%', t: '62%', d: '0ms' },
              { l: '66%', t: '50%', d: '620ms' },
              { l: '48%', t: '72%', d: '1240ms' },
            ].map((m, i) => (
              <span
                key={i}
                className="absolute w-1 h-1 rounded-full bg-[#f4d898] animate-vintage-mote"
                style={{
                  left: m.l,
                  top: m.t,
                  animationDelay: m.d,
                  boxShadow: '0 0 8px rgba(244, 216, 152, 0.9)',
                }}
              />
            ))}
          </div>
        )}

        {/* Quiet Editorial Prompt Floating Gently Above the Fallen Envelope Once Landed */}
        {landed && (
          <div
            className="pointer-events-none absolute left-1/2 -top-7 sm:-top-8 -translate-x-1/2 whitespace-nowrap transition-all duration-300"
            style={{
              opacity: hovered ? 1 : 0.9,
              transform: `translate(-50%, ${hovered ? '-4px' : '0px'})`,
            }}
          >
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border backdrop-blur-md shadow-[0_8px_22px_rgba(0,0,0,0.55)]"
              style={{
                backgroundColor: 'rgba(18, 11, 7, 0.82)',
                borderColor: 'rgba(216, 183, 123, 0.44)',
              }}
            >
              <span className="font-cinzel text-[7.5px] tracking-[0.2em] uppercase text-[#dfc082]">
                Pick Up
              </span>
              <span className="w-px h-2.5 bg-[#dfc082]/35" aria-hidden="true" />
              <span className="text-[10px] tracking-[0.14em] text-[#f5ecdc]">
                轻触拆阅密信
              </span>
            </span>
          </div>
        )}

        {/* Interactive Physical Archival Ivory Envelope Resting Flat on the Candlelit Floor Rug */}
        <button
          type="button"
          data-attic-fallen-envelope="true"
          onClick={() => {
            playCozyInteractionSfx('letter-unseal', undefined, 1.02);
            onPickUp();
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          aria-label="拾起落在地面上的秘密信封并展开"
          className={`pointer-events-auto relative block w-[126px] sm:w-[152px] h-[82px] sm:h-[96px] rounded-[2px] border cursor-pointer focus:outline-none data-[gesture-hovered=true]:brightness-110 ${
            shouldAnimate ? 'animate-attic-ceiling-drop' : ''
          }`}
          style={{
            background:
              'linear-gradient(148deg, #eadcc2 0%, #dac7a5 54%, #bea57e 100%)',
            borderColor: hovered
              ? 'rgba(230, 196, 132, 0.92)'
              : 'rgba(156, 120, 72, 0.78)',
            boxShadow: hovered
              ? '0 14px 30px rgba(0,0,0,0.68), 0 0 24px rgba(240, 196, 118, 0.36), inset 0 1px 0 rgba(255,244,222,0.72)'
              : '0 7px 16px rgba(0,0,0,0.68), 0 0 14px rgba(235, 188, 112, 0.16), inset 0 1px 0 rgba(255,242,218,0.62)',
            transform: landed
              ? hovered
                ? 'translate3d(0, -6px, 0) perspective(760px) rotateX(40deg) rotateZ(-4.5deg) scale(1.06)'
                : 'translate3d(0, 0, 0) perspective(760px) rotateX(54deg) rotateZ(-8deg) scale(1)'
              : undefined,
            transition: landed
              ? 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 300ms ease, border-color 300ms ease'
              : undefined,
          }}
        >
          {/* Warm Fireplace Ambient Light Kiss Across Left Edge of the Paper */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[2px]"
            style={{
              background:
                'linear-gradient(102deg, rgba(248, 186, 108, 0.22) 0%, transparent 45%, rgba(46, 26, 14, 0.18) 100%)',
            }}
          />

          {/* Crisp Editorial Envelope Flap & Fold Hairlines */}
          <svg
            aria-hidden="true"
            viewBox="0 0 162 104"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 w-full h-full"
            fill="none"
          >
            {/* Subtle bottom corner seam folds */}
            <path
              d="M2 102 L65 54 M160 102 L97 54"
              stroke="rgba(136, 104, 66, 0.28)"
              strokeWidth="0.9"
            />
            {/* Inner deboss border */}
            <rect
              x="6"
              y="6"
              width="150"
              height="92"
              stroke="rgba(164, 128, 76, 0.24)"
              strokeWidth="0.7"
            />
            {/* Top triangular closed envelope flap */}
            <path
              d="M1 1 L81 60 L161 1 Z"
              fill="rgba(248, 241, 227, 0.76)"
              stroke="rgba(146, 112, 68, 0.44)"
              strokeWidth="1.05"
            />
          </svg>

          {/* Embossed Oxblood Wax Seal with Restrained Warm Glint */}
          <span
            aria-hidden="true"
            className="animate-attic-seal-glint absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2 w-7 h-7 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center"
            style={{
              background:
                'radial-gradient(circle at 34% 30%, #a52d3e 0%, #6b1825 70%, #440c15 100%)',
              borderColor: 'rgba(240, 208, 146, 0.62)',
            }}
          >
            <span className="font-cinzel text-[10px] sm:text-[11px] text-[#f8e4bc]">✦</span>
          </span>
        </button>
      </div>
    </div>
  );
}
