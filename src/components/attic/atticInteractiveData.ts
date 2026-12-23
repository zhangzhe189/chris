/**
 * Hidden Christmas Attic — Independent Private Content & Interactive Anchor Configuration
 *
 * Design philosophy:
 * - First Floor (Vintage Noel): festive ambiance & AI-generated holiday blessings.
 * - Hidden Attic: YOUR private handwritten letter, personal Christmas gifts & real photo memories.
 *
 * All personal text, gift contents, and photo slots live exclusively in this configuration file
 * so you can replace placeholders with your real letter, gift notes, and personal photos without
 * touching any 3D/Gaussian rendering code.
 */

export type AtticCoreTargetId =
  | 'desk-letter'
  | 'gift-cabinet-top'
  | 'gift-cabinet-front'
  | 'gift-floor'
  | 'photo-frame-main'
  | 'photo-frame-portrait';

export type AtticExtensionTargetId =
  | 'desk-bouquet'
  | 'bench-book'
  | 'wall-wreath'
  | 'jewelry-box'
  | 'window-view';

export type AtticGiftId = 'gift-cabinet-top' | 'gift-cabinet-front' | 'gift-floor';
export type AtticFrameId = 'photo-frame-main' | 'photo-frame-portrait';
export type AtticViewPreset = 'overview' | 'desk' | 'bed' | 'memories';

export type AtticInteractionState =
  | null
  | { kind: 'letter' }
  | { kind: 'hidden-letter' }
  | { kind: 'gift'; id: AtticGiftId }
  | { kind: 'memory'; frameId: AtticFrameId };

export interface AtticAnchorDef {
  id: AtticCoreTargetId;
  kind: 'letter' | 'gift' | 'memory';
  labelZh: string;
  labelEn: string;
  hintZh: string;
  /** Desktop 16:9 normalized [u0, v0, u1, v1] matching the untouched 16:9 attic master */
  uvRect: [number, number, number, number];
  /** Mobile 9:16 normalized [u0, v0, u1, v1] (null when object is not physically in the 9:16 frame) */
  mobileUvRect: [number, number, number, number] | null;
  /** Default 3D position (overridden live by SHARP meta JSON when loaded) */
  fallbackPos3: [number, number, number];
  /** Default 3D proxy collider dimensions [w, h, d] in meters */
  fallbackSize3: [number, number, number];
  /** Camera viewpoint focus target when clicking this object */
  focusPreset: AtticViewPreset;
  /** Fine camera look offset (normalized to sceneDepthZ0) when focusing this specific item */
  focusLookOffset: [number, number, number];
  /** Warm hover aura tint (linear RGB [0..1]) */
  auraColor: [number, number, number];
}

export interface AtticPrivateLetterConfig {
  eyebrow: string;
  title: string;
  date: string;
  locationLabel: string;
  recipient: string;
  body: string[];
  closing: string;
  signature: string;
  postscript?: string;
  waxSealMonogram: string;
}

export interface AtticGiftKeepsakeCard {
  heading: string;
  date: string;
  note: string;
  stamp: string;
}

export interface AtticPrivateGiftConfig {
  id: AtticGiftId;
  orderLabel: string;
  locationLabel: string;
  title: string;
  titleEn: string;
  /** Visual wrap palette matching the physical gift box in the attic master */
  boxColor: string;
  boxShade: string;
  ribbonColor: string;
  ribbonHighlight: string;
  /** Private personal text slot — replace with your own message */
  privateText: string;
  /** Optional personal photo path (e.g. `./scenes/attic/memories/gift_01.jpg`); null shows clean mount */
  photoUrl: string | null;
  photoCaption: string;
  /** Commemorative keepsake card details */
  keepsakeCard: AtticGiftKeepsakeCard;
}

export interface AtticPhotoMemorySlot {
  id: string;
  frameId: AtticFrameId;
  frameLabelZh: string;
  title: string;
  date: string;
  location: string;
  caption: string;
  /** Replace `null` with your own real photo path (e.g. `./scenes/attic/memories/photo_01.jpg`) */
  imageUrl: string | null;
}

export interface AtticReservedExtensionDef {
  id: AtticExtensionTargetId;
  labelZh: string;
  labelEn: string;
  uvRect: [number, number, number, number];
}

