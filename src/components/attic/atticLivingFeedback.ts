import * as THREE from 'three';
import { dyno, type GsplatModifier } from '@sparkjsdev/spark';
import type { AtticViewportVariant } from './atticAssets';
import {
  playCozyInteractionSfx,
  recordCozySfxDebug,
  runWithCozyAudio,
} from '../../utils/cozyInteractionAudio';

export type AtticLivingTargetId =
  | 'pillow-pine'
  | 'pillow-burgundy-left'
  | 'pillow-burgundy-right'
  | 'wall-wreath'
  | 'desk-lamp'
  | 'sill-lantern'
  | 'sill-candle'
  | 'left-nook-candle'
  | 'right-lantern'
  | 'fairy-lights'
  | 'jewelry-box'
  | 'bench-book'
  | 'window-view';

export type AtticFairyLightMode = 'breathe' | 'wave' | 'dim';

export interface AtticLivingTargetDef {
  id: AtticLivingTargetId;
  labelZh: string;
  labelEn: string;
  hintZh: string;
  toastZh?: string;
  /** Desktop 16:9 normalized [u0, v0, u1, v1] */
  desktopUvRect: [number, number, number, number];
  /** Mobile 9:16 normalized [u0, v0, u1, v1], or null if cropped outside 9:16 composition */
  mobileUvRect: [number, number, number, number] | null;
  /** Warm/cool hover aura RGB [0..1] */
  auraColor: [number, number, number];
  /** Background surface yields raycast priority to smaller foreground props (e.g. sill-lantern/candle over window-view) */
  isBackgroundSurface?: boolean;
}

export const ATTIC_LIVING_TARGETS: AtticLivingTargetDef[] = [
  {
    id: 'pillow-pine',
    labelZh: '圣诞树刺绣抱枕',
    labelEn: 'Pine Pillow',
    hintZh: '轻拍抱枕，似乎藏着什么秘密…',
    desktopUvRect: [0.358, 0.484, 0.446, 0.576],
    mobileUvRect: [0.326, 0.558, 0.432, 0.604],
    auraColor: [1.0, 0.88, 0.56],
  },
  {
    id: 'pillow-burgundy-left',
    labelZh: '酒红丝绒抱枕',
    labelEn: 'Velvet Pillow',
    hintZh: '轻轻拍松床头的酒红抱枕',
    desktopUvRect: [0.296, 0.474, 0.354, 0.604],
    mobileUvRect: [0.238, 0.550, 0.324, 0.612],
    auraColor: [0.96, 0.62, 0.66],
  },
  {
    id: 'pillow-burgundy-right',
    labelZh: '右侧丝绒抱枕',
    labelEn: 'Velvet Pillow',
    hintZh: '轻轻拍松床尾靠枕',
    desktopUvRect: [0.628, 0.500, 0.702, 0.590],
    mobileUvRect: [0.658, 0.564, 0.754, 0.608],
    auraColor: [0.96, 0.62, 0.66],
  },
  {
    id: 'wall-wreath',
    labelZh: '墙面圣诞花环',
    labelEn: 'Wall Wreath',
    hintZh: '轻触花环，感受冬日松枝摇曳',
    desktopUvRect: [0.618, 0.270, 0.694, 0.422],
    mobileUvRect: [0.652, 0.454, 0.750, 0.530],
    auraColor: [0.76, 0.94, 0.74],
  },
  {
    id: 'fairy-lights',
    labelZh: '屋檐暖黄灯带',
    labelEn: 'Fairy Lights',
    hintZh: '轻触切换阁楼串灯光影模式',
    desktopUvRect: [0.370, 0.118, 0.630, 0.184],
    mobileUvRect: [0.240, 0.205, 0.760, 0.295],
    auraColor: [1.0, 0.86, 0.48],
  },
  {
    id: 'desk-lamp',
    labelZh: '黄铜复古台灯',
    labelEn: 'Brass Desk Lamp',
    hintZh: '轻按开关，调节书桌暖光',
    desktopUvRect: [0.008, 0.338, 0.142, 0.535],
    mobileUvRect: [0.004, 0.488, 0.146, 0.578],
    auraColor: [1.0, 0.82, 0.44],
  },
  {
    id: 'sill-candle',
    labelZh: '窗台玻璃蜡烛',
    labelEn: 'Sill Candle',
    hintZh: '轻拂烛火，熄灭或重新点亮',
    desktopUvRect: [0.432, 0.436, 0.472, 0.490],
    mobileUvRect: [0.414, 0.534, 0.460, 0.564],
    auraColor: [1.0, 0.80, 0.42],
  },
  {
    id: 'left-nook-candle',
    labelZh: '壁龛暖烛',
    labelEn: 'Nook Candle',
    hintZh: '轻触壁龛烛火，熄灭或点亮',
    desktopUvRect: [0.238, 0.386, 0.278, 0.448],
    mobileUvRect: [0.172, 0.502, 0.214, 0.538],
    auraColor: [1.0, 0.78, 0.40],
  },
  {
    id: 'sill-lantern',
    labelZh: '窗台煤油灯',
    labelEn: 'Sill Lantern',
    hintZh: '轻触切换窗台灯火明暗',
    desktopUvRect: [0.550, 0.402, 0.586, 0.490],
    mobileUvRect: [0.568, 0.514, 0.608, 0.562],
    auraColor: [1.0, 0.78, 0.40],
  },
  {
    id: 'right-lantern',
    labelZh: '柜角烛火风灯',
    labelEn: 'Cabinet Lantern',
    hintZh: '轻拂柜角风灯，切换烛火明暗',
    desktopUvRect: [0.942, 0.575, 0.992, 0.704],
    mobileUvRect: null,
    auraColor: [1.0, 0.78, 0.40],
  },
  {
    id: 'jewelry-box',
    labelZh: '复古音乐盒',
    labelEn: 'Music Box',
    hintZh: '轻拨发条，奏响一段冬夜八音盒旋律',
    toastZh: '复古音乐盒 · 响起一段轻柔冬夜旋律',
    desktopUvRect: [0.862, 0.602, 0.935, 0.684],
    mobileUvRect: [0.922, 0.616, 0.998, 0.654],
    auraColor: [1.0, 0.85, 0.52],
  },
  {
    id: 'bench-book',
    labelZh: '床尾旧书',
    labelEn: 'Winter Book',
    hintZh: '轻触旧书，聆听精装书本轻落之声',
    toastZh: '冬夜旧书 · 精装书本在长凳上轻轻落定',
    desktopUvRect: [0.598, 0.692, 0.678, 0.746],
    mobileUvRect: [0.622, 0.654, 0.728, 0.684],
    auraColor: [0.96, 0.86, 0.64],
  },
  {
    id: 'window-view',
    labelZh: '阁楼四格雪窗',
    labelEn: 'Attic Snow Window',
    hintZh: '轻叩玻璃，唤起一阵窗外细雪',
    toastZh: '冬夜雪窗 · 窗外掠过一阵细雪',
    desktopUvRect: [0.415, 0.195, 0.588, 0.482],
    mobileUvRect: [0.386, 0.412, 0.615, 0.562],
    auraColor: [0.76, 0.90, 1.0],
    isBackgroundSurface: true,
  },
];

