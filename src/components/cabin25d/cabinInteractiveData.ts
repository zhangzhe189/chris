import type { CabinInteractiveTarget, CabinViewPreset } from '../../types';

export type GiftId = 'gift-1' | 'gift-2' | 'gift-3' | 'gift-4';
export type StockingId = 'stocking-1' | 'stocking-2' | 'stocking-3';

export interface CabinInteractiveAnchorDef {
  id: CabinInteractiveTarget;
  kind: 'gift' | 'stocking' | 'letter' | 'album' | 'wishes';
  labelZh: string;
  labelEn: string;
  hintZh: string;
  /** Exact Apple SHARP 3D metric center in Three.js coordinates (x right, y up, -z forward) */
  pos3: [number, number, number];
  /** Exact 3D proxy box dimensions [width, height, depth] in meters */
  size3: [number, number, number];
  /** Subtle camera framing nudge when opening this object (deltaLookFrac relative to z0) */
  focusLookOffset: [number, number, number];
  /** Mobile portrait V4 normalized bounding box [x, y, w, h] in [0..1] */
  mobileRect: [number, number, number, number];
  /** Desktop 2.5D fallback normalized bounding box [x, y, w, h] in [0..1] */
  desktop25dRect: [number, number, number, number];
  /** Optional associated Explore preset for spatial guidance */
  preset: CabinViewPreset;
}

export interface CabinGiftContent {
  id: GiftId;
  orderLabel: string;
  titleZh: string;
  titleEn: string;
  wrappingName: string;
  /** Box wrapping & ribbon theme colors matching the physical gift in the cabin */
  boxColor: string;
  boxShade: string;
  ribbonColor: string;
  ribbonHighlight: string;
  tagLine: string;
  blessing: string;
  signature: string;
  /** Paired keepsake postcard ID (resolved from galleryPhotos / DEFAULT_POSTCARDS, easily swappable) */
  pairedPhotoId: string;
  keepsakeCaption: string;
}

export interface CabinStockingContent {
  id: StockingId;
  orderLabel: string;
  titleZh: string;
  titleEn: string;
  knitLabel: string;
  accentHex: string;
  headline: string;
  blessing: string;
  poemLine: string;
  signature: string;
}

export interface ChristmasLetterConfig {
  eyebrow: string;
  dateLabel: string;
  locationLabel: string;
  salutation: string;
  paragraphs: string[];
  closing: string;
  signature: string;
  postscript: string;
  waxSealMonogram: string;
}

/**
 * Exact 3D metric coordinates extracted directly from Apple SHARP's reconstructed cabin geometry.
 * Proxy colliders sit directly over the real 3DGS objects and follow every orbit, truck & Explore dolly.
 */
