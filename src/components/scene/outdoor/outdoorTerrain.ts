import * as THREE from 'three';
import { TREE_BOTTOM_Y } from '../constants';

/** Exact snow surface elevation right beneath the central particle Christmas tree */
export const GROUND_BASE_Y = TREE_BOTTOM_Y - 0.3; // -7.05

export interface Vec2 {
  x: number;
  z: number;
}

export const CABIN_ANCHOR = {
  x: 15.2,
  z: -13.6,
  rotY: -0.44, // Gently angled toward the central clearing & viewer
  scale: 0.96,
} as const;

export const BRIDGE_ANCHOR = {
  x: 8.4,
  z: -3.6,
  /** Spans smoothly along the winding footpath heading NE toward the cabin */
  rotY: 0.98,
  scale: 1.0,
} as const;

/** Smooth polyline defining the winding snowy footpath from tree clearing -> bridge -> cabin porch */
const FOOTPATH_CONTROL_PTS: readonly Vec2[] = [
  { x: 1.6, z: 4.9 },
  { x: 4.5, z: 2.2 },
  { x: 6.6, z: -0.7 },
  { x: 8.4, z: -3.6 }, // Timber footbridge center
  { x: 10.3, z: -6.5 },
  { x: 12.0, z: -8.9 },
  { x: 13.0, z: -10.3 }, // Meets Vintage Noel cabin porch steps
];

// Pre-sample dense footpath curve for ultra-fast deterministic distance queries
const FOOTPATH_SAMPLES: Vec2[] = (() => {
  const curve = new THREE.CatmullRomCurve3(
    FOOTPATH_CONTROL_PTS.map((p) => new THREE.Vector3(p.x, 0, p.z)),
    false,
    'catmullrom',
    0.45
  );
  const pts = curve.getPoints(48);
  return pts.map((v) => ({ x: v.x, z: v.z }));
})();

export interface PathProximity {
  dist: number;
  /** 0 = clearing start, 1 = cabin porch steps */
  t: number;
  /** Half-width of trodden path at this point */
  halfWidth: number;
}

export function getPathProximity(x: number, z: number): PathProximity {
  let minD2 = Infinity;
  let bestIdx = 0;
  const n = FOOTPATH_SAMPLES.length;

  for (let i = 0; i < n; i++) {
    const p = FOOTPATH_SAMPLES[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < minD2) {
      minD2 = d2;
      bestIdx = i;
    }
  }

  const t = bestIdx / Math.max(1, n - 1);
  // Path starts subtly wide in clearing, narrows gracefully through bridge, opens gently at steps
  const halfWidth = 1.25 - 0.25 * Math.sin(t * Math.PI);
  return { dist: Math.sqrt(minD2), t, halfWidth };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussian2D(x: number, z: number, cx: number, cz: number, rx: number, rz: number): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

/**
 * Shared deterministic 3D snow terrain heightfield used by:
 * - OutdoorSnowTerrain mesh displacement
 * - Every instanced snow-laden spruce tree
 * - Vintage Noel exterior cabin, wooden footbridge, fence, lanterns & tree-base gifts
 * - Snowfall wrap bounds
 *
 * Guarantees zero floating props and seamless tree-to-snow contact across the entire world.
 */
export function getSnowTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // 1. Natural multi-frequency rolling alpine snow drifts (calm in tree clearing, richer outward)
  const clearingMask = smoothstep(3.2, 12.5, r);
  const driftPrimary =
    (Math.sin(x * 0.11 + 0.4) * Math.cos(z * 0.10 - 0.3) * 0.55 +
      Math.sin(x * 0.23 - z * 0.17 + 1.1) * 0.24 +
      Math.cos(x * 0.38 + z * 0.31) * 0.10) *
    (0.16 + 0.84 * clearingMask);

  // Subtle pillowy micro-undulations inside the clearing so snow never looks like a flat polygon
  const microUndulation =
    (Math.sin(x * 0.52 + z * 0.44) * 0.055 + Math.cos(x * 0.85 - z * 0.62) * 0.032) *
    smoothstep(1.2, 5.0, r);

  // 2. Slight sculpted snow cushion rising very gently right under tree center for grounded base
  const treeBaseMound = 0.16 * gaussian2D(x, z, 0, 0, 3.2, 3.2);

  // 3. Left foreground framing snow bank (supports rustic snow fence & hero antique lantern)
  const leftFgKnoll = 0.72 * gaussian2D(x, z, -10.5, 11.8, 7.2, 6.2);

  // 4. Right foreground gentle drift bank
  const rightFgKnoll = 0.48 * gaussian2D(x, z, 12.0, 10.6, 6.8, 5.5);

  // 5. Elevated snowy knoll plateau supporting the Vintage Noel Cabin on right-midground
  const cabinPlateau = 1.28 * gaussian2D(x, z, CABIN_ANCHOR.x + 0.8, CABIN_ANCHOR.z - 0.8, 9.8, 8.6);

  // 6. Gentle snow hollow right under the wooden footbridge so the arch bridges real terrain
  const bridgeHollow = -0.56 * gaussian2D(x, z, BRIDGE_ANCHOR.x, BRIDGE_ANCHOR.z, 2.35, 2.05);

  // 7. Rolling outer valley hills rising softly beyond r > 22 into the alpine forest & mountain feet
  const outerRim = smoothstep(20.0, 56.0, r);
  const backSlope = smoothstep(-10.0, -48.0, z) * 3.8;
  const valleyHills =
    outerRim * (2.2 + 1.8 * Math.sin(x * 0.075 + 0.8) * Math.cos(z * 0.07 - 0.5)) + backSlope;

  // 8. Softly recessed trodden footpath trough with gentle raised snow edges
  const path = getPathProximity(x, z);
  const pathTrough = -0.17 * (1.0 - smoothstep(0.0, path.halfWidth, path.dist));
  const pathRim =
    0.10 *
    Math.exp(-Math.pow((path.dist - path.halfWidth * 1.15) / 0.62, 2)) *
    (1.0 - smoothstep(0.36, 0.58, Math.abs(path.t - 0.45) < 0.16 ? 0.58 : 0.0));

  return (
    GROUND_BASE_Y +
    driftPrimary +
    microUndulation +
    treeBaseMound +
    leftFgKnoll +
    rightFgKnoll +
    cabinPlateau +
    bridgeHollow +
    valleyHills +
    pathTrough +
    pathRim
  );
}

