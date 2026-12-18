export type OutdoorV3PropKey = 'snowman' | 'sled' | 'gifts';

export type OutdoorV3PropMode = 'layered' | 'glb';

export type OutdoorV4TreeMode = 'particle' | 'image' | 'hybrid';

export interface OutdoorV4TreeTelemetry {
  mode: OutdoorV4TreeMode;
  loaded: boolean;
  loadMs: number;
  dissolve: number;
  bulbCount: number;
  ribbonTurns: number;
}

export type OutdoorV3PropFlags = Record<OutdoorV3PropKey, boolean>;

export const DEFAULT_OUTDOOR_V3_PROP_FLAGS: OutdoorV3PropFlags = {
  snowman: true,
  sled: true,
  gifts: true,
};

/** Reserved event payload emitted whenever a tree-base gift is opened or closed */
export interface OutdoorV3GiftOpenEvent {
  giftId: string;
  index: number;
  opened: boolean;
  ribbonTheme: 'wine' | 'forest' | 'gold';
  worldPosition: [number, number, number];
  variant: 'desktop' | 'mobile';
}

export interface OutdoorV3PropTelemetry {
  loaded: Record<OutdoorV3PropKey, boolean>;
  loadMs: Record<OutdoorV3PropKey, number>;
  snowmanState: 'idle' | 'acting';
  sledState: 'idle' | 'acting';
  openGifts: Record<string, boolean>;
  interactions: {
    snowmanClicks: number;
    sledClicks: number;
    giftClicks: number;
    lastGiftEvent: OutdoorV3GiftOpenEvent | null;
  };
}

export interface OutdoorV3PropTriggerBus {
  triggerSnowman: () => void;
  triggerSled: () => void;
  triggerGift: (indexOrId: number | string) => void;
  getTelemetry: () => OutdoorV3PropTelemetry;
}

export function resolveInitialPropMode(): OutdoorV3PropMode {
  if (typeof window === 'undefined') return 'layered';
  const params = new URLSearchParams(window.location.search);
  const m = params.get('propMode')?.toLowerCase();
  if (m === 'glb' || m === '3d') return 'glb';
  return 'layered';
}

/**
 * Resolve Outdoor V4 experimental tree mode:
 * - Default remains 'particle' (V6-B 40K pure particle tree) until visual acceptance approves switching default!
 * - '?treeMode=image'  : Standalone snow-dusted spruce tree control
 * - '?treeMode=hybrid' : Real 3D-shell spruce + depth-occluded bulbs, golden spiral ribbon, star & V6-B synergy
 */
export function resolveInitialTreeMode(): OutdoorV4TreeMode {
  if (typeof window === 'undefined') return 'particle';
  const params = new URLSearchParams(window.location.search);
  const m = params.get('treeMode')?.toLowerCase();
  if (m === 'hybrid' || m === 'mixed') return 'hybrid';
  if (m === 'image' || m === 'spruce' || m === 'solid') return 'image';
  return 'particle';
}

export function resolveInitialV3Phase(): 1 | 2 | 3 {
  if (typeof window === 'undefined') return 3;
  const params = new URLSearchParams(window.location.search);
  const p = params.get('v3Phase');
  if (p === '1' || params.get('phase1Baseline') === '1') return 1;
  if (p === '2') return 2;
  return 3;
}

export function resolveInitialPropFlags(): OutdoorV3PropFlags {
  if (typeof window === 'undefined') return { ...DEFAULT_OUTDOOR_V3_PROP_FLAGS };
  const params = new URLSearchParams(window.location.search);
  const pureGaussian = params.get('pureGaussian');
  const propsParam = params.get('props')?.toLowerCase();
  const solo = params.get('propSolo')?.toLowerCase() as OutdoorV3PropKey | 'none' | null;
  if (solo) {
    return {
      snowman: solo === 'snowman',
      sled: solo === 'sled',
      gifts: solo === 'gifts',
    };
  }
  if (
    propsParam === 'off' ||
    propsParam === '0' ||
    propsParam === 'false' ||
    pureGaussian === '1' ||
    pureGaussian === 'true'
  ) {
    return { snowman: false, sled: false, gifts: false };
  }
  return { ...DEFAULT_OUTDOOR_V3_PROP_FLAGS };
}
