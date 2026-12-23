import * as THREE from 'three';
import { dyno, type GsplatModifier } from '@sparkjsdev/spark';
import type { AtticViewportVariant } from './atticAssets';

export type AtticLivingTargetId =
  | 'pillow-pine'
  | 'pillow-burgundy-left'
  | 'pillow-burgundy-right'
  | 'wall-wreath'
  | 'desk-lamp'
  | 'sill-lantern'
  | 'jewelry-box'
  | 'bench-book'
  | 'window-view';

export interface AtticLivingTargetDef {
  id: AtticLivingTargetId;
  labelZh: string;
  labelEn: string;
  hintZh: string;
  toastZh?: string;
  /** Desktop 16:9 normalized [u0, v0, u1, v1] */
  desktopUvRect: [number, number, number, number];
  /** Mobile 9:16 normalized [u0, v0, u1, v1] */
  mobileUvRect: [number, number, number, number];
  /** Warm/cool hover aura RGB [0..1] */
  auraColor: [number, number, number];
  /** Background surface yields raycast priority to smaller foreground props (e.g. sill-lantern over window-view) */
  isBackgroundSurface?: boolean;
}

export const ATTIC_LIVING_TARGETS: AtticLivingTargetDef[] = [
  {
    id: 'pillow-pine',
    labelZh: '圣诞树刺绣抱枕',
    labelEn: 'Pine Pillow',
    hintZh: '轻拍抱枕，似乎藏着什么秘密…',
    desktopUvRect: [0.356, 0.480, 0.448, 0.578],
    mobileUvRect: [0.326, 0.556, 0.435, 0.606],
    auraColor: [1.0, 0.88, 0.56],
  },
  {
    id: 'pillow-burgundy-left',
    labelZh: '酒红丝绒抱枕',
    labelEn: 'Velvet Pillow',
    hintZh: '轻轻拍松床头的酒红抱枕',
    desktopUvRect: [0.295, 0.470, 0.355, 0.608],
    mobileUvRect: [0.236, 0.548, 0.324, 0.614],
    auraColor: [0.96, 0.62, 0.66],
  },
  {
    id: 'pillow-burgundy-right',
    labelZh: '右侧丝绒抱枕',
    labelEn: 'Velvet Pillow',
    hintZh: '轻轻拍松床尾靠枕',
    desktopUvRect: [0.626, 0.496, 0.706, 0.594],
    mobileUvRect: [0.656, 0.562, 0.758, 0.610],
    auraColor: [0.96, 0.62, 0.66],
  },
  {
    id: 'wall-wreath',
    labelZh: '墙面圣诞花环',
    labelEn: 'Wall Wreath',
    hintZh: '轻触花环，感受冬日松枝摇曳',
    desktopUvRect: [0.618, 0.268, 0.694, 0.422],
    mobileUvRect: [0.650, 0.452, 0.752, 0.530],
    auraColor: [0.76, 0.94, 0.74],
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
    id: 'sill-lantern',
    labelZh: '窗台煤油灯',
    labelEn: 'Sill Lantern',
    hintZh: '轻触切换窗台灯火明暗',
    desktopUvRect: [0.550, 0.402, 0.586, 0.490],
    mobileUvRect: [0.568, 0.514, 0.608, 0.562],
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
    hintZh: '轻轻翻动冬夜枕边读物',
    toastZh: '冬夜旧书 · 书页在暖光下轻轻翻动',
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

interface AtticLiving3DProfile {
  colliders: Record<AtticLivingTargetId, AtticBoxProfile>;
  pillowPine: { c: [number, number, number]; r: [number, number, number]; baseY: number };
  pillowBurgL: { c: [number, number, number]; r: [number, number, number]; baseY: number };
  pillowBurgR: { c: [number, number, number]; r: [number, number, number]; baseY: number };
  wreath: { c: [number, number, number]; r: [number, number, number]; pivotY: number };
  deskLampPool: { c: [number, number, number]; rad: number };
  sillLanternPool: { c: [number, number, number]; rad: number };
}

/**
 * Surgically measured 3D metric Gaussian clusters directly from `attic_desktop_sharp_opt.ply`
 * and `attic_mobile_sharp_opt.ply` — zero edits to SPZ files, real-time GPU deformation!
 */
export const ATTIC_LIVING_3D_PROFILES: Record<AtticViewportVariant, AtticLiving3DProfile> = {
  desktop: {
    colliders: {
      'pillow-pine': { pos3: [-0.520, -0.094, -4.31], size3: [0.48, 0.30, 0.42] },
      'pillow-burgundy-left': { pos3: [-0.885, -0.120, -4.16], size3: [0.34, 0.40, 0.42] },
      'pillow-burgundy-right': { pos3: [0.882, -0.135, -4.23], size3: [0.42, 0.30, 0.42] },
      'wall-wreath': { pos3: [1.052, 0.588, -5.365], size3: [0.51, 0.58, 0.24] },
      'desk-lamp': { pos3: [-1.46, 0.16, -2.76], size3: [0.46, 0.42, 0.44] },
      'sill-lantern': { pos3: [0.457, 0.204, -5.347], size3: [0.26, 0.34, 0.36] },
      'jewelry-box': { pos3: [1.365, -0.276, -2.726], size3: [0.26, 0.18, 0.38] },
      'bench-book': { pos3: [0.586, -0.523, -3.376], size3: [0.34, 0.16, 0.32] },
      'window-view': { pos3: [0.011, 0.644, -5.637], size3: [1.22, 1.14, 0.42] },
    },
    pillowPine: { c: [-0.542, -0.094, -4.34], r: [0.27, 0.17, 0.28], baseY: -0.245 },
    pillowBurgL: { c: [-0.860, -0.120, -4.18], r: [0.22, 0.22, 0.28], baseY: -0.315 },
    pillowBurgR: { c: [0.882, -0.135, -4.25], r: [0.23, 0.17, 0.28], baseY: -0.285 },
    wreath: { c: [1.052, 0.588, -5.365], r: [0.27, 0.31, 0.18], pivotY: 0.855 },
    deskLampPool: { c: [-1.34, -0.12, -2.72], rad: 1.05 },
    sillLanternPool: { c: [0.457, 0.204, -5.347], rad: 0.52 },
  },
  mobile: {
    colliders: {
      'pillow-pine': { pos3: [-0.59, -0.699, -6.87], size3: [0.54, 0.42, 0.52] },
      'pillow-burgundy-left': { pos3: [-1.04, -0.692, -6.71], size3: [0.42, 0.54, 0.52] },
      'pillow-burgundy-right': { pos3: [1.003, -0.741, -6.85], size3: [0.50, 0.42, 0.52] },
      'wall-wreath': { pos3: [1.190, 0.095, -8.375], size3: [0.60, 0.82, 0.30] },
      'desk-lamp': { pos3: [-1.42, -0.14, -4.76], size3: [0.48, 0.52, 0.52] },
      'sill-lantern': { pos3: [0.530, -0.407, -8.516], size3: [0.28, 0.50, 0.42] },
      'jewelry-box': { pos3: [1.519, -0.792, -4.670], size3: [0.28, 0.24, 0.44] },
      'bench-book': { pos3: [0.663, -1.137, -5.354], size3: [0.40, 0.22, 0.44] },
      'window-view': { pos3: [0.003, 0.142, -8.699], size3: [1.41, 1.64, 0.50] },
    },
    pillowPine: { c: [-0.614, -0.699, -6.92], r: [0.31, 0.23, 0.38], baseY: -0.905 },
    pillowBurgL: { c: [-1.01, -0.692, -6.75], r: [0.26, 0.29, 0.36], baseY: -0.955 },
    pillowBurgR: { c: [1.003, -0.741, -6.90], r: [0.27, 0.22, 0.38], baseY: -0.945 },
    wreath: { c: [1.190, 0.095, -8.375], r: [0.32, 0.42, 0.22], pivotY: 0.465 },
    deskLampPool: { c: [-1.32, -0.52, -4.72], rad: 1.38 },
    sillLanternPool: { c: [0.530, -0.407, -8.516], rad: 0.68 },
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

  return /* glsl */ `
vec3 atticApplyPillowSway(vec3 pos, vec3 center, vec3 rad, float baseY, float angle, float puff) {
  if (abs(angle) < 0.0005 && abs(puff) < 0.0005) return pos;
  vec3 rel = (pos - center) / rad;
  float r2 = dot(rel, rel);
  if (r2 >= 1.25) return pos;
  float mask = smoothstep(1.22, 0.45, r2);
  // Keep pillow bottom tucked cleanly against mattress while top rocks & fluffs naturally
  float hFrac = clamp((pos.y - baseY) / max(0.08, rad.y * 1.9), 0.0, 1.0);
  float w = mask * smoothstep(0.0, 0.28, hFrac);
  if (w <= 0.001) return pos;

  vec3 pivot = vec3(center.x, baseY, center.z);
  vec3 d = pos - pivot;
  float a = angle * w;
  float c = cos(a);
  float s = sin(a);
  vec3 rot = vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
  // Subtle organic pillow puff forward & slightly up on pat
  rot.y += puff * 0.022 * w * hFrac;
  rot.z += puff * 0.026 * w * (1.0 - abs(rel.x) * 0.4);
  return pivot + rot;
}

vec3 atticApplyWreathSway(vec3 pos, vec3 center, vec3 rad, float pivotY, float angle) {
  if (abs(angle) < 0.0005) return pos;
  vec3 rel = (pos - center) / rad;
  float r2 = dot(rel, rel);
  if (r2 >= 1.25) return pos;
  float mask = smoothstep(1.22, 0.45, r2);
  float drop = clamp((pivotY - pos.y) / max(0.12, rad.y * 1.85), 0.0, 1.0);
  float w = mask * smoothstep(0.0, 0.22, drop);
  if (w <= 0.001) return pos;
  vec3 pivot = vec3(center.x, pivotY, center.z);
  vec3 d = pos - pivot;
  float a = angle * w;
  float c = cos(a);
  float s = sin(a);
  return pivot + vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
}

Gsplat applyAtticLivingDeform(Gsplat g, vec4 pillowState, vec4 miscState) {
  vec3 p = g.center;
  // 1. Pine-tree embroidered pillow (x = sway angle, w = fluff puff)
  p = atticApplyPillowSway(
    p,
    vec3(${fmt(pp.c[0])}, ${fmt(pp.c[1])}, ${fmt(pp.c[2])}),
    vec3(${fmt(pp.r[0])}, ${fmt(pp.r[1])}, ${fmt(pp.r[2])}),
    ${fmt(pp.baseY)},
    pillowState.x,
    pillowState.w
  );
  // 2. Left burgundy velvet pillow
  p = atticApplyPillowSway(
    p,
    vec3(${fmt(pl.c[0])}, ${fmt(pl.c[1])}, ${fmt(pl.c[2])}),
    vec3(${fmt(pl.r[0])}, ${fmt(pl.r[1])}, ${fmt(pl.r[2])}),
    ${fmt(pl.baseY)},
    pillowState.y,
    abs(pillowState.y) * 6.0
  );
  // 3. Right burgundy velvet pillow
  p = atticApplyPillowSway(
    p,
    vec3(${fmt(pr.c[0])}, ${fmt(pr.c[1])}, ${fmt(pr.c[2])}),
    vec3(${fmt(pr.r[0])}, ${fmt(pr.r[1])}, ${fmt(pr.r[2])}),
    ${fmt(pr.baseY)},
    pillowState.z,
    abs(pillowState.z) * 6.0
  );
  // 4. Wall Christmas wreath gentle hanging sway
  p = atticApplyWreathSway(
    p,
    vec3(${fmt(wr.c[0])}, ${fmt(wr.c[1])}, ${fmt(wr.c[2])}),
    vec3(${fmt(wr.r[0])}, ${fmt(wr.r[1])}, ${fmt(wr.r[2])}),
    ${fmt(wr.pivotY)},
    miscState.x
  );
  g.center = p;

  // 5. Restrained real 3DGS warmth dimming when brass desk lamp or sill lantern is toggled softer
  if (miscState.y > 0.004) {
    float dLamp = length(p - vec3(${fmt(dl.c[0])}, ${fmt(dl.c[1])}, ${fmt(dl.c[2])}));
    float wLamp = smoothstep(${fmt(dl.rad)}, 0.12, dLamp) * miscState.y;
    g.rgba.rgb *= mix(1.0, 0.58, wLamp);
  }
  if (miscState.z > 0.004) {
    float dLan = length(p - vec3(${fmt(sl.c[0])}, ${fmt(sl.c[1])}, ${fmt(sl.c[2])}));
    float wLan = smoothstep(${fmt(sl.rad)}, 0.06, dLan) * miscState.z;
    g.rgba.rgb *= mix(1.0, 0.62, wLan);
  }
  return g;
}
`;
}

// -----------------------------------------------------------------------------
// Whisper-Soft Procedural Acoustic Cues (Web Audio API, respects SOUND mute!)
// -----------------------------------------------------------------------------
let atticAudioCtx: AudioContext | null = null;

function getAtticAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!atticAudioCtx) atticAudioCtx = new AudioCtx();
    if (atticAudioCtx.state === 'suspended') {
      atticAudioCtx.resume().catch(() => {});
    }
    return atticAudioCtx;
  } catch {
    return null;
  }
}