export function isAtticLivingTarget(id: string): id is AtticLivingTargetId {
  return ATTIC_LIVING_TARGETS.some((t) => t.id === id);
}

export function getAtticLivingTargetById(id: AtticLivingTargetId): AtticLivingTargetDef {
  return ATTIC_LIVING_TARGETS.find((t) => t.id === id) ?? ATTIC_LIVING_TARGETS[0];
}

export interface AtticBoxProfile {
  pos3: [number, number, number];
  size3: [number, number, number];
}

interface AtticPillowMaskSpec {
  c: [number, number, number];
  r: [number, number, number];
  baseY: number;
  /** Strict depth plane: splats deeper (more negative Z) than zBack are untouched background! */
  zBack: number;
  /** Optional hard X wall to guarantee zero bleed into neighboring pillow */
  xMin?: number;
  xMax?: number;
}

interface AtticWreathMaskSpec {
  /** Hollow evergreen ring center & XY half-radii */
  ringC: [number, number, number];
  ringR: [number, number];
  /** Inner normalized hole radius (keeps wood wall peeking through center hole 100% rock-solid!) */
  holeInnerFrac: number;
  /** Hanging crimson velvet bow below the ring */
  bowC: [number, number, number];
  bowR: [number, number];
  /** Top hanging nail pivot Y for ring & knot pivot Y for ribbon bow */
  ringPivotY: number;
  bowPivotY: number;
  /** Measured wood-wall plane depth: anything behind wallZ stays 100% stationary! */
  wallZ: number;
}

interface AtticLiving3DProfile {
  colliders: Partial<Record<AtticLivingTargetId, AtticBoxProfile>>;
  /** Extra raycast boxes along A-frame fairy light strands so clicking any eave lights responds */
  fairyExtraColliders: AtticBoxProfile[];
  pillowPine: AtticPillowMaskSpec;
  pillowBurgL: AtticPillowMaskSpec;
  pillowBurgR: AtticPillowMaskSpec;
  wreath: AtticWreathMaskSpec;
  deskLampPool: { c: [number, number, number]; rad: number };
  sillLanternPool: { c: [number, number, number]; rad: number };
  sillCandlePool: { c: [number, number, number]; rad: number };
  nookCandlePool: { c: [number, number, number]; rad: number };
  rightLanternPool: { c: [number, number, number]; rad: number };
  fairyBandMinY: number;
}

/**
 * Surgically measured 3D metric Gaussian clusters directly from `attic_desktop_sharp_opt.ply`
 * and `attic_mobile_sharp_opt.ply`:
 * - Hollow donut + separate ribbon mask + front-of-wall Z gating eliminates wood-wall sticking on wreath!
 * - Front-surface Z slabs + non-overlapping X bounds + RGB fabric affinity gating eliminates neighbor
 *   sticking on all 3 bed pillows!
 */