/** Lantern anchor definitions shared by 3D props, snow contact lighting shader & point lights */
export interface OutdoorLanternSpec {
  id: 'hero-left' | 'bridge-approach' | 'cabin-path';
  kind: 'LanternPost' | 'PathLantern';
  x: number;
  z: number;
  rotY: number;
  scale: number;
  /** Flame height offset above terrain */
  flameOffsetY: number;
  lightRadius: number;
  lightStrength: number;
}

export const OUTDOOR_LANTERNS: readonly OutdoorLanternSpec[] = [
  {
    id: 'hero-left',
    kind: 'LanternPost',
    x: -7.5,
    z: 10.6,
    rotY: 0.42,
    scale: 1.04,
    flameOffsetY: 2.38,
    lightRadius: 7.4,
    lightStrength: 1.0,
  },
  {
    id: 'bridge-approach',
    kind: 'PathLantern',
    x: 6.45,
    z: -1.15,
    rotY: -0.35,
    scale: 0.96,
    flameOffsetY: 1.52,
    lightRadius: 5.4,
    lightStrength: 0.82,
  },
  {
    id: 'cabin-path',
    kind: 'PathLantern',
    x: 11.4,
    z: -7.6,
    rotY: 0.28,
    scale: 0.94,
    flameOffsetY: 1.48,
    lightRadius: 5.4,
    lightStrength: 0.82,
  },
];

export interface FenceSegmentSpec {
  x: number;
  z: number;
  rotY: number;
  scale: number;
}

export const OUTDOOR_FENCES: readonly FenceSegmentSpec[] = [
  // Left foreground rustic snow-capped fence framing lower-left clearing right beside the hero lantern
  { x: -9.85, z: 11.35, rotY: 0.36, scale: 1.02 },
  { x: -14.25, z: 9.55, rotY: 0.56, scale: 1.0 },
  // Restrained low fence accent flanking the bridge approach toward cabin
  { x: 12.15, z: -4.25, rotY: 0.16, scale: 0.82 },
];

export interface GroundGiftSpec {
  kind: 'GiftVelvet' | 'GiftChampagne' | 'GiftMidnight';
  x: number;
  z: number;
  rotY: number;
  scale: number;
}

/** Curated luxury gifts nestled organically around the particle tree's warm golden base */
export const GROUND_GIFTS: readonly GroundGiftSpec[] = [
  { kind: 'GiftVelvet', x: -3.25, z: 2.45, rotY: 0.38, scale: 1.08 },
  { kind: 'GiftChampagne', x: -2.05, z: 3.15, rotY: -0.24, scale: 0.92 },
  { kind: 'GiftMidnight', x: -3.95, z: 1.35, rotY: 0.72, scale: 0.86 },
  { kind: 'GiftChampagne', x: 2.55, z: 2.65, rotY: -0.45, scale: 1.02 },
  { kind: 'GiftVelvet', x: 3.55, z: 1.75, rotY: 0.18, scale: 0.96 },
  { kind: 'GiftMidnight', x: 1.55, z: 3.35, rotY: 0.55, scale: 0.78 },
  { kind: 'GiftVelvet', x: -0.95, z: -3.45, rotY: 0.25, scale: 0.98 },
  { kind: 'GiftChampagne', x: 1.45, z: -3.25, rotY: -0.32, scale: 0.90 },
  { kind: 'GiftVelvet', x: -4.35, z: -1.15, rotY: -0.62, scale: 0.88 },
];

