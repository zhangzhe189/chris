import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, RefObject } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Flame,
  Hand,
  Image as ImageIcon,
  KeyRound,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { APPEARANCE_LIST } from '../config/appearances';
import { BUILTIN_SOUNDTRACKS, type BuiltinTrackId } from '../config/soundtracks';
import type {
  AppearanceConfig,
  AppearanceId,
  CabinAmbienceState,
  CabinEngineMode,
  CabinInteractionState,
  CabinViewPreset,
  GalleryPhoto,
  GestureType,
  OutdoorAtmosphereState,
  OutdoorEngineMode,
  SceneConfig,
  SceneState,
} from '../types';

// Hidden Attic entry remains invisible until the user unlocks it once via the 1F secret ritual + 5-1-4 letter;
// direct URL (`?space=attic` / `?attic=1`) and `onEnterAttic` routing remain intact.

interface CountdownState {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function useChristmasCountdown(): CountdownState {
  const compute = (): CountdownState => {
    const now = new Date();
    const year = now.getFullYear();
    let target = new Date(year, 11, 25, 0, 0, 0);
    if (now.getTime() >= target.getTime()) {
      target = new Date(year + 1, 11, 25, 0, 0, 0);
    }
    const diff = Math.max(0, target.getTime() - now.getTime());
    return {
      days: Math.floor(diff / 86_400_000),
      hours: Math.floor((diff % 86_400_000) / 3_600_000),
      minutes: Math.floor((diff % 3_600_000) / 60_000),
      seconds: Math.floor((diff % 60_000) / 1_000),
    };
  };

