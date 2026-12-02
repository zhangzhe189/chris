import * as THREE from 'three';
import { dyno, type GsplatModifier } from '@sparkjsdev/spark';
import type { StockingId } from './cabinInteractiveData';

export type SceneVariant = 'desktop' | 'mobile';

export type CandleTargetId = 'candle-0' | 'candle-1' | 'candle-2' | 'candle-3';

export type CabinLivingTargetId =
  | 'teddy-bear'
  | 'tree-lights'
  | 'fireplace-hearth'
  | 'snowy-window'
  | CandleTargetId
  | 'hot-cocoa'
  | 'desk-lamp';

export interface LivingTargetLabelMeta {
  labelEn: string;
  labelZh: string;
  hintZh: string;
  auraColor: [number, number, number];
}

export const LIVING_TARGET_LABELS: Record<CabinLivingTargetId, LivingTargetLabelMeta> = {
  'teddy-bear': {
    labelEn: 'Teddy Bear',
    labelZh: '圣诞泰迪熊',
    hintZh: '轻轻拍拍树下的小熊',
    auraColor: [1.0, 0.84, 0.48],
  },
  'tree-lights': {
    labelEn: 'Tree Lights',
    labelZh: '圣诞树灯开关',
    hintZh: '轻触切换圣诞树灯带开关',
    auraColor: [1.0, 0.86, 0.52],
  },
  'fireplace-hearth': {
    labelEn: 'Hearth Fire',
    labelZh: '壁炉暖火',
    hintZh: '添一点暖意，让房间更温暖',
    auraColor: [1.0, 0.56, 0.2],
  },
  'snowy-window': {
    labelEn: 'Winter Window',
    labelZh: '冬夜雪窗',
    hintZh: '轻叩玻璃，唤起一阵冬夜轻雪',
    auraColor: [0.76, 0.88, 1.0],
  },
  'candle-0': {
    labelEn: 'Candlelight',
    labelZh: '温暖烛光',
    hintZh: '轻拂烛火',
    auraColor: [1.0, 0.78, 0.36],
  },
  'candle-1': {
    labelEn: 'Candlelight',
    labelZh: '温暖烛光',
    hintZh: '轻拂烛火',
    auraColor: [1.0, 0.78, 0.36],
  },
  'candle-2': {
    labelEn: 'Candlelight',
    labelZh: '温暖烛光',
    hintZh: '轻拂烛火',
    auraColor: [1.0, 0.78, 0.36],
  },
  'candle-3': {
    labelEn: 'Candlelight',
    labelZh: '温暖烛光',
    hintZh: '轻拂烛火',
    auraColor: [1.0, 0.78, 0.36],
  },
  'hot-cocoa': {
    labelEn: 'Hot Cocoa',
    labelZh: '热可可',
    hintZh: '捧起一杯热气袅袅的冬日可可',
    auraColor: [1.0, 0.82, 0.56],
  },
  'desk-lamp': {
    labelEn: 'Desk Lamp',
    labelZh: '书桌台灯',
    hintZh: '轻按开关，切换暖黄台灯',
    auraColor: [1.0, 0.82, 0.44],
  },
};

export function isStockingTarget(id: string): id is StockingId {
  return id === 'stocking-1' || id === 'stocking-2' || id === 'stocking-3';
}

export function isLivingTarget(id: string): id is CabinLivingTargetId {
  return id in LIVING_TARGET_LABELS;
}

export function isCandleTarget(id: string): id is CandleTargetId {
  return id === 'candle-0' || id === 'candle-1' || id === 'candle-2' || id === 'candle-3';
}

export function stockingIdToIndex(id: StockingId): 0 | 1 | 2 {
  if (id === 'stocking-1') return 0;
  if (id === 'stocking-2') return 1;
  return 2;
}

export function candleIdToIndex(id: CandleTargetId): 0 | 1 | 2 | 3 {
  if (id === 'candle-0') return 0;
  if (id === 'candle-1') return 1;
  if (id === 'candle-2') return 2;
  return 3;
}

// -----------------------------------------------------------------------------
// Surgically Measured 3D Geometry Profiles (Desktop & Mobile Portrait 3DGS)
// Zero edits to `.spz` files — real-time GPU deformation in world space!
// -----------------------------------------------------------------------------
interface StockingMantelSpec {
  id: StockingId;
  pivotT: number;
  pivotY: number;
  pivotN: number;
  tMin: number;
  tMax: number;
  yMin: number;
  nMin: number;
  slope: number;
  cuffTopY: number;
  cuffSlope: number;
  bodyHeight: number;
  naturalFreq: number;
  bellPitch: number;
}

interface Bear3DSpec {
  cx: number;
  baseY: number;
  neckY: number;
  topY: number;
  zCenter: number;
  zMin: number;
  zMax: number;
  headCx: number;
  headCy: number;
  headRx: number;
  headRy: number;
  bodyCx: number;
  bodyCy: number;
  bodyRx: number;
  bodyRy: number;
  pawCx: number;
  pawCy: number;
  pawRx: number;
  pawRy: number;
  pawZMax: number;
  pawPivot: [number, number, number];
  /** -1 for viewer-left arm (desktop), +1 for viewer-right arm (mobile) */
  pawSign: number;
  colliderPos: [number, number, number];
  colliderSize: [number, number, number];
}

export interface TreeCone3DSpec {
  cx: number;
  cz: number;
  topY: number;
  botY: number;
  rTop: number;
  rBot: number;
  zMin: number;
  zMax: number;
  turns: number;
}

/**
 * Shared exact 3.5-turn top-to-bottom front-facing helix coordinate [0..1] for any 3D point on the tree cone.
 * Used identically by both the 3D fairy-bulb Points buffer and the GPU 3DGS worldModifier!
 */
export function computeTreeSpiralOrder(x: number, y: number, cone: TreeCone3DSpec): number {
  const hNorm = Math.max(0, Math.min(1, (cone.topY - y) / Math.max(0.1, cone.topY - cone.botY)));
  const rAtY = cone.rTop + (cone.rBot - cone.rTop) * hNorm;
  const xNorm = Math.max(-1, Math.min(1, (x - cone.cx) / Math.max(0.08, rAtY)));
  const uHoriz = xNorm * 0.5 + 0.5;
  const k = Math.floor(hNorm * cone.turns - uHoriz * 0.55 + 0.5);
  return Math.max(0, Math.min(1, (k + uHoriz) / (cone.turns + 0.45)));
}

interface SceneLivingProfile {
  origin: [number, number, number];
  tangent: [number, number, number];
  normal: [number, number, number];
  beamY: number;
  stockingCoarse: {
    ltMin: number;
    ltMax: number;
    yMin: number;
    yMax: number;
    nMin: number;
  };
  stockingBacking: {
    ltMin: number;
    ltMax: number;
    yMin: number;
    yMax: number;
    nOffset: number;
    archDarkU: number;
    archDarkV: number;
    archDarkRadius: number;
  };
  stockings: [StockingMantelSpec, StockingMantelSpec, StockingMantelSpec];
  bear: Bear3DSpec;
  treeCone: TreeCone3DSpec;
}