export const ATTIC_LIVING_3D_PROFILES: Record<AtticViewportVariant, AtticLiving3DProfile> = {
  desktop: {
    colliders: {
      'pillow-pine': { pos3: [-0.555, -0.094, -4.34], size3: [0.40, 0.28, 0.36] },
      'pillow-burgundy-left': { pos3: [-0.900, -0.115, -4.18], size3: [0.34, 0.38, 0.38] },
      'pillow-burgundy-right': { pos3: [0.892, -0.134, -4.25], size3: [0.42, 0.32, 0.40] },
      'wall-wreath': { pos3: [1.055, 0.585, -5.36], size3: [0.48, 0.56, 0.22] },
      'fairy-lights': { pos3: [0.0, 1.30, -5.36], size3: [1.56, 0.34, 0.45] },
      'desk-lamp': { pos3: [-1.46, 0.16, -2.76], size3: [0.46, 0.42, 0.44] },
      'sill-candle': { pos3: [-0.330, 0.129, -5.352], size3: [0.22, 0.24, 0.32] },
      'left-nook-candle': { pos3: [-1.267, 0.247, -4.115], size3: [0.24, 0.28, 0.36] },
      'sill-lantern': { pos3: [0.457, 0.204, -5.347], size3: [0.24, 0.32, 0.34] },
      'right-lantern': { pos3: [1.515, -0.300, -2.590], size3: [0.22, 0.32, 0.32] },
      'jewelry-box': { pos3: [1.365, -0.276, -2.726], size3: [0.25, 0.18, 0.36] },
      'bench-book': { pos3: [0.586, -0.523, -3.376], size3: [0.34, 0.16, 0.32] },
      'window-view': { pos3: [0.011, 0.644, -5.637], size3: [1.22, 1.14, 0.42] },
    },
    fairyExtraColliders: [
      { pos3: [-1.06, 0.96, -4.75], size3: [0.76, 0.26, 0.55] },
      { pos3: [1.34, 1.02, -4.85], size3: [0.78, 0.24, 0.52] },
    ],
    // Measured PLY: pillow_pine x=[-0.735..-0.393], y=[-0.198..0.020], z_front=-4.24, green_back z=-4.90
    pillowPine: {
      c: [-0.558, -0.092, -4.34],
      r: [0.195, 0.128, 0.21],
      baseY: -0.208,
      zBack: -4.58,
      xMin: -0.755,
      xMax: -0.355,
    },
    // Measured PLY: pillow_bl x=[-1.039..-0.775], y=[-0.255..0.036], z_front=-4.09, z_med=-4.21
    pillowBurgL: {
      c: [-0.902, -0.112, -4.18],
      r: [0.165, 0.168, 0.20],
      baseY: -0.272,
      zBack: -4.44,
      xMin: -1.075,
      xMax: -0.742,
    },
    // Measured PLY: pillow_br x=[0.766..1.041], y=[-0.233..-0.033], z_front=-4.14, z_med=-4.30
    pillowBurgR: {
      c: [0.896, -0.132, -4.24],
      r: [0.186, 0.145, 0.23],
      baseY: -0.258,
      zBack: -4.54,
      xMin: 0.715,
      xMax: 1.085,
    },
    // Measured PLY: wall_next z=-5.478; wreath_ring x=[0.869..1.253], y=[0.487..0.825], z_front=-5.314;
    // wreath_hole center (1.066, 0.665) radius ~0.06; wreath_bow x=[0.986..1.151], y=[0.316..0.471], z=-5.337
    wreath: {
      ringC: [1.060, 0.656, -5.365],
      ringR: [0.198, 0.178],
      holeInnerFrac: 0.36,
      bowC: [1.062, 0.394, -5.340],
      bowR: [0.088, 0.095],
      ringPivotY: 0.835,
      bowPivotY: 0.485,
      wallZ: -5.432,
    },
    deskLampPool: { c: [-1.34, -0.12, -2.72], rad: 1.05 },
    sillLanternPool: { c: [0.457, 0.204, -5.347], rad: 0.50 },
    sillCandlePool: { c: [-0.330, 0.129, -5.352], rad: 0.38 },
    nookCandlePool: { c: [-1.267, 0.247, -4.115], rad: 0.42 },
    rightLanternPool: { c: [1.506, -0.271, -2.593], rad: 0.56 },
    fairyBandMinY: 0.42,
  },
  mobile: {
    colliders: {
      'pillow-pine': { pos3: [-0.614, -0.720, -6.92], size3: [0.46, 0.36, 0.46] },
      'pillow-burgundy-left': { pos3: [-1.038, -0.685, -6.76], size3: [0.40, 0.46, 0.46] },
      'pillow-burgundy-right': { pos3: [1.012, -0.755, -6.90], size3: [0.48, 0.40, 0.48] },
      'wall-wreath': { pos3: [1.190, 0.095, -8.375], size3: [0.56, 0.78, 0.28] },
      'fairy-lights': { pos3: [0.0, 1.82, -5.80], size3: [2.15, 0.62, 1.40] },
      'desk-lamp': { pos3: [-1.42, -0.14, -4.76], size3: [0.48, 0.52, 0.52] },
      'sill-candle': { pos3: [-0.384, -0.534, -8.489], size3: [0.28, 0.32, 0.38] },
      'left-nook-candle': { pos3: [-1.548, -0.179, -7.108], size3: [0.28, 0.34, 0.40] },
      'sill-lantern': { pos3: [0.530, -0.407, -8.516], size3: [0.28, 0.48, 0.42] },
      'jewelry-box': { pos3: [1.519, -0.792, -4.670], size3: [0.28, 0.24, 0.44] },
      'bench-book': { pos3: [0.663, -1.137, -5.354], size3: [0.40, 0.22, 0.44] },
      'window-view': { pos3: [0.003, 0.142, -8.699], size3: [1.41, 1.64, 0.50] },
    },
    fairyExtraColliders: [
      { pos3: [0.0, 0.96, -8.45], size3: [1.65, 0.42, 0.55] },
    ],
    // Measured PLY: pillow_pine x=[-0.810..-0.421], y=[-0.839..-0.595], z_front=-6.61, green_back=-7.81
    pillowPine: {
      c: [-0.614, -0.718, -6.92],
      r: [0.225, 0.145, 0.34],
      baseY: -0.848,
      zBack: -7.32,
      xMin: -0.842,
      xMax: -0.385,
    },
    // Measured PLY: pillow_bl x=[-1.213..-0.888], y=[-0.871..-0.517], z_front=-6.63, z_med=-6.78
    pillowBurgL: {
      c: [-1.045, -0.692, -6.78],
      r: [0.195, 0.205, 0.30],
      baseY: -0.888,
      zBack: -7.14,
      xMin: -1.255,
      xMax: -0.848,
    },
    // Measured PLY: pillow_br x=[0.868..1.199], y=[-0.868..-0.644], z_front=-6.60, z_med=-6.96
    pillowBurgR: {
      c: [1.020, -0.755, -6.88],
      r: [0.216, 0.158, 0.34],
      baseY: -0.892,
      zBack: -7.30,
      xMin: 0.815,
      xMax: 1.245,
    },
    // Measured PLY: wall_next z=-8.573; wreath_ring x=[0.988..1.410], y=[-0.088..0.406], z_front=-8.278;
    // wreath_hole center (1.204, 0.172); wreath_bow x=[1.114..1.305], y=[-0.293..-0.090], z_med=-8.425
    wreath: {
      ringC: [1.198, 0.160, -8.385],
      ringR: [0.222, 0.255],
      holeInnerFrac: 0.36,
      bowC: [1.202, -0.190, -8.395],
      bowR: [0.105, 0.125],
      ringPivotY: 0.420,
      bowPivotY: -0.070,
      wallZ: -8.505,
    },
    deskLampPool: { c: [-1.32, -0.52, -4.72], rad: 1.38 },
    sillLanternPool: { c: [0.530, -0.407, -8.516], rad: 0.65 },
    sillCandlePool: { c: [-0.384, -0.534, -8.489], rad: 0.50 },
    nookCandlePool: { c: [-1.548, -0.179, -7.108], rad: 0.55 },
    rightLanternPool: { c: [1.95, -0.78, -4.55], rad: 0.45 },
    fairyBandMinY: 0.25,
  },
};

function fmt(n: number): string {
  return Number.isInteger(n) ? `${n}.0` : n.toFixed(4);
}