export const VINTAGE_SLED_ANCHOR = {
  x: 7.45,
  z: 9.45,
  rotY: -0.42,
  scale: 1.05,
} as const;

export interface SprucePlacement {
  archetype: 0 | 1 | 2;
  x: number;
  z: number;
  scale: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  /** True for essential hero/framing spruces preserved in ?lite mode */
  essential: boolean;
}

/** Deterministic seeded PRNG for art-directed spruce forest layout */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Art-directed alpine snow-laden spruce forest:
 * - Natural left & right cinematic foreground/midground framing trees
 * - Staggered depth layers curving behind the clearing & around the Vintage Noel cabin
 * - Strictly clear of the central particle tree clearing (r >= 10.5), footpath, bridge & cabin footprint
 */
export const SPRUCE_FOREST_LAYOUT: readonly SprucePlacement[] = (() => {
  const rng = mulberry32(20261225);
  const trees: SprucePlacement[] = [];

  const push = (
    x: number,
    z: number,
    scale: number,
    archetype: 0 | 1 | 2,
    essential = true
  ) => {
    trees.push({
      archetype,
      x,
      z,
      scale,
      rotY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.045,
      tiltZ: (rng() - 0.5) * 0.045,
      essential,
    });
  };

  // 1. Hero Left & Right Cinematic Framing Spruces (iconic deep foreground/midground vignette!)
  push(-14.8, 12.2, 1.52, 1, true);
  push(-17.8, 7.2, 1.68, 0, true);
  push(-13.2, 4.4, 1.24, 2, true);
  push(-16.2, -1.8, 1.48, 0, true);
  push(18.6, 10.8, 1.56, 1, true);
  push(20.4, 4.4, 1.62, 0, true);
  push(16.8, 2.2, 1.15, 2, true);

  // 2. Left-Rear Midground Grove (balances the cabin on the right!)
  push(-11.2, -6.8, 1.18, 0, true);
  push(-14.6, -11.2, 1.42, 1, true);
  push(-8.4, -12.6, 1.08, 2, true);
  push(-19.5, -8.5, 1.55, 0, false);
  push(-22.2, -2.5, 1.45, 1, false);
  push(-18.8, -16.4, 1.58, 1, true);
  push(-12.5, -18.5, 1.38, 0, true);
  push(-6.5, -18.2, 1.16, 2, true);

  // 3. Center-Back Valley Rim (framing behind particle tree while leaving Milky Way & peak open!)
  push(-1.8, -21.8, 1.22, 0, true);
  push(3.6, -20.5, 1.14, 2, true);
  push(7.6, -18.8, 1.26, 1, true);
  push(-8.8, -24.5, 1.48, 1, false);
  push(0.8, -28.0, 1.52, 0, false);
  push(6.4, -26.5, 1.40, 2, true);

  // 4. Backdrop Spruces Framing the Vintage Noel Cabin (right & behind cabin, never blocking facade!)
  push(22.4, -10.8, 1.34, 0, true);
  push(24.5, -16.5, 1.56, 1, true);
  push(20.6, -21.2, 1.46, 0, true);
  push(13.6, -22.8, 1.38, 2, true);
  push(17.4, -25.8, 1.62, 1, false);
  push(26.8, -6.2, 1.48, 2, false);
  push(28.5, -13.5, 1.65, 0, false);

  // 5. Outer Scenic Alpine Ring (360° seamless continuity when orbiting freely!)
  const ringCandidates: Array<[number, number, number]> = [
    [-25.5, 6.0, 1.65],
    [-27.5, -12.0, 1.72],
    [-24.0, -23.0, 1.68],
    [-16.5, -28.5, 1.62],
    [-7.5, -32.0, 1.58],
    [3.5, -34.0, 1.64],
    [12.5, -32.0, 1.70],
    [22.5, -30.5, 1.75],
    [31.0, -22.5, 1.68],
    [30.0, 1.5, 1.62],
    [24.5, 12.5, 1.54],
    [-22.0, 16.5, 1.52],
    // Sparse rear-camera ring (behind z > 18, outside initial hero frustum)
    [-15.0, 25.5, 1.48],
    [-6.5, 29.0, 1.42],
    [4.5, 29.5, 1.46],
    [15.5, 26.0, 1.52],
    [24.0, 20.0, 1.56],
    [-24.5, 21.5, 1.58],
    // Extra midground fill for lush desktop density
    [-21.5, 2.0, 1.32],
    [-10.4, -15.6, 1.12],
    [9.4, -22.6, 1.32],
    [21.2, -3.5, 1.28],
    [-28.5, -4.0, 1.56],
    [-19.5, -24.0, 1.50],
    [27.5, -27.5, 1.62],
    [-3.5, -26.2, 1.34],
  ];

  ringCandidates.forEach(([x, z, sc], idx) => {
    const archetype = (idx % 3) as 0 | 1 | 2;
    const essential = idx < 10 && idx % 2 === 0;
    push(x, z, sc * (0.94 + rng() * 0.14), archetype, essential);
  });

  return trees;
})();