export const SCENE_LIVING_PROFILES: Record<SceneVariant, SceneLivingProfile> = {
  desktop: {
    origin: [-1.0713, 0.1613, -4.3279],
    tangent: [0.3648, 0.0, -0.9311],
    normal: [0.9311, 0.0, 0.3648],
    beamY: 0.275,
    stockingCoarse: {
      ltMin: -0.5,
      ltMax: 0.72,
      yMin: -0.14,
      yMax: 0.48,
      nMin: -0.06,
    },
    stockingBacking: {
      ltMin: -0.45,
      ltMax: 0.62,
      yMin: -0.11,
      yMax: 0.36,
      nOffset: -0.052,
      archDarkU: 0.24,
      archDarkV: 0.1,
      archDarkRadius: 0.46,
    },
    stockings: [
      {
        id: 'stocking-1',
        pivotT: -0.34,
        pivotY: 0.44,
        pivotN: 0.04,
        tMin: -0.072,
        tMax: 0.185,
        yMin: -0.068,
        nMin: -0.032,
        slope: 0.14,
        cuffTopY: 0.365,
        cuffSlope: -0.35,
        bodyHeight: 0.46,
        naturalFreq: 8.55,
        bellPitch: 1.08,
      },
      {
        id: 'stocking-2',
        pivotT: -0.01,
        pivotY: 0.42,
        pivotN: 0.04,
        tMin: -0.068,
        tMax: 0.195,
        yMin: -0.075,
        nMin: -0.032,
        slope: 0.14,
        cuffTopY: 0.345,
        cuffSlope: -0.35,
        bodyHeight: 0.46,
        naturalFreq: 8.2,
        bellPitch: 1.0,
      },
      {
        id: 'stocking-3',
        pivotT: 0.35,
        pivotY: 0.41,
        pivotN: 0.04,
        tMin: -0.068,
        tMax: 0.228,
        yMin: -0.105,
        nMin: -0.036,
        slope: 0.16,
        cuffTopY: 0.335,
        cuffSlope: -0.35,
        bodyHeight: 0.48,
        naturalFreq: 7.95,
        bellPitch: 0.92,
      },
    ],
    bear: {
      cx: -0.305,
      baseY: -0.875,
      neckY: -0.618,
      topY: -0.43,
      zCenter: -3.65,
      zMin: -3.86,
      zMax: -3.32,
      headCx: -0.305,
      headCy: -0.525,
      headRx: 0.165,
      headRy: 0.114,
      bodyCx: -0.305,
      bodyCy: -0.75,
      bodyRx: 0.185,
      bodyRy: 0.155,
      pawCx: -0.432,
      pawCy: -0.680,
      pawRx: 0.056,
      pawRy: 0.058,
      pawZMax: -3.52,
      pawPivot: [-0.376, -0.642, -3.62],
      pawSign: -1,
      colliderPos: [-0.305, -0.665, -3.58],
      colliderSize: [0.35, 0.45, 0.32],
    },
    treeCone: {
      cx: 0.19,
      cz: -3.96,
      topY: 1.06,
      botY: -0.58,
      rTop: 0.16,
      rBot: 0.90,
      zMin: -4.48,
      zMax: -3.48,
      turns: 3.5,
    },
  },
  mobile: {
    origin: [-0.8562, 0.5208, -3.9775],
    tangent: [0.5932, 0.0, -0.805],
    normal: [0.805, 0.0, 0.5932],
    beamY: 0.73,
    stockingCoarse: {
      ltMin: -0.48,
      ltMax: 0.55,
      yMin: 0.14,
      yMax: 0.85,
      nMin: -0.12,
    },
    stockingBacking: {
      ltMin: -0.45,
      ltMax: 0.47,
      yMin: 0.18,
      yMax: 0.76,
      nOffset: -0.112,
      archDarkU: 0.36,
      archDarkV: 0.18,
      archDarkRadius: 0.52,
    },
    stockings: [
      {
        id: 'stocking-1',
        pivotT: -0.35,
        pivotY: 0.8,
        pivotN: 0.05,
        tMin: -0.062,
        tMax: 0.195,
        yMin: 0.2,
        nMin: -0.095,
        slope: 0.11,
        cuffTopY: 0.755,
        cuffSlope: -0.32,
        bodyHeight: 0.58,
        naturalFreq: 8.35,
        bellPitch: 1.08,
      },
      {
        id: 'stocking-2',
        pivotT: -0.09,
        pivotY: 0.8,
        pivotN: 0.05,
        tMin: -0.058,
        tMax: 0.205,
        yMin: 0.2,
        nMin: -0.095,
        slope: 0.1,
        cuffTopY: 0.755,
        cuffSlope: -0.32,
        bodyHeight: 0.58,
        naturalFreq: 8.05,
        bellPitch: 1.0,
      },
      {
        id: 'stocking-3',
        pivotT: 0.17,
        pivotY: 0.81,
        pivotN: 0.05,
        tMin: -0.055,
        tMax: 0.235,
        yMin: 0.22,
        nMin: -0.095,
        slope: 0.14,
        cuffTopY: 0.765,
        cuffSlope: -0.32,
        bodyHeight: 0.58,
        naturalFreq: 7.8,
        bellPitch: 0.92,
      },
    ],
    bear: {
      cx: 0.515,
      baseY: -0.94,
      neckY: -0.625,
      topY: -0.435,
      zCenter: -4.62,
      zMin: -4.84,
      zMax: -4.42,
      headCx: 0.515,
      headCy: -0.535,
      headRx: 0.138,
      headRy: 0.11,
      bodyCx: 0.515,
      bodyCy: -0.775,
      bodyRx: 0.168,
      bodyRy: 0.175,
      pawCx: 0.628,
      pawCy: -0.715,
      pawRx: 0.056,
      pawRy: 0.068,
      pawZMax: -4.46,
      pawPivot: [0.568, -0.654, -4.6],
      pawSign: 1,
      colliderPos: [0.515, -0.69, -4.55],
      colliderSize: [0.38, 0.52, 0.34],
    },
    treeCone: {
      cx: 0.16,
      cz: -4.74,
      topY: 1.54,
      botY: -0.46,
      rTop: 0.14,
      rBot: 0.72,
      zMin: -5.20,
      zMax: -4.35,
      turns: 3.5,
    },
  },
};

const f = (n: number): string => n.toFixed(5);

