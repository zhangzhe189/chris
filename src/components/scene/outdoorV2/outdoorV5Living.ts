import * as THREE from 'three';
import { dyno, type GsplatModifier } from '@sparkjsdev/spark';
import type { OutdoorMasterRevision } from './outdoorV2Shared';

export type OutdoorVariant = 'desktop' | 'mobile';

export type OutdoorLivingTargetId =
  | 'snowman'
  | 'sled'
  | 'lantern-left'
  | 'lantern-right'
  | 'sign'
  | 'bench';

export type OutdoorLivingTriggerId = OutdoorLivingTargetId | 'shooting-star';

export interface OutdoorLivingHoverMeta {
  labelEn: string;
  labelZh: string;
  hintZh: string;
  /** Subtle warm/cool accent dot color */
  accentHex: string;
}

export const OUTDOOR_LIVING_META: Record<OutdoorLivingTargetId, OutdoorLivingHoverMeta> = {
  snowman: {
    labelEn: 'Snowman',
    labelZh: '雪人',
    hintZh: '轻触打个招呼',
    accentHex: '#f6d692',
  },
  sled: {
    labelEn: 'Gift Sled',
    labelZh: '载礼雪橇',
    hintZh: '轻推滑过雪地',
    accentHex: '#f0c47a',
  },
  'lantern-left': {
    labelEn: 'Lantern',
    labelZh: '煤油灯',
    hintZh: '轻触熄灯 / 点亮',
    accentHex: '#ffb95c',
  },
  'lantern-right': {
    labelEn: 'Lantern',
    labelZh: '煤油灯',
    hintZh: '轻触熄灯 / 点亮',
    accentHex: '#ffb95c',
  },
  sign: {
    labelEn: 'Merry Sign',
    labelZh: '圣诞木牌',
    hintZh: '轻触拂落积雪',
    accentHex: '#e8b97c',
  },
  bench: {
    labelEn: 'Quiet Bench',
    labelZh: '长椅观赏',
    hintZh: '坐下静赏雪夜圣诞树',
    accentHex: '#e6cfa0',
  },
};

// ============================================================================
// 1. Measured Exact 3D Gaussian Profiles (from outdoor_v3_{desktop,mobile}_sharp_opt.ply)
//    Zero edits to `.spz` files — real-time GPU splat lighting & damped sway!
// ============================================================================

export interface LanternSplatZone {
  /** World-space flame/glass cage center */
  cageCenter: [number, number, number];
  /** Ellipsoid radii enclosing lantern glass interior [rx, ry, rz] */
  cageRadii: [number, number, number];
  /** World-space baked warm snow pool center */
  snowCenter: [number, number, number];
  /** Ellipsoid radii enclosing baked golden snow bounce [rx, ry, rz] */
  snowRadii: [number, number, number];
  /** Generous 3D click/touch bounding box [cx, cy, cz, sx, sy, sz] */
  hitCenter: [number, number, number];
  hitSize: [number, number, number];
  /** Hover tooltip anchor in 3D world space */
  labelPos: [number, number, number];
  /** 2.5D normalized master UV center & radius for fallback dimming */
  uvCenter: [number, number];
  uvCageR: [number, number];
  uvSnowR: [number, number];
}

export interface SignSplatZone {
  /** Bounding box enclosing entire sign + wreath + post [xMin, xMax, yMin, yMax, zMin, zMax] */
  bounds: [number, number, number, number, number, number];
  /** Sign post ground pivot (base in snow) */
  basePivot: [number, number, number];
  /** Wreath hang pivot directly below wooden board */
  wreathPivot: [number, number, number];
  /** Y threshold separating wooden board (above) from hanging wreath & ribbon (below) */
  wreathSplitY: number;
  /** Top snow cap center where snowflakes shake loose [x, y, z] */
  snowCapPos: [number, number, number];
  /** Horizontal width of top snow cap in meters */
  snowCapWidth: number;
  /** Hitbox center & size */
  hitCenter: [number, number, number];
  hitSize: [number, number, number];
  labelPos: [number, number, number];
}

export interface BenchHotspotZone {
  hitCenter: [number, number, number];
  hitSize: [number, number, number];
  labelPos: [number, number, number];
  /** Normalized master UV rectangle [u0, v0, u1, v1] for 2.5D parity */
  uvRect: [number, number, number, number];
}

export interface OutdoorLivingProfile {
  lanternLeft: LanternSplatZone;
  lanternRight: LanternSplatZone;
  sign: SignSplatZone;
  bench: BenchHotspotZone;
  /** Open starry night sky max normalized screen Y (y <= skyMaxV allows shooting star click) */
  skyMaxScreenV: number;
}