export const CABIN_INTERACTIVE_ANCHORS: CabinInteractiveAnchorDef[] = [
  {
    id: 'gift-1',
    kind: 'gift',
    labelZh: '牛皮纸礼盒',
    labelEn: 'Gift No. 01',
    hintZh: '轻启一份冬日暖意',
    pos3: [-0.5994, -0.7623, -3.9013],
    size3: [0.34, 0.32, 0.30],
    focusLookOffset: [-0.08, -0.10, -0.14],
    desktop25dRect: [0.342, 0.720, 0.074, 0.118],
    mobileRect: [0.550, 0.635, 0.115, 0.055],
    preset: 'tree',
  },
  {
    id: 'gift-2',
    kind: 'gift',
    labelZh: '丝带高礼盒',
    labelEn: 'Gift No. 02',
    hintZh: '拆开珍藏的雪夜记忆',
    pos3: [0.0094, -0.6961, -3.7233],
    size3: [0.34, 0.28, 0.28],
    focusLookOffset: [0.01, -0.09, -0.15],
    desktop25dRect: [0.466, 0.715, 0.072, 0.102],
    mobileRect: [0.485, 0.608, 0.125, 0.068],
    preset: 'tree',
  },
  {
    id: 'gift-3',
    kind: 'gift',
    labelZh: '酒红绒带礼盒',
    labelEn: 'Gift No. 03',
    hintZh: '藏着一束壁炉旁的星光',
    pos3: [0.1329, -0.8212, -3.5189],
    size3: [0.34, 0.22, 0.28],
    focusLookOffset: [0.03, -0.11, -0.16],
    desktop25dRect: [0.494, 0.790, 0.074, 0.088],
    mobileRect: [0.376, 0.618, 0.118, 0.064],
    preset: 'tree',
  },
  {
    id: 'gift-4',
    kind: 'gift',
    labelZh: '松林绿礼盒',
    labelEn: 'Gift No. 04',
    hintZh: '留给新年的静谧祝福',
    pos3: [0.5014, -0.7806, -3.4925],
    size3: [0.38, 0.26, 0.30],
    focusLookOffset: [0.08, -0.10, -0.15],
    desktop25dRect: [0.570, 0.766, 0.090, 0.106],
    mobileRect: [0.602, 0.576, 0.118, 0.082],
    preset: 'tree',
  },
  {
    id: 'stocking-1',
    kind: 'stocking',
    labelZh: '雪花红绒袜',
    labelEn: 'Stocking I',
    hintZh: '取出第一张壁炉祝福签',
    pos3: [-1.1686, 0.1546, -3.9996],
    size3: [0.19, 0.38, 0.18],
    focusLookOffset: [-0.14, 0.01, -0.12],
    desktop25dRect: [0.248, 0.378, 0.040, 0.135],
    mobileRect: [0.062, 0.332, 0.115, 0.132],
    preset: 'fireplace',
  },
  {
    id: 'stocking-2',
    kind: 'stocking',
    labelZh: '酒红毛线袜',
    labelEn: 'Stocking II',
    hintZh: '取出第二张壁炉祝福签',
    pos3: [-1.0594, 0.1274, -4.3139],
    size3: [0.20, 0.40, 0.18],
    focusLookOffset: [-0.12, 0.01, -0.12],
    desktop25dRect: [0.287, 0.390, 0.038, 0.136],
    mobileRect: [0.148, 0.336, 0.105, 0.132],
    preset: 'fireplace',
  },
  {
    id: 'stocking-3',
    kind: 'stocking',
    labelZh: '奶油针织袜',
    labelEn: 'Stocking III',
    hintZh: '取出第三张壁炉祝福签',
    pos3: [-0.9179, 0.1117, -4.6720],
    size3: [0.22, 0.43, 0.18],
    focusLookOffset: [-0.10, 0.01, -0.12],
    desktop25dRect: [0.324, 0.398, 0.042, 0.138],
    mobileRect: [0.226, 0.340, 0.105, 0.130],
    preset: 'fireplace',
  },
  {
    id: 'desk-letter',
    kind: 'letter',
    labelZh: '书桌圣诞信',
    labelEn: 'Christmas Letter',
    hintZh: '启封一封写给你的圣诞长信',
    pos3: [1.4880, -0.2197, -3.1259],
    size3: [0.36, 0.14, 0.32],
    focusLookOffset: [0.16, -0.02, -0.14],
    desktop25dRect: [0.832, 0.574, 0.095, 0.056],
    mobileRect: [0.798, 0.486, 0.185, 0.052],
    preset: 'memories',
  },
  {
    id: 'photo-frame',
    kind: 'album',
    labelZh: '复古相框',
    labelEn: 'Memory Album',
    hintZh: '展开冬日拍立得回忆相册',
    pos3: [1.6920, -0.1283, -3.6510],
    size3: [0.22, 0.17, 0.16],
    focusLookOffset: [0.16, -0.01, -0.14],
    desktop25dRect: [0.846, 0.520, 0.046, 0.060],
    mobileRect: [0.382, 0.162, 0.110, 0.092],
    preset: 'memories',
  },
  {
    id: 'tree-star',
    kind: 'wishes',
    labelZh: '树顶心愿星',
    labelEn: 'Make a Wish',
    hintZh: '向圣诞树顶星写下今年的心愿',
    pos3: [0.1949, 1.2368, -4.0733],
    size3: [0.32, 0.24, 0.24],
    focusLookOffset: [0.02, 0.12, -0.10],
    desktop25dRect: [0.506, 0.028, 0.064, 0.082],
    mobileRect: [0.495, 0.195, 0.115, 0.075],
    preset: 'tree',
  },
];

