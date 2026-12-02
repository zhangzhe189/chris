import type { AppearanceId } from '../types';

export type BuiltinTrackId =
  | 'nouvelle-noel'
  | 'silent-night'
  | 'jingle-bells-calm'
  | 'oh-holy-night'
  | 'music-box';

export interface BuiltinSoundtrack {
  id: BuiltinTrackId;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  /** Relative asset path inside `public/`, or `null` for the built-in Web Audio music box */
  audioPath: string | null;
  credit?: string;
}

export const BUILTIN_SOUNDTRACKS: BuiltinSoundtrack[] = [
  {
    id: 'nouvelle-noel',
    titleZh: '暖炉圣诞爵士',
    titleEn: 'Nouvelle Noel',
    subtitleZh: '复古铃铛 · 爵士钢琴与颤音琴',
    audioPath: 'audio/nouvelle-noel.mp3',
    credit: 'Kevin MacLeod (incompetech.com) · CC BY 4.0',
  },
  {
    id: 'silent-night',
    titleZh: '静谧平安夜',
    titleEn: 'Silent Night',
    subtitleZh: '温柔独奏钢琴 · 冬夜治愈',
    audioPath: 'audio/silent-night.mp3',
    credit: 'Kevin MacLeod (incompetech.com) · CC BY 4.0',
  },
  {
    id: 'jingle-bells-calm',
    titleZh: '冬夜铃铛与小提琴',
    titleEn: 'Jingle Bells (Calm)',
    subtitleZh: '钢片琴与舒缓小提琴室内乐',
    audioPath: 'audio/jingle-bells-calm.mp3',
    credit: 'Kevin MacLeod (incompetech.com) · CC BY 4.0',
  },
  {
    id: 'oh-holy-night',
    titleZh: '圣善夜钢琴',
    titleEn: 'Oh Holy Night',
    subtitleZh: '深情舒缓独奏钢琴',
    audioPath: 'audio/oh-holy-night.mp3',
    credit: 'Kevin MacLeod (incompetech.com) · CC BY 4.0',
  },
  {
    id: 'music-box',
    titleZh: '经典圣诞八音盒',
    titleEn: 'Classic Music Box',
    subtitleZh: '轻盈合成八音盒旋律',
    audioPath: null,
  },
];

const SOUNDTRACK_STORAGE_KEY = 'christmas-wonderland:soundtrack:v1';

export function getDefaultTrackIdForAppearance(appearanceId: AppearanceId): BuiltinTrackId {
  return appearanceId === 'vintage-noel' ? 'nouvelle-noel' : 'music-box';
}

export function getSoundtrackById(id: BuiltinTrackId): BuiltinSoundtrack {
  return BUILTIN_SOUNDTRACKS.find((t) => t.id === id) ?? BUILTIN_SOUNDTRACKS[0];
}

export function resolveSoundtrackUrl(track: BuiltinSoundtrack): string | null {
  if (!track.audioPath) return null;
  try {
    return new URL(track.audioPath, document.baseURI).href;
  } catch {
    return `./${track.audioPath}`;
  }
}

export function loadSavedSoundtrackId(): BuiltinTrackId | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(SOUNDTRACK_STORAGE_KEY) as BuiltinTrackId | null;
    if (raw && BUILTIN_SOUNDTRACKS.some((t) => t.id === raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveSoundtrackId(id: BuiltinTrackId): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SOUNDTRACK_STORAGE_KEY, id);
    }
  } catch {
    // Ignore storage errors
  }
}