function buildAtticWorldModifierGlsl(p: AtticLiving3DProfile): string {
  const pp = p.pillowPine;
  const pl = p.pillowBurgL;
  const pr = p.pillowBurgR;
  const wr = p.wreath;
  const dl = p.deskLampPool;
  const sl = p.sillLanternPool;
  const sc = p.sillCandlePool;
  const nc = p.nookCandlePool;
  const rl = p.rightLanternPool;

  return /* glsl */ `
// Material-aware, front-surface-locked plush pillow motion:
// - Strict zero displacement at perimeter & behind zBack -> ZERO taffy sticking to headboard/neighbors!
// - Plush center pat-and-rebound + gentle crisp rock feels tactile, soft, and cleanly detached.
vec3 atticApplyPlushPillow(
  vec3 pos,
  vec3 rgb,
  vec3 center,
  vec3 rad,
  float baseY,
  float zBack,
  float xMin,
  float xMax,
  float angle,
  float plush,
  float mode // 0.0 = pine cream+evergreen pillow, 1.0 = crimson burgundy velvet pillow
) {
  if (abs(angle) < 0.0003 && abs(plush) < 0.0003) return pos;
  if (pos.z < zBack || pos.x < xMin || pos.x > xMax) return pos;

  vec3 rel = (pos - center) / rad;
  float r2 = dot(rel, rel);
  if (r2 >= 1.0) return pos;

  // Tight depth gate: ignore background cushion / headboard splats behind pillow front face
  float zFrontMask = smoothstep(zBack, zBack + 0.09, pos.z);
  // Plush full-face envelope: drops cleanly to 0 at perimeter seam while keeping cushion face lively!
  float coreMask = pow(smoothstep(1.0, 0.10, r2), 1.25);

  // Color affinity gate prevents bleeding across touching pillows of contrasting fabric!
  float redness = rgb.r - max(rgb.g, rgb.b);
  float isBurgundy = smoothstep(0.040, 0.105, redness) * smoothstep(0.25, 0.10, rgb.g);
  float colorMask = mix(1.0 - isBurgundy, isBurgundy, mode);

  float hFrac = clamp((pos.y - baseY) / max(0.08, rad.y * 1.9), 0.0, 1.0);
  float wRock = coreMask * zFrontMask * colorMask * smoothstep(0.02, 0.28, hFrac);
  float wPlush = coreMask * zFrontMask * colorMask;
  if (wRock <= 0.001 && wPlush <= 0.001) return pos;

  vec3 pivot = vec3(center.x, baseY, center.z);
  vec3 d = pos - pivot;
  float a = angle * wRock;
  float c = cos(a);
  float s = sin(a);
  vec3 rot = vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);

  // Tactile pat squish -> plush rebound in the center face of the pillow
  float centerBelly = max(0.0, 1.0 - dot(rel.xy, rel.xy));
  rot.y += plush * 0.022 * wPlush * (0.35 + 0.65 * hFrac);
  rot.z += plush * 0.028 * wPlush * centerBelly;
  return pivot + rot;
}

// Hollow donut evergreen ring + independent hanging crimson bow mask:
// - Excludes the center wood-wall hole AND excludes wood planks behind wallZ -> ZERO wall sticking!
vec3 atticApplyCleanWreath(vec3 pos, vec3 rgb, float ringAngle, float bowAngle) {
  if (abs(ringAngle) < 0.0003 && abs(bowAngle) < 0.0003) return pos;
  if (pos.z < ${fmt(wr.wallZ)}) return pos;

  float zMask = smoothstep(${fmt(wr.wallZ)}, ${fmt(wr.wallZ + 0.065)}, pos.z);
  if (zMask <= 0.001) return pos;

  // Gently reject warm brown wood-plank splats (R > G > B, bright wood grain)
  float woodScore =
    smoothstep(0.15, 0.25, rgb.r) *
    smoothstep(0.04, 0.10, rgb.r - rgb.g) *
    smoothstep(0.02, 0.06, rgb.g - rgb.b);
  float foliageOrBow = 1.0 - woodScore * 0.85;

  // Component A: Hollow evergreen pine ring (center wooden wall hole stays 100% locked!)
  vec2 relRing = (pos.xy - vec2(${fmt(wr.ringC[0])}, ${fmt(wr.ringC[1])})) / vec2(${fmt(wr.ringR[0])}, ${fmt(wr.ringR[1])});
  float rRing = length(relRing);
  float outerRing = smoothstep(1.0, 0.72, rRing);
  float innerHole = smoothstep(${fmt(wr.holeInnerFrac)}, ${fmt(wr.holeInnerFrac + 0.20)}, rRing);
  float ringDrop = clamp((${fmt(wr.ringPivotY)} - pos.y) / ${fmt(wr.ringR[1] * 2.0)}, 0.0, 1.0);
  float wRing = outerRing * innerHole * zMask * foliageOrBow * smoothstep(0.04, 0.28, ringDrop);

  // Component B: Dangling crimson ribbon bow tails below the ring
  vec2 relBow = (pos.xy - vec2(${fmt(wr.bowC[0])}, ${fmt(wr.bowC[1])})) / vec2(${fmt(wr.bowR[0])}, ${fmt(wr.bowR[1])});
  float rBow2 = dot(relBow, relBow);
  float bowDrop = clamp((${fmt(wr.bowPivotY)} - pos.y) / ${fmt(wr.bowR[1] * 2.0)}, 0.0, 1.0);
  float isRedBow = smoothstep(0.015, 0.06, rgb.r - rgb.g) * smoothstep(0.18, 0.06, rgb.g);
  float wBow = smoothstep(1.0, 0.22, rBow2) * zMask * (0.35 + 0.65 * isRedBow) * smoothstep(0.02, 0.26, bowDrop);

  vec3 outP = pos;
  if (wRing > 0.001) {
    vec3 pivotR = vec3(${fmt(wr.ringC[0])}, ${fmt(wr.ringPivotY)}, ${fmt(wr.ringC[2])});
    vec3 d = outP - pivotR;
    float a = ringAngle * wRing;
    float c = cos(a);
    float s = sin(a);
    outP = pivotR + vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z + abs(a) * 0.08 * wRing);
  }
  if (wBow > 0.001) {
    vec3 pivotB = vec3(${fmt(wr.bowC[0])}, ${fmt(wr.bowPivotY)}, ${fmt(wr.bowC[2])});
    vec3 d = outP - pivotB;
    float a = bowAngle * wBow;
    float c = cos(a);
    float s = sin(a);
    outP = pivotB + vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z + abs(a) * 0.14 * wBow);
  }
  return outP;
}

Gsplat applyAtticLivingDeform(
  Gsplat g,
  vec4 pillowState,
  vec4 wreathState,
  vec4 lightStateA,
  vec4 lightStateB
) {
  vec3 p = g.center;
  vec3 rgb = g.rgba.rgb;

  // 1. Pine-tree embroidered pillow (zero bleed into burgundy left pillow or green rear cushion)
  p = atticApplyPlushPillow(
    p, rgb,
    vec3(${fmt(pp.c[0])}, ${fmt(pp.c[1])}, ${fmt(pp.c[2])}),
    vec3(${fmt(pp.r[0])}, ${fmt(pp.r[1])}, ${fmt(pp.r[2])}),
    ${fmt(pp.baseY)}, ${fmt(pp.zBack)}, ${fmt(pp.xMin ?? -9.0)}, ${fmt(pp.xMax ?? 9.0)},
    pillowState.x, pillowState.w, 0.0
  );
  // 2. Left burgundy velvet pillow
  p = atticApplyPlushPillow(
    p, rgb,
    vec3(${fmt(pl.c[0])}, ${fmt(pl.c[1])}, ${fmt(pl.c[2])}),
    vec3(${fmt(pl.r[0])}, ${fmt(pl.r[1])}, ${fmt(pl.r[2])}),
    ${fmt(pl.baseY)}, ${fmt(pl.zBack)}, ${fmt(pl.xMin ?? -9.0)}, ${fmt(pl.xMax ?? 9.0)},
    pillowState.y, wreathState.z, 1.0
  );
  // 3. Right burgundy velvet pillow
  p = atticApplyPlushPillow(
    p, rgb,
    vec3(${fmt(pr.c[0])}, ${fmt(pr.c[1])}, ${fmt(pr.c[2])}),
    vec3(${fmt(pr.r[0])}, ${fmt(pr.r[1])}, ${fmt(pr.r[2])}),
    ${fmt(pr.baseY)}, ${fmt(pr.zBack)}, ${fmt(pr.xMin ?? -9.0)}, ${fmt(pr.xMax ?? 9.0)},
    pillowState.z, wreathState.w, 1.0
  );
  // 4. Hollow evergreen wreath ring + independent dangling crimson bow
  p = atticApplyCleanWreath(p, rgb, wreathState.x, wreathState.y);
  g.center = p;

  // 5. Real localized 3DGS warm light dimming for lamps, candles & dimmed fairy string lights
  if (lightStateA.x > 0.004) {
    float dLamp = length(p - vec3(${fmt(dl.c[0])}, ${fmt(dl.c[1])}, ${fmt(dl.c[2])}));
    float wLamp = smoothstep(${fmt(dl.rad)}, 0.12, dLamp) * lightStateA.x;
    g.rgba.rgb *= mix(1.0, 0.58, wLamp);
  }
  if (lightStateA.y > 0.004) {
    float dLan = length(p - vec3(${fmt(sl.c[0])}, ${fmt(sl.c[1])}, ${fmt(sl.c[2])}));
    float wLan = smoothstep(${fmt(sl.rad)}, 0.05, dLan) * lightStateA.y;
    g.rgba.rgb *= mix(1.0, 0.60, wLan);
  }
  if (lightStateA.z > 0.004) {
    float dSC = length(p - vec3(${fmt(sc.c[0])}, ${fmt(sc.c[1])}, ${fmt(sc.c[2])}));
    float wSC = smoothstep(${fmt(sc.rad)}, 0.04, dSC) * lightStateA.z;
    g.rgba.rgb *= mix(1.0, 0.52, wSC);
  }
  if (lightStateA.w > 0.004) {
    float dNC = length(p - vec3(${fmt(nc.c[0])}, ${fmt(nc.c[1])}, ${fmt(nc.c[2])}));
    float wNC = smoothstep(${fmt(nc.rad)}, 0.04, dNC) * lightStateA.w;
    g.rgba.rgb *= mix(1.0, 0.54, wNC);
  }
  if (lightStateB.x > 0.004) {
    float dRL = length(p - vec3(${fmt(rl.c[0])}, ${fmt(rl.c[1])}, ${fmt(rl.c[2])}));
    float wRL = smoothstep(${fmt(rl.rad)}, 0.05, dRL) * lightStateB.x;
    g.rgba.rgb *= mix(1.0, 0.54, wRL);
  }
  // When fairy lights are cycled to 'dim' mode, gently tone down upper bright warm ceiling bulbs
  if (lightStateB.y > 0.004 && p.y > ${fmt(p.fairyBandMinY)}) {
    float lum = dot(g.rgba.rgb, vec3(0.299, 0.587, 0.114));
    float warmBulb = smoothstep(0.50, 0.82, lum) * smoothstep(0.05, 0.18, g.rgba.r - g.rgba.b);
    float bandFade = smoothstep(${fmt(p.fairyBandMinY)}, ${fmt(p.fairyBandMinY + 0.35)}, p.y);
    g.rgba.rgb *= mix(1.0, 0.44, warmBulb * bandFade * lightStateB.y);
  }
  return g;
}
`;
}