/**
 * Invisible foreground leather armchair proxy occluder in Apple SHARP 3DGS space.
 * Prevents raycast clicks from passing through the armchair to stockings/gifts hidden behind it during wide orbit.
 */
export const CABIN_ARMCHAIR_OCCLUDER = {
  pos3: [-1.25, -0.45, -2.52] as [number, number, number],
  size3: [0.72, 0.60, 0.54] as [number, number, number],
};

/**
 * Editable gift contents (separated cleanly from rendering logic so photos & messages can be personalized easily).
 */
export const CABIN_GIFTS: Record<GiftId, CabinGiftContent> = {
  'gift-1': {
    id: 'gift-1',
    orderLabel: 'Gift No. 01',
    titleZh: '炉火旁的温柔时光',
    titleEn: 'Fireside Warmth',
    wrappingName: '复古牛皮纸 · 亚麻缎带',
    boxColor: '#8d6542',
    boxShade: '#624329',
    ribbonColor: '#e7d5b5',
    ribbonHighlight: '#fff6e5',
    tagLine: 'FOR QUIET WINTER EVENINGS',
    blessing:
      '愿你在每一个起风的冬夜里，都有一盏为你留着的暖灯、一杯刚好的热可可，和不必匆忙赶路的片刻宁静。',
    signature: '— 圣诞小屋守灯人',
    pairedPhotoId: 'default-lantern',
    keepsakeCaption: 'Warm Lantern · 炉边微光',
  },
  'gift-2': {
    id: 'gift-2',
    orderLabel: 'Gift No. 02',
    titleZh: '星夜雪林明信片',
    titleEn: 'Starlight Keepsake',
    wrappingName: '手工牛皮纸 · 复古金丝带',
    boxColor: '#9b7450',
    boxShade: '#6e4f33',
    ribbonColor: '#d8b77b',
    ribbonHighlight: '#f7e5be',
    tagLine: 'KEPT UNDER THE SPRUCE TREE',
    blessing:
      '把这一年里所有闪闪发光的小瞬间折进纸盒里。哪怕窗外大雪纷飞，回头看时，依然满目星辰。',
    signature: '— 寄自十二月雪夜',
    pairedPhotoId: 'default-starlight',
    keepsakeCaption: 'Silent Night · 星夜初雪',
  },
  'gift-3': {
    id: 'gift-3',
    orderLabel: 'Gift No. 03',
    titleZh: '酒红绒带里的偏爱',
    titleEn: 'Velvet Ribbon Surprise',
    wrappingName: '复古酒红礼纸 · 香槟金缎带',
    boxColor: '#75222f',
    boxShade: '#4c131d',
    ribbonColor: '#d9b87a',
    ribbonHighlight: '#faebca',
    tagLine: 'WRAPPED WITH WARMEST AFFECTION',
    blessing:
      '愿你永远被温柔以待，愿所念皆有回响，愿往后每一个冬天，都比上一年更轻盈、更明亮、更靠近心里想去的地方。',
    signature: '— A Little Magic, Just For You',
    pairedPhotoId: 'default-wreath',
    keepsakeCaption: 'Joy & Peace · 圣诞花环',
  },
  'gift-4': {
    id: 'gift-4',
    orderLabel: 'Gift No. 04',
    titleZh: '极光与新岁的约定',
    titleEn: 'Northern Lights Promise',
    wrappingName: '冷杉墨绿礼纸 · 奶油金丝带',
    boxColor: '#254334',
    boxShade: '#162b21',
    ribbonColor: '#e1c48b',
    ribbonHighlight: '#faf0d6',
    tagLine: 'FOR THE YEAR TO COME',
    blessing:
      '如果来年的某一天恰好遇见极光或初雪，希望那时你正微笑着，心里盛满刚刚好的笃定与自由。',
    signature: '— 致全新的春夏秋冬',
    pairedPhotoId: 'default-aurora',
    keepsakeCaption: 'Aurora Eve · 极光之夜',
  },
};