export const OUTDOOR_V5_PROFILES: Record<OutdoorVariant, OutdoorLivingProfile> = {
  desktop: {
    lanternLeft: {
      cageCenter: [-2.37, -1.70, -6.12],
      cageRadii: [0.22, 0.28, 0.42],
      snowCenter: [-2.30, -1.88, -6.08],
      snowRadii: [0.95, 0.24, 0.98],
      hitCenter: [-2.37, -1.72, -6.12],
      hitSize: [0.58, 0.72, 0.58],
      labelPos: [-2.37, -1.36, -6.12],
      uvCenter: [0.1895, 0.8924],
      uvCageR: [0.025, 0.055],
      uvSnowR: [0.092, 0.055],
    },
    lanternRight: {
      cageCenter: [1.93, -1.74, -6.10],
      cageRadii: [0.24, 0.28, 0.46],
      snowCenter: [1.96, -1.91, -6.14],
      snowRadii: [0.96, 0.24, 0.95],
      hitCenter: [1.93, -1.76, -6.10],
      hitSize: [0.60, 0.72, 0.60],
      labelPos: [1.93, -1.40, -6.10],
      uvCenter: [0.75, 0.9028],
      uvCageR: [0.026, 0.055],
      uvSnowR: [0.095, 0.055],
    },
    sign: {
      bounds: [1.34, 2.10, -2.00, -0.96, -7.24, -6.28],
      basePivot: [1.66, -1.96, -6.62],
      wreathPivot: [1.66, -1.34, -6.58],
      wreathSplitY: -1.33,
      snowCapPos: [1.69, -1.03, -6.64],
      snowCapWidth: 0.46,
      hitCenter: [1.68, -1.48, -6.62],
      hitSize: [0.78, 1.04, 0.65],
      labelPos: [1.68, -0.92, -6.62],
    },
    bench: {
      hitCenter: [-4.82, -1.68, -10.82],
      hitSize: [1.65, 1.05, 1.60],
      labelPos: [-4.72, -1.14, -10.72],
      uvRect: [0.088, 0.635, 0.212, 0.790],
    },
    skyMaxScreenV: 0.46,
  },
  mobile: {
    lanternLeft: {
      cageCenter: [-0.97, -2.71, -5.80],
      cageRadii: [0.22, 0.30, 0.44],
      snowCenter: [-0.93, -2.90, -5.75],
      snowRadii: [0.74, 0.26, 0.88],
      hitCenter: [-0.97, -2.74, -5.80],
      hitSize: [0.62, 0.78, 0.62],
      labelPos: [-0.97, -2.36, -5.80],
      uvCenter: [0.2622, 0.873],
      uvCageR: [0.048, 0.042],
      uvSnowR: [0.135, 0.048],
    },
    lanternRight: {
      cageCenter: [1.47, -2.80, -6.26],
      cageRadii: [0.25, 0.29, 0.50],
      snowCenter: [1.42, -2.95, -6.12],
      snowRadii: [0.76, 0.25, 0.90],
      hitCenter: [1.47, -2.82, -6.26],
      hitSize: [0.66, 0.78, 0.66],
      labelPos: [1.47, -2.44, -6.26],
      uvCenter: [0.8264, 0.8545],
      uvCageR: [0.048, 0.042],
      uvSnowR: [0.135, 0.048],
    },
    sign: {
      bounds: [0.80, 1.56, -3.16, -1.86, -7.72, -6.72],
      basePivot: [1.16, -3.12, -7.05],
      wreathPivot: [1.16, -2.38, -7.04],
      wreathSplitY: -2.38,
      snowCapPos: [1.18, -1.93, -7.06],
      snowCapWidth: 0.54,
      hitCenter: [1.17, -2.50, -7.05],
      hitSize: [0.88, 1.24, 0.78],
      labelPos: [1.17, -1.82, -7.05],
    },
    bench: {
      hitCenter: [-2.48, -2.98, -10.44],
      hitSize: [1.65, 1.12, 1.65],
      labelPos: [-2.42, -2.38, -10.40],
      uvRect: [0.048, 0.665, 0.295, 0.785],
    },
    skyMaxScreenV: 0.48,
  },
};

/**
 * Exact 3DGS living interaction profiles measured directly from `outdoor_v5_1_{desktop,mobile}_sharp_opt.ply`
 * (unbroken snow courtyard + solid right cabin wall; strictly avoids right-lantern/sign cross-bleed).
 */