function buildUnifiedWorldModifierGlsl(profile: SceneLivingProfile): string {
  const [ox, oy, oz] = profile.origin;
  const [tx, ty, tz] = profile.tangent;
  const [nx, ny, nz] = profile.normal;
  const sc = profile.stockingCoarse;
  const b = profile.bear;
  const tc = profile.treeCone;

  const evalStockingCall = (s: StockingMantelSpec, angleExpr: string) => `
    if (abs(${angleExpr}) > 0.00025) {
      float m = evalStockingMask(
        lt, g.center.y, ln,
        ${f(s.pivotT)}, ${f(s.pivotY)},
        ${f(s.tMin)}, ${f(s.tMax)}, ${f(s.yMin)}, ${f(s.nMin)},
        ${f(s.slope)}, ${f(s.cuffTopY)}, ${f(s.cuffSlope)}, ${f(profile.beamY)}
      );
      if (m > 0.002) {
        return rotateStockingSplat(
          g, ${angleExpr}, m,
          ${f(s.pivotT)}, ${f(s.pivotY)}, ${f(s.pivotN)}, ${f(s.bodyHeight)}
        );
      }
    }`;

  return /* glsl */ `
const vec3 ST_ORIGIN = vec3(${f(ox)}, ${f(oy)}, ${f(oz)});
const vec3 ST_T = vec3(${f(tx)}, ${f(ty)}, ${f(tz)});
const vec3 ST_N = vec3(${f(nx)}, ${f(ny)}, ${f(nz)});

vec4 lfQuatAxisAngle(vec3 axis, float rad) {
  float h = rad * 0.5;
  return vec4(axis * sin(h), cos(h));
}

vec4 lfQuatMul(vec4 a, vec4 b) {
  return vec4(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

vec3 lfQuatRot(vec4 q, vec3 v) {
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

float evalStockingMask(
  float lt, float wy, float ln,
  float pt, float py,
  float tMin, float tMax, float yMin, float nMin,
  float slope, float cuffTopY, float cuffSlope, float beamY
) {
  float dy = max(0.0, py - wy);
  float tOff = lt - pt;
  float aboveBeam = smoothstep(beamY - 0.015, beamY + 0.015, wy);
  float effTMin = mix(tMin, -0.015, aboveBeam);

  float topLimit = cuffTopY + cuffSlope * max(0.0, tOff);
  float inLoop =
    smoothstep(-0.022, -0.005, tOff) *
    smoothstep(0.032, 0.012, tOff) *
    smoothstep(py + 0.008, py - 0.018, wy);
  float belowCuff = smoothstep(topLimit + 0.020, topLimit - 0.012, wy);
  float topM = max(belowCuff, inLoop);

  float tRel = tOff - slope * dy;
  float mT = smoothstep(effTMin - 0.014, effTMin + 0.010, tRel) *
             smoothstep(tMax + 0.014, tMax - 0.010, tRel);
  float mY = smoothstep(yMin - 0.015, yMin + 0.010, wy) * topM;
  float mN = smoothstep(nMin - 0.015, nMin + 0.012, ln);
  return mT * mY * mN;
}

Gsplat rotateStockingSplat(
  Gsplat g, float angle, float m,
  float pt, float py, float pn, float bodyH
) {
  float drop = max(0.0, py - g.center.y);
  float hinge = smoothstep(0.006, 0.088, drop);
  float flex = 1.0 + 0.14 * clamp(drop / max(0.15, bodyH), 0.0, 1.0);
  float effTheta = angle * m * hinge * flex;
  if (abs(effTheta) < 0.00015) return g;

  vec4 qSwing = lfQuatAxisAngle(ST_N, effTheta);
  float liftAngle = (0.22 * abs(effTheta) + 0.07 * effTheta) * smoothstep(0.04, 0.24, drop);
  vec4 qLift = lfQuatAxisAngle(-ST_T, liftAngle);
  vec4 qRot = lfQuatMul(qLift, qSwing);

  vec3 pivot = vec3(
    ST_ORIGIN.x + ST_T.x * pt + ST_N.x * pn,
    py,
    ST_ORIGIN.z + ST_T.z * pt + ST_N.z * pn
  );

  g.center = pivot + lfQuatRot(qRot, g.center - pivot);
  g.quaternion = lfQuatMul(qRot, g.quaternion);

  float shimmer = 1.0 + 0.032 * min(1.0, abs(effTheta) * 7.5);
  g.rgba.rgb = clamp(g.rgba.rgb * vec3(shimmer, 1.0 + (shimmer - 1.0) * 0.72, 1.0 + (shimmer - 1.0) * 0.35), 0.0, 1.0);
  return g;
}

Gsplat applyTeddyBearPose(Gsplat g, vec4 pose) {
  // pose = (headTiltRad, bodySwayRad, pawWaveRad, warmGlow)
  if (g.center.y < ${f(b.baseY - 0.025)} || g.center.y > ${f(b.topY + 0.035)}) return g;
  if (g.center.x < ${f(b.bodyCx - b.bodyRx - 0.04)} || g.center.x > ${f(b.bodyCx + b.bodyRx + 0.04)}) return g;
  if (g.center.z < ${f(b.zMin - 0.04)} || g.center.z > ${f(b.zMax + 0.04)}) return g;

  float mZ = smoothstep(${f(b.zMin - 0.03)}, ${f(b.zMin + 0.03)}, g.center.z) *
             smoothstep(${f(b.zMax + 0.03)}, ${f(b.zMax - 0.03)}, g.center.z);
  float mGround = smoothstep(${f(b.baseY - 0.015)}, ${f(b.baseY + 0.015)}, g.center.y);

  vec2 hd = vec2((g.center.x - ${f(b.headCx)}) / ${f(b.headRx)}, (g.center.y - ${f(b.headCy)}) / ${f(b.headRy)});
  float mHead = smoothstep(1.18, 0.76, dot(hd, hd)) *
                smoothstep(${f(b.neckY - 0.025)}, ${f(b.neckY + 0.025)}, g.center.y) * mZ;

  vec2 bd = vec2((g.center.x - ${f(b.bodyCx)}) / ${f(b.bodyRx)}, (g.center.y - ${f(b.bodyCy)}) / ${f(b.bodyRy)});
  float mBody = smoothstep(1.12, 0.72, dot(bd, bd)) * mGround * mZ;
  float mWhole = max(mHead, mBody);
  if (mWhole < 0.002) return g;

  // 1. Cute Inquisitive Head Tilt + Affectionate Forward Nod around neck pivot (arm movement removed for 100% clean plush silhouette)
  float headAng = -pose.x * mHead * ${f(b.pawSign)};
  if (abs(headAng) > 0.0002) {
    vec3 neckPivot = vec3(${f(b.headCx)}, ${f(b.neckY)}, ${f(b.zCenter)});
    vec4 qTilt = lfQuatAxisAngle(vec3(0.0, 0.0, 1.0), headAng);
    vec4 qNod = lfQuatAxisAngle(vec3(1.0, 0.0, 0.0), 0.22 * abs(headAng));
    vec4 qH = lfQuatMul(qNod, qTilt);
    g.center = neckPivot + lfQuatRot(qH, g.center - neckPivot);
    g.quaternion = lfQuatMul(qH, g.quaternion);
  }

  // 2. Gentle Seated Body Sway anchored softly onto the rug base
  float seatPin = smoothstep(${f(b.baseY)}, ${f(b.baseY + 0.14)}, g.center.y);
  float swayAng = pose.y * mWhole * seatPin;
  if (abs(swayAng) > 0.0002) {
    vec3 basePivot = vec3(${f(b.cx)}, ${f(b.baseY)}, ${f(b.zCenter)});
    vec4 qSway = lfQuatAxisAngle(vec3(0.0, 0.0, 1.0), swayAng);
    g.center = basePivot + lfQuatRot(qSway, g.center - basePivot);
    g.quaternion = lfQuatMul(qSway, g.quaternion);
  }

  // Whisper-soft warm plush rim catch while greeting
  float glow = pose.w * mWhole * 0.036;
  if (glow > 0.0005) {
    g.rgba.rgb = clamp(g.rgba.rgb * vec3(1.0 + glow, 1.0 + glow * 0.78, 1.0 + glow * 0.42), 0.0, 1.0);
  }
  return g;
}

Gsplat applyTreeLightsSplat(Gsplat g, vec4 treeState) {
  // treeState = (dimMix [0=ON..1=OFF], spiralActive [0..1], spiralProgress [-0.1..1.15], 0)
  if (g.center.y < ${f(tc.botY - 0.06)} || g.center.y > ${f(tc.topY + 0.08)}) return g;
  if (g.center.z < ${f(tc.zMin)} || g.center.z > ${f(tc.zMax)}) return g;

  float hNorm = clamp((${f(tc.topY)} - g.center.y) / ${f(Math.max(0.1, tc.topY - tc.botY))}, 0.0, 1.0);
  float rAtY = mix(${f(tc.rTop)}, ${f(tc.rBot)}, hNorm);
  float dx = g.center.x - ${f(tc.cx)};
  float dz = g.center.z - ${f(tc.cz)};
  float horizR = length(vec2(dx, dz * 0.82));
  if (horizR > rAtY * 1.15) return g;

  float coneMask =
    smoothstep(rAtY * 1.16, rAtY * 0.86, horizR) *
    smoothstep(${f(tc.botY - 0.06)}, ${f(tc.botY + 0.08)}, g.center.y) *
    smoothstep(${f(tc.topY + 0.08)}, ${f(tc.topY - 0.04)}, g.center.y);
  if (coneMask < 0.005) return g;

  float luma = dot(g.rgba.rgb, vec3(0.299, 0.587, 0.114));
  float warmGold = smoothstep(0.015, 0.22, g.rgba.r - g.rgba.b);
  float isBulb = smoothstep(0.22, 0.56, luma) * warmGold;

  float dimAmt = treeState.x;
  float headBoost = 0.0;
  if (treeState.y > 0.01) {
    // Exact 3.5-turn top-to-bottom front-facing spiral helix matching live 3D fairy bulbs!
    float xNorm = clamp(dx / max(0.08, rAtY), -1.0, 1.0);
    float uHoriz = xNorm * 0.5 + 0.5;
    float k = floor(hNorm * ${f(tc.turns)} - uHoriz * 0.55 + 0.5);
    float spiralOrder = clamp((k + uHoriz) / ${f(tc.turns + 0.45)}, 0.0, 1.0);
    float lit = smoothstep(spiralOrder - 0.075, spiralOrder + 0.035, treeState.z);
    dimAmt = mix(dimAmt, 1.0 - lit, treeState.y);
    headBoost = exp(-pow((spiralOrder - treeState.z) / 0.055, 2.0)) * treeState.y;
  }

  float effDim = dimAmt * coneMask;
  if (effDim > 0.002) {
    // Strongly extinguish baked warm golden fairy lights (-76%) while leaving dark pine & red ribbons natural (-22%)
    float shade = 1.0 - effDim * (0.22 + 0.54 * isBulb);
    g.rgba.rgb *= vec3(shade, shade * (1.0 - 0.05 * effDim * isBulb), shade * (1.0 + 0.06 * effDim * isBulb));
  }
  if (headBoost > 0.005) {
    float hb = headBoost * coneMask * (0.20 + 0.36 * isBulb);
    g.rgba.rgb = clamp(g.rgba.rgb + vec3(hb, hb * 0.78, hb * 0.36), 0.0, 1.0);
  }
  return g;
}

Gsplat applyCabinLivingDeform(Gsplat g, vec3 stockingAngles, vec4 teddyPose, vec4 treeState) {
  if (!isGsplatActive(g.flags)) return g;

  float stockEnergy = abs(stockingAngles.x) + abs(stockingAngles.y) + abs(stockingAngles.z);
  float bearEnergy = abs(teddyPose.x) + abs(teddyPose.y) + abs(teddyPose.w);
  float treeEnergy = treeState.x + treeState.y;
  if (stockEnergy + bearEnergy + treeEnergy < 0.00025) return g;

  if (stockEnergy >= 0.00025) {
    if (g.center.y >= ${f(sc.yMin)} && g.center.y <= ${f(sc.yMax)}) {
      vec3 d0 = g.center - ST_ORIGIN;
      float lt = d0.x * ST_T.x + d0.z * ST_T.z;
      if (lt >= ${f(sc.ltMin)} && lt <= ${f(sc.ltMax)}) {
        float ln = d0.x * ST_N.x + d0.z * ST_N.z;
        if (ln >= ${f(sc.nMin)} && ln <= 0.26) {
${evalStockingCall(profile.stockings[0], 'stockingAngles.x')}
${evalStockingCall(profile.stockings[1], 'stockingAngles.y')}
${evalStockingCall(profile.stockings[2], 'stockingAngles.z')}
        }
      }
    }
  }

  if (bearEnergy >= 0.00025) {
    g = applyTeddyBearPose(g, teddyPose);
  }
  if (treeEnergy >= 0.00025) {
    g = applyTreeLightsSplat(g, treeState);
  }
  return g;
}
`;
}