export type AtticSoundKind =
  | 'pillow'
  | 'pillow-secret'
  | 'wreath'
  | 'lamp'
  | 'lantern'
  | 'music-box'
  | 'book'
  | 'window'
  | 'door';

export function playAtticAcousticCue(kind: AtticSoundKind, enabled = true, pitchMul = 1.0): void {
  if (!enabled) return;
  const ctx = getAtticAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      offset: number,
      peak: number,
      decay: number,
      type: OscillatorType = 'sine'
    ) => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + decay + 0.02);
    };

    const playSoftNoise = (offset: number, duration: number, freqHz: number, peak: number) => {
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
      filter.type = 'bandpass';
      filter.frequency.value = freqHz;
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peak, now + offset);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + offset);
    };

    if (kind === 'pillow') {
      // Soft plush cotton pat + whisper warmth
      playSoftNoise(0.0, 0.14, 520 * pitchMul, 0.032);
      playTone(210 * pitchMul, 0.0, 0.012, 0.14, 'sine');
    } else if (kind === 'pillow-secret') {
      // Plush pat followed by warm secret-discovery celesta two-note sparkle
      playSoftNoise(0.0, 0.14, 540, 0.03);
      playTone(1046.5, 0.09, 0.014, 0.42, 'sine');
      playTone(1567.98, 0.21, 0.013, 0.54, 'triangle');
    } else if (kind === 'wreath') {
      playSoftNoise(0.0, 0.18, 1600, 0.018);
      playTone(2637.0, 0.02, 0.011, 0.34, 'sine');
      playTone(3520.0, 0.11, 0.008, 0.28, 'sine');
    } else if (kind === 'lamp') {
      playTone(1180 * pitchMul, 0.0, 0.017, 0.045, 'triangle');
      playTone(540 * pitchMul, 0.018, 0.013, 0.055, 'sine');
    } else if (kind === 'lantern') {
      playTone(920 * pitchMul, 0.0, 0.010, 0.26, 'sine');
      playTone(1380 * pitchMul, 0.04, 0.007, 0.24, 'sine');
    } else if (kind === 'music-box') {
      // Delicate 5-note vintage holiday music-box motif
      const melody = [1318.51, 1567.98, 1975.53, 2093.0, 1567.98];
      melody.forEach((hz, i) => {
        playTone(hz, i * 0.16, 0.015, 0.72, 'sine');
        playTone(hz * 2.0, i * 0.16, 0.004, 0.35, 'triangle');
      });
    } else if (kind === 'book') {
      // Crisp quiet parchment page turn
      playSoftNoise(0.0, 0.16, 1850, 0.022);
      playSoftNoise(0.08, 0.12, 1300, 0.014);
    } else if (kind === 'window') {
      playTone(1760.0, 0.0, 0.009, 0.48, 'sine');
      playTone(2349.3, 0.08, 0.007, 0.45, 'sine');
    } else if (kind === 'door') {
      // Cozy wooden cabin latch + warm welcome chime
      playTone(293.66, 0.0, 0.016, 0.14, 'triangle');
      playTone(659.25, 0.05, 0.012, 0.45, 'sine');
      playTone(987.77, 0.12, 0.011, 0.52, 'sine');
    }
  } catch {
    // Ignore blocked audio context
  }
}