/**
 * Core Phase 1 interactive anchors in the Hidden Christmas Attic:
 * 1. Left Desk Letter & Envelope
 * 2. Three Individual Gift Boxes (Upper Cabinet, Front Cabinet, Floor)
 * 3. Two Vintage Photo Frames on the Right Credenza
 */
export const ATTIC_CORE_ANCHORS: AtticAnchorDef[] = [
  {
    id: 'desk-letter',
    kind: 'letter',
    labelZh: '书桌手写信',
    labelEn: 'Private Letter',
    hintZh: '展读这封留给你的私人圣诞信',
    uvRect: [0.082, 0.585, 0.218, 0.715],
    mobileUvRect: [0.025, 0.600, 0.195, 0.665],
    fallbackPos3: [-1.1858, -0.2859, -2.6952],
    fallbackSize3: [0.4607, 0.2477, 0.55],
    focusPreset: 'desk',
    focusLookOffset: [-0.26, -0.09, -0.14],
    auraColor: [1.0, 0.84, 0.52],
  },
  {
    id: 'gift-cabinet-top',
    kind: 'gift',
    labelZh: '格纹牛皮纸礼盒',
    labelEn: 'Gift No. 01',
    hintZh: '开启储物柜上层的圣诞礼物',
    uvRect: [0.802, 0.492, 0.866, 0.578],
    mobileUvRect: [0.862, 0.584, 0.916, 0.606],
    fallbackPos3: [1.5071, -0.0888, -3.5897],
    fallbackSize3: [0.2888, 0.2183, 0.4495],
    focusPreset: 'memories',
    focusLookOffset: [0.24, -0.03, -0.14],
    auraColor: [1.0, 0.81, 0.46],
  },
  {
    id: 'gift-cabinet-front',
    kind: 'gift',
    labelZh: '红丝带小礼盒',
    labelEn: 'Gift No. 02',
    hintZh: '开启储物柜前排的圣诞礼物',
    uvRect: [0.785, 0.558, 0.840, 0.630],
    mobileUvRect: [0.840, 0.598, 0.908, 0.630],
    fallbackPos3: [1.3516, -0.2287, -3.4408],
    fallbackSize3: [0.2379, 0.1752, 0.3903],
    focusPreset: 'memories',
    focusLookOffset: [0.22, -0.06, -0.14],
    auraColor: [0.96, 0.74, 0.46],
  },
  {
    id: 'gift-floor',
    kind: 'gift',
    labelZh: '地毯边牛皮纸礼盒',
    labelEn: 'Gift No. 03',
    hintZh: '开启储物柜前地面的圣诞礼物',
    uvRect: [0.722, 0.854, 0.794, 0.966],
    mobileUvRect: null,
    fallbackPos3: [1.0236, -0.915, -3.1562],
    fallbackSize3: [0.2857, 0.2499, 0.3751],
    focusPreset: 'memories',
    focusLookOffset: [0.18, -0.15, -0.12],
    auraColor: [1.0, 0.80, 0.48],
  },
  {
    id: 'photo-frame-portrait',
    kind: 'memory',
    labelZh: '复古肖像相框',
    labelEn: 'Portrait Frame',
    hintZh: '翻看珍藏的私人照片回忆',
    uvRect: [0.838, 0.540, 0.888, 0.646],
    mobileUvRect: [0.906, 0.582, 0.968, 0.634],
    fallbackPos3: [1.4918, -0.215, -3.2695],
    fallbackSize3: [0.2055, 0.245, 0.5208],
    focusPreset: 'memories',
    focusLookOffset: [0.26, -0.04, -0.15],
    auraColor: [0.98, 0.86, 0.62],
  },
  {
    id: 'photo-frame-main',
    kind: 'memory',
    labelZh: '冬夜回忆大相框',
    labelEn: 'Keepsake Frame',
    hintZh: '细赏珍藏的冬日照片与故事',
    uvRect: [0.902, 0.484, 0.966, 0.642],
    mobileUvRect: [0.960, 0.554, 0.998, 0.625],
    fallbackPos3: [1.6224, -0.1325, -2.9739],
    fallbackSize3: [0.2392, 0.3322, 0.5316],
    focusPreset: 'memories',
    focusLookOffset: [0.28, -0.02, -0.15],
    auraColor: [1.0, 0.87, 0.60],
  },
];