// -----------------------------------------------------------------------------
// Recessed Backing Shaders (renderOrder = 1, invisible when idle!)
// -----------------------------------------------------------------------------
const BACKING_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STONE_BACKING_FRAG = /* glsl */ `
  uniform float uActiveAlpha;
  uniform float uFireGlow;
  uniform vec3 uAngles;
  uniform vec3 uSockU;
  uniform vec3 uArchDark;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  void main() {
    if (uActiveAlpha < 0.005) discard;
    vec2 stone = vec2(vUv.x * 5.2, vUv.y * 6.4);
    float row = floor(stone.y);
    stone.x += mod(row, 2.0) * 0.48;
    vec2 cell = floor(stone);
    vec2 f = abs(fract(stone) - 0.5);
    float mortar = smoothstep(0.42, 0.49, max(f.x, f.y));
    float toneVar = hash21(cell);

    vec3 stoneWarm = mix(vec3(0.042, 0.021, 0.011), vec3(0.088, 0.046, 0.022), 0.35 + 0.65 * vUv.x);
    stoneWarm *= (0.76 + 0.36 * toneVar) * (0.78 + 0.38 * uFireGlow);
    stoneWarm *= (1.0 - 0.42 * mortar);

    float archDist = length((vUv - uArchDark.xy) * vec2(1.0, 1.15));
    float archShade = smoothstep(uArchDark.z * 0.55, uArchDark.z * 1.15, archDist);
    vec3 col = mix(vec3(0.007, 0.0035, 0.002), stoneWarm, archShade);

    float mantelAO = smoothstep(1.0, 0.72, vUv.y);
    col *= (0.42 + 0.58 * mantelAO);

    float s0 = smoothstep(0.11, 0.02, abs(vUv.x - (uSockU.x + uAngles.x * 0.20)));
    float s1 = smoothstep(0.11, 0.02, abs(vUv.x - (uSockU.y + uAngles.y * 0.20)));
    float s2 = smoothstep(0.11, 0.02, abs(vUv.x - (uSockU.z + uAngles.z * 0.20)));
    float bodyVert = smoothstep(0.06, 0.28, vUv.y) * smoothstep(0.96, 0.76, vUv.y);
    col *= max(0.32, 1.0 - 0.48 * max(max(s0, s1), s2) * bodyVert);

    float edgeFade =
      smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x) *
      smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
    gl_FragColor = vec4(col, edgeFade * uActiveAlpha);
    #include <colorspace_fragment>
  }
`;

const BEAR_BACKING_FRAG = /* glsl */ `
  uniform float uActiveAlpha;
  varying vec2 vUv;
  void main() {
    if (uActiveAlpha < 0.005) discard;
    float d = length((vUv - 0.5) * vec2(2.0, 2.0));
    float a = smoothstep(1.0, 0.42, d) * uActiveAlpha;
    // Deep warm pine-bough & rug contact shadow right behind the teddy bear
    vec3 col = mix(vec3(0.011, 0.006, 0.003), vec3(0.004, 0.003, 0.002), vUv.y);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

const BEAR_SPARKLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float depthScale = 3.8 / max(1.0, -mv.z);
    gl_PointSize = clamp(aSize * depthScale * uPixelRatio, 1.0, 18.0);
  }
`;

const BEAR_SPARKLE_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    if (r > 0.5) discard;
    float core = exp(-r * r * 26.0);
    float halo = exp(-r * r * 6.5) * 0.42;
    float a = (core + halo) * vAlpha * uOpacity;
    if (a < 0.005) discard;
    vec3 col = mix(vec3(1.0, 0.78, 0.38), vec3(1.0, 0.96, 0.84), core);
    gl_FragColor = vec4(col * a, a);
  }