// -----------------------------------------------------------------------------
// Whisper-Soft Procedural Acoustic Cues (Web Audio API, respects SOUND mute!)
// -----------------------------------------------------------------------------
export type AtticSoundKind =
  | 'pillow'
  | 'pillow-secret'
  | 'wreath'
  | 'lamp'
  | 'lantern'
  | 'candle-off'
  | 'candle-on'
  | 'fairy-lights'
  | 'music-box'
  | 'book'
  | 'window'
  | 'door';

export function playAtticAcousticCue(kind: AtticSoundKind, enabled = true, pitchMul = 1.0): void {
  if (!enabled) return;
  if (kind === 'book') {
    playCozyInteractionSfx('book-place', true, pitchMul);
    return;
  }
  runWithCozyAudio((ctx, dest) => {
    recordCozySfxDebug(`attic:${kind}`, ctx.state);
    const now = ctx.currentTime + 0.008;
    const playTone = (
      freq: number,
      offset: number,
      peak: number,
      decay: number,
      type: OscillatorType = 'sine',
      freqEnd?: number
    ) => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), t0 + decay);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t0);
      osc.stop(t0 + decay + 0.03);
    };

    const playSoftNoise = (
      offset: number,
      duration: number,
      freqHz: number,
      peak: number,
      q = 1.0,
      filterType: BiquadFilterType = 'bandpass'
    ) => {
      const sampleRate = ctx.sampleRate;
      const len = Math.max(1, Math.floor(sampleRate * duration));
      const buf = ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freqHz;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peak, now + offset);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(now + offset);
    };

    if (kind === 'pillow') {
      // Soft plush velvet pat (warm low fabric thump + subtle cotton rustle)
      playSoftNoise(0.0, 0.16, 480 * pitchMul, 0.42, 0.85, 'lowpass');
      playSoftNoise(0.01, 0.14, 1150 * pitchMul, 0.24, 1.0);
      playTone(185 * pitchMul, 0.0, 0.20, 0.14, 'sine', 88 * pitchMul);
    } else if (kind === 'pillow-secret') {
      // Plush pat followed by warm secret-discovery celesta sparkle
      playSoftNoise(0.0, 0.15, 500, 0.36, 0.85, 'lowpass');
      playTone(185, 0.0, 0.16, 0.13, 'sine', 92);
      playTone(1046.5, 0.08, 0.14, 0.46, 'sine');
      playTone(1567.98, 0.19, 0.13, 0.58, 'triangle');
    } else if (kind === 'wreath') {
      playSoftNoise(0.0, 0.20, 1750, 0.28, 1.0);
      playTone(2637.0, 0.02, 0.10, 0.38, 'sine');
      playTone(3520.0, 0.11, 0.075, 0.32, 'sine');
    } else if (kind === 'lamp') {
      // Crisp antique brass pull-chain switch click
      playTone(1240 * pitchMul, 0.0, 0.18, 0.052, 'triangle', 680 * pitchMul);
      playTone(540 * pitchMul, 0.02, 0.15, 0.065, 'sine', 280 * pitchMul);
    } else if (kind === 'lantern') {
      playTone(920 * pitchMul, 0.0, 0.12, 0.30, 'sine');
      playTone(1380 * pitchMul, 0.045, 0.09, 0.28, 'sine');
    } else if (kind === 'candle-off') {
      // Soft gentle exhale breath extinguishing a tiny flame
      playSoftNoise(0.0, 0.28, 960 * pitchMul, 0.36, 0.9);
      playTone(560 * pitchMul, 0.02, 0.065, 0.25, 'sine', 340 * pitchMul);
    } else if (kind === 'candle-on') {
      // Warm soft match spark + tender glow bloom chime
      playSoftNoise(0.0, 0.10, 2350, 0.26, 1.1);
      playTone(880 * pitchMul, 0.03, 0.12, 0.38, 'sine');
      playTone(1318.5 * pitchMul, 0.09, 0.10, 0.44, 'triangle');
    } else if (kind === 'fairy-lights') {
      // Delicate shimmering 3-note fairy bulb glissando
      const notes = [1567.98, 1975.53, 2637.02];
      notes.forEach((hz, i) => {
        playTone(hz * pitchMul, i * 0.075, 0.11, 0.46, 'sine');
      });
    } else if (kind === 'music-box') {
      const melody = [1318.51, 1567.98, 1975.53, 2093.0, 1567.98];
      melody.forEach((hz, i) => {
        playTone(hz, i * 0.16, 0.14, 0.78, 'sine');
        playTone(hz * 2.0, i * 0.16, 0.042, 0.38, 'triangle');
      });
    } else if (kind === 'window') {
      playTone(1760.0, 0.0, 0.10, 0.52, 'sine');
      playTone(2349.3, 0.08, 0.08, 0.48, 'sine');
    } else if (kind === 'door') {
      // Cozy wooden cabin latch + warm welcome chime
      playTone(260, 0.0, 0.20, 0.14, 'triangle', 130);
      playSoftNoise(0.0, 0.09, 440, 0.28, 0.9, 'lowpass');
      playTone(659.25, 0.05, 0.12, 0.48, 'sine');
      playTone(987.77, 0.12, 0.11, 0.56, 'sine');
    }
  });
}