export const OUTDOOR_V5_1_PROFILES: Record<OutdoorVariant, OutdoorLivingProfile> = {
  desktop: {
    lanternLeft: {
      cageCenter: [-2.349, -1.698, -6.054],
      cageRadii: [0.22, 0.28, 0.40],
      snowCenter: [-2.29, -1.85, -5.94],
      snowRadii: [0.95, 0.24, 0.96],
      hitCenter: [-2.35, -1.70, -6.05],
      hitSize: [0.58, 0.72, 0.58],
      labelPos: [-2.35, -1.34, -6.05],
      uvCenter: [0.1895, 0.8924],
      uvCageR: [0.025, 0.055],
      uvSnowR: [0.092, 0.055],
    },
    lanternRight: {
      cageCenter: [1.889, -1.72, -5.978],
      cageRadii: [0.24, 0.28, 0.48],
      snowCenter: [1.86, -1.87, -5.92],
      snowRadii: [0.94, 0.24, 0.94],
      hitCenter: [1.89, -1.72, -5.98],
      hitSize: [0.60, 0.72, 0.60],
      labelPos: [1.89, -1.36, -5.98],
      uvCenter: [0.75, 0.9028],
      uvCageR: [0.026, 0.055],
      uvSnowR: [0.095, 0.055],
    },
    sign: {
      // Strictly separated in Z (z <= -6.14) from right foreground lantern (z ~ -5.98)
      bounds: [1.31, 1.98, -1.96, -0.94, -6.90, -6.14],
      basePivot: [1.62, -1.92, -6.44],
      wreathPivot: [1.62, -1.30, -6.38],
      wreathSplitY: -1.29,
      snowCapPos: [1.65, -0.99, -6.48],
      snowCapWidth: 0.45,
      hitCenter: [1.64, -1.43, -6.44],
      hitSize: [0.76, 1.02, 0.64],
      labelPos: [1.64, -0.88, -6.44],
    },
    bench: {
      hitCenter: [-4.72, -1.64, -10.66],
      hitSize: [1.62, 1.04, 1.60],
      labelPos: [-4.64, -1.10, -10.56],
      uvRect: [0.088, 0.635, 0.212, 0.790],
    },
    skyMaxScreenV: 0.46,
  },
  mobile: {
    lanternLeft: {
      cageCenter: [-0.913, -2.591, -5.542],
      cageRadii: [0.22, 0.29, 0.42],
      snowCenter: [-0.89, -2.76, -5.38],
      snowRadii: [0.72, 0.25, 0.86],
      hitCenter: [-0.91, -2.60, -5.54],
      hitSize: [0.60, 0.76, 0.60],
      labelPos: [-0.91, -2.24, -5.54],
      uvCenter: [0.2622, 0.873],
      uvCageR: [0.048, 0.042],
      uvSnowR: [0.135, 0.048],
    },
    lanternRight: {
      cageCenter: [1.388, -2.663, -5.946],
      cageRadii: [0.24, 0.28, 0.48],
      snowCenter: [1.30, -2.77, -5.62],
      snowRadii: [0.74, 0.25, 0.88],
      hitCenter: [1.39, -2.67, -5.95],
      hitSize: [0.64, 0.76, 0.64],
      labelPos: [1.39, -2.30, -5.95],
      uvCenter: [0.8264, 0.8545],
      uvCageR: [0.048, 0.042],
      uvSnowR: [0.135, 0.048],
    },
    sign: {
      // Strictly separated in Z (z <= -6.22) from right foreground lantern (z ~ -5.95)
      bounds: [0.73, 1.46, -2.96, -1.76, -6.96, -6.22],
      basePivot: [1.08, -2.92, -6.56],
      wreathPivot: [1.08, -2.20, -6.54],
      wreathSplitY: -2.19,
      snowCapPos: [1.10, -1.82, -6.58],
      snowCapWidth: 0.52,
      hitCenter: [1.10, -2.34, -6.56],
      hitSize: [0.84, 1.20, 0.74],
      labelPos: [1.10, -1.70, -6.56],
    },
    bench: {
      hitCenter: [-2.42, -2.90, -10.13],
      hitSize: [1.62, 1.10, 1.62],
      labelPos: [-2.36, -2.32, -10.08],
      uvRect: [0.048, 0.665, 0.295, 0.785],
    },
    skyMaxScreenV: 0.48,
  },
};

export function getOutdoorLivingProfile(
  variant: OutdoorVariant,
  masterRev: OutdoorMasterRevision = 'v5_1'
): OutdoorLivingProfile {
  return masterRev === 'v5_1' ? OUTDOOR_V5_1_PROFILES[variant] : OUTDOOR_V5_PROFILES[variant];
}

// ============================================================================
// 2. Whisper-Soft Synthesized Outdoor Acoustic Cues (Web Audio API)
//    Strictly respects global SOUND toggle (plays NOTHING when muted!)
// ============================================================================

export type OutdoorAcousticCueKind =
  | 'snowman'
  | 'sled'
  | 'lantern-on'
  | 'lantern-off'
  | 'sign'
  | 'bench-enter'
  | 'bench-exit'
  | 'shooting-star';

let outdoorAudioCtx: AudioContext | null = null;
let noiseBufferCache: AudioBuffer | null = null;

function getOutdoorAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!outdoorAudioCtx) outdoorAudioCtx = new AudioCtx();
    if (outdoorAudioCtx.state === 'suspended') {
      outdoorAudioCtx.resume().catch(() => {});
    }
    return outdoorAudioCtx;
  } catch {
    return null;
  }
}

function getSoftNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBufferCache && noiseBufferCache.sampleRate === ctx.sampleRate) {
    return noiseBufferCache;
  }
  const len = Math.floor(ctx.sampleRate * 0.9);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache = buf;
  return buf;
}

export function playOutdoorAcousticCue(
  kind: OutdoorAcousticCueKind,
  soundEnabled: boolean,
  pitchMul = 1.0
): void {
  if (!soundEnabled) return;
  const ctx = getOutdoorAudioCtx();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      offset: number,
      gainPeak: number,
      decay: number,
      type: OscillatorType = 'sine',
      freqEnd?: number
    ) => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + decay);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + decay + 0.02);
    };

    const playFilteredNoise = (
      offset: number,
      duration: number,
      gainPeak: number,
      filterType: BiquadFilterType,
      freqStart: number,
      freqEnd: number,
      q = 1.4
    ) => {
      const t0 = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = getSoftNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.Q.setValueAtTime(q, t0);
      filter.frequency.setValueAtTime(freqStart, t0);
      filter.frequency.exponentialRampToValueAtTime(freqEnd, t0 + duration);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gainPeak, t0 + Math.min(0.05, duration * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + duration + 0.02);
    };

    if (kind === 'snowman') {
      // Cozy whimsical two-note winter celesta greeting + tiny powdery snow-brush puff
      playTone(987.77 * pitchMul, 0.0, 0.015, 0.34, 'triangle');
      playTone(1318.51 * pitchMul, 0.095, 0.013, 0.44, 'sine');
      playFilteredNoise(0.04, 0.26, 0.007, 'bandpass', 2400, 1400, 1.6);
    } else if (kind === 'sled') {
      // Soft tactile snow-runner glide swoosh + subtle warm wooden creak
      playFilteredNoise(0.0, 0.42, 0.015, 'bandpass', 1450, 720, 1.1);
      playTone(175 * pitchMul, 0.02, 0.011, 0.22, 'triangle', 132 * pitchMul);
      playFilteredNoise(0.46, 0.34, 0.008, 'bandpass', 950, 620, 1.3);
    } else if (kind === 'lantern-on') {
      // Crisp antique brass catch + gentle warm kerosene wick puff-ignition
      playTone(1340 * pitchMul, 0.0, 0.012, 0.04, 'triangle');
      playFilteredNoise(0.025, 0.24, 0.013, 'bandpass', 980, 420, 1.5);
      playTone(587.33 * pitchMul, 0.05, 0.010, 0.36, 'sine');
    } else if (kind === 'lantern-off') {
      // Gentle soft breath puff extinguishing flame + subtle metal click
      playFilteredNoise(0.0, 0.22, 0.011, 'bandpass', 1750, 680, 1.3);
      playTone(620 * pitchMul, 0.015, 0.009, 0.06, 'sine', 420 * pitchMul);
    } else if (kind === 'sign') {
      // Restrained hollow wooden tap + tiny frosty pine chime
      playTone(230 * pitchMul, 0.0, 0.016, 0.095, 'triangle', 168 * pitchMul);
      playTone(1760 * pitchMul, 0.04, 0.006, 0.36, 'sine');
      playFilteredNoise(0.05, 0.24, 0.006, 'highpass', 2800, 1900, 1.0);
    } else if (kind === 'bench-enter') {
      // Serene warm ascending winter harp interval
      playTone(523.25, 0.0, 0.011, 0.72, 'sine');
      playTone(659.25, 0.10, 0.010, 0.80, 'sine');
      playTone(783.99, 0.22, 0.009, 0.92, 'sine');
    } else if (kind === 'bench-exit') {
      // Soft descending resolving two-note chime
      playTone(659.25, 0.0, 0.009, 0.48, 'sine');
      playTone(523.25, 0.09, 0.009, 0.56, 'sine');
    } else if (kind === 'shooting-star') {
      // Whisper-delicate celestial sparkle sweep
      playTone(2093.0 * pitchMul, 0.0, 0.009, 0.65, 'sine', 2637.0 * pitchMul);
      playTone(3135.96 * pitchMul, 0.08, 0.006, 0.58, 'sine');
    }
  } catch {
    // Gracefully skip if audio context is blocked
  }
}

// ============================================================================
// 3. GPU Spark `dyno` World Modifier for Outdoor Gaussian Scene
//    - Independent Left & Right Kerosene Lantern Flame + Baked Snow Pool Dimming
//    - Native Gaussian Merry Christmas Sign + Hanging Wreath/Ribbon Damped Sway
//      (Zero double-sign ghosting, zero `.spz` modification!)
// ============================================================================