/**
 * Three fireplace mantle stockings — each holds an independent vintage paper blessing card.
 */
export const CABIN_STOCKINGS: Record<StockingId, CabinStockingContent> = {
  'stocking-1': {
    id: 'stocking-1',
    orderLabel: 'Stocking I · 平安签',
    titleZh: '第一只圣诞袜 · 岁岁常安',
    titleEn: 'Peace & Warmth',
    knitLabel: '雪花红绒针织袜',
    accentHex: '#7d2431',
    headline: '愿炉火长明，岁岁常安',
    blessing:
      '把一年里的疲惫悄悄留在门外吧。今晚只需要听着松木噼啪作响，感受羊毛毯的柔软温度，让心慢下来。',
    poemLine: '“May your days be calm, and your winter nights forever warm.”',
    signature: '壁炉左侧 · 第一份祝福',
  },
  'stocking-2': {
    id: 'stocking-2',
    orderLabel: 'Stocking II · 喜乐签',
    titleZh: '第二只圣诞袜 · 满怀欣喜',
    titleEn: 'Small Joys',
    knitLabel: '深酒红提花针织袜',
    accentHex: '#631d28',
    headline: '愿不期而遇，皆是欢喜',
    blessing:
      '最动人的奇迹往往藏在最寻常的日子里——一次恰好赶上的晚霞、一首循环很久的旋律，和刚好懂你的人。',
    poemLine: '“In the quietest moments, the gentlest magic blooms.”',
    signature: '壁炉正中 · 第二份祝福',
  },
  'stocking-3': {
    id: 'stocking-3',
    orderLabel: 'Stocking III · 远行签',
    titleZh: '第三只圣诞袜 · 心向晴朗',
    titleEn: 'Bright Horizons',
    knitLabel: '奶油羊毛雪花袜',
    accentHex: '#9c7847',
    headline: '愿所行皆坦途，心有所归',
    blessing:
      '新的一年不必完美，只要勇敢去爱、去尝试、去感受世界。愿每一次出发都有微风相送，每一次归来都有灯火相迎。',
    poemLine: '“Wishing you gentle snowfalls and golden mornings ahead.”',
    signature: '壁炉右侧 · 第三份祝福',
  },
};

/**
 * Standalone Christmas Letter configuration — edit here directly to personalize with real copy.
 */
export const CHRISTMAS_LETTER_CONTENT: ChristmasLetterConfig = {
  eyebrow: 'A CHRISTMAS LETTER · 书桌上的来信',
  dateLabel: 'December 25 · 冬夜十一点',
  locationLabel: 'Vintage Noel Cabin · 壁炉书房',
  salutation: '亲爱的你：',
  paragraphs: [
    '推开这扇木门的时候，壁炉里的橡木刚烧到最暖和的火候，窗外的雪也刚好落在松枝上。很高兴你能在这个安静的冬夜里来到这里。',
    '这一年或许有过匆忙的清晨、未完待续的计划，也有过许多只有自己知道的小小坚持。无论此刻你是刚刚忙完手头的事，还是正想找个地方歇一会儿，都希望这间亮着暖灯的小屋能替你挡住窗外的寒风。',
    '圣诞树下的礼盒、壁炉上的三只袜子、书桌旁翻开的相册，还有树顶那颗亮着微光的星星，都是为你留好的小小角落。不用急着离开，可以慢慢看、慢慢翻，也可以把明年最想实现的愿望悄悄留在这里。',
    '愿新的一年，温暖常伴左右，所盼终有回音。圣诞快乐，愿今夜好梦。',
  ],
  closing: '在雪夜与炉火旁，致以最真诚的祝福',
  signature: 'Your Christmas Cabin',
  postscript:
    'P.S. 听说给壁炉添一把暖火、轻轻拍拍树下的小熊，再按一下书桌上的台灯，会有一封秘密信件悄悄飘落。',
  waxSealMonogram: 'N',
};

export function getAnchorById(id: CabinInteractiveTarget): CabinInteractiveAnchorDef | undefined {
  return CABIN_INTERACTIVE_ANCHORS.find((a) => a.id === id);
}