`;

// -----------------------------------------------------------------------------
// Whisper-Soft Synthesized Acoustic Cues (Web Audio API, zero external assets)
// -----------------------------------------------------------------------------
let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playCozyAcousticCue(
  kind: 'stocking' | 'teddy' | 'tree' | 'star' | 'fireplace' | 'window' | 'candle' | 'cocoa' | 'lamp',
  pitchMul = 1.0
): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      startOffset: number,
      gainPeak: number,
      decay: number,
      type: OscillatorType = 'sine'
    ) => {
      const t0 = now + startOffset;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.009);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + decay + 0.02);
    };

    if (kind === 'stocking') {
      // Delicate antique brass sleigh-bell shimmer + softer reversal tinkle
      for (const [off, pk, det] of [
        [0.0, 0.022, 1.0],
        [0.19, 0.01, 1.014],
      ] as const) {
        playTone(2793.8 * pitchMul * det, off, pk, 0.34);
        playTone(4186.0 * pitchMul * det, off, pk * 0.52, 0.24);
        playTone(5640.0 * pitchMul * det, off, pk * 0.26, 0.16);
      }
    } else if (kind === 'teddy') {
      // Warm gentle music-box / celesta two-note greeting
      playTone(1046.5, 0.0, 0.016, 0.36, 'triangle');
      playTone(1318.5, 0.11, 0.014, 0.44, 'sine');
    } else if (kind === 'tree') {
      // Soft crystalline warm ornament chime
      playTone(880.0 * pitchMul, 0.0, 0.013, 0.45);
      playTone(1318.5 * pitchMul, 0.05, 0.011, 0.52);
    } else if (kind === 'star') {
      // Ceremonial gentle ascending harp arpeggio synced with top-to-bottom illumination
      const notes = [1046.5, 1318.5, 1567.98, 1975.53];
      notes.forEach((n, idx) => playTone(n, idx * 0.11, 0.015, 0.65));
    } else if (kind === 'window') {
      // Soft icy glass wind-chime whisper
      playTone(1760.0, 0.0, 0.01, 0.55);
      playTone(2349.3, 0.08, 0.008, 0.5);
    } else if (kind === 'fireplace') {
      // Cozy low warm whoosh / ember crackle pulse
      playTone(165.0, 0.0, 0.018, 0.32, 'triangle');
      playTone(246.9, 0.04, 0.01, 0.24, 'sine');
    } else if (kind === 'candle') {
      playTone(1480.0 * pitchMul, 0.0, 0.008, 0.26);
    } else if (kind === 'cocoa') {
      playTone(659.25, 0.0, 0.01, 0.34, 'sine');
      playTone(987.77, 0.07, 0.007, 0.32, 'sine');
    } else if (kind === 'lamp') {
      // Tactile antique brass pull-chain / toggle click
      playTone(1180.0 * pitchMul, 0.0, 0.018, 0.045, 'triangle');
      playTone(540.0 * pitchMul, 0.018, 0.014, 0.055, 'sine');
    }
  } catch {
    // Gracefully skip audio cue if blocked
  }
}

// Smooth bell-shaped temporary boost curve: easeIn -> warmHold -> easeOut -> 0
function evalTempEnvelope(elapsed: number, rise: number, hold: number, fall: number): number {
  if (elapsed <= 0) return 0;
  const total = rise + hold + fall;
  if (elapsed >= total) return 0;
  if (elapsed < rise) {
    const t = elapsed / rise;
    return t * t * (3 - 2 * t);
  }
  if (elapsed < rise + hold) {
    return 1.0;
  }
  const t = (elapsed - rise - hold) / fall;
  const inv = 1 - t;
  return inv * inv * (3 - 2 * inv);
}

export interface LivingFeedbackFrameState {
  splatDirty: boolean;
  fireSurge: number;
  windowGust: number;
  cocoaBoost: number;
  /** Smooth overall tree light power (0 = OFF, 1 = ON) */
  treeOnLevel: number;
  treeLightsOn: boolean;
  /** Top-to-bottom 3.5-turn spiral ignition when switching tree lights ON */
  treeSpiralActive: number;
  treeSpiralProgress: number;
  starCascadeActive: number;
  starCascadeProgress: number;
  starTopGlow: number;
  candleBoosts: THREE.Vector4;
  teddyActive: boolean;
  anyStockingActive: boolean;
}

export interface CabinLivingFeedbackController {
  worldModifier: GsplatModifier;
  stockingBackingMesh: THREE.Mesh;
  bearBackingMesh: THREE.Mesh;
  bearSparklesPoints: THREE.Points;
  treeSpiralHeadMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
  bearProfile: Bear3DSpec;
  treeConeProfile: TreeCone3DSpec;

  triggerStocking: (id: StockingId, reducedMotion: boolean) => void;
  triggerTeddyBear: (reducedMotion: boolean) => void;
  toggleTreeLights: (reducedMotion: boolean) => boolean;
  triggerStarCascade: (reducedMotion: boolean) => void;
  triggerFireplace: (reducedMotion: boolean) => void;
  triggerWindow: (reducedMotion: boolean) => void;
  triggerCandle: (index: 0 | 1 | 2 | 3, reducedMotion: boolean) => void;
  triggerHotCocoa: (reducedMotion: boolean) => void;

  setPixelRatio: (dpr: number) => void;
  update: (dt: number, fireEnergy: number, reducedMotion: boolean) => LivingFeedbackFrameState;
  getDebugState: () => {
    stockingAnglesDeg: [number, number, number];
    teddyPoseDeg: { headTilt: number; bodySway: number; pawWave: number };
    treeLightsOn: boolean;
    treeOnLevel: number;
    treeSpiralProgress: number;
    starCascadeProgress: number;
    fireSurge: number;
    windowGust: number;
    candleBoosts: [number, number, number, number];
    cocoaBoost: number;
  };
}

export function createCabinLivingFeedbackController(
  variant: SceneVariant,
  dpr: number
): CabinLivingFeedbackController {
  const profile = SCENE_LIVING_PROFILES[variant];
  const bear = profile.bear;
  const disposables: Array<{ dispose: () => void }> = [];

  // Shared live GPU uniforms for unified SplatMesh.worldModifier
  const stockingAnglesVec = new THREE.Vector3(0, 0, 0);
  const teddyPoseVec = new THREE.Vector4(0, 0, 0, 0);
  const treeStateVec = new THREE.Vector4(0, 0, 1, 0); // (dimMix, spiralActive, spiralProgress, 0)
  const uStockingAngles = dyno.dynoVec3(stockingAnglesVec, 'uStockingAngles');
  const uTeddyPose = dyno.dynoVec4(teddyPoseVec, 'uTeddyPose');
  const uTreeState = dyno.dynoVec4(treeStateVec, 'uTreeLightState');
  const glslHelpers = buildUnifiedWorldModifierGlsl(profile);

  const worldModifier = dyno.dynoBlock(
    { gsplat: dyno.Gsplat },
    { gsplat: dyno.Gsplat },
    ({ gsplat }) => {
      if (!gsplat) throw new Error('[CabinLivingFeedback] Missing gsplat input');
      const op = dyno.dyno({
        inTypes: { gsplat: dyno.Gsplat, stockingAngles: 'vec3', teddyPose: 'vec4', treeState: 'vec4' },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: {
          gsplat,
          stockingAngles: uStockingAngles,
          teddyPose: uTeddyPose,
          treeState: uTreeState,
        },
        globals: () => [dyno.defineGsplat, glslHelpers],
        statements: ({ inputs, outputs }) => [
          `${outputs.gsplat} = applyCabinLivingDeform(${inputs.gsplat}, ${inputs.stockingAngles}, ${inputs.teddyPose}, ${inputs.treeState});`,
        ],
      });
      return { gsplat: op.outputs.gsplat };
    }
  );

  // 1. Stocking Stone-Shadow Backing (renderOrder 1, hidden at rest)
  const sb = profile.stockingBacking;
  const [ox, , oz] = profile.origin;
  const [tx, , tz] = profile.tangent;
  const [nx, , nz] = profile.normal;
  const mantelPt = (lt: number, wy: number): [number, number, number] => [
    ox + tx * lt + nx * sb.nOffset,
    wy,
    oz + tz * lt + nz * sb.nOffset,
  ];
  const stockingBackingGeo = new THREE.BufferGeometry();
  stockingBackingGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        ...mantelPt(sb.ltMin, sb.yMax),
        ...mantelPt(sb.ltMin, sb.yMin),
        ...mantelPt(sb.ltMax, sb.yMin),
        ...mantelPt(sb.ltMax, sb.yMax),
      ]),
      3
    )
  );
  stockingBackingGeo.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]), 2)
  );
  stockingBackingGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const toBackingU = (lt: number) => (lt - sb.ltMin) / Math.max(0.001, sb.ltMax - sb.ltMin);
  const stockingBackingMat = new THREE.ShaderMaterial({
    vertexShader: BACKING_VERT,
    fragmentShader: STONE_BACKING_FRAG,
    uniforms: {
      uActiveAlpha: { value: 0.0 },
      uFireGlow: { value: 0.62 },
      uAngles: { value: stockingAnglesVec },
      uSockU: {
        value: new THREE.Vector3(
          toBackingU(profile.stockings[0].pivotT + 0.04),
          toBackingU(profile.stockings[1].pivotT + 0.04),
          toBackingU(profile.stockings[2].pivotT + 0.04)
        ),
      },
      uArchDark: {
        value: new THREE.Vector3(sb.archDarkU, sb.archDarkV, sb.archDarkRadius),
      },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stockingBackingMesh = new THREE.Mesh(stockingBackingGeo, stockingBackingMat);
  stockingBackingMesh.renderOrder = 1;
  stockingBackingMesh.visible = false;
  disposables.push(stockingBackingGeo, stockingBackingMat);

  // 2. Bear Pine-Shadow Backing (renderOrder 1, hidden at rest)
  const bearBackingGeo = new THREE.PlaneGeometry(bear.bodyRx * 2.55, (bear.topY - bear.baseY) * 1.18);
  const bearBackingMat = new THREE.ShaderMaterial({
    vertexShader: BACKING_VERT,
    fragmentShader: BEAR_BACKING_FRAG,
    uniforms: { uActiveAlpha: { value: 0.0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const bearBackingMesh = new THREE.Mesh(bearBackingGeo, bearBackingMat);
  bearBackingMesh.position.set(bear.cx, (bear.topY + bear.baseY) * 0.5, bear.zMin - 0.06);
  bearBackingMesh.renderOrder = 1;
  bearBackingMesh.visible = false;
  disposables.push(bearBackingGeo, bearBackingMat);

  // 3. Pre-allocated Bear Warm Sparkle Motes (renderOrder 3, zero runtime allocation!)
  const SPARKLE_COUNT = variant === 'mobile' ? 8 : 14;
  const spPos = new Float32Array(SPARKLE_COUNT * 3);
  const spSizes = new Float32Array(SPARKLE_COUNT);
  const spAlphas = new Float32Array(SPARKLE_COUNT);
  const spMeta = new Float32Array(SPARKLE_COUNT * 4); // baseX, baseY, baseZ, phase
  for (let i = 0; i < SPARKLE_COUNT; i++) {
    const angle = (i / SPARKLE_COUNT) * Math.PI * 2 + 0.35;
    const rad = 0.14 + (i % 3) * 0.055;
    const bx = bear.cx + Math.cos(angle) * rad * 1.15;
    const by = bear.neckY + 0.05 + Math.sin(angle) * rad * 0.85;
    const bz = bear.zCenter + 0.12 + (i % 2) * 0.05;
    spMeta[i * 4] = bx;
    spMeta[i * 4 + 1] = by;
    spMeta[i * 4 + 2] = bz;
    spMeta[i * 4 + 3] = i * 1.91;
    spPos[i * 3] = bx;
    spPos[i * 3 + 1] = by;
    spPos[i * 3 + 2] = bz;
    spSizes[i] = 4.0 + (i % 4) * 1.8;
    spAlphas[i] = 0.0;
  }
  const spGeo = new THREE.BufferGeometry();
  const spPosAttr = new THREE.BufferAttribute(spPos, 3);
  const spAlphaAttr = new THREE.BufferAttribute(spAlphas, 1);
  spGeo.setAttribute('position', spPosAttr);
  spGeo.setAttribute('aSize', new THREE.BufferAttribute(spSizes, 1));
  spGeo.setAttribute('aAlpha', spAlphaAttr);
  const spMat = new THREE.ShaderMaterial({
    vertexShader: BEAR_SPARKLE_VERT,
    fragmentShader: BEAR_SPARKLE_FRAG,
    uniforms: {
      uPixelRatio: { value: dpr },
      uOpacity: { value: 0.0 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const bearSparklesPoints = new THREE.Points(spGeo, spMat);
  bearSparklesPoints.renderOrder = 3;
  bearSparklesPoints.visible = false;
  disposables.push(spGeo, spMat);

  // 4. Delicate 3D Spiral Ignition Leading Spark (winds down the tree cone when switching lights ON)
  const spiralHeadGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const spiralHeadMat = new THREE.ShaderMaterial({
    vertexShader: BACKING_VERT,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float core = exp(-r2 * 26.0) * 0.62;
        float halo = exp(-r2 * 4.6) * 0.30;
        float a = (core + halo) * uOpacity;
        if (a < 0.004) discard;
        vec3 col = mix(vec3(1.0, 0.74, 0.30), vec3(1.0, 0.94, 0.76), clamp(core * 1.5, 0.0, 1.0));
        gl_FragColor = vec4(col * a, a);
      }
    `,
    uniforms: { uOpacity: { value: 0.0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const treeSpiralHeadMesh = new THREE.Mesh(spiralHeadGeo, spiralHeadMat);
  treeSpiralHeadMesh.renderOrder = 3;
  treeSpiralHeadMesh.visible = false;
  disposables.push(spiralHeadGeo, spiralHeadMat);

  // ---------------------------------------------------------------------------
  // Independent Physical & Temporal State
  // ---------------------------------------------------------------------------
  // Stockings damped spring-pendulums
  const stockStates = [
    { theta: 0, omega: 0, active: false, nextDir: 1 },
    { theta: 0, omega: 0, active: false, nextDir: -1 },
    { theta: 0, omega: 0, active: false, nextDir: 1 },
  ];
  const STOCKING_DAMP = 0.23;
  const STOCKING_IMPULSE = 1.62;
  let stockBackingAlpha = 0;

  // Teddy bear greeting animation (unhurried, cozy 2.65s)
  const TEDDY_DURATION = 2.65;
  let teddyTime = -1;
  let bearBackingAlpha = 0;

  // Tree lights real ON/OFF switch (ON by default; OFF = smooth 1.15s dim; ON = 2.15s top-to-bottom 3.5-turn spiral!)
  const TREE_DIM_DURATION = 1.15;
  const TREE_SPIRAL_DURATION = 2.15;
  let treeLightsOn = true;
  let treeOnLevel = 1.0;
  let treeDimTime = -1;
  let treeDimStartLevel = 1.0;
  let treeSpiralTime = -1;
  let treeSpiralActive = 0;
  let treeSpiralProgress = 1.0;

  // Star top-to-bottom ceremonial cascade (1.65s)
  const STAR_CASCADE_DURATION = 1.65;
  let starCascadeTime = -1;

  // Ephemeral environment feedback timers (slow, organic, unhurried transitions!)
  const FIRE_TOTAL = 8.0;
  let fireSurgeTime = -1;
  let fireSurgeVal = 0;

  const WINDOW_TOTAL = 6.0;
  let windowGustTime = -1;
  let windowGustVal = 0;

  const COCOA_TOTAL = 7.5;
  let cocoaBoostTime = -1;
  let cocoaBoostVal = 0;

  const CANDLE_TOTAL = 3.4;
  const candleTimes = [-1, -1, -1, -1];
  const candleBoosts = new THREE.Vector4(0, 0, 0, 0);

  let needsFinalSplatFlush = false;

  // Pre-allocated frame state object (zero per-frame GC!)
  const frameState: LivingFeedbackFrameState = {
    splatDirty: false,
    fireSurge: 0,
    windowGust: 0,
    cocoaBoost: 0,
    treeOnLevel: 1.0,
    treeLightsOn: true,
    treeSpiralActive: 0,
    treeSpiralProgress: 1.0,
    starCascadeActive: 0,
    starCascadeProgress: 0,
    starTopGlow: 0,
    candleBoosts,
    teddyActive: false,
    anyStockingActive: false,
  };

  const triggerStocking = (id: StockingId, reducedMotion: boolean) => {
    const idx = stockingIdToIndex(id);
    const st = stockStates[idx];
    const spec = profile.stockings[idx];
    if (!reducedMotion) {
      const dir = st.nextDir;
      st.nextDir = -dir;
      st.omega = THREE.MathUtils.clamp(st.omega * 0.35 + dir * STOCKING_IMPULSE, -1.85, 1.85);
      st.active = true;
      needsFinalSplatFlush = true;
      playCozyAcousticCue('stocking', spec.bellPitch);
    }
  };

  const triggerTeddyBear = (reducedMotion: boolean) => {
    if (reducedMotion) return;
    teddyTime = 0.001;
    needsFinalSplatFlush = true;
    playCozyAcousticCue('teddy');
  };

  const toggleTreeLights = (reducedMotion: boolean): boolean => {
    treeLightsOn = !treeLightsOn;
    needsFinalSplatFlush = true;
    if (reducedMotion) {
      treeDimTime = -1;
      treeSpiralTime = -1;
      treeSpiralActive = 0;
      treeOnLevel = treeLightsOn ? 1.0 : 0.0;
      treeSpiralProgress = treeLightsOn ? 1.0 : 0.0;
      return treeLightsOn;
    }
    if (!treeLightsOn) {
      // Smooth gradual dim to OFF
      treeSpiralTime = -1;
      treeSpiralActive = 0;
      treeDimStartLevel = treeOnLevel;
      treeDimTime = 0.001;
      playCozyAcousticCue('tree', 0.86);
    } else {
      // Top-to-bottom 3.5-turn golden spiral ignition!
      treeDimTime = -1;
      treeOnLevel = 0.0;
      treeSpiralTime = 0.001;
      treeSpiralActive = 1.0;
      treeSpiralProgress = -0.08;
      playCozyAcousticCue('star');
    }
    return treeLightsOn;
  };

  const triggerStarCascade = (reducedMotion: boolean) => {
    // If tree lights were turned off, wake them smoothly back on with the star ceremony
    if (!treeLightsOn) {
      treeLightsOn = true;
      treeDimTime = -1;
      treeSpiralTime = -1;
      treeSpiralActive = 0;
      treeOnLevel = 1.0;
      needsFinalSplatFlush = true;
    }
    if (reducedMotion) return;
    starCascadeTime = 0.001;
    playCozyAcousticCue('star');
  };

  const triggerFireplace = (reducedMotion: boolean) => {
    fireSurgeTime = 0.001;
    if (!reducedMotion) {
      playCozyAcousticCue('fireplace');
    }
  };

  const triggerWindow = (reducedMotion: boolean) => {
    windowGustTime = 0.001;
    if (!reducedMotion) {
      playCozyAcousticCue('window');
    }
  };

  const triggerCandle = (index: 0 | 1 | 2 | 3, reducedMotion: boolean) => {
    candleTimes[index] = 0.001;
    if (!reducedMotion) {
      playCozyAcousticCue('candle', 0.94 + index * 0.05);
    }
  };

  const triggerHotCocoa = (reducedMotion: boolean) => {
    cocoaBoostTime = 0.001;
    if (!reducedMotion) {
      playCozyAcousticCue('cocoa');
    }
  };

  const setPixelRatio = (nextDpr: number) => {
    spMat.uniforms.uPixelRatio.value = nextDpr;
  };

  const update = (
    dt: number,
    fireEnergy: number,
    reducedMotion: boolean
  ): LivingFeedbackFrameState => {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // --- 1. Stocking Damped Pendulums ---
    let anyStockingMoving = false;
    const subSteps = 2;
    const h = safeDt / subSteps;
    for (let i = 0; i < 3; i++) {
      const st = stockStates[i];
      if (!st.active) continue;
      const wn = profile.stockings[i].naturalFreq;
      for (let s = 0; s < subSteps; s++) {
        const accel = -2 * STOCKING_DAMP * wn * st.omega - wn * wn * st.theta;
        st.omega += accel * h;
        st.theta += st.omega * h;
      }
      if (Math.abs(st.theta) < 0.0005 && Math.abs(st.omega) < 0.004) {
        st.theta = 0;
        st.omega = 0;
        st.active = false;
      } else {
        anyStockingMoving = true;
      }
    }
    stockingAnglesVec.set(stockStates[0].theta, stockStates[1].theta, stockStates[2].theta);

    const stockBackTarget = anyStockingMoving ? 1.0 : 0.0;
    stockBackingAlpha += (stockBackTarget - stockBackingAlpha) * Math.min(1, safeDt * (anyStockingMoving ? 18 : 7));
    if (stockBackingAlpha < 0.004 && !anyStockingMoving) {
      stockBackingAlpha = 0;
      stockingBackingMesh.visible = false;
    } else {
      stockingBackingMesh.visible = true;
      stockingBackingMat.uniforms.uActiveAlpha.value = stockBackingAlpha;
      stockingBackingMat.uniforms.uFireGlow.value = fireEnergy;
    }

    // --- 2. Teddy Bear Articulated Greeting (Head Tilt + Body Sway + Paw Wave + Sparkles) ---
    let teddyMoving = false;
    if (teddyTime >= 0) {
      teddyTime += safeDt;
      if (teddyTime >= TEDDY_DURATION || reducedMotion) {
        teddyTime = -1;
        teddyPoseVec.set(0, 0, 0, 0);
      } else {
        teddyMoving = true;
        const t = teddyTime;
        const u = t / TEDDY_DURATION; // 0..1
        // Smooth outer envelope ensures silky start & exact return to 0
        const env = Math.sin(Math.min(1, u / 0.16) * Math.PI * 0.5) * (1 - Math.pow(Math.max(0, (u - 0.72) / 0.28), 2));

        // Gentle seated body sway (±4.0 deg) anchored cleanly onto the rug
        const bodySway = Math.sin(t * 3.8) * Math.exp(-t * 1.0) * 0.068 * env;

        // Cute inquisitive head tilt: tilts warmly (~+10.5 deg), soft counter-dip, settles smoothly
        const headTilt =
          (Math.sin(t * 2.65) * Math.exp(-t * 0.88) * 0.21 +
            Math.sin(Math.min(1, u) * Math.PI) * 0.055) *
          env;

        const warmGlow = evalTempEnvelope(t, 0.30, 1.50, 0.80);
        // Arm/paw wave intentionally disabled (0) for a 100% clean, natural plush silhouette
        teddyPoseVec.set(headTilt, bodySway, 0, warmGlow);

        // Animate pre-allocated subtle warm champagne sparkles around head & paw
        bearSparklesPoints.visible = true;
        spMat.uniforms.uOpacity.value = warmGlow * 0.82;
        for (let i = 0; i < SPARKLE_COUNT; i++) {
          const m = i * 4;
          const ph = spMeta[m + 3];
          const rise = (t * 0.075 + (i % 3) * 0.015) * (0.65 + 0.35 * Math.sin(ph));
          spPos[i * 3] = spMeta[m] + Math.sin(t * 2.1 + ph) * 0.025;
          spPos[i * 3 + 1] = spMeta[m + 1] + rise;
          spPos[i * 3 + 2] = spMeta[m + 2];
          const tw = 0.48 + 0.52 * Math.sin(t * 5.2 + ph * 1.7);
          spAlphas[i] = tw * warmGlow;
        }
        spPosAttr.needsUpdate = true;
        spAlphaAttr.needsUpdate = true;
      }
    }
    if (!teddyMoving) {
      bearSparklesPoints.visible = false;
      spMat.uniforms.uOpacity.value = 0;
    }

    const bearBackTarget = teddyMoving ? 1.0 : 0.0;
    bearBackingAlpha += (bearBackTarget - bearBackingAlpha) * Math.min(1, safeDt * (teddyMoving ? 14 : 6));
    if (bearBackingAlpha < 0.004 && !teddyMoving) {
      bearBackingAlpha = 0;
      bearBackingMesh.visible = false;
    } else {
      bearBackingMesh.visible = true;
      bearBackingMat.uniforms.uActiveAlpha.value = bearBackingAlpha;
    }

    // --- 3. Tree Lights Switch (Smooth Dim OFF / Top-to-Bottom 3.5-Turn Spiral ON) ---
    let treeTransitioning = false;
    if (treeDimTime >= 0) {
      treeDimTime += safeDt;
      if (treeDimTime >= TREE_DIM_DURATION) {
        treeDimTime = -1;
        treeOnLevel = 0.0;
      } else {
        treeTransitioning = true;
        const p = treeDimTime / TREE_DIM_DURATION;
        const smooth = p * p * (3 - 2 * p);
        treeOnLevel = treeDimStartLevel * (1.0 - smooth);
      }
      treeSpiralActive = 0.0;
      treeSpiralHeadMesh.visible = false;
    } else if (treeSpiralTime >= 0) {
      treeSpiralTime += safeDt;
      if (treeSpiralTime >= TREE_SPIRAL_DURATION) {
        treeSpiralTime = -1;
        treeSpiralActive = 0.0;
        treeSpiralProgress = 1.0;
        treeOnLevel = 1.0;
        treeSpiralHeadMesh.visible = false;
      } else {
        treeTransitioning = true;
        const p = treeSpiralTime / TREE_SPIRAL_DURATION;
        // Slight ease-in-out sweep along 3.5 spiral wraps from top to bottom
        const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        treeSpiralProgress = -0.06 + eased * 1.18;
        treeSpiralActive = evalTempEnvelope(treeSpiralTime, 0.14, TREE_SPIRAL_DURATION - 0.42, 0.28);
        treeOnLevel = Math.min(1.0, eased * 1.05);

        // Position delicate golden spiral-head sparkle orb along the exact 3.5-turn conical front helix!
        const tc = profile.treeCone;
        const sClamped = Math.max(0, Math.min(1, treeSpiralProgress));
        const turnFloat = sClamped * (tc.turns + 0.45);
        const turnIdx = Math.floor(turnFloat);
        const uHoriz = turnFloat - turnIdx; // 0 (left) -> 1 (right) on each downward wrap
        const hNorm = Math.max(0, Math.min(1, (turnIdx + uHoriz * 0.55) / tc.turns));
        const rAtY = tc.rTop + (tc.rBot - tc.rTop) * hNorm;
        const xNorm = uHoriz * 2 - 1;
        const frontArcZ = Math.sqrt(Math.max(0.05, 1.0 - xNorm * xNorm));
        const headX = tc.cx + xNorm * rAtY * 0.92;
        const headY = tc.topY - hNorm * (tc.topY - tc.botY);
        const headZ = tc.cz + frontArcZ * rAtY * 0.55 + 0.14;
        treeSpiralHeadMesh.position.set(headX, headY, headZ);
        // Gently soften spark as it wraps across left/right branch edges so each pass flows seamlessly
        const edgeSoft = Math.sin(uHoriz * Math.PI);
        spiralHeadMat.uniforms.uOpacity.value = treeSpiralActive * (0.20 + 0.52 * edgeSoft);
        treeSpiralHeadMesh.visible = treeSpiralActive > 0.01;
      }
    } else {
      treeSpiralActive = 0.0;
      treeSpiralHeadMesh.visible = false;
    }
    treeStateVec.set(1.0 - treeOnLevel, treeSpiralActive, treeSpiralProgress, 0.0);

    // --- 4. Tree Topper Star Top-to-Bottom Cascade Ritual ---
    let starActive = 0;
    let starProg = 0;
    let starTopGlow = 0;
    if (starCascadeTime >= 0) {
      starCascadeTime += safeDt;
      if (starCascadeTime >= STAR_CASCADE_DURATION || reducedMotion) {
        starCascadeTime = -1;
      } else {
        const p = starCascadeTime / STAR_CASCADE_DURATION;
        // Smooth S-curve sweep from top topper down to bottom boughs
        starProg = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        starActive = evalTempEnvelope(starCascadeTime, 0.14, 1.05, 0.46);
        starTopGlow = evalTempEnvelope(starCascadeTime, 0.12, 0.55, 0.75);
      }
    }

    // --- 5. Fireplace Warm Surge (slow 1.65s swell -> 3.2s warm hold -> 3.15s dreamy decay) ---
    if (fireSurgeTime >= 0) {
      fireSurgeTime += safeDt;
      if (fireSurgeTime >= FIRE_TOTAL) {
        fireSurgeTime = -1;
        fireSurgeVal = 0;
      } else {
        const env = evalTempEnvelope(fireSurgeTime, 1.65, 3.2, 3.15);
        const gentleBreath = reducedMotion ? 1.0 : 0.95 + 0.05 * Math.sin(fireSurgeTime * 1.8);
        fireSurgeVal = env * gentleBreath;
      }
    } else {
      fireSurgeVal = 0;
    }

    // --- 6. Snowy Window Winter Gust (1.0s rise -> 2.8s snowfall flurry -> 2.2s calm return) ---
    if (windowGustTime >= 0) {
      windowGustTime += safeDt;
      if (windowGustTime >= WINDOW_TOTAL) {
        windowGustTime = -1;
        windowGustVal = 0;
      } else {
        windowGustVal = evalTempEnvelope(windowGustTime, 1.0, 2.8, 2.2);
      }
    } else {
      windowGustVal = 0;
    }

    // --- 7. Independent Candles (4 channels) ---
    for (let i = 0; i < 4; i++) {
      let v = 0;
      if (candleTimes[i] >= 0) {
        candleTimes[i] += safeDt;
        if (candleTimes[i] >= CANDLE_TOTAL) {
          candleTimes[i] = -1;
          v = 0;
        } else {
          v = evalTempEnvelope(candleTimes[i], 0.25, 1.55, 1.6);
        }
      }
      candleBoosts.setComponent(i, v);
    }

    // --- 8. Hot Chocolate Cozy Steam Surge (slow 1.5s rise -> 3.2s full steam -> 2.8s soft fade) ---
    if (cocoaBoostTime >= 0) {
      cocoaBoostTime += safeDt;
      if (cocoaBoostTime >= COCOA_TOTAL) {
        cocoaBoostTime = -1;
        cocoaBoostVal = 0;
      } else {
        cocoaBoostVal = evalTempEnvelope(cocoaBoostTime, 1.5, 3.2, 2.8);
      }
    } else {
      cocoaBoostVal = 0;
    }

    // Determine whether GPU SplatMesh needs updateVersion() (zero overhead when idle in either ON or OFF state!)
    const anySplatMoving = anyStockingMoving || teddyMoving || treeTransitioning;
    let splatDirty = false;
    if (anySplatMoving) {
      needsFinalSplatFlush = true;
      splatDirty = true;
    } else if (needsFinalSplatFlush) {
      needsFinalSplatFlush = false;
      splatDirty = true;
    }

    frameState.splatDirty = splatDirty;
    frameState.fireSurge = fireSurgeVal;
    frameState.windowGust = windowGustVal;
    frameState.cocoaBoost = cocoaBoostVal;
    frameState.treeOnLevel = treeOnLevel;
    frameState.treeLightsOn = treeLightsOn;
    frameState.treeSpiralActive = treeSpiralActive;
    frameState.treeSpiralProgress = treeSpiralProgress;
    frameState.starCascadeActive = starActive;
    frameState.starCascadeProgress = starProg;
    frameState.starTopGlow = starTopGlow;
    frameState.teddyActive = teddyMoving;
    frameState.anyStockingActive = anyStockingMoving;
    return frameState;
  };

  const toDeg = (r: number) => Number(((r * 180) / Math.PI).toFixed(2));
  const getDebugState = () => ({
    stockingAnglesDeg: [
      toDeg(stockStates[0].theta),
      toDeg(stockStates[1].theta),
      toDeg(stockStates[2].theta),
    ] as [number, number, number],
    teddyPoseDeg: {
      headTilt: toDeg(teddyPoseVec.x),
      bodySway: toDeg(teddyPoseVec.y),
      pawWave: 0,
    },
    treeLightsOn,
    treeOnLevel: Number(treeOnLevel.toFixed(3)),
    treeSpiralProgress: Number(treeSpiralProgress.toFixed(3)),
    starCascadeProgress: Number(frameState.starCascadeProgress.toFixed(3)),
    fireSurge: Number(fireSurgeVal.toFixed(3)),
    windowGust: Number(windowGustVal.toFixed(3)),
    candleBoosts: [
      Number(candleBoosts.x.toFixed(3)),
      Number(candleBoosts.y.toFixed(3)),
      Number(candleBoosts.z.toFixed(3)),
      Number(candleBoosts.w.toFixed(3)),
    ] as [number, number, number, number],
    cocoaBoost: Number(cocoaBoostVal.toFixed(3)),
  });

  return {
    worldModifier,
    stockingBackingMesh,
    bearBackingMesh,
    bearSparklesPoints,
    treeSpiralHeadMesh,
    disposables,
    bearProfile: bear,
    treeConeProfile: profile.treeCone,
    triggerStocking,
    triggerTeddyBear,
    toggleTreeLights,
    triggerStarCascade,
    triggerFireplace,
    triggerWindow,
    triggerCandle,
    triggerHotCocoa,
    setPixelRatio,
    update,
    getDebugState,
  };
}