const f = (n: number): string => n.toFixed(5);

function buildOutdoorGaussianModifierGlsl(profile: OutdoorLivingProfile): string {
  const ll = profile.lanternLeft;
  const lr = profile.lanternRight;
  const sg = profile.sign;

  const evalLanternBlock = (ln: LanternSplatZone, dimExpr: string) => `
  if (${dimExpr} > 0.002) {
    // 1. Inside glass cage: extinguish baked bright amber flame & shift glass interior to cool night slate
    vec3 dc = (g.center - vec3(${f(ln.cageCenter[0])}, ${f(ln.cageCenter[1])}, ${f(ln.cageCenter[2])}))
              / vec3(${f(ln.cageRadii[0])}, ${f(ln.cageRadii[1])}, ${f(ln.cageRadii[2])});
    float r2c = dot(dc, dc);
    if (r2c < 1.35) {
      float cageMask = smoothstep(1.35, 0.42, r2c);
      float luma = dot(g.rgba.rgb, vec3(0.299, 0.587, 0.114));
      float warm = smoothstep(0.02, 0.24, g.rgba.r - g.rgba.b);
      // Strongly extinguish glowing yellow flame/glass splats while preserving dark bronze lantern metal frame!
      float isFlame = smoothstep(0.16, 0.50, luma) * (0.35 + 0.65 * warm);
      float eff = ${dimExpr} * cageMask;
      vec3 unlitGlass = vec3(luma * 0.20, luma * 0.24, luma * 0.34);
      g.rgba.rgb = mix(g.rgba.rgb, unlitGlass, eff * (0.28 + 0.64 * isFlame));
    }

    // 2. Surrounding baked golden snow bounce: gently cool warm amber snow back into twilight blue winter snow
    vec3 ds = (g.center - vec3(${f(ln.snowCenter[0])}, ${f(ln.snowCenter[1])}, ${f(ln.snowCenter[2])}))
              / vec3(${f(ln.snowRadii[0])}, ${f(ln.snowRadii[1])}, ${f(ln.snowRadii[2])});
    float r2s = dot(ds, ds);
    if (r2s < 1.25) {
      float snowMask = smoothstep(1.25, 0.18, r2s);
      float luma = dot(g.rgba.rgb, vec3(0.299, 0.587, 0.114));
      float warmSnow = smoothstep(0.01, 0.18, g.rgba.r - g.rgba.b) * smoothstep(0.18, 0.58, luma);
      float effS = ${dimExpr} * snowMask * warmSnow;
      // Preserve snow crispness while neutralizing baked yellow-amber cast into natural moonlit blue-silver snow!
      vec3 moonSnow = vec3(luma * 0.68, luma * 0.77, luma * 0.94);
      g.rgba.rgb = mix(g.rgba.rgb, moonSnow, effS * 0.74);
    }
  }`;

  return /* glsl */ `
vec4 ov5QuatAxisAngle(vec3 axis, float rad) {
  float h = rad * 0.5;
  return vec4(axis * sin(h), cos(h));
}

vec4 ov5QuatMul(vec4 a, vec4 b) {
  return vec4(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

vec3 ov5QuatRot(vec4 q, vec3 v) {
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

Gsplat applyOutdoorLivingDeform(Gsplat g, vec4 lanternState, vec4 signState) {
  if (!isGsplatActive(g.flags)) return g;

  // lanternState = (leftDim [0=ON..1=OFF], rightDim [0=ON..1=OFF], leftFlare, rightFlare)
  // signState    = (boardRollRad, wreathSwingRad, ribbonFlutter, activeEnergy)
  float lanternEnergy = lanternState.x + lanternState.y;
  float signEnergy = signState.w;
  if (lanternEnergy + signEnergy < 0.0003) return g;

  // A. Independent Left & Right Foreground Kerosene Lanterns
  ${evalLanternBlock(ll, 'lanternState.x')}
  ${evalLanternBlock(lr, 'lanternState.y')}

  // B. Native Gaussian Merry Christmas Wooden Sign + Hanging Wreath & Red Bow Follow-Through
  if (signEnergy >= 0.0003) {
    if (
      g.center.x >= ${f(sg.bounds[0])} && g.center.x <= ${f(sg.bounds[1])} &&
      g.center.y >= ${f(sg.bounds[2])} && g.center.y <= ${f(sg.bounds[3])} &&
      g.center.z >= ${f(sg.bounds[4])} && g.center.z <= ${f(sg.bounds[5])}
    ) {
      float mX = smoothstep(${f(sg.bounds[0])}, ${f(sg.bounds[0] + 0.05)}, g.center.x) *
                 smoothstep(${f(sg.bounds[1])}, ${f(sg.bounds[1] - 0.05)}, g.center.x);
      float mZ = smoothstep(${f(sg.bounds[4])}, ${f(sg.bounds[4] + 0.08)}, g.center.z) *
                 smoothstep(${f(sg.bounds[5])}, ${f(sg.bounds[5] - 0.08)}, g.center.z);
      float mBase = smoothstep(${f(sg.basePivot[1] - 0.03)}, ${f(sg.basePivot[1] + 0.14)}, g.center.y);
      float maskAll = mX * mZ * mBase;

      if (maskAll > 0.005) {
        // 1. Subtle heavy-timber sign sway anchored strictly at snow post base (zero background gap!)
        float boardAng = signState.x * maskAll;
        if (abs(boardAng) > 0.00015) {
          vec3 basePiv = vec3(${f(sg.basePivot[0])}, ${f(sg.basePivot[1])}, ${f(sg.basePivot[2])});
          vec4 qSign = ov5QuatAxisAngle(vec3(0.0, 0.0, 1.0), boardAng);
          g.center = basePiv + ov5QuatRot(qSign, g.center - basePiv);
          g.quaternion = ov5QuatMul(qSign, g.quaternion);
        }

        // 2. Slightly livelier hanging wreath & red velvet bow pendulum follow-through below the board!
        float isWreathZone = smoothstep(${f(sg.wreathSplitY + 0.04)}, ${f(sg.wreathSplitY - 0.06)}, g.center.y) *
                             smoothstep(${f(sg.basePivot[1] + 0.05)}, ${f(sg.basePivot[1] + 0.22)}, g.center.y);
        // Emphasize pine green & crimson red bow splats over background snow behind the wreath!
        float isFoliageOrRibbon = smoothstep(0.04, 0.22, max(g.rgba.r - g.rgba.b, g.rgba.g - g.rgba.b)) +
                                  smoothstep(0.45, 0.22, dot(g.rgba.rgb, vec3(0.299, 0.587, 0.114))) * 0.65;
        float wreathMask = clamp(maskAll * isWreathZone * clamp(isFoliageOrRibbon, 0.0, 1.0), 0.0, 1.0);
        if (wreathMask > 0.005 && abs(signState.y) > 0.00015) {
          float drop = max(0.0, ${f(sg.wreathPivot[1])} - g.center.y);
          float hinge = smoothstep(0.01, 0.14, drop);
          float wAng = signState.y * wreathMask * hinge;
          vec3 wPiv = vec3(${f(sg.wreathPivot[0])}, ${f(sg.wreathPivot[1])}, ${f(sg.wreathPivot[2])});
          vec4 qW = ov5QuatAxisAngle(vec3(0.0, 0.0, 1.0), wAng);
          // Tiny organic forward ribbon flutter
          vec4 qF = ov5QuatAxisAngle(vec3(1.0, 0.0, 0.0), signState.z * wreathMask * hinge * 0.45);
          vec4 qTot = ov5QuatMul(qF, qW);
          g.center = wPiv + ov5QuatRot(qTot, g.center - wPiv);
          g.quaternion = ov5QuatMul(qTot, g.quaternion);
        }
      }
    }
  }

  return g;
}
`;
}

