import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  detectAtticVariant,
  getAtticAssets,
  type AtticViewportVariant,
} from './atticAssets';
import type { CabinLoadState } from '../cabin25d/VintageCabinPostcardLoader';
import { playCozyInteractionSfx } from '../../utils/cozyInteractionAudio';

export const INITIAL_ATTIC_LOAD_STATE: CabinLoadState = {
  status: 'loading',
  progress: 0,
  stageLabel: '正在沿着撕条拆开圣诞礼物',
};

interface AtticTransitionCurtainProps {
  loadState: CabinLoadState;
  onRetry?: () => void;
  onRevealComplete?: () => void;
}

type CurtainPhase = 'loading' | 'tearing-finish' | 'opening' | 'done' | 'error';

/**
 * Deterministic organic deckle-edge torn-paper ridge across [0..1000].
 * Multi-frequency non-uniform fiber teeth avoid robotic sawtooth triangles and
 * yield authentic interlocking upper/lower torn paper lips with raw cream pulp rim!
 */
function buildDecklePoints(samples = 84): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= samples; i++) {
    const x = (i / samples) * 1000;
    const wave =
      Math.sin(i * 0.42) * 2.5 +
      Math.sin(i * 1.17 + 0.9) * 1.9 +
      Math.cos(i * 2.63 + 0.4) * 1.3 +
      Math.sin(i * 5.31 + 1.7) * 0.8;
    pts.push({ x, y: 12 + wave }); // tight organic fiber ridge inside 28px SVG band
  }
  return pts;
}

/**
 * Festive Vintage Christmas Wrapping Paper Surface (`320×320` staggered heirloom tile).
 * Rich crimson-burgundy tartan paper adorned with 10+ illustrated holiday motifs:
 * snow-dusted pine trees, prancing gold reindeer, striped candy canes, jingle bells,
 * cozy stockings, wrapped mini parcels, gingerbread cookies, holly berries, ornate
 * baubles, snowflakes & gold stars.
 *
 * Rendered inside a full-`100vh` sheet inside both upper (`top: 0`) and lower (`bottom: 0`)
 * halves so every plaid stripe and Christmas illustration aligns seamlessly across the tear!
 */