  const [countdown, setCountdown] = useState<CountdownState>(compute);
  useEffect(() => {
    const id = window.setInterval(() => setCountdown(compute()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return countdown;
}

/**
 * Refined bespoke miniature SVG art for each Appearance horizontal card.
 * Each world carries distinct atmospheric geometry, lighting, and ornament cues.
 */
function AppearanceThumbnailArt({ item }: { item: AppearanceConfig }) {
  const [c0, c1, c2, c3, c4] = item.swatches;

  return (
    <svg
      viewBox="0 0 116 96"
      className="w-full h-full block transition-transform duration-300 ease-out group-hover:scale-[1.05]"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`ed-bg-${item.id}`} cx="50%" cy="56%" r="72%">
          <stop offset="0%" stopColor={c1} stopOpacity="0.98" />
          <stop offset="100%" stopColor={c0} stopOpacity="1" />
        </radialGradient>
        <radialGradient id={`ed-aura-${item.id}`} cx="50%" cy="56%" r="44%">
          <stop offset="0%" stopColor={c2} stopOpacity="0.46" />
          <stop offset="55%" stopColor={c2} stopOpacity="0.12" />
          <stop offset="100%" stopColor={c2} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`ed-tree-${item.id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c3} stopOpacity="0.48" />
          <stop offset="55%" stopColor={c2} stopOpacity="0.22" />
          <stop offset="100%" stopColor={c2} stopOpacity="0.06" />
        </linearGradient>
      </defs>

      <rect width="116" height="96" fill={`url(#ed-bg-${item.id})`} />
      <rect width="116" height="96" fill={`url(#ed-aura-${item.id})`} />

      {/* Fine distant stardust */}
      <g fill={c3} opacity="0.58">
        <circle cx="16" cy="18" r="0.85" />
        <circle cx="32" cy="12" r="0.6" />
        <circle cx="94" cy="16" r="1" />
        <circle cx="102" cy="36" r="0.7" />
        <circle cx="18" cy="62" r="0.75" />
        <circle cx="98" cy="68" r="0.8" />
        <circle cx="24" cy="36" r="0.55" />
      </g>

      {/* Midnight Glow: celestial sky band, slender spiral & ground halo */}
      {item.id === 'midnight-glow' && (
        <g>
          <ellipse cx="58" cy="79" rx="34" ry="5.5" fill="none" stroke={c2} strokeOpacity="0.55" strokeWidth="0.85" />
          <ellipse cx="58" cy="79" rx="22" ry="3.2" fill={c2} fillOpacity="0.18" />
          <path d="M58 18 L79 75 L37 75 Z" fill={`url(#ed-tree-${item.id})`} />
          <path
            d="M49 36 Q59 41 67 35 M44 51 Q58 58 72 50 M39 66 Q58 73 77 64"
            fill="none"
            stroke={c3}
            strokeOpacity="0.82"
            strokeWidth="0.9"
          />
          {/* Restrained velvet crimson gifts */}
          <rect x="48" y="62" width="4.2" height="4" fill={c4} />
          <rect x="65" y="56" width="3.8" height="3.6" fill={c4} />
          <circle cx="58" cy="16" r="2.2" fill={c3} />
          <circle cx="58" cy="16" r="5" fill={c2} fillOpacity="0.22" />
        </g>
      )}

      {/* Vintage Noel: cozy wooden cabin interior with stone hearth, evergreen tree & moonlit blue window */}
      {item.id === 'vintage-noel' && (
        <g>
          {/* Warm wooden cabin floor & hearth fire glow on left */}
          <rect x="0" y="68" width="116" height="28" fill="#24150e" />
          <ellipse cx="22" cy="64" rx="22" ry="18" fill="#E69B50" fillOpacity="0.26" />
          {/* Left fireplace firebox arch */}
          <rect x="6" y="42" width="22" height="28" rx="1.5" fill="#4e3d32" />
          <path d="M11 70 L11 54 Q17 48 23 54 L23 70 Z" fill="#180d09" />
          <path d="M14 69 Q17 55 20 69 Z" fill="#ff9e3d" />
          <path d="M15.5 69 Q17 60 18.5 69 Z" fill="#ffe5a3" />
          {/* Right moonlit winter blue window */}
          <rect x="86" y="14" width="24" height="38" fill="#14243C" stroke="#3c2618" strokeWidth="2" />
          <circle cx="103" cy="23" r="3" fill="#e6f2ff" />
          <line x1="98" y1="14" x2="98" y2="52" stroke="#3c2618" strokeWidth="1.2" />
          <line x1="86" y1="33" x2="110" y2="33" stroke="#3c2618" strokeWidth="1.2" />
          {/* Crimson hearth rug */}
          <ellipse cx="58" cy="79" rx="36" ry="7" fill={c4} fillOpacity="0.72" />
          {/* Lush evergreen pine tree center */}
          <path d="M58 17 L78 72 L38 72 Z" fill="#183D2D" />
          <path d="M58 17 L74 60 L42 60 Z" fill="#214d38" fillOpacity="0.7" />
          {/* Burgundy velvet ribbons & warm fairy lights */}
          <path
            d="M49 36 Q58 42 67 36 M44 51 Q58 58 72 51 M40 65 Q58 71 76 65"
            fill="none"
            stroke={c4}
            strokeOpacity="0.92"
            strokeWidth="1.6"
          />
          <circle cx="52" cy="44" r="1.4" fill="#ffe4a0" />
          <circle cx="64" cy="49" r="1.5" fill={c2} />
          <circle cx="55" cy="59" r="1.4" fill="#ffe4a0" />
          <circle cx="66" cy="63" r="1.5" fill={c2} />
          <circle cx="58" cy="15" r="2.6" fill="#f5cf84" />
        </g>
      )}
    </svg>
  );
}

interface EditorialRangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  accent: string;
  thumbBg: string;
  onChange: (value: number) => void;
}

function EditorialRange({
  label,
  value,
  min,
  max,
  step,
  accent,
  thumbBg,
  onChange,
}: EditorialRangeProps) {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));
  const rangeStyle = {
    '--range-accent': accent,
    '--range-pct': `${pct}%`,
    '--range-thumb-bg': thumbBg,
  } as CSSProperties;

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-[11px]">
        <span className="text-white/70 tracking-wide">{label}</span>
        <span className="font-mono text-[10.5px] tabular-nums opacity-75">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="editorial-range"
        style={rangeStyle}
      />
    </div>
  );
}

interface EditorialSwatchProps {
  label: string;
  value: string;
  borderColor: string;
  onChange: (value: string) => void;
}

function EditorialSwatch({ label, value, borderColor, onChange }: EditorialSwatchProps) {
  return (
    <label className="group flex flex-col gap-1.5 cursor-pointer">
      <div
        className="relative h-7 w-full rounded-[2px] border overflow-hidden transition-colors duration-200"
        style={{ backgroundColor: value, borderColor }}
      >
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          aria-label={label}
        />
        <span className="absolute inset-0 bg-white/0 group-hover:bg-white/10 transition-colors duration-200 pointer-events-none" />
      </div>
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[10px] text-white/65 truncate">{label}</span>
        <span className="font-mono text-[8.5px] uppercase text-white/35 hidden sm:inline">
          {value}
        </span>
      </div>
    </label>
  );
}

type ActivePanel = 'none' | 'appearance' | 'album' | 'settings';

interface HudOverlayProps {
  sceneState: SceneState;
  onSceneStateChange: (state: SceneState) => void;
  appearance: AppearanceConfig;
  onSelectAppearance: (id: AppearanceId) => void;
  config: SceneConfig;
  onConfigPatch: (patch: Partial<SceneConfig>) => void;
  outdoorEngine?: OutdoorEngineMode;
  outdoorAtmosphere?: OutdoorAtmosphereState;
  onOutdoorAtmospherePatch?: (patch: Partial<OutdoorAtmosphereState>) => void;
  onToggleBloom: () => void;
  outdoorBenchMode?: boolean;
  onExitOutdoorBenchMode?: () => void;
  cabinAmbience: CabinAmbienceState;
  onCabinAmbiencePatch: (patch: Partial<CabinAmbienceState>) => void;
  cabinEngine?: CabinEngineMode;
  cabinView: CabinViewPreset;
  onSelectCabinView: (view: CabinViewPreset) => void;
  onResetCabinView: () => void;
  showCabinHotspots?: boolean;
  onToggleCabinHotspots?: () => void;
  cabinInteraction?: CabinInteractionState;
  onOpenCabinAlbum?: () => void;
  onOpenCabinWishes?: () => void;
  onCloseCabinInteraction?: () => void;
  wishCount?: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  audioName: string;
  activeTrackId: BuiltinTrackId;
  onSelectTrack: (id: BuiltinTrackId) => void;
  hasCustomAudio: boolean;
  onAudioUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onResetAudio: () => void;
  autoplayBlocked: boolean;
  onUnlockAudio: () => void;
  photos: GalleryPhoto[];
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  onPhotoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: (photo: GalleryPhoto) => void;
  onRestoreDefaultPhotos: () => void;
  hasRemovedDefaults: boolean;
  handTrackingEnabled: boolean;
  onToggleHandTracking: () => void;
  cabinGestureEnabled?: boolean;
  onToggleCabinGesture?: () => void;
  atticUnlocked?: boolean;
  onEnterAttic?: () => void;
  gesture: GestureType;
  isHandPresent: boolean;
  cursorRef: RefObject<HTMLDivElement | null>;
}

export function HudOverlay({
  sceneState,
  onSceneStateChange,
  appearance,
  onSelectAppearance,
  config,
  onConfigPatch,
  outdoorEngine = 'static',
  outdoorAtmosphere,
  onOutdoorAtmospherePatch,
  onToggleBloom,
  outdoorBenchMode = false,
  onExitOutdoorBenchMode,
  cabinAmbience,
  onCabinAmbiencePatch,
  cabinEngine = 'gaussian',
  cabinView,
  onSelectCabinView,
  onResetCabinView,
  showCabinHotspots = false,
  onToggleCabinHotspots,
  cabinInteraction = null,
  onOpenCabinAlbum,
  onOpenCabinWishes,
  onCloseCabinInteraction,
  wishCount = 0,
  isPlaying,
  onTogglePlay,
  audioName,
  activeTrackId,
  onSelectTrack,
  hasCustomAudio,
  onAudioUpload,
  onResetAudio,
  autoplayBlocked,
  onUnlockAudio,
  photos,
  focusedPhotoId,
  onSelectPhoto,
  onPhotoUpload,
  onRemovePhoto,
  onRestoreDefaultPhotos,
  hasRemovedDefaults,
  handTrackingEnabled,
  onToggleHandTracking,
  cabinGestureEnabled = false,
  onToggleCabinGesture,
  atticUnlocked = false,
  onEnterAttic,
  gesture,
  isHandPresent,
  cursorRef,
}: HudOverlayProps) {
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [exploreBarOpen, setExploreBarOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const countdown = useChristmasCountdown();

  const ui = appearance.ui;
  const accent = config.accentColor;

  // Allow Escape key to quietly dismiss open UI drawer as well
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activePanel !== 'none') {
        setActivePanel('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel]);

  // Close open HUD panels whenever an immersive cabin interaction overlay or quiet bench view opens
  useEffect(() => {
    if (cabinInteraction || outdoorBenchMode) {
      setActivePanel('none');
      setExploreBarOpen(false);
    }
  }, [cabinInteraction, outdoorBenchMode]);

  const togglePanel = (panel: Exclude<ActivePanel, 'none'>) => {
    setActivePanel((prev) => {
      const next = prev === panel ? 'none' : panel;
      if (next !== 'none') {
        onCloseCabinInteraction?.();
      }
      return next;
    });
  };

  const focusedIndex = focusedPhotoId
    ? photos.findIndex((p) => p.id === focusedPhotoId)
    : -1;
  const focusedPhoto = focusedIndex >= 0 ? photos[focusedIndex] : null;

  const stepPhoto = (dir: -1 | 1) => {
    if (photos.length === 0) return;
    const baseIdx = focusedIndex >= 0 ? focusedIndex : 0;
    const nextIdx = (baseIdx + dir + photos.length) % photos.length;
    onSelectPhoto(photos[nextIdx].id);
  };

  const isBloomed = appearance.capabilities.supportsBloom && sceneState === 'BLOOM';
  const isVintageCabin = appearance.capabilities.sceneType === 'vintage-cabin';
  const isStaticOutdoor = !isVintageCabin && outdoorEngine === 'static';
  const isOutdoorBench = !isVintageCabin && outdoorBenchMode;
  const soundActive = isPlaying && !autoplayBlocked;

  const gestureStatusText =
    gesture === 'OPEN'
      ? 'OPEN · 星光绽放'
      : gesture === 'PINCH'
        ? 'PINCH · 选中回忆'
        : gesture === 'POINT'
          ? 'POINT · 雪花光尾'
          : gesture === 'FIST'
            ? 'FIST · 聚拢成树'
            : isHandPresent
              ? 'EXPLORE · 移动旋转星河'
              : 'READY · 等待手部进入画面';

  const navAccentVar = { '--editorial-accent': ui.accent } as CSSProperties;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between px-4 sm:px-8 md:px-11"
      style={{
        paddingTop: 'max(1.1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.95rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* =====================================================================
          ULTRA-SUBTLE EDGE TEXT-CONTRAST FEATHERS (Magazine legibility without opaque chrome)
         ===================================================================== */}
      {isVintageCabin ? (
        <>
          <div
            className="fixed inset-x-0 top-0 h-32 pointer-events-none -z-10"
            style={{
              background:
                'linear-gradient(to bottom, rgba(16, 10, 7, 0.52) 0%, rgba(16, 10, 7, 0.18) 52%, transparent 100%)',
            }}
            aria-hidden="true"
          />
          <div
            className="fixed inset-x-0 bottom-0 h-28 pointer-events-none -z-10"
            style={{
              background:
                'linear-gradient(to top, rgba(16, 10, 7, 0.68) 0%, rgba(16, 10, 7, 0.24) 55%, transparent 100%)',
            }}
            aria-hidden="true"
          />
        </>
      ) : (
        <>
          {/* Restrained localized corner feathers strictly behind outdoor masthead & nav over snowy pine boughs */}
          <div
            className={`fixed left-0 top-0 w-[62vw] sm:w-[420px] h-56 sm:h-64 pointer-events-none -z-10 transition-opacity duration-700 ${
              isOutdoorBench ? 'opacity-0' : 'opacity-100'
            }`}
            style={{
              background:
                'radial-gradient(ellipse at 12% 14%, rgba(4, 10, 24, 0.62) 0%, rgba(4, 10, 24, 0.28) 48%, transparent 78%)',
            }}
            aria-hidden="true"
          />
          <div
            className={`fixed right-0 top-0 w-[62vw] sm:w-[540px] h-44 sm:h-36 pointer-events-none -z-10 transition-opacity duration-700 ${
              isOutdoorBench ? 'opacity-0' : 'opacity-100'
            }`}
            style={{
              background:
                'radial-gradient(ellipse 78% 85% at 76% 16%, rgba(4, 10, 24, 0.68) 0%, rgba(4, 10, 24, 0.34) 54%, transparent 82%)',
            }}
            aria-hidden="true"
          />
          {/* Focused lower-center readability cushion behind the editorial action dock over bright snow */}
          <div
            className={`fixed inset-x-0 bottom-0 h-32 pointer-events-none -z-10 transition-opacity duration-700 ${
              isOutdoorBench ? 'opacity-0' : 'opacity-100'
            }`}
            style={{
              background:
                'radial-gradient(ellipse 72% 94% at 50% 100%, rgba(4, 10, 22, 0.72) 0%, rgba(4, 10, 22, 0.34) 56%, transparent 84%)',
            }}
            aria-hidden="true"
          />
        </>
      )}

      {/* =====================================================================
          TOP BAR: Magazine Cover Masthead (Left) + Editorial Numbered Nav (Right)
         ===================================================================== */}
      <header
        className={`flex justify-between items-start gap-3 sm:gap-6 transition-all duration-700 ${
          isOutdoorBench ? 'opacity-0 -translate-y-2 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
        aria-hidden={isOutdoorBench}
      >
        {/* Top-Left: Editorial Magazine Cover Title Area */}
        <div className="flex flex-col items-start pointer-events-none select-none min-w-0">
          {/* Small English Eyebrow + Thin Decorative Hairline */}
          <div className="flex items-center gap-2 sm:gap-3 mb-2 sm:mb-2.5 drop-shadow-[0_1px_8px_rgba(0,0,0,0.55)]">
            <span
              className="font-cinzel text-[8.5px] sm:text-[10px] tracking-[0.26em] sm:tracking-[0.3em] uppercase whitespace-nowrap transition-colors duration-500"
              style={{ color: ui.accent }}
            >
              Christmas Wonderland
            </span>
            <span
              className="inline-block w-6 sm:w-14 h-px shrink-0 transition-colors duration-500"
              style={{
                background: `linear-gradient(to right, ${ui.accent}${isVintageCabin ? '48' : '88'}, transparent)`,
              }}
            />
          </div>

          {/* Two-line High-Contrast Serif Masthead */}
          <h1 className="font-editorial italic font-normal tracking-[0.005em] leading-[0.89] drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)]">
            <span
              className="block text-[27px] sm:text-[36px] md:text-[44px] transition-colors duration-700"
              style={{ color: ui.ivory }}
            >
              Merry
            </span>
            <span
              className="block text-[31px] sm:text-[42px] md:text-[52px] pl-1 sm:pl-2 transition-colors duration-700"
              style={{ color: ui.accent }}
            >
              Christmas
            </span>
          </h1>

          {/* Wide-tracked Borderless Countdown (live logic preserved) */}
          <div
            className="font-cinzel mt-2.5 sm:mt-3.5 flex items-center gap-1.5 sm:gap-2 text-[9.5px] sm:text-[10.5px] tracking-[0.22em] sm:tracking-[0.24em] tabular-nums transition-colors duration-500"
            style={{
              color: isVintageCabin ? ui.textSecondary : 'rgba(242, 236, 226, 0.88)',
              textShadow: isVintageCabin
                ? '0 1px 10px rgba(0,0,0,0.68)'
                : '0 1px 12px rgba(3,8,20,0.92), 0 0 2px rgba(3,8,20,0.65)',
            }}
          >
            <span>{countdown.days}D</span>
            <span className="opacity-30">/</span>
            <span>{String(countdown.hours).padStart(2, '0')}H</span>
            <span className="opacity-30">/</span>
            <span>{String(countdown.minutes).padStart(2, '0')}M</span>
            <span className="opacity-30">/</span>
            <span>{String(countdown.seconds).padStart(2, '0')}S</span>
          </div>

          {/* Short Golden Hairline + Two-line Poetic Italic Dedicatory Caption */}
          <div
            className="w-7 sm:w-9 h-px mt-2.5 sm:mt-3.5 mb-2 transition-colors duration-500"
            style={{ backgroundColor: `${ui.accent}${isVintageCabin ? '38' : '66'}` }}
          />
          <p
            className="font-editorial italic text-[12.5px] sm:text-[13.5px] leading-[1.4] tracking-[0.06em] transition-colors duration-500"
            style={{
              color: `${ui.ivory}${isVintageCabin ? 'b8' : 'cc'}`,
              textShadow: isVintageCabin
                ? '0 1px 10px rgba(0,0,0,0.68)'
                : '0 1px 12px rgba(3,8,20,0.94), 0 0 3px rgba(3,8,20,0.72)',
            }}
          >
            <span className="block">A little magic,</span>
            <span className="block">just for you.</span>
          </p>
        </div>

        {/* Top-Right: Luxury Editorial Numbered Navigation */}
        <nav
          aria-label="顶部导航"
          className={`${isOutdoorBench ? 'pointer-events-none' : 'pointer-events-auto'} shrink-0 flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-0 pt-0.5 sm:pt-1`}
          style={{
            ...navAccentVar,
            textShadow: isVintageCabin
              ? '0 1px 10px rgba(0,0,0,0.68)'
              : '0 1px 12px rgba(3,8,20,0.92), 0 0 3px rgba(3,8,20,0.72)',
          }}
        >
          {/* 01 / APPEARANCE */}
          <button
            type="button"
            onClick={() => togglePanel('appearance')}
            data-active={activePanel === 'appearance'}
            className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-0 py-1 sm:py-0 text-[10px] sm:text-[10.5px] tracking-[0.2em] sm:tracking-[0.22em] uppercase transition-colors duration-250 cursor-pointer active:opacity-75"
            style={{
              color:
                activePanel === 'appearance'
                  ? ui.ivory
                  : isVintageCabin
                    ? ui.textSecondary
                    : 'rgba(244, 238, 228, 0.88)',
            }}
          >
            <span className="opacity-55" style={{ color: ui.accent }}>
              01
            </span>
            <span className="opacity-28">/</span>
            <span className="hover:text-white transition-colors duration-200">Appearance</span>
          </button>

          <span
            className="hidden sm:inline-block w-px h-3 mx-4 md:mx-5"
            style={{ backgroundColor: isVintageCabin ? 'rgba(232,220,196,0.14)' : ui.glassBorder }}
            aria-hidden="true"
          />

          {/* 02 / SOUND */}
          <button
            type="button"
            onClick={() => {
              if (autoplayBlocked && isPlaying) {
                onUnlockAudio();
              } else {
                onTogglePlay();
              }
            }}
            data-active={soundActive}
            className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-0 py-1 sm:py-0 text-[10px] sm:text-[10.5px] tracking-[0.2em] sm:tracking-[0.22em] uppercase transition-colors duration-250 cursor-pointer active:opacity-75"
            style={{
              color: soundActive
                ? ui.ivory
                : isVintageCabin
                  ? ui.textSecondary
                  : 'rgba(244, 238, 228, 0.88)',
            }}
            title={isPlaying ? '暂停圣诞音乐' : '播放圣诞音乐'}
          >
            <span className="opacity-55" style={{ color: ui.accent }}>
              02
            </span>
            <span className="opacity-35">/</span>
            <span className="hover:text-white transition-colors duration-200">Sound</span>
            {/* Ultra-delicate 3-bar audio micro-indicator when actively playing */}
            <span
              className="inline-flex items-end gap-[2px] h-[9px] ml-0.5 transition-opacity duration-300"
              style={{ opacity: soundActive ? 0.9 : 0.28 }}
              aria-hidden="true"
            >
              <span
                className={`w-[1px] h-full ${soundActive ? 'eq-bar-1' : ''}`}
                style={{
                  backgroundColor: ui.accent,
                  transform: soundActive ? undefined : 'scaleY(0.3)',
                }}
              />
              <span
                className={`w-[1px] h-full ${soundActive ? 'eq-bar-2' : ''}`}
                style={{
                  backgroundColor: ui.accent,
                  transform: soundActive ? undefined : 'scaleY(0.55)',
                }}
              />
              <span
                className={`w-[1px] h-full ${soundActive ? 'eq-bar-3' : ''}`}
                style={{
                  backgroundColor: ui.accent,
                  transform: soundActive ? undefined : 'scaleY(0.25)',
                }}
              />
            </span>
          </button>

          <span
            className="hidden sm:inline-block w-px h-3 mx-4 md:mx-5"
            style={{ backgroundColor: isVintageCabin ? 'rgba(232,220,196,0.14)' : ui.glassBorder }}
            aria-hidden="true"
          />

          {/* 03 / SETTINGS */}
          <button
            type="button"
            onClick={() => togglePanel('settings')}
            data-active={activePanel === 'settings'}
            className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-0 py-1 sm:py-0 text-[10px] sm:text-[10.5px] tracking-[0.2em] sm:tracking-[0.22em] uppercase transition-colors duration-250 cursor-pointer active:opacity-75"
            style={{
              color:
                activePanel === 'settings'
                  ? ui.ivory
                  : isVintageCabin
                    ? ui.textSecondary
                    : 'rgba(244, 238, 228, 0.88)',
            }}
          >
            <span className="opacity-55" style={{ color: ui.accent }}>
              03
            </span>
            <span className="opacity-28">/</span>
            <span className="hover:text-white transition-colors duration-200">Settings</span>
          </button>

          {/* 04 / GESTURE (Vintage Noel Gaussian Cabin local camera hand control) */}
          {isVintageCabin && cabinEngine === 'gaussian' && onToggleCabinGesture && (
            <>
              <span
                className="hidden sm:inline-block w-px h-3 mx-4 md:mx-5"
                style={{ backgroundColor: 'rgba(232,220,196,0.14)' }}
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => {
                  setActivePanel('none');
                  onToggleCabinGesture();
                }}
                data-active={cabinGestureEnabled}
                data-cabin-gesture-toggle="true"
                aria-pressed={cabinGestureEnabled}
                title={cabinGestureEnabled ? '关闭手势控制' : '开启手势控制'}
                className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-0 py-1 sm:py-0 text-[10px] sm:text-[10.5px] tracking-[0.2em] sm:tracking-[0.22em] uppercase transition-colors duration-250 cursor-pointer active:opacity-75"
                style={{
                  color: cabinGestureEnabled ? ui.ivory : ui.textSecondary,
                }}
              >
                <span className="opacity-55" style={{ color: ui.accent }}>
                  04
                </span>
                <span className="opacity-28">/</span>
                <Hand
                  size={11}
                  strokeWidth={1.5}
                  style={{ color: cabinGestureEnabled ? ui.accent : ui.textSecondary }}
                />
                <span className="hover:text-white transition-colors duration-200">Gesture</span>
                {cabinGestureEnabled && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: ui.accent,
                      boxShadow: `0 0 8px ${ui.accent}`,
                    }}
                  />
                )}
              </button>
            </>
          )}

          {/* Discreet Brass-Key Attic Revisit Shortcut (appears ONLY after first secret unlock!) */}
          {atticUnlocked && isVintageCabin && onEnterAttic && (
            <>
              <span
                className="hidden sm:inline-block w-px h-3 mx-4 md:mx-5"
                style={{ backgroundColor: 'rgba(232,220,196,0.14)' }}
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => {
                  setActivePanel('none');
                  onEnterAttic();
                }}
                data-enter-attic-nav="true"
                title="已获得阁楼钥匙 · 前往秘密阁楼"
                className="editorial-link font-cinzel inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-0 py-1 sm:py-0 text-[10px] sm:text-[10.5px] tracking-[0.2em] sm:tracking-[0.22em] uppercase transition-colors duration-250 cursor-pointer active:opacity-75"
                style={{ color: ui.accent }}
              >
                <KeyRound size={11.5} strokeWidth={1.65} className="opacity-85 shrink-0" />
                <span className="hover:text-white transition-colors duration-200">Attic</span>
                <span className="hidden md:inline font-sans text-[10.5px] tracking-[0.1em] opacity-85">
                  阁楼
                </span>
              </button>
            </>
          )}
        </nav>
      </header>

      {/* =====================================================================
          MOBILE BACKDROP SCRIM (quietly closes sheet when tapping outside on small screens)
         ===================================================================== */}
      {activePanel !== 'none' && (
        <div
          className="fixed inset-0 z-30 bg-black/35 sm:hidden pointer-events-auto transition-opacity duration-250"
          onClick={() => setActivePanel('none')}
          aria-hidden="true"
        />
      )}

      {/* =====================================================================
          01 / APPEARANCE PANEL — Horizontal Editorial Theme Cards
         ===================================================================== */}
      {activePanel === 'appearance' && (
        <aside
          className={`fixed z-40 pointer-events-auto ${isVintageCabin ? 'sm:backdrop-blur-2xl' : 'backdrop-blur-2xl'} shadow-[0_28px_70px_rgba(0,0,0,0.62)] overflow-y-auto custom-scrollbar
            bottom-0 inset-x-0 max-h-[76dvh] rounded-t-xl border-t px-5 pt-5 pb-[max(1.4rem,env(safe-area-inset-bottom))] animate-editorial-sheet
            sm:bottom-auto sm:left-auto sm:top-16 sm:right-8 md:right-11 sm:w-[376px] sm:max-h-[76dvh] sm:rounded-[3px] sm:border sm:p-6 sm:animate-editorial-panel`}
          style={{
            background: isVintageCabin ? 'rgba(20, 14, 10, 0.90)' : ui.glassBg,
            borderColor: ui.glassBorder,
          }}
        >
          {/* Panel Header */}
          <div
            className="flex justify-between items-start pb-4 mb-4 border-b"
            style={{ borderColor: ui.glassBorder }}
          >
            <div>
              <h2
                className="font-editorial italic text-[24px] leading-none font-normal tracking-wide"
                style={{ color: ui.ivory }}
              >
                Appearance
              </h2>
              <p
                className="text-[11px] tracking-[0.16em] mt-1.5"
                style={{ color: ui.textSecondary }}
              >
                选择你的圣诞幻境
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('none')}
              className="p-1 text-white/45 hover:text-white transition-colors duration-200 cursor-pointer"
              aria-label="关闭外观面板"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>

          {/* Horizontal Editorial Appearance Cards */}
          <div className="space-y-3">
            {APPEARANCE_LIST.map((item, idx) => {
              const selected = appearance.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.available}
                  onClick={() => item.available && onSelectAppearance(item.id)}
                  className="group w-full text-left flex items-stretch rounded-[3px] overflow-hidden border transition-all duration-300 cursor-pointer active:opacity-90"
                  style={{
                    borderColor: selected ? item.ui.accent : 'rgba(255, 255, 255, 0.12)',
                    background: selected
                      ? 'rgba(255, 255, 255, 0.05)'
                      : 'rgba(255, 255, 255, 0.015)',
                  }}
                >
                  {/* Left: Bespoke Miniature SVG Scene Thumbnail */}
                  <div
                    className="relative w-[108px] sm:w-[116px] shrink-0 overflow-hidden border-r"
                    style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                  >
                    <AppearanceThumbnailArt item={item} />
                    <span
                      className="font-cinzel absolute top-1.5 left-2 text-[8.5px] tracking-[0.2em]"
                      style={{ color: `${item.ui.ivory}bb` }}
                    >
                      0{idx + 1}
                    </span>
                  </div>

                  {/* Right: Editorial Typography + Swatches */}
                  <div className="flex-1 min-w-0 px-3.5 py-2.5 flex flex-col justify-between gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className="font-cinzel text-[11px] tracking-[0.16em] uppercase truncate"
                          style={{ color: item.ui.accent }}
                        >
                          {item.englishName}
                        </div>
                        <div
                          className="text-[12.5px] font-normal mt-0.5 truncate"
                          style={{ color: item.ui.ivory }}
                        >
                          {item.name}
                        </div>
                      </div>

                      {/* Minimalist Active Indicator */}
                      {selected && (
                        <span
                          className="shrink-0 inline-flex items-center justify-center w-4 h-4 rounded-full border mt-0.5"
                          style={{
                            borderColor: item.ui.accent,
                            color: item.ui.accent,
                          }}
                          aria-label="当前已选"
                        >
                          <Check size={9} strokeWidth={2.2} />
                        </span>
                      )}
                    </div>

                    <p className="text-[10px] leading-[1.45] text-white/50 line-clamp-2">
                      {item.tagline}
                    </p>

                    <div className="flex items-center justify-between pt-0.5">
                      <div className="flex items-center gap-1.5">
                        {item.swatches.map((hex, sIdx) => (
                          <span
                            key={sIdx}
                            className="w-2 h-2 rounded-full border border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      {selected && (
                        <span
                          className="font-cinzel text-[8px] tracking-[0.22em] uppercase"
                          style={{ color: item.ui.accent }}
                        >
                          Selected
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* =====================================================================
          03 / SETTINGS PANEL — Design Atelier Numbered Sections
         ===================================================================== */}
      {activePanel === 'settings' && (
        <aside
          className={`fixed z-40 pointer-events-auto ${isVintageCabin ? 'sm:backdrop-blur-2xl' : 'backdrop-blur-2xl'} shadow-[0_28px_70px_rgba(0,0,0,0.62)] overflow-y-auto custom-scrollbar
            bottom-0 inset-x-0 max-h-[78dvh] rounded-t-xl border-t px-5 pt-5 pb-[max(1.4rem,env(safe-area-inset-bottom))] animate-editorial-sheet
            sm:bottom-auto sm:left-auto sm:top-16 sm:right-8 md:right-11 sm:w-[356px] sm:max-h-[76dvh] sm:rounded-[3px] sm:border sm:p-6 sm:animate-editorial-panel`}
          style={{
            background: isVintageCabin ? 'rgba(20, 14, 10, 0.90)' : ui.glassBg,
            borderColor: ui.glassBorder,
          }}
        >
          {/* Atelier Header */}
          <div
            className="flex justify-between items-start pb-4 mb-5 border-b"
            style={{ borderColor: ui.glassBorder }}
          >
            <div>
              <h2
                className="font-editorial italic text-[24px] leading-none font-normal tracking-wide"
                style={{ color: ui.ivory }}
              >
                Settings
              </h2>
              <p
                className="text-[11px] tracking-[0.16em] mt-1.5"
                style={{ color: ui.textSecondary }}
              >
                圣诞空间设计工作室
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('none')}
              className="p-1 text-white/45 hover:text-white transition-colors duration-200 cursor-pointer"
              aria-label="关闭设置面板"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>

          <div className="space-y-6">
            {/* 01 / SCENE — 场景设置（含空间状态与音乐完整控制） */}
            <section className="space-y-3.5">
              <div className="flex items-baseline justify-between">
                <span
                  className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                  style={{ color: ui.accent }}
                >
                  01 / Scene
                </span>
                <span className="text-[10.5px] tracking-[0.14em] text-white/45">场景设置</span>
              </div>

              {/* Quiet <-> Bloom Segmented Control (ONLY for Appearances supporting Bloom) */}
              {appearance.capabilities.supportsBloom && (
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'QUIET', en: 'Quiet', zh: isStaticOutdoor ? '静谧雪夜' : '静谧树形' },
                      { id: 'BLOOM', en: 'Bloom', zh: '星光绽放' },
                    ] as const
                  ).map((item) => {
                    const active = sceneState === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSceneStateChange(item.id)}
                        className="py-2 px-3 rounded-[2px] border text-left transition-all duration-250 cursor-pointer active:opacity-80"
                        style={{
                          borderColor: active ? ui.accent : 'rgba(255, 255, 255, 0.12)',
                          background: active ? `${ui.accent}14` : 'transparent',
                        }}
                      >
                        <div
                          className="font-cinzel text-[9.5px] tracking-[0.2em] uppercase"
                          style={{ color: active ? ui.accent : 'rgba(255,255,255,0.45)' }}
                        >
                          {item.en}
                        </div>
                        <div
                          className="text-[11px] mt-0.5"
                          style={{ color: active ? ui.ivory : 'rgba(255,255,255,0.58)' }}
                        >
                          {item.zh}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Sound & Curated Holiday Soundtrack Selector */}
              <div
                className="pt-2.5 border-t space-y-2.5"
                style={{ borderColor: 'rgba(255, 255, 255, 0.07)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Volume2 size={12} style={{ color: ui.accent }} className="shrink-0" />
                    <span className="text-[11px] truncate" style={{ color: ui.ivory }}>
                      {audioName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (autoplayBlocked && isPlaying) onUnlockAudio();
                      else onTogglePlay();
                    }}
                    className="font-cinzel text-[9.5px] tracking-[0.2em] uppercase px-2.5 py-1 rounded-[2px] border transition-colors duration-200 cursor-pointer shrink-0"
                    style={{
                      borderColor: soundActive ? `${ui.accent}80` : 'rgba(255,255,255,0.16)',
                      color: soundActive ? ui.accent : ui.textSecondary,
                    }}
                  >
                    {soundActive ? 'Pause' : 'Play'}
                  </button>
                </div>

                {/* Built-in Curated Holiday Tracks */}
                <div
                  className="space-y-1"
                  role="radiogroup"
                  aria-label="圣诞背景配乐选择"
                >
                  {BUILTIN_SOUNDTRACKS.map((track) => {
                    const selected = !hasCustomAudio && activeTrackId === track.id;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-track-id={track.id}
                        onClick={() => onSelectTrack(track.id)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[2px] border text-left transition-all duration-200 cursor-pointer hover:bg-white/[0.04]"
                        style={{
                          borderColor: selected ? `${ui.accent}68` : 'rgba(255, 255, 255, 0.07)',
                          background: selected ? `${ui.accent}16` : 'transparent',
                        }}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-[11px] leading-tight truncate flex items-center gap-1.5"
                            style={{ color: selected ? ui.ivory : 'rgba(244,235,220,0.78)' }}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: selected ? ui.accent : 'rgba(255,255,255,0.2)',
                              }}
                            />
                            <span className="truncate">{track.titleZh}</span>
                          </div>
                          <div className="text-[9.5px] text-white/42 pl-3 mt-0.5 truncate">
                            {track.subtitleZh}
                          </div>
                        </div>
                        {selected && (
                          <span
                            className="font-cinzel text-[8px] tracking-[0.16em] uppercase shrink-0"
                            style={{ color: ui.accent }}
                          >
                            {soundActive ? 'Playing' : 'Selected'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={onAudioUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="flex-1 py-1.5 px-2.5 rounded-[2px] border text-[10.5px] tracking-wider flex items-center justify-center gap-1.5 transition-colors duration-200 hover:bg-white/[0.05] cursor-pointer"
                    style={{
                      borderColor: 'rgba(255, 255, 255, 0.14)',
                      color: ui.textSecondary,
                    }}
                  >
                    <Upload size={11} strokeWidth={1.6} />
                    <span>上传本地音乐</span>
                  </button>

                  {hasCustomAudio && (
                    <button
                      type="button"
                      onClick={onResetAudio}
                      className="py-1.5 px-2.5 rounded-[2px] border text-[10.5px] text-white/55 hover:text-white transition-colors duration-200 cursor-pointer shrink-0"
                      style={{ borderColor: 'rgba(255, 255, 255, 0.12)' }}
                    >
                      恢复默认
                    </button>
                  )}
                </div>

                <p className="text-[9px] text-white/32 tracking-wide leading-relaxed">
                  器乐配乐：Kevin MacLeod (Incompetech · CC BY 4.0)
                </p>
              </div>
            </section>

            {appearance.capabilities.supportsStarlightSettings && isStaticOutdoor && outdoorAtmosphere && onOutdoorAtmospherePatch ? (
              <>
                <div className="h-px" style={{ backgroundColor: ui.glassBorder }} />

                {/* 02 / ATMOSPHERE — 静谧雪夜动态氛围控制 */}
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between">
                    <span
                      className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                      style={{ color: ui.accent }}
                    >
                      02 / Atmosphere
                    </span>
                    <span className="text-[10.5px] tracking-[0.14em] text-white/45">雪夜氛围</span>
                  </div>

                  {/* Snowfall Density */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between text-[11px]">
                      <span className="text-white/75 tracking-wide">飘雪密度</span>
                      <span className="text-[10px] tracking-[0.14em]" style={{ color: ui.accent }}>
                        {outdoorAtmosphere.snowIntensity === 0
                          ? '雪夜初霁'
                          : outdoorAtmosphere.snowIntensity < 40
                            ? '零星细雪'
                            : outdoorAtmosphere.snowIntensity < 78
                              ? '轻盈飘雪'
                              : '冬夜密雪'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={outdoorAtmosphere.snowIntensity}
                      onChange={(e) =>
                        onOutdoorAtmospherePatch({ snowIntensity: Number(e.target.value) })
                      }
                      aria-label="飘雪密度"
                      className="editorial-range"
                      style={
                        {
                          '--range-accent': ui.accent,
                          '--range-pct': `${outdoorAtmosphere.snowIntensity}%`,
                          '--range-thumb-bg': config.bgColor,
                        } as CSSProperties
                      }
                    />
                  </div>

                  {/* Restrained Dynamic Effect Toggles */}
                  <div
                    className="pt-3 border-t grid grid-cols-3 gap-2"
                    style={{ borderColor: 'rgba(255, 255, 255, 0.07)' }}
                  >
                    {(
                      [
                        { key: 'aurora', en: 'Aurora', zh: '极光' },
                        { key: 'smoke', en: 'Chimney', zh: '炊烟' },
                        { key: 'treeGlow', en: 'Glow', zh: '灯火微光' },
                      ] as const
                    ).map((item) => {
                      const active = outdoorAtmosphere[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => onOutdoorAtmospherePatch({ [item.key]: !active })}
                          className="py-2 px-2 rounded-[2px] border text-left transition-all duration-200 cursor-pointer"
                          style={{
                            borderColor: active
                              ? `${ui.accent}78`
                              : 'rgba(255, 255, 255, 0.12)',
                            background: active ? `${ui.accent}14` : 'transparent',
                          }}
                        >
                          <div
                            className="font-cinzel text-[8px] tracking-[0.16em] uppercase"
                            style={{ color: active ? ui.accent : 'rgba(255,255,255,0.42)' }}
                          >
                            {item.en}
                          </div>
                          <div
                            className="text-[10.5px] mt-0.5 truncate"
                            style={{ color: active ? ui.ivory : 'rgba(255,255,255,0.52)' }}
                          >
                            {item.zh}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Quiet Snow Night Guide */}
                <div
                  className="pt-4 border-t text-[10px] leading-[1.7] text-white/45 space-y-0.5"
                  style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                >
                  <div
                    className="font-cinzel text-[8.5px] tracking-[0.26em] uppercase mb-1"
                    style={{ color: ui.accent }}
                  >
                    Notes
                  </div>
                  <div>轻点夜空触发雪花微光 · 点击 Bloom 唤醒拍立得回忆相册</div>
                  <div>支持手势张掌（绽放）/ 握拳（归静）/ 捏合（选中回忆）/ 单指（星雪光尾）</div>
                </div>
              </>
            ) : appearance.capabilities.supportsStarlightSettings ? (
              <>
                <div className="h-px" style={{ backgroundColor: ui.glassBorder }} />

                {/* 02 / STARLIGHT — 星光微尘 */}
                <section className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span
                      className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                      style={{ color: ui.accent }}
                    >
                      02 / Starlight
                    </span>
                    <span className="text-[10.5px] tracking-[0.14em] text-white/45">星光微尘</span>
                  </div>

                  <EditorialRange
                    label="粒子密度"
                    value={config.particleCount}
                    min={1000}
                    max={8000}
                    step={400}
                    accent={ui.accent}
                    thumbBg={config.bgColor}
                    onChange={(val) => onConfigPatch({ particleCount: val })}
                  />
                </section>

                <div className="h-px" style={{ backgroundColor: ui.glassBorder }} />

                {/* 03 / DECORATION — 装饰布置 */}
                <section className="space-y-3.5">
                  <div className="flex items-baseline justify-between">
                    <span
                      className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                      style={{ color: ui.accent }}
                    >
                      03 / Decoration
                    </span>
                    <span className="text-[10.5px] tracking-[0.14em] text-white/45">装饰布置</span>
                  </div>

                  <EditorialRange
                    label="礼盒数量"
                    value={config.boxCount}
                    min={0}
                    max={240}
                    step={8}
                    accent={ui.accent}
                    thumbBg={config.bgColor}
                    onChange={(val) => onConfigPatch({ boxCount: val })}
                  />

                  <EditorialRange
                    label="铃铛与星饰数量"
                    value={config.bellCount}
                    min={0}
                    max={280}
                    step={8}
                    accent={ui.accent}
                    thumbBg={config.bgColor}
                    onChange={(val) => onConfigPatch({ bellCount: val })}
                  />
                </section>

                <div className="h-px" style={{ backgroundColor: ui.glassBorder }} />

                {/* 04 / CUSTOMIZATION — 自定义颜色 */}
                <section className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span
                      className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                      style={{ color: ui.accent }}
                    >
                      04 / Customization
                    </span>
                    <span className="text-[10.5px] tracking-[0.14em] text-white/45">自定义颜色</span>
                  </div>

                  <div className="grid grid-cols-3 gap-x-2.5 gap-y-3">
                    <EditorialSwatch
                      label="主光色"
                      value={config.particleColor1}
                      borderColor={ui.glassBorder}
                      onChange={(v) => onConfigPatch({ particleColor1: v })}
                    />
                    <EditorialSwatch
                      label="高光点缀"
                      value={config.particleColor2}
                      borderColor={ui.glassBorder}
                      onChange={(v) => onConfigPatch({ particleColor2: v })}
                    />
                    <EditorialSwatch
                      label="星饰彩球"
                      value={config.bellColor}
                      borderColor={ui.glassBorder}
                      onChange={(v) => onConfigPatch({ bellColor: v })}
                    />
                    <EditorialSwatch
                      label="礼盒 A"
                      value={config.boxColor1}
                      borderColor={ui.glassBorder}
                      onChange={(v) => onConfigPatch({ boxColor1: v })}
                    />
                    <EditorialSwatch
                      label="礼盒 B"
                      value={config.boxColor2}
                      borderColor={ui.glassBorder}
                      onChange={(v) => onConfigPatch({ boxColor2: v })}
                    />
                    <EditorialSwatch
                      label="丝带"
                      value={config.ribbonColor}
                      borderColor={ui.glassBorder}
                      onChange={(v) => onConfigPatch({ ribbonColor: v })}
                    />
                  </div>
                </section>

                {/* Quiet Atelier Guide */}
                <div
                  className="pt-4 border-t text-[10px] leading-[1.7] text-white/45 space-y-0.5"
                  style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                >
                  <div
                    className="font-cinzel text-[8.5px] tracking-[0.26em] uppercase mb-1"
                    style={{ color: ui.accent }}
                  >
                    Notes
                  </div>
                  <div>拖拽旋转视角 · 滚轮 / 双指缩放 · 轻点夜空触发雪花光尾</div>
                  <div>点击 3D 拍立得居中预览 · 手势支持单指 / 张掌 / 握拳 / 移动 / 捏合</div>
                </div>
              </>
            ) : (
              <>
                <div className="h-px" style={{ backgroundColor: ui.glassBorder }} />

                {/* 02 / CABIN AMBIENCE — 复古小屋动态氛围控制（Luxury Editorial 杂志风） */}
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between">
                    <span
                      className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                      style={{ color: ui.accent }}
                    >
                      02 / Ambience
                    </span>
                    <span className="text-[10.5px] tracking-[0.14em] text-white/45">小屋氛围</span>
                  </div>

                  {/* A. Hearth Fire Intensity */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between text-[11px]">
                      <span className="text-white/75 tracking-wide">壁炉炉火</span>
                      <span className="text-[10px] tracking-[0.14em]" style={{ color: ui.accent }}>
                        {cabinAmbience.fireIntensity <= 8
                          ? '暗红余烬'
                          : cabinAmbience.fireIntensity < 45
                            ? '柔和轻燃'
                            : cabinAmbience.fireIntensity < 78
                              ? '温暖火光'
                              : '炉火旺盛'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={cabinAmbience.fireIntensity}
                      onChange={(e) =>
                        onCabinAmbiencePatch({ fireIntensity: Number(e.target.value) })
                      }
                      aria-label="壁炉炉火强度"
                      className="editorial-range"
                      style={
                        {
                          '--range-accent': ui.accent,
                          '--range-pct': `${cabinAmbience.fireIntensity}%`,
                          '--range-thumb-bg': config.bgColor,
                        } as CSSProperties
                      }
                    />
                  </div>

                  {/* B. Christmas Tree Fairy Lights: Mode + Brightness */}
                  <div
                    className="pt-3 border-t space-y-2.5"
                    style={{ borderColor: 'rgba(255, 255, 255, 0.07)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-white/75 tracking-wide">圣诞灯串</span>
                      <div className="inline-flex rounded-[2px] border overflow-hidden" style={{ borderColor: 'rgba(255,255,255,0.12)' }}>
                        {(
                          [
                            { id: 'twinkle', label: '缓慢闪烁' },
                            { id: 'steady', label: '温暖常亮' },
                          ] as const
                        ).map((m) => {
                          const active = cabinAmbience.treeLightsMode === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onCabinAmbiencePatch({ treeLightsMode: m.id })}
                              className="px-2.5 py-0.5 text-[10px] tracking-wider transition-colors duration-200 cursor-pointer"
                              style={{
                                backgroundColor: active ? `${ui.accent}24` : 'transparent',
                                color: active ? ui.ivory : 'rgba(255,255,255,0.52)',
                              }}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between text-[10.5px]">
                        <span className="text-white/50 tracking-wide">灯串亮度</span>
                        <span className="font-mono text-[10px] tabular-nums opacity-70">
                          {cabinAmbience.treeLightBrightness}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={2}
                        value={cabinAmbience.treeLightBrightness}
                        onChange={(e) =>
                          onCabinAmbiencePatch({ treeLightBrightness: Number(e.target.value) })
                        }
                        aria-label="圣诞灯串亮度"
                        className="editorial-range"
                        style={
                          {
                            '--range-accent': ui.accent,
                            '--range-pct': `${cabinAmbience.treeLightBrightness}%`,
                            '--range-thumb-bg': config.bgColor,
                          } as CSSProperties
                        }
                      />
                    </div>
                  </div>

                  {/* C. Outdoor Winter Window Vista + Snowfall Intensity */}
                  <div
                    className="pt-3 border-t space-y-2.5"
                    style={{ borderColor: 'rgba(255, 255, 255, 0.07)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-white/75 tracking-wide">窗外冬夜</span>
                      <div className="inline-flex rounded-[2px] border overflow-hidden" style={{ borderColor: 'rgba(255,255,255,0.12)' }}>
                        {(
                          [
                            { id: 'classic-moon', label: '经典月夜' },
                            { id: 'aurora-night', label: '极光冬夜' },
                          ] as const
                        ).map((v) => {
                          const active = cabinAmbience.windowBackdrop === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => onCabinAmbiencePatch({ windowBackdrop: v.id })}
                              className="px-2.5 py-0.5 text-[10px] tracking-wider transition-colors duration-200 cursor-pointer"
                              style={{
                                backgroundColor: active ? `${ui.accent}24` : 'transparent',
                                color: active ? ui.ivory : 'rgba(255,255,255,0.52)',
                              }}
                            >
                              {v.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between text-[10.5px]">
                        <span className="text-white/50 tracking-wide">窗外降雪</span>
                        <span className="text-[10px] tracking-[0.14em]" style={{ color: ui.accent }}>
                          {cabinAmbience.snowIntensity === 0
                            ? '雪夜初霁'
                            : cabinAmbience.snowIntensity < 40
                              ? '零星微雪'
                              : cabinAmbience.snowIntensity < 75
                                ? '细雪轻飘'
                                : '冬夜密雪'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={2}
                        value={cabinAmbience.snowIntensity}
                        onChange={(e) =>
                          onCabinAmbiencePatch({ snowIntensity: Number(e.target.value) })
                        }
                        aria-label="窗外降雪强度"
                        className="editorial-range"
                        style={
                          {
                            '--range-accent': ui.accent,
                            '--range-pct': `${cabinAmbience.snowIntensity}%`,
                            '--range-thumb-bg': config.bgColor,
                          } as CSSProperties
                        }
                      />
                    </div>
                  </div>

                  {/* D. Independent Fireplace Crackling Wood Sound + Volume */}
                  <div
                    className="pt-3 border-t space-y-2"
                    style={{ borderColor: 'rgba(255, 255, 255, 0.07)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-white/75 tracking-wide">木柴燃烧环境音</div>
                        <div className="text-[9.5px] text-white/40 mt-0.5">独立开关 · 可与音乐叠听</div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onCabinAmbiencePatch({
                            fireAmbienceEnabled: !cabinAmbience.fireAmbienceEnabled,
                          })
                        }
                        className="font-cinzel text-[9.5px] tracking-[0.2em] uppercase px-2.5 py-1 rounded-[2px] border transition-colors duration-200 cursor-pointer shrink-0"
                        style={{
                          borderColor: cabinAmbience.fireAmbienceEnabled
                            ? `${ui.accent}88`
                            : 'rgba(255,255,255,0.16)',
                          backgroundColor: cabinAmbience.fireAmbienceEnabled
                            ? `${ui.accent}1c`
                            : 'transparent',
                          color: cabinAmbience.fireAmbienceEnabled ? ui.ivory : ui.textSecondary,
                        }}
                      >
                        {cabinAmbience.fireAmbienceEnabled ? 'On' : 'Off'}
                      </button>
                    </div>
                    {cabinAmbience.fireAmbienceEnabled && (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-baseline justify-between text-[10.5px]">
                          <span className="text-white/50 tracking-wide">环境音量</span>
                          <span className="font-mono text-[10px] tabular-nums opacity-70">
                            {cabinAmbience.fireAmbienceVolume}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={2}
                          value={cabinAmbience.fireAmbienceVolume}
                          onChange={(e) =>
                            onCabinAmbiencePatch({ fireAmbienceVolume: Number(e.target.value) })
                          }
                          aria-label="壁炉环境音音量"
                          className="editorial-range"
                          style={
                            {
                              '--range-accent': ui.accent,
                              '--range-pct': `${cabinAmbience.fireAmbienceVolume}%`,
                              '--range-thumb-bg': config.bgColor,
                            } as CSSProperties
                          }
                        />
                      </div>
                    )}
                  </div>

                  {/* E. Subtle Spatial Toggles: Desk Lamp & 2.5D Parallax */}
                  <div
                    className="pt-3 border-t grid grid-cols-2 gap-2"
                    style={{ borderColor: 'rgba(255, 255, 255, 0.07)' }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onCabinAmbiencePatch({ deskLampOn: !cabinAmbience.deskLampOn })
                      }
                      className="py-1.5 px-2.5 rounded-[2px] border text-left transition-all duration-200 cursor-pointer"
                      style={{
                        borderColor: cabinAmbience.deskLampOn
                          ? `${ui.accent}78`
                          : 'rgba(255, 255, 255, 0.12)',
                        background: cabinAmbience.deskLampOn ? `${ui.accent}14` : 'transparent',
                      }}
                    >
                      <div
                        className="font-cinzel text-[8.5px] tracking-[0.18em] uppercase"
                        style={{ color: ui.accent }}
                      >
                        Desk Lamp
                      </div>
                      <div className="text-[11px] mt-0.5" style={{ color: ui.ivory }}>
                        {cabinAmbience.deskLampOn ? '书桌台灯 · 开' : '书桌台灯 · 关'}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onCabinAmbiencePatch({
                          parallaxEnabled: !cabinAmbience.parallaxEnabled,
                        })
                      }
                      className="py-1.5 px-2.5 rounded-[2px] border text-left transition-all duration-200 cursor-pointer"
                      style={{
                        borderColor: cabinAmbience.parallaxEnabled
                          ? `${ui.accent}78`
                          : 'rgba(255, 255, 255, 0.12)',
                        background: cabinAmbience.parallaxEnabled ? `${ui.accent}14` : 'transparent',
                      }}
                    >
                      <div
                        className="font-cinzel text-[8.5px] tracking-[0.18em] uppercase"
                        style={{ color: ui.accent }}
                      >
                        Depth
                      </div>
                      <div className="text-[11px] mt-0.5" style={{ color: ui.ivory }}>
                        {cabinAmbience.parallaxEnabled ? '微视差 · 开' : '微视差 · 关'}
                      </div>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onResetCabinView}
                    className="w-full py-1.5 px-3 rounded-[2px] border text-[10.5px] tracking-wider flex items-center justify-center gap-1.5 transition-colors duration-200 hover:bg-white/[0.05] cursor-pointer"
                    style={{
                      borderColor: 'rgba(255, 255, 255, 0.12)',
                      color: ui.textSecondary,
                    }}
                  >
                    <RotateCcw size={11} strokeWidth={1.6} />
                    <span>恢复小屋默认视角</span>
                  </button>
                </section>

                {/* Cabin Exploration Guide */}
                <div
                  className="pt-4 border-t text-[10px] leading-[1.7] text-white/45 space-y-0.5"
                  style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                >
                  <div
                    className="font-cinzel text-[8.5px] tracking-[0.26em] uppercase mb-1"
                    style={{ color: ui.accent }}
                  >
                    Notes
                  </div>
                  <div>点击树下礼盒拆礼物 · 轻触壁炉圣诞袜读祝福签 · 点击书桌信件启封长信</div>
                  <div>点击底部 Explore 切换视角或开启热点提示 · 随时写下并收藏圣诞心愿</div>
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      {/* =====================================================================
          01 / COLLECTION — ALBUM PANEL (Editorial Sheet / Floating Card)
         ===================================================================== */}
      {activePanel === 'album' && (
        <aside
          className={`fixed z-40 pointer-events-auto ${isVintageCabin ? 'sm:backdrop-blur-2xl' : 'backdrop-blur-2xl'} shadow-[0_28px_70px_rgba(0,0,0,0.62)] overflow-y-auto custom-scrollbar
            bottom-0 inset-x-0 max-h-[72dvh] rounded-t-xl border-t px-5 pt-5 pb-[max(1.4rem,env(safe-area-inset-bottom))] animate-editorial-sheet
            sm:bottom-24 sm:left-1/2 sm:-translate-x-1/2 sm:w-[400px] sm:max-w-[calc(100vw-2rem)] sm:rounded-[3px] sm:border sm:p-5 sm:animate-editorial-panel`}
          style={{
            background: isVintageCabin ? 'rgba(20, 14, 10, 0.90)' : ui.glassBg,
            borderColor: ui.glassBorder,
          }}
        >
          <div
            className="flex justify-between items-start pb-3.5 mb-3.5 border-b"
            style={{ borderColor: ui.glassBorder }}
          >
            <div>
              <div
                className="font-cinzel text-[9.5px] tracking-[0.26em] uppercase"
                style={{ color: ui.accent }}
              >
                01 / Collection · {String(photos.length).padStart(2, '0')}
              </div>
              <h2
                className="font-editorial italic text-[22px] leading-tight mt-0.5 font-normal"
                style={{ color: ui.ivory }}
              >
                Memories
                <span className="not-italic text-xs font-normal ml-2 opacity-60">拍立得相册</span>
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('none')}
              className="p-1 text-white/45 hover:text-white transition-colors duration-200 cursor-pointer"
              aria-label="关闭相册面板"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 max-h-56 overflow-y-auto custom-scrollbar mb-3.5 pr-0.5">
            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={onPhotoUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="aspect-square flex flex-col items-center justify-center gap-1 border border-dashed rounded-[2px] transition-colors duration-200 hover:bg-white/[0.04] cursor-pointer"
              style={{
                borderColor: `${ui.accent}55`,
                color: ui.textSecondary,
              }}
              title="上传本地照片"
            >
              <Plus size={14} strokeWidth={1.5} />
              <span className="text-[9.5px] tracking-wider">添加</span>
            </button>

            {photos.map((photo) => {
              const active = focusedPhotoId === photo.id;
              return (
                <div
                  key={photo.id}
                  className="relative group aspect-square rounded-[2px] overflow-hidden border transition-all duration-200 cursor-pointer"
                  style={{
                    borderColor: active ? ui.accent : 'rgba(255, 255, 255, 0.14)',
                  }}
                  onClick={() => onSelectPhoto(active ? null : photo.id)}
                  title={`点击预览：${photo.caption}`}
                >
                  <img
                    src={photo.url}
                    alt={photo.caption}
                    className="w-full h-full object-cover opacity-85 group-hover:opacity-100 group-hover:scale-[1.04] transition-all duration-300"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemovePhoto(photo);
                    }}
                    className="absolute top-1 right-1 p-1 rounded-[2px] opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200 cursor-pointer"
                    style={{ background: 'rgba(5, 9, 19, 0.8)', color: '#e996a4' }}
                    title="删除此照片"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
              );
            })}
          </div>

          {hasRemovedDefaults && (
            <button
              type="button"
              onClick={onRestoreDefaultPhotos}
              className="w-full mb-2.5 py-1.5 rounded-[2px] text-[10.5px] tracking-wider flex items-center justify-center gap-1.5 border transition-colors duration-200 hover:bg-white/[0.04] cursor-pointer"
              style={{
                borderColor: 'rgba(255, 255, 255, 0.14)',
                color: ui.textSecondary,
              }}
            >
              <RotateCcw size={11} strokeWidth={1.6} />
              恢复内置明信片
            </button>
          )}

          <p className="text-[10px] leading-relaxed text-center text-white/40 tracking-wide">
            照片仅保存在当前浏览器本地 · 点击缩略图或 3D 相框居中浏览
          </p>
        </aside>
      )}

      {/* =====================================================================
          HAND TRACKING RETICLE (ref-positioned directly for zero re-renders)
         ===================================================================== */}
      <div
        ref={cursorRef}
        className="fixed pointer-events-none z-30 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150"
        style={{ left: '50%', top: '50%', opacity: 0 }}
      >
        <div
          className={`relative flex items-center justify-center transition-all duration-200 ${
            gesture === 'PINCH' ? 'w-10 h-10' : gesture === 'OPEN' ? 'w-13 h-13' : 'w-7 h-7'
          }`}
        >
          <div
            className={`absolute inset-0 border rounded-full opacity-70 ${
              gesture === 'OPEN' ? 'border-dashed animate-spin-slow' : ''
            }`}
            style={{
              borderColor: gesture === 'PINCH' ? '#e58a99' : accent,
            }}
          />
          <div className="w-1 h-1 rounded-full" style={{ backgroundColor: ui.ivory }} />
        </div>
      </div>

      {/* =====================================================================
          BOTTOM EDITORIAL FOOTER: On-Demand Strips + Magazine Footer Dock
         ===================================================================== */}
      <footer
        className={`flex flex-col items-center gap-3 w-full transition-all duration-700 ${
          isOutdoorBench ? 'opacity-0 translate-y-3 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
        aria-hidden={isOutdoorBench}
      >
        {/* On-Demand: Autoplay Blocked Audio Unlock Prompt */}
        {autoplayBlocked && isPlaying && (
          <button
            type="button"
            onClick={onUnlockAudio}
            className={`pointer-events-auto px-4 py-1.5 rounded-[2px] border ${isVintageCabin ? 'sm:backdrop-blur-xl' : 'backdrop-blur-xl'} flex items-center gap-2 text-[10.5px] tracking-[0.14em] transition-colors duration-200 hover:bg-white/[0.06] cursor-pointer animate-editorial-panel`}
            style={{
              background: isVintageCabin ? 'rgba(20, 14, 10, 0.88)' : ui.glassBg,
              borderColor: ui.glassBorder,
              color: ui.ivory,
            }}
          >
            <Volume2 size={12} style={{ color: ui.accent }} />
            <span className="font-cinzel text-[9.5px] tracking-[0.2em] uppercase opacity-70">
              Sound
            </span>
            <span className="opacity-30">·</span>
            <span>轻触开启圣诞音乐</span>
          </button>
        )}

        {/* On-Demand: Gesture Live Status (ONLY visible when hand tracking is enabled) */}
        {handTrackingEnabled && !focusedPhoto && (
          <div
            className="px-3.5 py-1 rounded-[2px] border backdrop-blur-xl flex items-center gap-2 text-[10px] tracking-[0.16em] animate-editorial-panel"
            style={{
              background: ui.glassBg,
              borderColor: ui.glassBorder,
              color: ui.textSecondary,
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor:
                  gesture === 'PINCH'
                    ? '#e58a99'
                    : gesture === 'OPEN' || gesture === 'POINT'
                      ? ui.accent
                      : isHandPresent
                        ? '#89d4b2'
                        : 'rgba(255,255,255,0.35)',
              }}
            />
            <span className="font-cinzel text-[9px] tracking-[0.2em]">{gestureStatusText}</span>
          </div>
        )}

        {/* On-Demand: Focused Polaroid Editorial Navigation Bar */}
        {focusedPhoto && (
          <div
            className="pointer-events-auto flex items-center gap-2.5 sm:gap-3.5 px-3.5 sm:px-4 py-1.5 rounded-[2px] border backdrop-blur-2xl shadow-2xl animate-editorial-panel"
            style={{
              background: ui.glassBg,
              borderColor: ui.glassBorder,
            }}
          >
            <button
              type="button"
              onClick={() => stepPhoto(-1)}
              className="p-1 text-white/65 hover:text-white transition-colors duration-200 cursor-pointer"
              title="上一张"
              aria-label="上一张照片"
            >
              <ChevronLeft size={14} strokeWidth={1.6} />
            </button>
            <span
              className="font-editorial italic text-[15px] sm:text-base max-w-[140px] sm:max-w-[200px] truncate"
              style={{ color: ui.ivory }}
            >
              {focusedPhoto.caption}
            </span>
            <span className="font-cinzel text-[9.5px] tracking-[0.18em] text-white/45 tabular-nums">
              {String(focusedIndex + 1).padStart(2, '0')} / {String(photos.length).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => stepPhoto(1)}
              className="p-1 text-white/65 hover:text-white transition-colors duration-200 cursor-pointer"
              title="下一张"
              aria-label="下一张照片"
            >
              <ChevronRight size={14} strokeWidth={1.6} />
            </button>
            <span className="w-px h-3.5 bg-white/15" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onSelectPhoto(null)}
              className="font-cinzel text-[9px] tracking-[0.22em] uppercase text-white/60 hover:text-white transition-colors duration-200 px-1 cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {/* On-Demand: Vintage Cabin Editorial Viewpoint & Hotspot Switcher */}
        {isVintageCabin && exploreBarOpen && !focusedPhoto && (
          <div
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 rounded-[2px] border sm:backdrop-blur-2xl shadow-2xl animate-editorial-panel"
            style={{
              background: 'rgba(20, 14, 10, 0.88)',
              borderColor: ui.glassBorder,
            }}
            role="tablist"
            aria-label="小屋探索视角"
          >
            {(
              [
                { id: 'overview', en: 'Overview', zh: '全景' },
                { id: 'tree', en: 'Tree', zh: '圣诞树' },
                { id: 'fireplace', en: 'Fireplace', zh: '壁炉' },
                { id: 'memories', en: 'Memories', zh: '书房雪景' },
              ] as const
            ).map((v) => {
              const active = cabinView === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSelectCabinView(v.id)}
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-[2px] border text-[11px] sm:text-[10.5px] transition-all duration-200 cursor-pointer"
                  style={{
                    borderColor: active ? `${ui.accent}66` : 'transparent',
                    background: active ? `${ui.accent}1c` : 'transparent',
                    color: active ? ui.ivory : ui.textSecondary,
                  }}
                >
                  <span
                    className="font-cinzel text-[8.5px] tracking-[0.16em] uppercase hidden sm:inline"
                    style={{ color: active ? ui.accent : 'rgba(244,235,220,0.48)' }}
                  >
                    {v.en}
                  </span>
                  <span className="tracking-wider">{v.zh}</span>
                </button>
              );
            })}

            {onToggleCabinHotspots && (
              <>
                <span className="w-px h-3.5 bg-white/10 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  onClick={onToggleCabinHotspots}
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-[2px] border text-[11px] sm:text-[10.5px] transition-all duration-200 cursor-pointer"
                  style={{
                    borderColor: showCabinHotspots ? `${ui.accent}66` : 'transparent',
                    background: showCabinHotspots ? `${ui.accent}1c` : 'transparent',
                    color: showCabinHotspots ? ui.ivory : ui.textSecondary,
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rotate-45 border"
                    style={{
                      borderColor: showCabinHotspots ? ui.ivory : ui.accent,
                      backgroundColor: showCabinHotspots ? ui.accent : 'transparent',
                    }}
                  />
                  <span className="tracking-wider">物件提示</span>
                </button>
              </>
            )}

            {atticUnlocked && onEnterAttic && (
              <>
                <span className="w-px h-3.5 bg-white/10 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  data-enter-attic-explore="true"
                  onClick={() => {
                    setExploreBarOpen(false);
                    onEnterAttic();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-[2px] border text-[11px] sm:text-[10.5px] transition-all duration-200 cursor-pointer hover:bg-white/[0.06]"
                  style={{
                    borderColor: `${ui.accent}52`,
                    background: `${ui.accent}14`,
                    color: ui.ivory,
                  }}
                >
                  <KeyRound size={11.5} strokeWidth={1.65} style={{ color: ui.accent }} />
                  <span className="tracking-wider">上阁楼</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Luxury Magazine Footer Dock: Extending Hairlines + 3 Editorial Action Zones */}
        <nav
          aria-label="底部主交互栏"
          className="w-full max-w-4xl flex items-center justify-center gap-3 sm:gap-6 md:gap-9 drop-shadow-[0_2px_12px_rgba(0,0,0,0.72)]"
          style={navAccentVar}
        >
          {/* Left Extending Decorative Hairline */}
          <div
            className="hidden sm:block flex-1 h-px"
            style={{
              background: `linear-gradient(to left, ${ui.accent}${isVintageCabin ? '24' : '42'}, transparent)`,
            }}
            aria-hidden="true"
          />

          <div
            className={`${isOutdoorBench ? 'pointer-events-none' : 'pointer-events-auto'} flex items-center justify-center max-w-full`}
          >
            {/* Zone 1: 01 / COLLECTION */}
            <button
              type="button"
              onClick={() => {
                if (isVintageCabin && onOpenCabinAlbum) {
                  setActivePanel('none');
                  onOpenCabinAlbum();
                } else {
                  togglePanel('album');
                }
              }}
              data-active={
                isVintageCabin ? cabinInteraction?.kind === 'album' : activePanel === 'album'
              }
              className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-2 sm:px-5 py-1.5 sm:py-1 transition-all duration-250 cursor-pointer active:opacity-75"
            >
              <span
                className="font-cinzel text-[7px] sm:text-[9px] tracking-[0.08em] sm:tracking-[0.22em] uppercase whitespace-nowrap transition-colors duration-250"
                style={{
                  color:
                    (isVintageCabin ? cabinInteraction?.kind === 'album' : activePanel === 'album')
                      ? ui.accent
                      : isVintageCabin
                        ? 'rgba(244,235,220,0.58)'
                        : 'rgba(240,236,228,0.72)',
                  textShadow: isVintageCabin ? undefined : '0 1px 10px rgba(3,8,20,0.92)',
                }}
              >
                <span className="sm:hidden">Album</span>
                <span className="hidden sm:inline">01 / Collection</span>
              </span>
              <span
                className="mt-1 inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[13px] tracking-[0.06em] sm:tracking-[0.12em] whitespace-nowrap transition-colors duration-250 group-hover:text-white"
                style={{
                  color:
                    (isVintageCabin ? cabinInteraction?.kind === 'album' : activePanel === 'album')
                      ? ui.ivory
                      : isVintageCabin
                        ? ui.textSecondary
                        : 'rgba(248,244,236,0.92)',
                  textShadow: isVintageCabin ? undefined : '0 1px 10px rgba(3,8,20,0.92)',
                }}
              >
                <ImageIcon size={12} strokeWidth={1.4} style={{ color: ui.accent }} />
                <span>相册</span>
                <span className="font-cinzel text-[9.5px] sm:text-[10px] opacity-65 tabular-nums">
                  {String(photos.length).padStart(2, '0')}
                </span>
              </span>
            </button>

            <span
              className="w-px h-6 sm:h-7 shrink-0"
              style={{ backgroundColor: isVintageCabin ? 'rgba(232,220,196,0.14)' : ui.glassBorder }}
              aria-hidden="true"
            />

            {isVintageCabin ? (
              <>
                {/* Vintage Noel Center Action: Explore Viewpoints (Tree / Fireplace / Memories + Hints) */}
                <button
                  type="button"
                  onClick={() => setExploreBarOpen((open) => !open)}
                  data-active={exploreBarOpen}
                  className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-2.5 sm:px-7 py-1.5 sm:py-1 transition-all duration-300 cursor-pointer active:opacity-75"
                >
                  <span
                    className="font-cinzel text-[7.5px] sm:text-[9px] tracking-[0.14em] sm:tracking-[0.24em] uppercase whitespace-nowrap transition-colors duration-300"
                    style={{ color: ui.accent }}
                  >
                    {exploreBarOpen ? 'Select View' : 'Cabin View'}
                  </span>
                  <span className="mt-0.5 inline-flex items-baseline gap-1 sm:gap-2 whitespace-nowrap">
                    <Compass
                      size={11.5}
                      strokeWidth={1.5}
                      style={{ color: ui.accent }}
                      className="self-center"
                    />
                    <span
                      className="font-editorial italic text-[18px] sm:text-[23px] leading-none font-normal tracking-[0.03em] transition-colors duration-300"
                      style={{ color: ui.ivory }}
                    >
                      Explore
                    </span>
                    <span
                      className="hidden md:inline text-[11px] tracking-[0.14em] transition-colors duration-300"
                      style={{ color: ui.textSecondary }}
                    >
                      探索小屋
                    </span>
                  </span>
                </button>

                <span
                  className="w-px h-6 sm:h-7 shrink-0"
                  style={{ backgroundColor: 'rgba(232,220,196,0.14)' }}
                  aria-hidden="true"
                />

                {/* Vintage Noel Zone 3: 02 / WISHES */}
                <button
                  type="button"
                  onClick={() => {
                    setActivePanel('none');
                    onOpenCabinWishes?.();
                  }}
                  data-active={cabinInteraction?.kind === 'wishes'}
                  className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-2 sm:px-5 py-1.5 sm:py-1 transition-all duration-250 cursor-pointer active:opacity-75"
                >
                  <span
                    className="font-cinzel text-[7px] sm:text-[9px] tracking-[0.08em] sm:tracking-[0.22em] uppercase whitespace-nowrap transition-colors duration-250"
                    style={{
                      color:
                        cabinInteraction?.kind === 'wishes'
                          ? ui.accent
                          : 'rgba(244,235,220,0.58)',
                    }}
                  >
                    <span className="sm:hidden">Wishes</span>
                    <span className="hidden sm:inline">02 / Wishes</span>
                  </span>
                  <span
                    className="mt-1 inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[13px] tracking-[0.06em] sm:tracking-[0.12em] whitespace-nowrap transition-colors duration-250 group-hover:text-white"
                    style={{
                      color: cabinInteraction?.kind === 'wishes' ? ui.ivory : ui.textSecondary,
                    }}
                  >
                    <Sparkles size={11.5} strokeWidth={1.4} style={{ color: ui.accent }} />
                    <span>心愿</span>
                    <span className="font-cinzel text-[9.5px] sm:text-[10px] opacity-65 tabular-nums">
                      {String(wishCount).padStart(2, '0')}
                    </span>
                  </span>
                </button>

                <span
                  className="w-px h-6 sm:h-7 shrink-0"
                  style={{ backgroundColor: 'rgba(232,220,196,0.14)' }}
                  aria-hidden="true"
                />

                {/* Vintage Noel Zone 4: 03 / AMBIENCE */}
                <button
                  type="button"
                  onClick={() => togglePanel('settings')}
                  data-active={activePanel === 'settings'}
                  className="editorial-link group flex flex-col items-center justify-center min-h-[44px] px-2 sm:px-5 py-1.5 sm:py-1 transition-all duration-250 cursor-pointer active:opacity-75"
                >
                  <span
                    className="font-cinzel text-[7px] sm:text-[9px] tracking-[0.08em] sm:tracking-[0.22em] uppercase whitespace-nowrap transition-colors duration-250"
                    style={{
                      color: activePanel === 'settings' ? ui.accent : 'rgba(244,235,220,0.58)',
                    }}
                  >
                    <span className="sm:hidden">Ambience</span>
                    <span className="hidden sm:inline">03 / Ambience</span>
                  </span>
                  <span
                    className="mt-1 inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[13px] tracking-[0.06em] sm:tracking-[0.12em] whitespace-nowrap transition-colors duration-250 group-hover:text-white"
                    style={{
                      color: activePanel === 'settings' ? ui.ivory : ui.textSecondary,
                    }}
                  >
                    <Flame size={12} strokeWidth={1.4} style={{ color: ui.accent }} />
                    <span>氛围</span>
                  </span>
                </button>
              </>
            ) : (
              <>
                {/* Zone 2: FEATURED ACTION — ✧ Bloom / Gather (Midnight Glow & Memory Galaxy) */}
                <button
                  type="button"
                  onClick={onToggleBloom}
                  data-active={isBloomed}
                  className="editorial-link group flex flex-col items-center px-3 sm:px-8 py-1 transition-all duration-300 cursor-pointer active:opacity-75"
                >
                  <span
                    className="font-cinzel text-[7.5px] sm:text-[9px] tracking-[0.16em] sm:tracking-[0.26em] uppercase whitespace-nowrap transition-colors duration-300"
                    style={{ color: ui.accent, textShadow: '0 1px 10px rgba(3,8,20,0.92)' }}
                  >
                    Featured Action
                  </span>
                  <span
                    className="mt-0.5 inline-flex items-baseline gap-1 sm:gap-2 whitespace-nowrap"
                    style={{ textShadow: '0 2px 14px rgba(3,8,20,0.92)' }}
                  >
                    <span
                      className="text-[11px] sm:text-[13px] transition-transform duration-300 group-hover:rotate-45"
                      style={{ color: ui.accent }}
                      aria-hidden="true"
                    >
                      ✧
                    </span>
                    <span
                      className="font-editorial italic text-[19px] sm:text-[25px] leading-none font-normal tracking-[0.03em] transition-colors duration-300"
                      style={{ color: ui.ivory }}
                    >
                      {isBloomed ? 'Gather' : 'Bloom'}
                    </span>
                    <span
                      className="hidden sm:inline text-[11px] tracking-[0.14em] transition-colors duration-300"
                      style={{ color: isBloomed ? ui.accent : 'rgba(245,240,232,0.88)' }}
                    >
                      {isBloomed ? '聚拢星光' : '星光绽放'}
                    </span>
                  </span>
                </button>

                <span
                  className="w-px h-7 sm:h-8 shrink-0"
                  style={{ backgroundColor: ui.glassBorder }}
                  aria-hidden="true"
                />

                {/* Zone 3: 02 / INTERACTION */}
                <button
                  type="button"
                  onClick={onToggleHandTracking}
                  data-active={handTrackingEnabled}
                  className="editorial-link group flex flex-col items-center px-2.5 sm:px-6 py-1 transition-all duration-250 cursor-pointer active:opacity-75"
                >
                  <span
                    className="font-cinzel text-[7.5px] sm:text-[9px] tracking-[0.14em] sm:tracking-[0.24em] uppercase whitespace-nowrap transition-colors duration-250 inline-flex items-center gap-1"
                    style={{
                      color: handTrackingEnabled ? ui.accent : 'rgba(240,236,228,0.72)',
                      textShadow: '0 1px 10px rgba(3,8,20,0.92)',
                    }}
                  >
                    {handTrackingEnabled && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: ui.accent }}
                      />
                    )}
                    <span>{handTrackingEnabled ? 'Gesture Active' : '02 / Interaction'}</span>
                  </span>
                  <span
                    className="mt-1 inline-flex items-center gap-1 sm:gap-1.5 text-[11.5px] sm:text-[13px] tracking-[0.1em] sm:tracking-[0.12em] whitespace-nowrap transition-colors duration-250 group-hover:text-white"
                    style={{
                      color: handTrackingEnabled ? ui.ivory : 'rgba(248,244,236,0.92)',
                      textShadow: '0 1px 10px rgba(3,8,20,0.92)',
                    }}
                  >
                    <Hand size={12.5} strokeWidth={1.4} style={{ color: ui.accent }} />
                    <span>
                      {handTrackingEnabled ? (
                        <>
                          <span className="sm:hidden">已开启</span>
                          <span className="hidden sm:inline">手势已开启</span>
                        </>
                      ) : (
                        '手势'
                      )}
                    </span>
                  </span>
                </button>
              </>
            )}
          </div>

          {/* Right Extending Decorative Hairline */}
          <div
            className="hidden sm:block flex-1 h-px"
            style={{
              background: `linear-gradient(to right, ${ui.accent}${isVintageCabin ? '24' : '42'}, transparent)`,
            }}
            aria-hidden="true"
          />
        </nav>
      </footer>

      {/* =====================================================================
          OUTDOOR V5.0 BENCH QUIET-VIEWING MINIMAL EXIT BAR
          Appears softly at bottom-center while primary HUD fades out cleanly
         ===================================================================== */}
      {isOutdoorBench && onExitOutdoorBenchMode && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 flex justify-center pointer-events-none px-4"
          style={{ paddingBottom: 'max(1.35rem, env(safe-area-inset-bottom))' }}
        >
          <div
            className="pointer-events-auto inline-flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-2 rounded-full border backdrop-blur-xl shadow-[0_14px_40px_rgba(3,8,20,0.62)] animate-editorial-panel"
            style={{
              background: 'rgba(7, 15, 30, 0.72)',
              borderColor: 'rgba(232, 208, 158, 0.32)',
            }}
          >
            <div className="inline-flex items-center gap-2 select-none">
              <span
                className="text-[11px]"
                style={{ color: ui.accent }}
                aria-hidden="true"
              >
                ✧
              </span>
              <span
                className="hidden sm:inline font-cinzel text-[9px] tracking-[0.22em] uppercase"
                style={{ color: ui.accent }}
              >
                Quiet Bench
              </span>
              <span className="text-[12px] tracking-[0.14em]" style={{ color: ui.ivory }}>
                静谧观赏中
              </span>
            </div>
            <span className="w-px h-3.5 bg-white/18" aria-hidden="true" />
            <button
              type="button"
              data-outdoor-bench-exit="true"
              onClick={onExitOutdoorBenchMode}
              className="inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[28px] px-2.5 py-1 rounded-full text-[11.5px] tracking-[0.12em] transition-colors duration-200 cursor-pointer hover:bg-white/10 active:opacity-75"
              style={{ color: ui.ivory }}
              aria-label="退出静谧观赏模式"
            >
              <X size={13} strokeWidth={1.6} style={{ color: ui.accent }} />
              <span>退出观赏</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