export interface AtticLivingFrameState {
  splatDirty: boolean;
  deskLampDim: number;
  sillLanternDim: number;
  sillCandleDim: number;
  nookCandleDim: number;
  rightLanternDim: number;
  sillCandleSurge: number;
  nookCandleSurge: number;
  rightLanternSurge: number;
  fairyMode: AtticFairyLightMode;
  fairyBrightness: number;
  fairyWaveStrength: number;
  fairyPulseProgress: number;
  windowFlurry: number;
  anyAnimating: boolean;
}

export interface AtticLivingController {
  worldModifier: GsplatModifier;
  profile: AtticLiving3DProfile;
  triggerPillow: (
    id: 'pillow-pine' | 'pillow-burgundy-left' | 'pillow-burgundy-right',
    reducedMotion: boolean,
    soundEnabled: boolean
  ) => void;
  triggerWreath: (reducedMotion: boolean, soundEnabled: boolean) => void;
  toggleDeskLamp: (reducedMotion: boolean, soundEnabled: boolean) => boolean;
  toggleSillLantern: (reducedMotion: boolean, soundEnabled: boolean) => boolean;
  toggleCandle: (
    id: 'sill-candle' | 'left-nook-candle' | 'right-lantern',
    reducedMotion: boolean,
    soundEnabled: boolean
  ) => boolean;
  cycleFairyLights: (reducedMotion: boolean, soundEnabled: boolean) => AtticFairyLightMode;
  triggerMusicBox: (soundEnabled: boolean) => void;
  triggerBook: (soundEnabled: boolean) => void;
  triggerWindowFlurry: (soundEnabled: boolean) => void;
  update: (dt: number) => AtticLivingFrameState;
  getDebugState: () => {
    pillowAnglesDeg: [number, number, number];
    wreathAngleDeg: number;
    wreathBowAngleDeg: number;
    deskLampOn: boolean;
    sillLanternOn: boolean;
    sillCandleOn: boolean;
    nookCandleOn: boolean;
    rightLanternOn: boolean;
    fairyMode: AtticFairyLightMode;
    windowFlurry: number;
  };
}

