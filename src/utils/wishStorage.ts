import type { ChristmasWish } from '../types';

const WISH_STORAGE_KEY = 'christmas-wonderland:vintage-wishes:v1';
const WISH_SEEDED_KEY = 'christmas-wonderland:vintage-wishes:seeded:v1';

export const WISH_TAGS = ['平安顺遂', '心愿成真', '温暖相伴', '冬日奇迹'] as const;

const INITIAL_SAMPLE_WISHES: ChristmasWish[] = [
  {
    id: 'wish-welcome-keepsake',
    text: '愿新的一年里，所有认真生活的人都能被温柔眷顾，常有热茶与暖灯相伴。',
    tag: '温暖相伴',
    sealColor: 'gold',
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now() - 86_400_000,
  },
];

export function loadStoredWishes(): ChristmasWish[] {
  if (typeof window === 'undefined') return INITIAL_SAMPLE_WISHES;
  try {
    const raw = window.localStorage.getItem(WISH_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (w): w is ChristmasWish =>
            Boolean(w) &&
            typeof w.id === 'string' &&
            typeof w.text === 'string' &&
            typeof w.createdAt === 'number'
        );
      }
    }
    const alreadySeeded = window.localStorage.getItem(WISH_SEEDED_KEY);
    if (!alreadySeeded) {
      window.localStorage.setItem(WISH_STORAGE_KEY, JSON.stringify(INITIAL_SAMPLE_WISHES));
      window.localStorage.setItem(WISH_SEEDED_KEY, '1');
      return INITIAL_SAMPLE_WISHES;
    }
    return [];
  } catch {
    return INITIAL_SAMPLE_WISHES;
  }
}

export function persistWishes(wishes: ChristmasWish[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WISH_STORAGE_KEY, JSON.stringify(wishes));
    window.localStorage.setItem(WISH_SEEDED_KEY, '1');
  } catch {
    // Ignore localStorage quota or private mode failures
  }
}

export function createWishRecord(
  text: string,
  tag: string,
  sealColor: ChristmasWish['sealColor']
): ChristmasWish {
  const now = Date.now();
  return {
    id: `wish-${now}-${Math.random().toString(36).slice(2, 7)}`,
    text: text.trim(),
    tag: tag || WISH_TAGS[0],
    sealColor,
    createdAt: now,
    updatedAt: now,
  };
}