/**
 * Reserved extension anchors for future attic interactive props (Phase 2+).
 * Keeps spatial metadata ready without cluttering the initial experience.
 */
export const ATTIC_RESERVED_EXTENSIONS: AtticReservedExtensionDef[] = [
  { id: 'desk-bouquet', labelZh: '冬日花束', labelEn: 'Desk Bouquet', uvRect: [0.164, 0.386, 0.244, 0.598] },
  { id: 'bench-book', labelZh: '床尾旧书', labelEn: 'Bedside Book', uvRect: [0.598, 0.692, 0.678, 0.746] },
  { id: 'wall-wreath', labelZh: '圣诞花环', labelEn: 'Wall Wreath', uvRect: [0.618, 0.268, 0.694, 0.422] },
  { id: 'jewelry-box', labelZh: '复古音乐盒', labelEn: 'Keepsake Box', uvRect: [0.862, 0.602, 0.935, 0.684] },
  { id: 'window-view', labelZh: '雪夜木窗', labelEn: 'Attic Window', uvRect: [0.415, 0.195, 0.588, 0.482] },
];

export function getAtticAnchorById(id: AtticCoreTargetId): AtticAnchorDef {
  return ATTIC_CORE_ANCHORS.find((a) => a.id === id) ?? ATTIC_CORE_ANCHORS[0];
}

/**
 * ============================================================================
 * PRIVATE LETTER CONFIGURATION (Edit directly with your own handwritten words)
 * No fictional personal letter copy is auto-generated here.
 * ============================================================================
 */
export const ATTIC_PRIVATE_LETTER: AtticPrivateLetterConfig = {
  eyebrow: 'Secret Attic · Personal Letter',
  title: '阁楼书桌上的信',
  date: '2025 · 12 · 25',
  locationLabel: 'UPSTAIRS ATTIC DESK',
  recipient: '致 特别的你：',
  body: [
    '这里是为你保留的私人手写信正文区域。你可以在 src/components/attic/atticInteractiveData.ts 的 ATTIC_PRIVATE_LETTER 中直接替换为亲手写下的完整文字。',
    '支持多段正文排版，每一段都会按照复古棉纸信笺的行距自然展开，完整保留你想在圣诞夜亲口诉说的话语。',
  ],
  closing: '圣诞快乐，',
  signature: '你的署名',
  postscript: 'P.S. 附言同样可在配置文件中自由增改或留空。',
  waxSealMonogram: 'N',
};

/**
 * ============================================================================
 * HIDDEN PILLOW LETTER CONFIGURATION (Discovered by clicking the pine-tree pillow!)
 * Independent from the desk letter; replace with your own hidden surprise words.
 * ============================================================================
 */
export const ATTIC_HIDDEN_PILLOW_LETTER: AtticPrivateLetterConfig = {
  eyebrow: 'Hidden Keepsake · Beneath the Pine Pillow',
  title: '藏在圣诞树抱枕下的秘密信',
  date: '2025 · 12 · 25',
  locationLabel: 'TUCKED UNDER THE BED PILLOW',
  recipient: '给发现这封隐藏信的你：',
  body: [
    '你轻轻拍了拍床头的圣诞树抱枕，发现下面藏着一封单独收好的小信。',
    '此处内容独立于书桌主信件，可在 src/components/attic/atticInteractiveData.ts 的 ATTIC_HIDDEN_PILLOW_LETTER 中替换为你的专属彩蛋文字或悄悄话。',
  ],
  closing: '悄悄留给你，',
  signature: '你的署名',
  postscript: 'P.S. 只有细心探索床头圣诞树抱枕的人，才会找到这一封信。',
  waxSealMonogram: '★',
};

/**
 * ============================================================================
 * PRIVATE GIFTS CONFIGURATION (3 distinct physical boxes in the attic)
 * Replace each gift's title, privateText, photoUrl, and keepsakeCard as needed.
 * ============================================================================
 */
export const ATTIC_GIFT_ORDER: AtticGiftId[] = [
  'gift-cabinet-top',
  'gift-cabinet-front',
  'gift-floor',
];