export interface OutdoorLanternRuntimeState {
  leftOn: boolean;
  rightOn: boolean;
  /** Smoothly animated light level [0 = extinguished .. 1 = lit] */
  leftLevel: number;
  rightLevel: number;
  /** Brief warm ignition flare overshoot [0..0.45] */
  leftFlare: number;
  rightFlare: number;
}

export interface OutdoorGaussianLivingState {
  splatDirty: boolean;
  lanterns: OutdoorLanternRuntimeState;
  signActive: boolean;
  signBoardDeg: number;
  signWreathDeg: number;
  /** Monotonic nonce bumped each time sign is clicked to emit snow shake-off burst */
  signSnowBurstNonce: number;
}

export interface OutdoorGaussianLivingController {
  worldModifier: GsplatModifier;
  profile: OutdoorLivingProfile;
  toggleLantern: (side: 'left' | 'right', soundEnabled: boolean, reducedMotion?: boolean) => boolean;
  triggerSign: (soundEnabled: boolean, reducedMotion?: boolean) => void;
  update: (dt: number) => OutdoorGaussianLivingState;
  getSnapshot: () => {
    lanternLeftOn: boolean;
    lanternRightOn: boolean;
    lanternLeftLevel: number;
    lanternRightLevel: number;
    signActive: boolean;
    signBoardDeg: number;
    signWreathDeg: number;
  };
}