export interface AtticLivingFrameState {
  splatDirty: boolean;
  deskLampDim: number;
  sillLanternDim: number;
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
  triggerMusicBox: (soundEnabled: boolean) => void;
  triggerBook: (soundEnabled: boolean) => void;
  triggerWindowFlurry: (soundEnabled: boolean) => void;
  update: (dt: number) => AtticLivingFrameState;
  getDebugState: () => {
    pillowAnglesDeg: [number, number, number];
    wreathAngleDeg: number;
    deskLampOn: boolean;
    sillLanternOn: boolean;
    windowFlurry: number;
  };
}

export function createAtticLivingController(variant: AtticViewportVariant): AtticLivingController {
  const profile = ATTIC_LIVING_3D_PROFILES[variant];

  const pillowVec = new THREE.Vector4(0, 0, 0, 0); // x: pine, y: burgL, z: burgR, w: pinePuff
  const miscVec = new THREE.Vector4(0, 0, 0, 0); // x: wreathAngle, y: deskLampDim, z: sillLanternDim
  const uPillow = dyno.dynoVec4(pillowVec, 'uAtticPillowState');
  const uMisc = dyno.dynoVec4(miscVec, 'uAtticMiscState');
  const glsl = buildAtticWorldModifierGlsl(profile);

  const worldModifier = dyno.dynoBlock(
    { gsplat: dyno.Gsplat },
    { gsplat: dyno.Gsplat },
    ({ gsplat }) => {
      if (!gsplat) throw new Error('[AtticLivingFeedback] Missing gsplat input');
      const op = dyno.dyno({
        inTypes: { gsplat: dyno.Gsplat, pillowState: 'vec4', miscState: 'vec4' },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: { gsplat, pillowState: uPillow, miscState: uMisc },
        globals: () => [dyno.defineGsplat, glsl],
        statements: ({ inputs, outputs }) => [
          `${outputs.gsplat} = applyAtticLivingDeform(${inputs.gsplat}, ${inputs.pillowState}, ${inputs.miscState});`,
        ],
      });
      return { gsplat: op.outputs.gsplat };
    }
  );

  // Damped spring oscillators for 3 pillows + wall wreath
  const springs = [
    { theta: 0, omega: 0, active: false, dir: 1, wn: 9.8, zeta: 0.28 }, // 0: pine pillow
    { theta: 0, omega: 0, active: false, dir: -1, wn: 9.2, zeta: 0.29 }, // 1: burg left
    { theta: 0, omega: 0, active: false, dir: 1, wn: 9.4, zeta: 0.29 }, // 2: burg right
    { theta: 0, omega: 0, active: false, dir: 1, wn: 7.4, zeta: 0.22 }, // 3: wall wreath
  ];

  let pinePuffTime = -1;
  let deskLampOn = true;
  let deskLampDimCur = 0;
  let sillLanternOn = true;
  let sillLanternDimCur = 0;
  let windowFlurryTime = -1;
  let windowFlurryVal = 0;
  let needsFlush = false;

  const frameState: AtticLivingFrameState = {
    splatDirty: false,
    deskLampDim: 0,
    sillLanternDim: 0,
    windowFlurry: 0,
    anyAnimating: false,
  };

  const impulseSpring = (idx: number, strength: number, reducedMotion: boolean) => {
    if (reducedMotion) return;
    const sp = springs[idx];
    const d = sp.dir;
    sp.dir = -d;
    sp.omega = THREE.MathUtils.clamp(sp.omega * 0.3 + d * strength, -1.5, 1.5);
    sp.active = true;
    needsFlush = true;
  };

  const triggerPillow = (
    id: 'pillow-pine' | 'pillow-burgundy-left' | 'pillow-burgundy-right',
    reducedMotion: boolean,
    soundEnabled: boolean
  ) => {
    if (id === 'pillow-pine') {
      impulseSpring(0, 1.05, reducedMotion);
      if (!reducedMotion) pinePuffTime = 0.001;
      playAtticAcousticCue('pillow-secret', soundEnabled);
    } else if (id === 'pillow-burgundy-left') {
      impulseSpring(1, 0.92, reducedMotion);
      playAtticAcousticCue('pillow', soundEnabled, 0.96);
    } else {
      impulseSpring(2, 0.92, reducedMotion);
      playAtticAcousticCue('pillow', soundEnabled, 1.06);
    }
  };

  const triggerWreath = (reducedMotion: boolean, soundEnabled: boolean) => {
    impulseSpring(3, 0.85, reducedMotion);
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
      if (Math.abs(sp.theta) < 0.0004 && Math.abs(sp.omega) < 0.004) {
        sp.theta = 0;
        sp.omega = 0;
        sp.active = false;
        dirty = true;
      } else {
        anySpring = true;
        dirty = true;
      }
    }

    let pinePuff = 0;
    if (pinePuffTime > 0) {
      pinePuffTime += safeDt;
      if (pinePuffTime >= 0.72) {
        pinePuffTime = -1;
        pinePuff = 0;
      } else {
        pinePuff = Math.sin((pinePuffTime / 0.72) * Math.PI);
      }
      dirty = true;
    }

    const lampTarget = deskLampOn ? 0 : 1;
    if (Math.abs(lampTarget - deskLampDimCur) > 0.002) {
      deskLampDimCur += (lampTarget - deskLampDimCur) * (1 - Math.exp(-safeDt * 6.5));
      if (Math.abs(lampTarget - deskLampDimCur) <= 0.002) deskLampDimCur = lampTarget;
      dirty = true;
    }

    const lanTarget = sillLanternOn ? 0 : 1;
    if (Math.abs(lanTarget - sillLanternDimCur) > 0.002) {
      sillLanternDimCur += (lanTarget - sillLanternDimCur) * (1 - Math.exp(-safeDt * 5.8));
      if (Math.abs(lanTarget - sillLanternDimCur) <= 0.002) sillLanternDimCur = lanTarget;
      dirty = true;
    }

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

    pillowVec.set(springs[0].theta, springs[1].theta, springs[2].theta, pinePuff);
    miscVec.set(springs[3].theta, deskLampDimCur, sillLanternDimCur, 0);

    frameState.splatDirty = dirty;
    frameState.deskLampDim = deskLampDimCur;
    frameState.sillLanternDim = sillLanternDimCur;
    frameState.windowFlurry = windowFlurryVal;
    frameState.anyAnimating = anySpring || pinePuffTime > 0 || windowFlurryTime > 0;
    return frameState;
  };

  return {
    worldModifier,
    profile,
    triggerPillow,
    triggerWreath,
    toggleDeskLamp,
    toggleSillLantern,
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
      deskLampOn,
      sillLanternOn,
      windowFlurry: +windowFlurryVal.toFixed(2),
    }),
  };
}