export const ATTIC_PRIVATE_GIFTS: Record<AtticGiftId, AtticPrivateGiftConfig> = {
  'gift-cabinet-top': {
    id: 'gift-cabinet-top',
    orderLabel: 'Gift No. 01',
    locationLabel: '储物柜上层',
    title: '第一份私人礼物',
    titleEn: 'First Keepsake',
    boxColor: '#b99364',
    boxShade: '#7d5b35',
    ribbonColor: '#7a202d',
    ribbonHighlight: '#c6616e',
    privateText:
      '此处预留给第一份私人礼物的专属文字说明或心意寄语。可在 atticInteractiveData.ts 的 ATTIC_PRIVATE_GIFTS["gift-cabinet-top"] 中替换。',
    photoUrl: null,
    photoCaption: '预留照片位 · 可配置为礼物实物照或合影',
    keepsakeCard: {
      heading: '纪念卡片 · No. 01',
      date: 'DEC 25',
      note: '可在此填写第一份礼物的纪念日期、小线索或专属兑换说明。',
      stamp: 'ATTIC · I',
    },
  },
  'gift-cabinet-front': {
    id: 'gift-cabinet-front',
    orderLabel: 'Gift No. 02',
    locationLabel: '储物柜前排',
    title: '第二份私人礼物',
    titleEn: 'Second Keepsake',
    boxColor: '#c39c6b',
    boxShade: '#88633b',
    ribbonColor: '#8d2432',
    ribbonHighlight: '#d97a86',
    privateText:
      '此处预留给第二份私人礼物的专属内容。三只礼盒彼此独立，支持分别配置不同的文字、照片与纪念卡片。',
    photoUrl: null,
    photoCaption: '预留照片位 · 可放入你的真实照片',
    keepsakeCard: {
      heading: '纪念卡片 · No. 02',
      date: 'DEC 25',
      note: '可在此记录一段共同回忆、一首歌名，或一份待拆封的约定。',
      stamp: 'ATTIC · II',
    },
  },
  'gift-floor': {
    id: 'gift-floor',
    orderLabel: 'Gift No. 03',
    locationLabel: '储物柜前地面',
    title: '第三份私人礼物',
    titleEn: 'Third Keepsake',
    boxColor: '#ae8557',
    boxShade: '#6f4e2d',
    ribbonColor: '#6d1d29',
    ribbonHighlight: '#b95865',
    privateText:
      '此处预留给地板礼盒的压轴心意。可在配置文件中替换为文字祝福、合影链接或线下礼物的隐藏线索。',
    photoUrl: null,
    photoCaption: '预留照片位 · 支持本地图片路径替换',
    keepsakeCard: {
      heading: '纪念卡片 · No. 03',
      date: 'DEC 25',
      note: '可在此留下写给新一年或下一次相见的私人约定。',
      stamp: 'ATTIC · III',
    },
  },
};

/**
 * ============================================================================
 * PRIVATE PHOTO MEMORIES CONFIGURATION (Reserved real photo interface)
 * No fictional photos are generated; set `imageUrl` to your real photos when ready.
 * ============================================================================
 */
export const ATTIC_PHOTO_MEMORIES: AtticPhotoMemorySlot[] = [
  {
    id: 'attic-memory-1',
    frameId: 'photo-frame-main',
    frameLabelZh: '右侧大相框',
    title: '冬夜珍藏 · 照片位 01',
    date: '待填写日期',
    location: '待填写地点',
    caption: '可在 atticInteractiveData.ts 的 ATTIC_PHOTO_MEMORIES 中配置你的真实照片路径与回忆附注。',
    imageUrl: null,
  },
  {
    id: 'attic-memory-2',
    frameId: 'photo-frame-portrait',
    frameLabelZh: '复古肖像相框',
    title: '珍藏合影 · 照片位 02',
    date: '待填写日期',
    location: '待填写地点',
    caption: '支持随时增删任意数量的照片条目，并按相框自动定位展示。',
    imageUrl: null,
  },
  {
    id: 'attic-memory-3',
    frameId: 'photo-frame-main',
    frameLabelZh: '右侧大相框',
    title: '岁末记事 · 照片位 03',
    date: '待填写日期',
    location: '待填写地点',
    caption: '留给你们最值得记住的一刻，放入照片后将自动以复古暖白相纸装裱呈现。',
    imageUrl: null,
  },
];