export function createOutdoorGaussianLivingController(
  variant: OutdoorVariant,
  masterRev: OutdoorMasterRevision = 'v5_1'
): OutdoorGaussianLivingController {
  const profile = getOutdoorLivingProfile(variant, masterRev);
  const lanternVec = new THREE.Vector4(0, 0, 0, 0); // (leftDim, rightDim, leftFlare, rightFlare)
  const signVec = new THREE.Vector4(0, 0, 0, 0); // (boardRollRad, wreathSwingRad, ribbonFlutter, activeEnergy)

  const uLanternState = dyno.dynoVec4(lanternVec, 'uOutdoorLanternState');
  const uSignState = dyno.dynoVec4(signVec, 'uOutdoorSignState');
  const glslHelpers = buildOutdoorGaussianModifierGlsl(profile);

  const worldModifier = dyno.dynoBlock(
    { gsplat: dyno.Gsplat },
    { gsplat: dyno.Gsplat },
    ({ gsplat }) => {
      if (!gsplat) throw new Error('[OutdoorV5Living] Missing gsplat input');
      const op = dyno.dyno({
        inTypes: { gsplat: dyno.Gsplat, lanternState: 'vec4', signState: 'vec4' },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: {
          gsplat,
          lanternState: uLanternState,
          signState: uSignState,
        },
        globals: () => [dyno.defineGsplat, glslHelpers],
        statements: ({ inputs, outputs }) => [
          `${outputs.gsplat} = applyOutdoorLivingDeform(${inputs.gsplat}, ${inputs.lanternState}, ${inputs.signState});`,
        ],
      });
      return { gsplat: op.outputs.gsplat };
    }
  );

  // Independent lantern animation states
  const makeLanternAnim = () => ({
    on: true,
    level: 1.0,
    startLevel: 1.0,
    targetLevel: 1.0,
    elapsed: -1,
    duration: 0.75,
    flareElapsed: -1,
    flare: 0.0,
  });
  const leftAnim = makeLanternAnim();
  const rightAnim = makeLanternAnim();

  // Sign & wreath damped spring state
  const signAnim = {
    active: false,
    boardTheta: 0,
    boardOmega: 0,
    wreathTheta: 0,
    wreathOmega: 0,
    nextDir: 1,
    snowNonce: 0,
  };

  let needsFinalFlush = false;

  const stateOut: OutdoorGaussianLivingState = {
    splatDirty: false,
    lanterns: {
      leftOn: true,
      rightOn: true,
      leftLevel: 1,
      rightLevel: 1,
      leftFlare: 0,
      rightFlare: 0,
    },
    signActive: false,
    signBoardDeg: 0,
    signWreathDeg: 0,
    signSnowBurstNonce: 0,
  };

  const toggleLantern = (
    side: 'left' | 'right',
    soundEnabled: boolean,
    reducedMotion = false
  ): boolean => {
    const a = side === 'left' ? leftAnim : rightAnim;
    a.on = !a.on;
    needsFinalFlush = true;
    const pitch = side === 'left' ? 0.96 : 1.06;
    playOutdoorAcousticCue(a.on ? 'lantern-on' : 'lantern-off', soundEnabled, pitch);

    if (reducedMotion) {
      a.elapsed = -1;
      a.level = a.on ? 1.0 : 0.0;
      a.targetLevel = a.level;
      a.flareElapsed = -1;
      a.flare = 0;
      return a.on;
    }

    a.startLevel = a.level;
    a.targetLevel = a.on ? 1.0 : 0.0;
    a.duration = a.on ? 0.82 : 0.68;
    a.elapsed = 0.0001;
    a.flareElapsed = a.on ? 0.0001 : -1;
    return a.on;
  };

  const triggerSign = (soundEnabled: boolean, reducedMotion = false): void => {
    signAnim.snowNonce += 1;
    playOutdoorAcousticCue('sign', soundEnabled, signAnim.nextDir > 0 ? 1.0 : 0.95);
    if (reducedMotion) return;
    const dir = signAnim.nextDir;
    signAnim.nextDir = -dir;
    // Restrained, tactile heavy-timber micro-sway (max ~2.0 deg) + calm hanging wreath pendulum (~5.0 deg)
    signAnim.boardOmega = THREE.MathUtils.clamp(signAnim.boardOmega * 0.35 + dir * 0.28, -0.36, 0.36);
    signAnim.wreathOmega = THREE.MathUtils.clamp(signAnim.wreathOmega * 0.40 + dir * 0.74, -0.96, 0.96);
    signAnim.active = true;
    needsFinalFlush = true;
  };

  const stepLantern = (a: ReturnType<typeof makeLanternAnim>, dt: number): boolean => {
    let changed = false;
    if (a.elapsed >= 0) {
      a.elapsed += dt;
      const t = Math.min(1, a.elapsed / Math.max(0.01, a.duration));
      // Smooth cubic ease-out for ignition, smoothstep for calm fade-out
      const ease = a.targetLevel > a.startLevel ? 1 - Math.pow(1 - t, 3) : t * t * (3 - 2 * t);
      a.level = THREE.MathUtils.lerp(a.startLevel, a.targetLevel, ease);
      changed = true;
      if (t >= 1) {
        a.level = a.targetLevel;
        a.elapsed = -1;
      }
    }
    if (a.flareElapsed >= 0) {
      a.flareElapsed += dt;
      const ft = a.flareElapsed / 0.95;
      if (ft >= 1) {
        a.flareElapsed = -1;
        a.flare = 0;
      } else {
        // Lively warm ignition flicker flare that settles softly into calm burn
        a.flare = Math.sin(ft * Math.PI) * Math.exp(-ft * 2.1) * (0.36 + 0.14 * Math.sin(ft * 28.0));
      }
    } else {
      a.flare = 0;
    }
    return changed;
  };

  const update = (dt: number): OutdoorGaussianLivingState => {
    const safeDt = Math.min(dt, 0.05);
    let dirty = false;

    if (stepLantern(leftAnim, safeDt)) dirty = true;
    if (stepLantern(rightAnim, safeDt)) dirty = true;

    if (signAnim.active) {
      // Coupled damped harmonic springs (stiff timber post + softer hanging pine wreath)
      const subSteps = 2;
      const h = safeDt / subSteps;
      for (let i = 0; i < subSteps; i++) {
        // Board spring (omega0 = 6.8 rad/s, zeta = 0.25 -> calm weighted timber sway!)
        const bAcc = -46.24 * signAnim.boardTheta - 3.4 * signAnim.boardOmega;
        signAnim.boardOmega += bAcc * h;
        signAnim.boardTheta += signAnim.boardOmega * h;

        // Wreath pendulum (omega0 = 5.6 rad/s, zeta = 0.22, softly coupled to board acceleration!)
        const wAcc =
          -31.36 * signAnim.wreathTheta - 2.45 * signAnim.wreathOmega - bAcc * 0.32;
        signAnim.wreathOmega += wAcc * h;
        signAnim.wreathTheta += signAnim.wreathOmega * h;
      }
      signAnim.boardTheta = THREE.MathUtils.clamp(signAnim.boardTheta, -0.038, 0.038);
      signAnim.wreathTheta = THREE.MathUtils.clamp(signAnim.wreathTheta, -0.105, 0.105);
      dirty = true;

      if (
        Math.abs(signAnim.boardTheta) < 0.0008 &&
        Math.abs(signAnim.boardOmega) < 0.005 &&
        Math.abs(signAnim.wreathTheta) < 0.0012 &&
        Math.abs(signAnim.wreathOmega) < 0.006
      ) {
        signAnim.boardTheta = 0;
        signAnim.boardOmega = 0;
        signAnim.wreathTheta = 0;
        signAnim.wreathOmega = 0;
        signAnim.active = false;
        needsFinalFlush = true;
      }
    }

    const leftDim = 1.0 - leftAnim.level;
    const rightDim = 1.0 - rightAnim.level;
    lanternVec.set(leftDim, rightDim, leftAnim.flare, rightAnim.flare);
    const signEnergy =
      Math.abs(signAnim.boardTheta) + Math.abs(signAnim.wreathTheta);
    signVec.set(
      signAnim.boardTheta,
      signAnim.wreathTheta,
      signAnim.wreathOmega * 0.08,
      signAnim.active ? Math.max(0.001, signEnergy) : 0
    );

    const splatDirty = dirty || needsFinalFlush;
    needsFinalFlush = false;

    stateOut.splatDirty = splatDirty;
    stateOut.lanterns.leftOn = leftAnim.on;
    stateOut.lanterns.rightOn = rightAnim.on;
    stateOut.lanterns.leftLevel = leftAnim.level;
    stateOut.lanterns.rightLevel = rightAnim.level;
    stateOut.lanterns.leftFlare = leftAnim.flare;
    stateOut.lanterns.rightFlare = rightAnim.flare;
    stateOut.signActive = signAnim.active;
    stateOut.signBoardDeg = Number(THREE.MathUtils.radToDeg(signAnim.boardTheta).toFixed(2));
    stateOut.signWreathDeg = Number(THREE.MathUtils.radToDeg(signAnim.wreathTheta).toFixed(2));
    stateOut.signSnowBurstNonce = signAnim.snowNonce;
    return stateOut;
  };

  return {
    worldModifier,
    profile,
    toggleLantern,
    triggerSign,
    update,
    getSnapshot: () => ({
      lanternLeftOn: leftAnim.on,
      lanternRightOn: rightAnim.on,
      lanternLeftLevel: Number(leftAnim.level.toFixed(3)),
      lanternRightLevel: Number(rightAnim.level.toFixed(3)),
      signActive: signAnim.active,
      signBoardDeg: Number(THREE.MathUtils.radToDeg(signAnim.boardTheta).toFixed(2)),
      signWreathDeg: Number(THREE.MathUtils.radToDeg(signAnim.wreathTheta).toFixed(2)),
    }),
  };
}