export function createAtticLivingController(variant: AtticViewportVariant): AtticLivingController {
  const profile = ATTIC_LIVING_3D_PROFILES[variant];

  const pillowVec = new THREE.Vector4(0, 0, 0, 0); // x: pineTheta, y: burgLTheta, z: burgRTheta, w: pinePlush
  const wreathVec = new THREE.Vector4(0, 0, 0, 0); // x: ringTheta, y: bowTheta, z: burgLPlush, w: burgRPlush
  const lightAVec = new THREE.Vector4(0, 0, 0, 0); // x: deskLampDim, y: sillLanternDim, z: sillCandleDim, w: nookCandleDim
  const lightBVec = new THREE.Vector4(0, 0, 0, 0); // x: rightLanternDim, y: fairyDim, z: 0, w: 0

  const uPillow = dyno.dynoVec4(pillowVec, 'uAtticPillowState');
  const uWreath = dyno.dynoVec4(wreathVec, 'uAtticWreathState');
  const uLightA = dyno.dynoVec4(lightAVec, 'uAtticLightStateA');
  const uLightB = dyno.dynoVec4(lightBVec, 'uAtticLightStateB');
  const glsl = buildAtticWorldModifierGlsl(profile);

  const worldModifier = dyno.dynoBlock(
    { gsplat: dyno.Gsplat },
    { gsplat: dyno.Gsplat },
    ({ gsplat }) => {
      if (!gsplat) throw new Error('[AtticLivingFeedback] Missing gsplat input');
      const op = dyno.dyno({
        inTypes: {
          gsplat: dyno.Gsplat,
          pillowState: 'vec4',
          wreathState: 'vec4',
          lightStateA: 'vec4',
          lightStateB: 'vec4',
        },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: {
          gsplat,
          pillowState: uPillow,
          wreathState: uWreath,
          lightStateA: uLightA,
          lightStateB: uLightB,
        },
        globals: () => [dyno.defineGsplat, glsl],
        statements: ({ inputs, outputs }) => [
          `${outputs.gsplat} = applyAtticLivingDeform(${inputs.gsplat}, ${inputs.pillowState}, ${inputs.wreathState}, ${inputs.lightStateA}, ${inputs.lightStateB});`,
        ],
      });
      return { gsplat: op.outputs.gsplat };
    }
  );

  // Snappier, lighter damped springs (crisp plush motion, zero heavy rubbery oscillation!)
  const springs = [
    { theta: 0, omega: 0, active: false, dir: 1, wn: 11.8, zeta: 0.34 }, // 0: pine pillow
    { theta: 0, omega: 0, active: false, dir: -1, wn: 11.4, zeta: 0.35 }, // 1: burg left
    { theta: 0, omega: 0, active: false, dir: 1, wn: 11.6, zeta: 0.35 }, // 2: burg right
    { theta: 0, omega: 0, active: false, dir: 1, wn: 9.8, zeta: 0.28 }, // 3: wreath evergreen ring
    { theta: 0, omega: 0, active: false, dir: -1, wn: 8.2, zeta: 0.22 }, // 4: wreath hanging crimson bow
  ];

  // Tactile pat-and-fluff rebound curves for each pillow (-1 = idle)
  const plushTimers = [-1, -1, -1];
  const plushVals = [0, 0, 0];

  let deskLampOn = true;
  let deskLampDimCur = 0;
  let sillLanternOn = true;
  let sillLanternDimCur = 0;
  let sillCandleOn = true;
  let sillCandleDimCur = 0;
  let sillCandleSurgeTime = -1;
  let nookCandleOn = true;
  let nookCandleDimCur = 0;
  let nookCandleSurgeTime = -1;
  let rightLanternOn = true;
  let rightLanternDimCur = 0;
  let rightLanternSurgeTime = -1;

  let fairyMode: AtticFairyLightMode = 'breathe';
  let fairyDimCur = 0;
  let fairyWaveStrengthCur = 0;
  let fairyPulseTime = -1;

  let windowFlurryTime = -1;
  let windowFlurryVal = 0;
  let needsFlush = false;

  const frameState: AtticLivingFrameState = {
    splatDirty: false,
    deskLampDim: 0,
    sillLanternDim: 0,
    sillCandleDim: 0,
    nookCandleDim: 0,
    rightLanternDim: 0,
    sillCandleSurge: 0,
    nookCandleSurge: 0,
    rightLanternSurge: 0,
    fairyMode: 'breathe',
    fairyBrightness: 1,
    fairyWaveStrength: 0,
    fairyPulseProgress: -1,
    windowFlurry: 0,
    anyAnimating: false,
  };

  const impulseSpring = (idx: number, strength: number, reducedMotion: boolean) => {
    if (reducedMotion) return;
    const sp = springs[idx];
    const d = sp.dir;
    sp.dir = -d;
    sp.omega = THREE.MathUtils.clamp(sp.omega * 0.25 + d * strength, -1.1, 1.1);
    sp.active = true;
    needsFlush = true;
  };

  const triggerPillow = (
    id: 'pillow-pine' | 'pillow-burgundy-left' | 'pillow-burgundy-right',
    reducedMotion: boolean,
    soundEnabled: boolean
  ) => {
    if (id === 'pillow-pine') {
      impulseSpring(0, 0.74, reducedMotion);
      if (!reducedMotion) plushTimers[0] = 0.001;
      playAtticAcousticCue('pillow-secret', soundEnabled);
    } else if (id === 'pillow-burgundy-left') {
      impulseSpring(1, 0.78, reducedMotion);
      if (!reducedMotion) plushTimers[1] = 0.001;
      playAtticAcousticCue('pillow', soundEnabled, 0.96);
    } else {
      impulseSpring(2, 0.92, reducedMotion);
      if (!reducedMotion) plushTimers[2] = 0.001;
      playAtticAcousticCue('pillow', soundEnabled, 1.06);
    }
  };

  const triggerWreath = (reducedMotion: boolean, soundEnabled: boolean) => {
    // Subtle restrained ring rustle + livelier hanging ribbon bow sway
    impulseSpring(3, 0.42, reducedMotion);
    impulseSpring(4, 0.68, reducedMotion);
    playAtticAcousticCue('wreath', soundEnabled);
  };

  const toggleDeskLamp = (reducedMotion: boolean, soundEnabled: boolean): boolean => {
    deskLampOn = !deskLampOn;
    needsFlush = true;
    if (reducedMotion) deskLampDimCur = deskLampOn ? 0 : 1;
    playAtticAcousticCue('lamp', soundEnabled, deskLampOn ? 1.08 : 0.88);
    return deskLampOn;
  };

  const toggleSillLantern = (reducedMotion: boolean, soundEnabled: boolean): boolean => {
    sillLanternOn = !sillLanternOn;
    needsFlush = true;
    if (reducedMotion) sillLanternDimCur = sillLanternOn ? 0 : 1;
    playAtticAcousticCue('lantern', soundEnabled, sillLanternOn ? 1.06 : 0.88);
    return sillLanternOn;
  };

  const toggleCandle = (
    id: 'sill-candle' | 'left-nook-candle' | 'right-lantern',
    reducedMotion: boolean,
    soundEnabled: boolean
  ): boolean => {
    needsFlush = true;
    if (id === 'sill-candle') {
      sillCandleOn = !sillCandleOn;
      if (reducedMotion) sillCandleDimCur = sillCandleOn ? 0 : 1;
      if (sillCandleOn && !reducedMotion) sillCandleSurgeTime = 0.001;
      playAtticAcousticCue(sillCandleOn ? 'candle-on' : 'candle-off', soundEnabled, 1.04);
      return sillCandleOn;
    }
    if (id === 'left-nook-candle') {
      nookCandleOn = !nookCandleOn;
      if (reducedMotion) nookCandleDimCur = nookCandleOn ? 0 : 1;
      if (nookCandleOn && !reducedMotion) nookCandleSurgeTime = 0.001;
      playAtticAcousticCue(nookCandleOn ? 'candle-on' : 'candle-off', soundEnabled, 0.94);
      return nookCandleOn;
    }
    rightLanternOn = !rightLanternOn;
    if (reducedMotion) rightLanternDimCur = rightLanternOn ? 0 : 1;
    if (rightLanternOn && !reducedMotion) rightLanternSurgeTime = 0.001;
    playAtticAcousticCue(rightLanternOn ? 'candle-on' : 'candle-off', soundEnabled, 0.88);
    return rightLanternOn;
  };

  const cycleFairyLights = (
    reducedMotion: boolean,
    soundEnabled: boolean
  ): AtticFairyLightMode => {
    if (fairyMode === 'breathe') fairyMode = 'wave';
    else if (fairyMode === 'wave') fairyMode = 'dim';
    else fairyMode = 'breathe';
    needsFlush = true;
    if (reducedMotion) {
      fairyDimCur = fairyMode === 'dim' ? 1 : 0;
      fairyWaveStrengthCur = fairyMode === 'wave' ? 1 : 0;
    } else {
      fairyPulseTime = 0.001;
    }
    const pitch = fairyMode === 'wave' ? 1.08 : fairyMode === 'dim' ? 0.84 : 1.0;
    playAtticAcousticCue('fairy-lights', soundEnabled, pitch);
    return fairyMode;
  };

  const triggerMusicBox = (soundEnabled: boolean) => {
    playAtticAcousticCue('music-box', soundEnabled);
  };

  const triggerBook = (soundEnabled: boolean) => {
    playAtticAcousticCue('book', soundEnabled);
  };

  const triggerWindowFlurry = (soundEnabled: boolean) => {
    windowFlurryTime = 0.001;
    playAtticAcousticCue('window', soundEnabled);
  };

  const stepDim = (cur: number, target: number, rate: number, dt: number): [number, boolean] => {
    if (Math.abs(target - cur) <= 0.002) return [target, false];
    let next = cur + (target - cur) * (1 - Math.exp(-dt * rate));
    if (Math.abs(target - next) <= 0.002) next = target;
    return [next, true];
  };

  const stepSurge = (t: number, dt: number): [number, number] => {
    if (t <= 0) return [-1, 0];
    const next = t + dt;
    if (next >= 1.15) return [-1, 0];
    const val = Math.sin((next / 1.15) * Math.PI) * (0.78 + 0.22 * Math.sin(next * 18.0));
    return [next, Math.max(0, val)];
  };

  const update = (dt: number): AtticLivingFrameState => {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    let dirty = needsFlush;
    needsFlush = false;

    const sub = 2;
    const h = safeDt / sub;
    let anySpring = false;
    for (let i = 0; i < springs.length; i++) {
      const sp = springs[i];
      if (!sp.active) continue;
      for (let s = 0; s < sub; s++) {
        const accel = -2 * sp.zeta * sp.wn * sp.omega - sp.wn * sp.wn * sp.theta;
        sp.omega += accel * h;
        sp.theta += sp.omega * h;
      }
      if (Math.abs(sp.theta) < 0.0003 && Math.abs(sp.omega) < 0.003) {
        sp.theta = 0;
        sp.omega = 0;
        sp.active = false;
        dirty = true;
      } else {
        anySpring = true;
        dirty = true;
      }
    }

    // Crisp pat-squish (-0.45 dip at 0.14s) then plush fluff rebound (+1.0 peak at 0.42s) -> 0 at 0.72s
    let anyPlush = false;
    for (let i = 0; i < 3; i++) {
      if (plushTimers[i] <= 0) {
        plushVals[i] = 0;
        continue;
      }
      plushTimers[i] += safeDt;
      const t = plushTimers[i];
      if (t >= 0.72) {
        plushTimers[i] = -1;
        plushVals[i] = 0;
      } else {
        const norm = t / 0.72;
        plushVals[i] = -Math.sin(norm * Math.PI * 2.0) * Math.exp(-norm * 2.1);
        anyPlush = true;
      }
      dirty = true;
    }

    let ch = false;
    [deskLampDimCur, ch] = stepDim(deskLampDimCur, deskLampOn ? 0 : 1, 6.5, safeDt);
    if (ch) dirty = true;
    [sillLanternDimCur, ch] = stepDim(sillLanternDimCur, sillLanternOn ? 0 : 1, 5.8, safeDt);
    if (ch) dirty = true;
    [sillCandleDimCur, ch] = stepDim(sillCandleDimCur, sillCandleOn ? 0 : 1, 7.2, safeDt);
    if (ch) dirty = true;
    [nookCandleDimCur, ch] = stepDim(nookCandleDimCur, nookCandleOn ? 0 : 1, 7.2, safeDt);
    if (ch) dirty = true;
    [rightLanternDimCur, ch] = stepDim(rightLanternDimCur, rightLanternOn ? 0 : 1, 6.4, safeDt);
    if (ch) dirty = true;
    [fairyDimCur, ch] = stepDim(fairyDimCur, fairyMode === 'dim' ? 1 : 0, 5.2, safeDt);
    if (ch) dirty = true;

    const waveTarget = fairyMode === 'wave' ? 1 : 0;
    fairyWaveStrengthCur += (waveTarget - fairyWaveStrengthCur) * (1 - Math.exp(-safeDt * 4.5));

    let pulseProg = -1;
    if (fairyPulseTime > 0) {
      fairyPulseTime += safeDt;
      if (fairyPulseTime >= 1.35) {
        fairyPulseTime = -1;
      } else {
        pulseProg = fairyPulseTime / 1.35;
      }
    }

    let sillSurge = 0;
    let nookSurge = 0;
    let rightSurge = 0;
    [sillCandleSurgeTime, sillSurge] = stepSurge(sillCandleSurgeTime, safeDt);
    [nookCandleSurgeTime, nookSurge] = stepSurge(nookCandleSurgeTime, safeDt);
    [rightLanternSurgeTime, rightSurge] = stepSurge(rightLanternSurgeTime, safeDt);

    if (windowFlurryTime > 0) {
      windowFlurryTime += safeDt;
      if (windowFlurryTime >= 5.2) {
        windowFlurryTime = -1;
        windowFlurryVal = 0;
      } else if (windowFlurryTime < 0.7) {
        windowFlurryVal = windowFlurryTime / 0.7;
      } else if (windowFlurryTime < 3.4) {
        windowFlurryVal = 1.0;
      } else {
        windowFlurryVal = Math.max(0, 1 - (windowFlurryTime - 3.4) / 1.8);
      }
    }

    pillowVec.set(springs[0].theta, springs[1].theta, springs[2].theta, plushVals[0]);
    wreathVec.set(springs[3].theta, springs[4].theta, plushVals[1], plushVals[2]);
    lightAVec.set(deskLampDimCur, sillLanternDimCur, sillCandleDimCur, nookCandleDimCur);
    lightBVec.set(rightLanternDimCur, fairyDimCur, 0, 0);

    frameState.splatDirty = dirty;
    frameState.deskLampDim = deskLampDimCur;
    frameState.sillLanternDim = sillLanternDimCur;
    frameState.sillCandleDim = sillCandleDimCur;
    frameState.nookCandleDim = nookCandleDimCur;
    frameState.rightLanternDim = rightLanternDimCur;
    frameState.sillCandleSurge = sillSurge;
    frameState.nookCandleSurge = nookSurge;
    frameState.rightLanternSurge = rightSurge;
    frameState.fairyMode = fairyMode;
    frameState.fairyBrightness = fairyMode === 'wave' ? 1.28 : 1 - fairyDimCur * 0.76;
    frameState.fairyWaveStrength = fairyWaveStrengthCur;
    frameState.fairyPulseProgress = pulseProg;
    frameState.windowFlurry = windowFlurryVal;
    frameState.anyAnimating =
      anySpring || anyPlush || windowFlurryTime > 0 || fairyPulseTime > 0 || sillSurge > 0 || nookSurge > 0 || rightSurge > 0;
    return frameState;
  };

  return {
    worldModifier,
    profile,
    triggerPillow,
    triggerWreath,
    toggleDeskLamp,
    toggleSillLantern,
    toggleCandle,
    cycleFairyLights,
    triggerMusicBox,
    triggerBook,
    triggerWindowFlurry,
    update,
    getDebugState: () => ({
      pillowAnglesDeg: [
        +(THREE.MathUtils.radToDeg(springs[0].theta)).toFixed(2),
        +(THREE.MathUtils.radToDeg(springs[1].theta)).toFixed(2),
        +(THREE.MathUtils.radToDeg(springs[2].theta)).toFixed(2),
      ],
      wreathAngleDeg: +(THREE.MathUtils.radToDeg(springs[3].theta)).toFixed(2),
      wreathBowAngleDeg: +(THREE.MathUtils.radToDeg(springs[4].theta)).toFixed(2),
      deskLampOn,
      sillLanternOn,
      sillCandleOn,
      nookCandleOn,
      rightLanternOn,
      fairyMode,
      windowFlurry: +windowFlurryVal.toFixed(2),
    }),
  };
}