function FestiveChristmasWrappingPattern({ patternId }: { patternId: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    >
      <defs>
        <pattern
          id={patternId}
          width="320"
          height="320"
          patternUnits="userSpaceOnUse"
        >
          {/* Heritage Scottish Christmas tartan weave (subtle emerald bands + champagne hairline) */}
          <path
            d="M0 80 H320 M0 240 H320 M80 0 V320 M240 0 V320"
            stroke="rgba(22, 62, 42, 0.24)"
            strokeWidth="8"
          />
          <path
            d="M0 80 H320 M0 240 H320 M80 0 V320 M240 0 V320"
            stroke="rgba(236, 204, 142, 0.14)"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <path
            d="M0 160 H320 M160 0 V320"
            stroke="rgba(236, 204, 142, 0.08)"
            strokeWidth="1"
          />

          {/* 1. Snow-Dusted Decorated Christmas Tree (top-left) */}
          <g transform="translate(44, 46)">
            <path
              d="M0 -23 L9 -10 L4.5 -10 L13.5 2 L7 2 L17.5 14 L-17.5 14 L-7 2 L-13.5 2 L-4.5 -10 L-9 -10 Z"
              fill="#19442e"
              stroke="#e3c384"
              strokeWidth="1.05"
              strokeLinejoin="round"
            />
            {/* Soft snow caps on pine boughs */}
            <path
              d="M-6 -10 Q0 -7 6 -10 M-10 2 Q0 5.5 10 2 M-13 13.5 Q0 10.5 13 13.5"
              fill="none"
              stroke="#f4ebda"
              strokeWidth="1.25"
              strokeLinecap="round"
              opacity="0.72"
            />
            <rect x="-2.6" y="14" width="5.2" height="6" rx="0.9" fill="#9a6b3f" />
            <path
              d="M0 -29 L1.5 -25.2 L5.2 -24 L1.5 -22.8 L0 -19 L-1.5 -22.8 L-5.2 -24 L-1.5 -25.2 Z"
              fill="#f6dca0"
            />
            <circle cx="-4.2" cy="-2.5" r="1.6" fill="#f5da9e" />
            <circle cx="5.2" cy="5.5" r="1.7" fill="#d9444e" />
            <circle cx="-6.2" cy="9" r="1.5" fill="#f5da9e" />
            <circle cx="1.2" cy="10.2" r="1.5" fill="#d9444e" />
          </g>

          {/* 2. Prancing Champagne-Gold Christmas Reindeer (top-center) */}
          <g transform="translate(154, 44) rotate(-5)">
            {/* Graceful body & legs */}
            <path
              d="M-15 4 C-12 -1, -5 -3, 3 -3 C7 -3, 10 -7, 12 -11 C13.5 -13, 16.5 -12.5, 18.5 -10.5 C17.5 -8.5, 15.5 -7.5, 13.5 -7.5 C12.5 -3.5, 10.5 1, 7.5 3.5 L12.5 12.5 L10 13.2 L4.8 5.2 L-5.5 5.8 L-10.5 13.5 L-13 12.8 L-9 4.6 L-16.5 9.5 L-18 7.5 Z"
              fill="#d9b46e"
              stroke="#f6e0b0"
              strokeWidth="0.75"
              strokeLinejoin="round"
            />
            {/* Branching antlers */}
            <path
              d="M12 -11.5 L10 -18 M10.8 -15 L7.5 -16.5 M11 -16.5 L13.5 -19 M13.5 -11.5 L15.5 -17.5 M14.8 -15.2 L18 -16.2"
              fill="none"
              stroke="#f3d89c"
              strokeWidth="1.05"
              strokeLinecap="round"
            />
            {/* Festive crimson collar & tiny gold bell */}
            <path d="M9.2 -6.2 L13.2 -5.2" stroke="#c92e3b" strokeWidth="2.1" strokeLinecap="round" />
            <circle cx="12.2" cy="-3.5" r="1.5" fill="#f7e2b2" />
            <circle cx="18.3" cy="-10.3" r="1.2" fill="#e14650" />
          </g>

          {/* 3. Red & Cream Striped Candy Cane with Forest-Green Bow (top-right) */}
          <g transform="translate(264, 46) rotate(14)">
            <path
              d="M-4 17 L-4 -9 C-4 -17, 7 -17, 7 -9 C7 -6.5, 5.5 -5, 4 -5"
              fill="none"
              stroke="#f4e9d6"
              strokeWidth="6.2"
              strokeLinecap="round"
            />
            <path
              d="M-4 17 L-4 -9 C-4 -17, 7 -17, 7 -9 C7 -6.5, 5.5 -5, 4 -5"
              fill="none"
              stroke="#b82433"
              strokeWidth="6.2"
              strokeLinecap="butt"
              strokeDasharray="4 4.5"
            />
            <path
              d="M-4 17 L-4 -9 C-4 -17, 7 -17, 7 -9 C7 -6.5, 5.5 -5, 4 -5"
              fill="none"
              stroke="rgba(240, 212, 152, 0.55)"
              strokeWidth="0.7"
              strokeLinecap="round"
            />
            {/* Little emerald ribbon bow */}
            <path
              d="M-4 -2 L-11 -6 L-10 1 Z M-4 -2 L3 -6 L2 1 Z"
              fill="#1f5338"
              stroke="#e5c586"
              strokeWidth="0.75"
            />
            <circle cx="-4" cy="-2" r="1.8" fill="#e9ca8c" />
          </g>

          {/* 4. Cozy Knitted Christmas Stocking (mid-left) */}
          <g transform="translate(114, 126) rotate(-10)">
            <path
              d="M-6 -14 L6 -14 L6 3 C6 11, 1 15, -7 15 C-13 15, -16 11, -14 6.5 C-12.5 3.5, -9 3, -6 3 Z"
              fill="#8a1f30"
              stroke="#e6c88a"
              strokeWidth="1.05"
              strokeLinejoin="round"
            />
            {/* Fluffy cream cuff */}
            <rect
              x="-8"
              y="-17.5"
              width="16"
              height="6"
              rx="2.6"
              fill="#f3e6cf"
              stroke="#dfb974"
              strokeWidth="0.9"
            />
            {/* Forest-green cuff stripe & knit band */}
            <line x1="-5.5" y1="-5" x2="5.5" y2="-5" stroke="#22573c" strokeWidth="2.4" />
            <line
              x1="-5.5"
              y1="-5"
              x2="5.5"
              y2="-5"
              stroke="#f2d598"
              strokeWidth="0.9"
              strokeDasharray="2 2"
            />
            {/* Tiny golden toe/heel accent */}
            <path d="M-12.5 9.5 Q-9 6 -7.5 14" fill="none" stroke="#f1d59a" strokeWidth="1" opacity="0.7" />
          </g>

          {/* 5. Intricate 8-Arm Champagne-Gold Snowflake (mid-center-left) */}
          <g transform="translate(32, 134)" stroke="#ebd094" strokeWidth="1.15" strokeLinecap="round">
            <line x1="0" y1="-17" x2="0" y2="17" />
            <line x1="-17" y1="0" x2="17" y2="0" />
            <line x1="-12" y1="-12" x2="12" y2="12" />
            <line x1="-12" y1="12" x2="12" y2="-12" />
            <path d="M-3.5 -12.5 L0 -9 L3.5 -12.5 M-3.5 12.5 L0 9 L3.5 12.5" fill="none" />
            <path d="M-12.5 -3.5 L-9 0 L-12.5 3.5 M12.5 -3.5 L9 0 L12.5 3.5" fill="none" />
            <circle cx="0" cy="0" r="2.8" fill="#581421" stroke="#f5dc9e" strokeWidth="1" />
          </g>

          {/* 6. Twin Golden Christmas Jingle Bells with Holly & Bow (center) */}
          <g transform="translate(206, 126) rotate(5)">
            {/* Left golden bell */}
            <g transform="translate(-7, 2) rotate(-16)">
              <path
                d="M0 -9 C-5 -9, -7.5 -4, -9 5 L9 5 C7.5 -4, 5 -9, 0 -9 Z"
                fill="#d8b26a"
                stroke="#f6e0ae"
                strokeWidth="0.95"
                strokeLinejoin="round"
              />
              <circle cx="0" cy="6.5" r="2.1" fill="#f3d696" />
            </g>
            {/* Right golden bell */}
            <g transform="translate(7, 3) rotate(18)">
              <path
                d="M0 -9 C-5 -9, -7.5 -4, -9 5 L9 5 C7.5 -4, 5 -9, 0 -9 Z"
                fill="#c9a057"
                stroke="#f6e0ae"
                strokeWidth="0.95"
                strokeLinejoin="round"
              />
              <circle cx="0" cy="6.5" r="2.1" fill="#f3d696" />
            </g>
            {/* Emerald holly leaves & crimson bow at top */}
            <path
              d="M0 -7 C-6 -14, -14 -12, -14 -6 C-9 -4, -5 -3, 0 -7 Z M0 -7 C6 -14, 14 -12, 14 -6 C9 -4, 5 -3, 0 -7 Z"
              fill="#1d4d34"
              stroke="#dfbe7e"
              strokeWidth="0.85"
            />
            <circle cx="0" cy="-7" r="2.7" fill="#cc303d" stroke="#f4d89d" strokeWidth="0.7" />
          </g>

          {/* 7. Wrapped Forest-Green Christmas Gift Parcel (mid-right) */}
          <g transform="translate(292, 134) rotate(-8)">
            <rect
              x="-12"
              y="-9"
              width="24"
              height="20"
              rx="1.8"
              fill="#1b4931"
              stroke="#e5c586"
              strokeWidth="1.05"
            />
            <rect x="-2.4" y="-9" width="4.8" height="20" fill="#d9b46e" />
            <rect x="-12" y="-1.8" width="24" height="4.4" fill="#d9b46e" />
            {/* Ribbon bow loops */}
            <path
              d="M0 -9 C-5 -16, -11 -13, -7 -9 Z M0 -9 C5 -16, 11 -13, 7 -9 Z"
              fill="#b82736"
              stroke="#f3d89c"
              strokeWidth="0.8"
            />
            <circle cx="0" cy="-9" r="2" fill="#f3d89c" />
          </g>

          {/* 8. Lush Holly Leaves & Trio of Crimson Berries (lower-left) */}
          <g transform="translate(48, 212) rotate(-6)">
            <path
              d="M0 0 C-7 -11, -20 -10, -21 -1 C-14 4, -7 7, 0 0 Z"
              fill="#1e4e35"
              stroke="#e0bf7f"
              strokeWidth="0.95"
            />
            <path
              d="M0 0 C7 -11, 20 -10, 21 -1 C14 4, 7 7, 0 0 Z"
              fill="#1e4e35"
              stroke="#e0bf7f"
              strokeWidth="0.95"
            />
            <path
              d="M0 1 C-4.5 10, -2.5 18, 0 20 C2.5 18, 4.5 10, 0 1 Z"
              fill="#163c28"
              stroke="#e0bf7f"
              strokeWidth="0.9"
            />
            <circle cx="0" cy="-1.5" r="3.2" fill="#cc303d" stroke="#f4d89d" strokeWidth="0.7" />
            <circle cx="-3.9" cy="2.8" r="2.7" fill="#df4852" stroke="#f4d89d" strokeWidth="0.65" />
            <circle cx="3.9" cy="2.8" r="2.7" fill="#b82430" stroke="#f4d89d" strokeWidth="0.65" />
          </g>

          {/* 9. Warm Gingerbread Man Cookie (lower-center-left) */}
          <g transform="translate(148, 214) rotate(8)">
            <circle cx="0" cy="-11" r="6" fill="#a86d3c" stroke="#f0d295" strokeWidth="0.95" />
            <path
              d="M-13 -3 L13 -3 C14.5 -3, 14.5 1.5, 12 1.8 L5.5 2 L8.5 13 C9 15, 5.5 16.5, 4 14.5 L0 7.8 L-4 14.5 C-5.5 16.5, -9 15, -8.5 13 L-5.5 2 L-12 1.8 C-14.5 1.5, -14.5 -3, -13 -3 Z"
              fill="#a86d3c"
              stroke="#f0d295"
              strokeWidth="0.95"
              strokeLinejoin="round"
            />
            {/* Cream icing smile & festive buttons */}
            <circle cx="-2" cy="-12" r="0.9" fill="#f7ecda" />
            <circle cx="2" cy="-12" r="0.9" fill="#f7ecda" />
            <path d="M-2.2 -9.2 Q0 -7.5 2.2 -9.2" fill="none" stroke="#f7ecda" strokeWidth="0.9" strokeLinecap="round" />
            <circle cx="0" cy="0.2" r="1.4" fill="#d33744" />
            <circle cx="0" cy="4.2" r="1.4" fill="#21563b" />
          </g>

          {/* 10. Hanging Vintage Finial Christmas Bauble Ornament (lower-right) */}
          <g transform="translate(246, 212)">
            <line x1="0" y1="-21" x2="0" y2="-12" stroke="#e8ca8c" strokeWidth="1" />
            <rect x="-3.4" y="-13" width="6.8" height="3.6" rx="0.9" fill="#ddb973" />
            <circle
              cx="0"
              cy="2"
              r="12.5"
              fill="#7c1a2a"
              stroke="#ebd094"
              strokeWidth="1.15"
            />
            <path
              d="M-11.5 -1 Q0 5.5 11.5 -1 M-10.5 5.5 Q0 11 10.5 5.5"
              fill="none"
              stroke="#f4d89b"
              strokeWidth="0.95"
              opacity="0.88"
            />
            <path
              d="M0 -5 L1.4 -1.4 L5 0 L1.4 1.4 L0 5 L-1.4 1.4 L-5 0 L-1.4 -1.4 Z"
              fill="#f5dc9f"
              opacity="0.85"
            />
            <circle cx="-4" cy="-3" r="2.1" fill="rgba(255,244,218,0.28)" />
          </g>

          {/* 11. Secondary Snow-Dusted Pine & Crystalline Snowflake Row (bottom staggered band) */}
          <g transform="translate(96, 286)">
            <path
              d="M0 -17 L7 -7 L3.5 -7 L10.5 2.5 L5 2.5 L13.5 12 L-13.5 12 L-5 2.5 L-10.5 2.5 L-3.5 -7 L-7 -7 Z"
              fill="#19442e"
              stroke="#e1c181"
              strokeWidth="0.95"
              strokeLinejoin="round"
            />
            <rect x="-2" y="12" width="4" height="4.8" rx="0.7" fill="#9a6b3f" />
            <circle cx="0" cy="-20" r="1.8" fill="#f5dc9f" />
            <circle cx="-3" cy="4" r="1.4" fill="#d9444e" />
            <circle cx="4" cy="8" r="1.4" fill="#f5dc9f" />
          </g>

          <g transform="translate(206, 288)" stroke="#ebd094" strokeWidth="1.05" strokeLinecap="round">
            <line x1="0" y1="-13" x2="0" y2="13" />
            <line x1="-11.2" y1="-6.5" x2="11.2" y2="6.5" />
            <line x1="-11.2" y1="6.5" x2="11.2" y2="-6.5" />
            <path d="M-2.6 -9.5 L0 -7 L2.6 -9.5 M-2.6 9.5 L0 7 L2.6 9.5" fill="none" />
            <circle cx="0" cy="0" r="2" fill="#581421" stroke="#f5dc9f" strokeWidth="0.9" />
          </g>

          <g transform="translate(298, 286) rotate(-14)">
            <path
              d="M-3 12 L-3 -6 C-3 -12, 5.5 -12, 5.5 -6 C5.5 -4.2, 4.3 -3.2, 3 -3.2"
              fill="none"
              stroke="#f4e9d6"
              strokeWidth="4.8"
              strokeLinecap="round"
            />
            <path
              d="M-3 12 L-3 -6 C-3 -12, 5.5 -12, 5.5 -6 C5.5 -4.2, 4.3 -3.2, 3 -3.2"
              fill="none"
              stroke="#b82433"
              strokeWidth="4.8"
              strokeDasharray="3.2 3.6"
            />
          </g>

          {/* Organic twinkling champagne-gold 4-point stars & fine snowfall speckles */}
          <g fill="#f5dc9f" opacity="0.82">
            <path d="M100 22 L101.3 26.2 L105.5 27.5 L101.3 28.8 L100 33 L98.7 28.8 L94.5 27.5 L98.7 26.2 Z" />
            <path d="M214 66 L215.1 69.4 L218.5 70.5 L215.1 71.6 L214 75 L212.9 71.6 L209.5 70.5 L212.9 69.4 Z" />
            <path d="M164 166 L165.4 170.6 L170 172 L165.4 173.4 L164 178 L162.6 173.4 L158 172 L162.6 170.6 Z" />
            <path d="M26 276 L27.2 279.8 L31 281 L27.2 282.2 L26 286 L24.8 282.2 L21 281 L24.8 279.8 Z" />
            <path d="M294 188 L295.1 191.4 L298.5 192.5 L295.1 193.6 L294 197 L292.9 193.6 L289.5 192.5 L292.9 191.4 Z" />
          </g>
          <g fill="#f4e6c4" opacity="0.58">
            <circle cx="80" cy="80" r="1.7" />
            <circle cx="240" cy="80" r="1.7" />
            <circle cx="80" cy="240" r="1.7" />
            <circle cx="240" cy="240" r="1.7" />
            <circle cx="16" cy="18" r="1.3" />
            <circle cx="198" cy="18" r="1.2" />
            <circle cx="70" cy="166" r="1.3" />
            <circle cx="258" cy="166" r="1.4" />
            <circle cx="152" cy="288" r="1.4" />
            <circle cx="308" cy="88" r="1.2" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

/**
 * Hidden Christmas Attic — Festive Christmas Wrapping Paper Center-Tear & Vertical Unfold Curtain
 *
 * - Full-bleed vintage Christmas crimson-tartan wrapping paper adorned with gold-foil pine trees,
 *   snowflakes, holly berries & bauble ornaments.
 * - Center horizontal perforation tear strip IS the live loading progress bar (`0% -> 100%` left-to-right):
 *   as real SPZ bytes stream in, the tear pull-tab zips across the middle, parting an organic
 *   jagged cream-pulp paper slit that leaks warm glowing attic light!
 * - Once loaded (`100%`), plays an authentic paper-tear + unfold cue and slowly opens the upper
 *   and lower torn wrapping-paper halves vertically upward and downward to unveil the live 3D attic!
 */
export function AtticTransitionCurtain({
  loadState,
  onRetry,
  onRevealComplete,
}: AtticTransitionCurtainProps) {
  const [variant, setVariant] = useState<AtticViewportVariant>(() => detectAtticVariant());
  const [phase, setPhase] = useState<CurtainPhase>('loading');
  const [reducedMotion, setReducedMotion] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const topHalfRef = useRef<HTMLDivElement | null>(null);
  const bottomHalfRef = useRef<HTMLDivElement | null>(null);
  const topDeckleRef = useRef<SVGSVGElement | null>(null);
  const bottomDeckleRef = useRef<SVGSVGElement | null>(null);
  const slitGlowRef = useRef<HTMLDivElement | null>(null);
  const untornSealRef = useRef<HTMLDivElement | null>(null);
  const pullTabRef = useRef<HTMLDivElement | null>(null);
  const statusLabelRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);

  const tearCurRef = useRef<number>(0);
  const loadProgressRef = useRef<number>(loadState.progress);
  loadProgressRef.current = loadState.progress;
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  // Deterministic interlocking torn paper deckle paths for upper bottom lip & lower top lip
  const deckle = useMemo(() => {
    const pts = buildDecklePoints(84);
    const upperPulp = `M 0 0 L 1000 0 L 1000 ${(pts[pts.length - 1].y + 5.2).toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${(p.y + 5.2).toFixed(1)}`)
      .join(' ')} Z`;
    const upperPaper = `M 0 0 L 1000 0 L 1000 ${pts[pts.length - 1].y.toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ')} Z`;

    const lowerPulp = `M 0 28 L 1000 28 L 1000 ${(28 - pts[pts.length - 1].y - 5.2).toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${(28 - p.y - 5.2).toFixed(1)}`)
      .join(' ')} Z`;
    const lowerPaper = `M 0 28 L 1000 28 L 1000 ${(28 - pts[pts.length - 1].y).toFixed(1)} ${pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${(28 - p.y).toFixed(1)}`)
      .join(' ')} Z`;

    return { upperPulp, upperPaper, lowerPulp, lowerPaper };
  }, []);

  useEffect(() => {
    const onResize = () => setVariant(detectAtticVariant());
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
    if (loadState.status === 'loading') {
      if (phase === 'error' || phase === 'done') {
        mountedAtRef.current = performance.now();
        tearCurRef.current = 0;
        setPhase('loading');
      }
    } else if (loadState.status === 'error') {
      setPhase('error');
    }
  }, [loadState.status, phase]);

  // Once live 3DGS attic is ready, zip the tear strip smoothly to 100% before unfolding up & down!
  useEffect(() => {
    if (loadState.status !== 'ready' || phase !== 'loading') return;

    const minVisibleMs = reducedMotion ? 160 : 480;
    const elapsed = performance.now() - mountedAtRef.current;
    const holdMs = Math.max(0, minVisibleMs - elapsed);

    const startTimer = window.setTimeout(() => {
      playCozyInteractionSfx('paper-tear', undefined, 0.96);
      setPhase(reducedMotion ? 'opening' : 'tearing-finish');
    }, holdMs);

    return () => window.clearTimeout(startTimer);
  }, [loadState.status, phase, reducedMotion]);

  // 60fps zero-React-rerender driver for tear progress & vertical up/down unfolding
  useEffect(() => {
    if (phase === 'done' || reducedMotion) return;

    let rafId = 0;
    let phaseStartAt = 0;
    let tearStartVal = tearCurRef.current;
    const FINISH_TEAR_MS = 340; // crisp satisfying finish of the center tear strip to 100%
    const OPEN_DURATION_MS = 1280; // unhurried vertical opening of top & bottom torn sheets

    const applyTearVisuals = (tearRatio: number, openRatio: number) => {
      const clampedTear = Math.max(0, Math.min(1, tearRatio));
      const clampedOpen = Math.max(0, Math.min(1, openRatio));
      const pctStr = `${(clampedTear * 100).toFixed(2)}%`;

      if (rootRef.current) {
        rootRef.current.dataset.atticTearProgress = clampedTear.toFixed(3);
        rootRef.current.dataset.atticOpenProgress = clampedOpen.toFixed(3);
      }

      // While tearing across [0 -> 100%], the two sheets stay steady around the real 22px tear channel
      // (only flexing slightly once torn), then smoothly glide UP (-108%) and DOWN (+108%) on open!
      const topShift =
        clampedOpen > 0 ? `${(-clampedOpen * 108).toFixed(2)}%` : '0px';
      const botShift =
        clampedOpen > 0 ? `${(clampedOpen * 108).toFixed(2)}%` : '0px';

      if (topHalfRef.current) {
        topHalfRef.current.style.transform = `translate3d(0, ${topShift}, 0)`;
      }
      if (bottomHalfRef.current) {
        bottomHalfRef.current.style.transform = `translate3d(0, ${botShift}, 0)`;
      }

      // Clip the jagged cream-pulp torn deckle lips so they ONLY appear on the already-torn LEFT [0 -> tear%]
      // and never leak past the sealed right-hand perforation strip!
      const rightClipPct = `${((1 - clampedTear) * 100).toFixed(2)}%`;
      const deckleClip = clampedTear >= 0.995 ? 'none' : `inset(0 ${rightClipPct} 0 0)`;
      if (topDeckleRef.current) {
        topDeckleRef.current.style.clipPath = deckleClip;
      }
      if (bottomDeckleRef.current) {
        bottomDeckleRef.current.style.clipPath = deckleClip;
      }

      // Glowing warm center tear slit spans ONLY the already-torn left section [0 -> tearRatio]
      if (slitGlowRef.current) {
        slitGlowRef.current.style.width = pctStr;
        slitGlowRef.current.style.opacity =
          clampedOpen > 0.06
            ? Math.max(0, 1 - (clampedOpen - 0.06) * 3.4).toFixed(3)
            : clampedTear > 0.01
              ? '1'
              : '0';
      }

      // Untorn right-side perforation seal cleanly covers the 22px center channel on [tearRatio -> 100%]
      if (untornSealRef.current) {
        untornSealRef.current.style.left = pctStr;
        untornSealRef.current.style.opacity =
          clampedTear >= 0.994 || clampedOpen > 0.01 ? '0' : '1';
      }

      // Curled-back festive tear-strip pull-tab rides right at the active tear tip
      if (pullTabRef.current) {
        pullTabRef.current.style.left = pctStr;
        const tabFade =
          clampedOpen > 0
            ? Math.max(0, 1 - clampedOpen * 5.0)
            : clampedTear > 0.96
              ? Math.max(0, (1 - clampedTear) / 0.04)
              : 1;
        pullTabRef.current.style.opacity = tabFade.toFixed(3);
      }

      if (statusLabelRef.current) {
        statusLabelRef.current.style.opacity =
          clampedOpen > 0 ? Math.max(0, 1 - clampedOpen * 4.5).toFixed(3) : '1';
      }

      // Sync numeric percentage readout directly to the live tear strip position!
      if (pctTextRef.current) {
        pctTextRef.current.textContent = `${Math.round(clampedTear * 100)}%`;
      }
    };

    const tick = (now: number) => {
      if (phase === 'error') {
        applyTearVisuals(tearCurRef.current, 0);
        return;
      }

      if (phase === 'loading') {
        // Real streaming progress drives the center tear strip smoothly from 4% -> 94%
        const target = Math.min(0.94, Math.max(0.04, loadProgressRef.current * 0.94));
        tearCurRef.current += (target - tearCurRef.current) * 0.16;
        applyTearVisuals(tearCurRef.current, 0);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'tearing-finish') {
        if (phaseStartAt === 0) {
          phaseStartAt = now;
          tearStartVal = tearCurRef.current;
        }
        const t = Math.min(1, (now - phaseStartAt) / FINISH_TEAR_MS);
        const eased = 1 - Math.pow(1 - t, 2.4);
        tearCurRef.current = tearStartVal + (1 - tearStartVal) * eased;
        applyTearVisuals(tearCurRef.current, 0);
        if (t >= 1) {
          setPhase('opening');
          return;
        }
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'opening') {
        if (phaseStartAt === 0) {
          phaseStartAt = now;
        }
        const rawT = Math.min(1, (now - phaseStartAt) / OPEN_DURATION_MS);
        // Smooth tactile curtain opening: gentle initial parting, graceful vertical glide up & down
        const eased =
          rawT < 0.5
            ? 2 * rawT * rawT
            : 1 - Math.pow(-2 * rawT + 2, 2.8) / 2;
        applyTearVisuals(1, eased);
        if (rawT >= 1) {
          setPhase('done');
          onRevealCompleteRef.current?.();
          return;
        }
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [phase, reducedMotion]);

  // Reduced-motion graceful fade fallback
  useEffect(() => {
    if (!reducedMotion || phase !== 'opening') return;
    const doneTimer = window.setTimeout(() => {
      setPhase('done');
      onRevealCompleteRef.current?.();
    }, 360);
    return () => window.clearTimeout(doneTimer);
  }, [phase, reducedMotion]);

  if (phase === 'done') return null;

  const isOpening = phase === 'opening';
  const isError = phase === 'error';
  const pct = Math.max(0, Math.min(100, Math.round(loadState.progress * 100)));
  const previewSrc = getAtticAssets(variant).loadingPostcard;

  const wrappingPaperSurfaceStyle = {
    backgroundColor: '#561520',
    backgroundImage: `
      radial-gradient(ellipse 85% 95% at 50% 50%, rgba(128, 34, 48, 0.44) 0%, rgba(78, 18, 28, 0.72) 58%, rgba(44, 10, 16, 0.94) 100%),
      repeating-linear-gradient(0deg, rgba(255, 240, 215, 0.022) 0px, rgba(255, 240, 215, 0.022) 1px, transparent 1px, transparent 3px)
    `,
  } as const;

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-label="正在撕开圣诞礼物纸进入秘密阁楼"
      data-attic-loader="true"
      data-attic-loader-variant={variant}
      data-attic-loader-phase={phase}
      data-attic-loader-progress={pct}
      data-attic-tear-progress="0"
      data-attic-open-progress="0"
      className={`fixed inset-0 z-50 overflow-hidden select-none ${
        isOpening ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        opacity: reducedMotion && isOpening ? 0 : 1,
        transition: reducedMotion ? 'opacity 340ms ease-out' : undefined,
      }}
    >
      {/* Warm Preview Glow Behind Center Slit ONLY while loading; vanishes on `opening`
          so the upper & lower Christmas paper halves unfold directly off the LIVE 3DGS attic! */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: isOpening ? 0 : 1,
          transition: 'opacity 180ms ease-out',
          backgroundColor: '#160c08',
        }}
      >
        <img
          src={previewSrc}
          alt=""
          decoding="async"
          draggable={false}
          className="w-full h-full object-cover"
          style={{ filter: 'brightness(0.92) saturate(1.08) blur(1.5px)' }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 90% 24% at 50% 50%, rgba(255, 214, 134, 0.28) 0%, rgba(18, 10, 7, 0.36) 72%)',
          }}
        />
      </div>

      {/* =====================================================================
          UPPER TORN CHRISTMAS WRAPPING PAPER HALF (glides UPWARD on open!)
          Full-height (`100vh`) inner wrapping sheet anchored at `top: 0` guarantees
          100% seamless pattern continuity right across the center tear seam!
         ===================================================================== */}
      <div
        ref={topHalfRef}
        data-attic-paper-half="top"
        className="absolute inset-x-0 top-0 will-change-transform"
        style={{ height: 'calc(50% - 11px)' }}
      >
        <div className="relative w-full h-full overflow-hidden">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[100vh]"
            style={wrappingPaperSurfaceStyle}
          >
            <FestiveChristmasWrappingPattern patternId="attic-xmas-wrap-top" />
          </div>

          {/* Vertical Vintage Forest-Green & Gold-Trimmed Center Satin Ribbon */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[34px] sm:w-[42px] shadow-[0_0_24px_rgba(0,0,0,0.42)]"
            style={{
              background:
                'linear-gradient(90deg, #102a1d 0%, #1c4a33 26%, #286647 50%, #1b4630 74%, #0e2519 100%)',
              borderLeft: '1.5px solid rgba(235, 204, 138, 0.65)',
              borderRight: '1.5px solid rgba(235, 204, 138, 0.65)',
            }}
          >
            <div className="absolute inset-y-0 left-[4px] w-px bg-[#f3d9a0]/26" />
            <div className="absolute inset-y-0 right-[4px] w-px bg-[#f3d9a0]/26" />
          </div>

          {/* Vintage Editorial Gift Tag Resting on Upper Half with Holly Crest */}
          <div className="pointer-events-none absolute inset-x-0 bottom-10 sm:bottom-12 flex flex-col items-center text-center px-6">
            <div
              className="relative vintage-paper-surface px-5 sm:px-7 py-2.5 sm:py-3 rounded-[3px] border shadow-[0_14px_38px_rgba(0,0,0,0.48)]"
              style={{ borderColor: 'rgba(208, 174, 110, 0.76)' }}
            >
              {/* Delicate miniature holly crest perched at top center of gift card */}
              <svg
                aria-hidden="true"
                viewBox="0 0 44 20"
                className="absolute -top-[10px] left-1/2 -translate-x-1/2 w-[40px] h-[18px] drop-shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
              >
                <path
                  d="M22 10 C15 3, 6 4, 5 11 C11 14, 16 15, 22 10 Z"
                  fill="#1f5338"
                  stroke="#e3c384"
                  strokeWidth="0.9"
                />
                <path
                  d="M22 10 C29 3, 38 4, 39 11 C33 14, 28 15, 22 10 Z"
                  fill="#1f5338"
                  stroke="#e3c384"
                  strokeWidth="0.9"
                />
                <circle cx="22" cy="9" r="2.7" fill="#c92e3b" stroke="#f5dc9f" strokeWidth="0.6" />
                <circle cx="18.8" cy="11.8" r="2.2" fill="#de4550" stroke="#f5dc9f" strokeWidth="0.55" />
                <circle cx="25.2" cy="11.8" r="2.2" fill="#b4222f" stroke="#f5dc9f" strokeWidth="0.55" />
              </svg>
              <div
                className="pointer-events-none absolute inset-[3px] rounded-[2px] border"
                style={{ borderColor: 'rgba(182, 144, 82, 0.28)' }}
              />
              <div className="font-cinzel text-[8.5px] sm:text-[9.5px] tracking-[0.28em] uppercase text-[#7d2431]">
                Merry Christmas · For You
              </div>
              <div className="mt-0.5 font-editorial italic text-[20px] sm:text-[24px] leading-tight text-[#25150c]">
                Hidden Christmas Attic
              </div>
            </div>
          </div>
        </div>

        {/* Authentic Jagged Torn Paper Deckle Lip (clipped cleanly to already-torn left [0 -> tear%]) */}
        <svg
          ref={topDeckleRef}
          aria-hidden="true"
          viewBox="0 0 1000 28"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 right-0 -bottom-[14px] w-full h-[16px] overflow-visible"
          style={{
            clipPath: 'inset(0 100% 0 0)',
            filter: 'drop-shadow(0 6px 10px rgba(0, 0, 0, 0.54))',
          }}
        >
          <defs>
            <linearGradient id="attic-deckle-top-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3c0e16" />
              <stop offset="50%" stopColor="#611824" />
              <stop offset="100%" stopColor="#3c0e16" />
            </linearGradient>
          </defs>
          <path d={deckle.upperPulp} fill="#f2e6cf" />
          <path d={deckle.upperPaper} fill="url(#attic-deckle-top-grad)" />
        </svg>
      </div>

      {/* =====================================================================
          LOWER TORN CHRISTMAS WRAPPING PAPER HALF (glides DOWNWARD on open!)
          Inner `100vh` sheet anchored at `bottom: 0` continues the exact same pattern!
         ===================================================================== */}
      <div
        ref={bottomHalfRef}
        data-attic-paper-half="bottom"
        className="absolute inset-x-0 bottom-0 will-change-transform"
        style={{ height: 'calc(50% - 11px)' }}
      >
        <div className="relative w-full h-full overflow-hidden">
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[100vh]"
            style={wrappingPaperSurfaceStyle}
          >
            <FestiveChristmasWrappingPattern patternId="attic-xmas-wrap-bottom" />
          </div>

          {/* Matching Vertical Forest-Green & Gold-Trimmed Satin Ribbon */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[34px] sm:w-[42px] shadow-[0_0_24px_rgba(0,0,0,0.42)]"
            style={{
              background:
                'linear-gradient(90deg, #102a1d 0%, #1c4a33 26%, #286647 50%, #1b4630 74%, #0e2519 100%)',
              borderLeft: '1.5px solid rgba(235, 204, 138, 0.65)',
              borderRight: '1.5px solid rgba(235, 204, 138, 0.65)',
            }}
          >
            <div className="absolute inset-y-0 left-[4px] w-px bg-[#f3d9a0]/26" />
            <div className="absolute inset-y-0 right-[4px] w-px bg-[#f3d9a0]/26" />
          </div>

          {/* Quiet Status Label / Error Retry Nestled Below Center Tear Seam */}
          <div
            ref={statusLabelRef}
            className="absolute inset-x-0 top-10 sm:top-12 flex flex-col items-center px-6 text-center"
          >
            {isError ? (
              <div
                className="vintage-paper-surface max-w-[300px] w-full px-5 py-4 rounded-[3px] border shadow-2xl space-y-3"
                style={{ borderColor: 'rgba(202, 169, 108, 0.68)' }}
              >
                <p className="text-[12px] text-[#7d2431] leading-relaxed">
                  {loadState.errorMessage || '阁楼空间资源加载失败，请重试'}
                </p>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-[2px] border text-[11.5px] tracking-[0.16em] text-[#25150c] hover:bg-[#8a6c4c]/12 cursor-pointer transition-colors"
                    style={{ borderColor: 'rgba(138, 108, 76, 0.48)' }}
                  >
                    <RotateCcw size={12} strokeWidth={1.6} />
                    <span>重新撕开礼物</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border backdrop-blur-sm shadow-[0_6px_20px_rgba(0,0,0,0.38)]"
                style={{
                  background: 'rgba(36, 9, 14, 0.72)',
                  borderColor: 'rgba(232, 198, 134, 0.36)',
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#f0cd84] shadow-[0_0_8px_rgba(240,205,132,0.9)]" />
                <span className="text-[11px] tracking-[0.14em] text-[#f5ebd8]">
                  {loadState.stageLabel}
                </span>
                <span
                  ref={pctTextRef}
                  className="font-cinzel text-[10.5px] tracking-[0.16em] tabular-nums text-[#ecd092]"
                >
                  {pct}%
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Matching Jagged Torn Paper Deckle Lip on Lower Half Top Edge */}
        <svg
          ref={bottomDeckleRef}
          aria-hidden="true"
          viewBox="0 0 1000 28"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 right-0 -top-[14px] w-full h-[16px] overflow-visible"
          style={{
            clipPath: 'inset(0 100% 0 0)',
            filter: 'drop-shadow(0 -6px 10px rgba(0, 0, 0, 0.54))',
          }}
        >
          <defs>
            <linearGradient id="attic-deckle-bot-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3c0e16" />
              <stop offset="50%" stopColor="#611824" />
              <stop offset="100%" stopColor="#3c0e16" />
            </linearGradient>
          </defs>
          <path d={deckle.lowerPulp} fill="#f2e6cf" />
          <path d={deckle.lowerPaper} fill="url(#attic-deckle-bot-grad)" />
        </svg>
      </div>

      {/* =====================================================================
          CENTER HORIZONTAL CROSS-RIBBON TEAR-STRIP PROGRESS MECHANISM (`y = 50%`)
          - Left [0 -> tear%]: Warm golden attic light gleaming out through the freshly torn crack
          - Right [tear% -> 100%]: Matching forest-green & champagne-gold satin Christmas rip-ribbon
            (forms a cohesive cross-ribboned holiday gift box with the vertical emerald ribbon!)
          - Active Tip [tear%]: Curled champagne-satin peeled ribbon tail + embossed emerald/gold seal!
         ===================================================================== */}
      {/* Warm Light Spilling Through Already-Torn Left Crack */}
      <div
        ref={slitGlowRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-[28px] z-10"
        style={{
          width: '0%',
          opacity: 0,
          background:
            'linear-gradient(180deg, rgba(255,214,134,0) 0%, rgba(255,222,150,0.48) 50%, rgba(255,214,134,0) 100%)',
          filter: 'blur(4px)',
        }}
      />

      {/* Untorn Right Side: Matching Emerald-Green & Gold Satin Christmas Cross-Ribbon Rip-Strip */}
      <div
        ref={untornSealRef}
        aria-hidden="true"
        data-attic-tear-strip="true"
        className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 h-[32px] z-20 flex flex-col justify-between overflow-hidden"
        style={{
          left: '0%',
          background:
            'linear-gradient(180deg, #0e261a 0%, #1b4831 24%, #276445 50%, #19432d 76%, #0d2318 100%)',
          borderTop: '1.5px solid rgba(235, 204, 138, 0.72)',
          borderBottom: '1.5px solid rgba(235, 204, 138, 0.72)',
          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 240, 205, 0.16)',
        }}
      >
        {/* Top subtle gold perforation stitch line */}
        <div
          className="w-full h-[2px] mt-[2px]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(244,218,162,0.58) 0px, rgba(244,218,162,0.58) 6px, transparent 6px, transparent 11px)',
          }}
        />
        {/* Delicate woven champagne-gold festive diamond/star embroidery along ribbon center */}
        <svg
          aria-hidden="true"
          className="w-full h-[14px] opacity-80"
          preserveAspectRatio="none"
        >
          <defs>
            <pattern id="attic-ribbon-embroidery" width="44" height="14" patternUnits="userSpaceOnUse">
              <line x1="0" y1="7" x2="14" y2="7" stroke="rgba(242,216,158,0.28)" strokeWidth="0.8" />
              <path
                d="M22 2.5 L23.4 5.7 L26.5 7 L23.4 8.3 L22 11.5 L20.6 8.3 L17.5 7 L20.6 5.7 Z"
                fill="#efd294"
              />
              <circle cx="10" cy="7" r="1.1" fill="#e6c480" opacity="0.72" />
              <circle cx="34" cy="7" r="1.1" fill="#e6c480" opacity="0.72" />
              <line x1="30" y1="7" x2="44" y2="7" stroke="rgba(242,216,158,0.28)" strokeWidth="0.8" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#attic-ribbon-embroidery)" />
        </svg>
        {/* Bottom subtle gold perforation stitch line */}
        <div
          className="w-full h-[2px] mb-[2px]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(244,218,162,0.58) 0px, rgba(244,218,162,0.58) 6px, transparent 6px, transparent 11px)',
          }}
        />
      </div>

      {/* Active Moving Tear Pull-Tab & Curled Back Satin Ribbon Tail (dead-center on y = 50% at exact `pct%`!) */}
      <div
        ref={pullTabRef}
        aria-hidden="true"
        data-attic-tear-tab="true"
        className="pointer-events-none absolute top-1/2 z-30 flex items-center"
        style={{
          left: '0%',
          transform: 'translate(-84%, -50%)',
        }}
      >
        {/* Curled-back champagne-gold reverse satin tail of the peeled forest-green rip-ribbon */}
        <div
          className="relative w-[56px] sm:w-[76px] h-[28px] rounded-l-full shadow-[0_6px_18px_rgba(0,0,0,0.5)] border-y border-l overflow-hidden"
          style={{
            background:
              'linear-gradient(90deg, rgba(210, 184, 134, 0.18) 0%, #dfc798 34%, #f7ecd4 68%, #d2b378 92%, #9a7a42 100%)',
            borderColor: 'rgba(235, 204, 138, 0.72)',
          }}
        >
          {/* Subtle inner satin fold crease line */}
          <div className="absolute inset-x-0 top-[4px] h-px bg-[#fff8e8]/55" />
          <div className="absolute inset-x-0 bottom-[4px] h-px bg-[#7a5a2b]/28" />
        </div>
        {/* Embossed Emerald & Antique-Gold Circular Pull Seal sitting cleanly above the curled satin tail */}
        <div
          className="relative z-10 -ml-3 w-[34px] h-[34px] rounded-full border-2 flex items-center justify-center shadow-[0_6px_22px_rgba(0,0,0,0.62)]"
          style={{
            background:
              'radial-gradient(circle at 34% 30%, #2d7350 0%, #194730 68%, #0e281b 100%)',
            borderColor: '#efd294',
          }}
        >
          <span className="font-cinzel text-[13px] text-[#f9e7be] leading-none">✦</span>
        </div>
      </div>
    </div>
  );
}
