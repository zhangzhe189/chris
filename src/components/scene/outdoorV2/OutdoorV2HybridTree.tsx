import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AudioMetrics } from '../../../types';
import { TREE_BOTTOM_Y, TREE_HEIGHT, TREE_RADIUS, TREE_TOP_Y } from '../constants';

/** Deterministic PRNG so botanical boughs, lights, ribbons & gifts are consistent across renders */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Shared botanical silhouette envelope for the Midnight Glow Hybrid Spruce.
 * Every visual layer (dark spruce core, tiered pine boughs, surface shimmer dust,
 * warm fairy bulbs, sweeping golden ribbons & baubles) samples this exact profile.
 */
export function sampleSpruceEnvelopeRadius(hNorm: number, theta: number): number {
  const clampedH = THREE.MathUtils.clamp(hNorm, 0, 1);
  // Natural alpine spruce taper: fuller lower boughs tapering into a slender spire
  const baseTaper = Math.pow(1 - clampedH, 1.09);
  const skirtFlare = 1.0 + 0.08 * Math.pow(Math.max(0, 1 - clampedH / 0.25), 2.0);
  // 10 natural spruce branch whorls
  const tierPhase = clampedH * 10.5;
  const tierSaw = 1.0 - (tierPhase - Math.floor(tierPhase));
  const tierWave = 0.86 + 0.20 * Math.pow(tierSaw, 0.85);
  // Subtle organic azimuthal branch-rib irregularity
  const ribLobe =
    1.0 +
    0.075 * Math.sin(theta * 5.0 + clampedH * 13.0) +
    0.04 * Math.cos(theta * 8.0 - clampedH * 8.8);
  return TREE_RADIUS * 0.94 * baseTaper * skirtFlare * tierWave * ribLobe;
}

// ============================================================================
// Procedural Botanical & Optical Textures
// ============================================================================

/**
 * Deep midnight alpine spruce bough spray texture:
 * Rich dark blue-emerald needles (matching the flanking photographic spruces!)
 * with restrained, delicate icy-blue snow frosting ONLY on outer/upper needle tips.
 */
function createSpruceBoughTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rnd = createSeededRandom(20261208);

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    const drawNeedleCluster = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      needleLen: number,
      density: number,
      frostBias: number
    ) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1) return;
      const baseAngle = Math.atan2(dy, dx);

      // Deep espresso-pine twig spine
      ctx.strokeStyle = 'rgba(10, 14, 16, 0.96)';
      ctx.lineWidth = Math.max(2.0, needleLen * 0.13);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      for (let i = 0; i < density; i++) {
        const t = i / Math.max(1, density - 1);
        const px = x0 + dx * t;
        const py = y0 + dy * t;

        for (const side of [-1, 1]) {
          const spread = 0.34 + rnd() * 0.78;
          const a = baseAngle + side * spread;
          const l =
            needleLen *
            (0.58 + 0.62 * Math.sin(t * Math.PI * 0.85 + 0.15)) *
            (0.75 + rnd() * 0.42);
          const nx = px + Math.cos(a) * l;
          const ny = py + Math.sin(a) * l;

          const tipProgress = t * 0.65 + frostBias * 0.35;
          // Restrained snow-frosting strictly along the outermost needle tips (~18% max)
          const isFrosted = rnd() < Math.max(0, (tipProgress - 0.64) * 0.62);
          if (isFrosted) {
            const c = 132 + Math.floor(rnd() * 58);
            ctx.strokeStyle = `rgba(${c - 18}, ${c + 4}, ${Math.min(238, c + 34)}, ${0.84 + rnd() * 0.16})`;
            ctx.lineWidth = 2.0 + rnd() * 1.4;
          } else {
            // Deep velvety nocturnal pine-teal matching surrounding snow forest
            const gBase = 16 + Math.floor(tipProgress * 22 + rnd() * 14);
            const rBase = Math.max(5, Math.floor(gBase * 0.38));
            const bBase = Math.min(62, Math.floor(gBase * 1.28 + 10));
            ctx.strokeStyle = `rgba(${rBase}, ${gBase}, ${bBase}, ${0.9 + rnd() * 0.1})`;
            ctx.lineWidth = 2.1 + rnd() * 1.6;
          }
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(nx, ny);
          ctx.stroke();
        }
      }
    };

    // Dense central spruce shoot (bottom root y=498 -> outer tip y=22)
    drawNeedleCluster(256, 498, 256, 24, 62, 68, 0.52);

    // 8 lush pairs of lateral pine sub-twigs so boughs feel rich, bushy & continuous
    const pairs = [
      { t: 0.10, spreadX: 156, liftY: -88, len: 56, dens: 40, frost: 0.12 },
      { t: 0.22, spreadX: 194, liftY: -108, len: 54, dens: 44, frost: 0.22 },
      { t: 0.35, spreadX: 198, liftY: -116, len: 52, dens: 44, frost: 0.35 },
      { t: 0.48, spreadX: 174, liftY: -110, len: 48, dens: 40, frost: 0.48 },
      { t: 0.61, spreadX: 142, liftY: -96, len: 42, dens: 36, frost: 0.64 },
      { t: 0.73, spreadX: 108, liftY: -78, len: 36, dens: 30, frost: 0.78 },
      { t: 0.84, spreadX: 72, liftY: -56, len: 30, dens: 24, frost: 0.88 },
      { t: 0.92, spreadX: 38, liftY: -32, len: 22, dens: 16, frost: 0.96 },
    ];

    for (const p of pairs) {
      const sy = 492 - p.t * 452;
      for (const side of [-1, 1]) {
        const jx = (rnd() - 0.5) * 16;
        const jy = (rnd() - 0.5) * 14;
        const ex = 256 + side * p.spreadX + jx;
        const ey = sy + p.liftY + jy;
        drawNeedleCluster(256, sy, ex, ey, p.len, p.dens, p.frost);
      }
    }

    // Subtle localized moonlight snow tufts ONLY near the outer tip ridge (never washing out the pine)
    for (let i = 0; i < 18; i++) {
      const t = 0.58 + rnd() * 0.36;
      const sy = 490 - t * 448;
      const maxSpan = (1.0 - (t - 0.45) * 1.15) * 145;
      const sx = 256 + (rnd() * 2 - 1) * Math.max(18, maxSpan);
      const rx = 7 + rnd() * 14;
      const ry = 4 + rnd() * 8;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rx);
      g.addColorStop(0, 'rgba(196, 218, 244, 0.48)');
      g.addColorStop(0.55, 'rgba(148, 178, 214, 0.18)');
      g.addColorStop(1, 'rgba(140, 170, 206, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, (rnd() - 0.5) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createPineBarkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rnd = createSeededRandom(88421);
  if (ctx) {
    ctx.fillStyle = '#1f140e';
    ctx.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 110; i++) {
      const x = rnd() * 128;
      const y = rnd() * 256;
      const w = 2 + rnd() * 5;
      const h = 16 + rnd() * 46;
      const shade = rnd();
      ctx.fillStyle =
        shade > 0.55
          ? `rgba(62, 42, 28, ${0.32 + rnd() * 0.35})`
          : `rgba(10, 7, 5, ${0.48 + rnd() * 0.4})`;
      ctx.fillRect(x, y, w, h);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Mathematically smooth per-pixel exponential 4-ray optical starlight flare.
 * Reaches exact 0.0 alpha well before the texture border so ZERO circular disc edge ever appears!
 */
function createOpticalStarFlareTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - half + 0.5) / half;
        const dy = (y - half + 0.5) / half;
        const r = Math.hypot(dx, dy);

        // Smooth edge window reaching exact 0 at r = 0.94
        const edge = r >= 0.94 ? 0 : Math.pow(1 - Math.max(0, (r - 0.12) / 0.82), 2.2);

        // Soft exponential core + warm golden aura
        const core = Math.exp(-r * r * 38.0) * 1.15;
        const midHalo = Math.exp(-r * r * 11.5) * 0.42;
        const outerAura = Math.exp(-r * r * 4.2) * 0.12 * edge;

        // Crisp slender 4-ray primary cross + subtle diagonal glint
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const hRay = Math.exp(-ay * 52.0) * Math.exp(-ax * 3.4) * 0.72 * edge;
        const vRay = Math.exp(-ax * 52.0) * Math.exp(-ay * 3.4) * 0.72 * edge;
        const d1 = Math.abs(dx + dy) * 0.7071;
        const d2 = Math.abs(dx - dy) * 0.7071;
        const diag1 = Math.exp(-d1 * 56.0) * Math.exp(-d2 * 5.2) * 0.28 * edge;
        const diag2 = Math.exp(-d2 * 56.0) * Math.exp(-d1 * 5.2) * 0.28 * edge;

        const intensity = Math.min(1, core + midHalo + outerAura + hRay + vRay + diag1 + diag2);
        const warmth = Math.min(1, r * 1.35);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(THREE.MathUtils.lerp(255, 240, warmth));
        data[idx + 1] = Math.round(THREE.MathUtils.lerp(252, 200, warmth));
        data[idx + 2] = Math.round(THREE.MathUtils.lerp(238, 126, warmth));
        data[idx + 3] = Math.round(intensity * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Curved 3D drooping spruce bough geometry with organic arch + crossed upper tuft vane.
 * Origin (0,0,0) is at inner stem root; bough projects outward along +Z (0..1).
 */
function createArchedBoughGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const segX = 4;
  const segZ = 5;
  const width = 1.15;
  const length = 1.0;

  // 1. Primary arched drooping canopy frond
  for (let iz = 0; iz <= segZ; iz++) {
    const vz = iz / segZ;
    const archY = Math.sin(vz * Math.PI * 0.62) * 0.055 - vz * vz * 0.20 + Math.pow(vz, 4) * 0.055;
    const taperW = 0.72 + 0.34 * Math.sin(vz * Math.PI * 0.85 + 0.12);
    for (let ix = 0; ix <= segX; ix++) {
      const ux = ix / segX;
      const sx = (ux - 0.5) * width * taperW;
      const camberY = -Math.pow((ux - 0.5) * 2, 2) * 0.095 * (0.45 + 0.55 * vz);
      positions.push(sx, archY + camberY, vz * length);
      normals.push(sx * 0.38, 1.0, 0.22 * vz);
      uvs.push(ux, vz);
    }
  }

  const rowStride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 2. Two slightly canted upper tuft vanes giving dense multi-angle pine fullness
  for (const tiltSign of [-1, 1]) {
    const baseOffset = positions.length / 3;
    const vaneSegZ = 4;
    for (let iz = 0; iz <= vaneSegZ; iz++) {
      const vz = iz / vaneSegZ;
      const archY = Math.sin(vz * Math.PI * 0.62) * 0.055 - vz * vz * 0.20 + Math.pow(vz, 4) * 0.055;
      const vaneH = 0.25 * Math.sin(vz * Math.PI * 0.9 + 0.08);
      for (let iv = 0; iv <= 1; iv++) {
        const yOff = iv === 0 ? -vaneH * 0.15 : vaneH * 0.88;
        const xOff = tiltSign * (iv === 0 ? 0.04 : 0.18) * (0.5 + 0.5 * vz);
        positions.push(xOff, archY + yOff, vz * length);
        normals.push(tiltSign * 0.72, 0.68, 0.15);
        uvs.push(iv === 0 ? 0.24 : 0.76, vz);
      }
    }
    for (let iz = 0; iz < vaneSegZ; iz++) {
      const a = baseOffset + iz * 2;
      const b = a + 1;
      const c = a + 2;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Narrower, organically bumpy dark interior pine shadow core tucked deeply inside the boughs.
 * Occludes bright snow/sky behind the tree without ever showing smooth geometric cone patches.
 */
function createInnerSpruceCoreGeometry(): THREE.BufferGeometry {
  const radialSegs = 20;
  const heightSegs = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const hNorm = iy / heightSegs;
    const y = TREE_BOTTOM_Y + 0.45 + hNorm * (TREE_HEIGHT - 0.95);
    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
      // Tucked deeper inside (0.54x bottom -> 0.36x top) with ruffled pine silhouette
      const shrink = THREE.MathUtils.lerp(0.55, 0.36, hNorm);
      const ruffle = 0.88 + 0.18 * Math.sin(theta * 9.0 + hNorm * 22.0);
      const r = hNorm >= 0.99 ? 0.01 : envR * shrink * ruffle;
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u, hNorm);
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * True 3D Multi-Axis Sculpted Star (two orthogonal beveled 5-point stars intersecting)
 * so it NEVER collapses into a flat vertical bar when rotating or viewed from the side!
 */
function create3DSculptedStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  const outerRadius = 0.72;
  const innerRadius = 0.27;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const extrudeA = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  extrudeA.center();

  const extrudeB = extrudeA.clone();
  extrudeB.rotateY(Math.PI / 2);

  // Merge non-indexed positions & normals into one clean 3D star mesh
  const aNonIdx = extrudeA.toNonIndexed();
  const bNonIdx = extrudeB.toNonIndexed();
  const posA = aNonIdx.attributes.position.array as Float32Array;
  const posB = bNonIdx.attributes.position.array as Float32Array;
  const normA = aNonIdx.attributes.normal.array as Float32Array;
  const normB = bNonIdx.attributes.normal.array as Float32Array;

  const mergedPos = new Float32Array(posA.length + posB.length);
  mergedPos.set(posA, 0);
  mergedPos.set(posB, posA.length);

  const mergedNorm = new Float32Array(normA.length + normB.length);
  mergedNorm.set(normA, 0);
  mergedNorm.set(normB, normA.length);

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));

  extrudeA.dispose();
  extrudeB.dispose();
  aNonIdx.dispose();
  bNonIdx.dispose();
  return merged;
}

// ============================================================================
// Component 1: Deep Midnight Semi-Solid Spruce Body + Dark Core + Bark Trunk
// ============================================================================

interface SpruceBodyAssemblyProps {
  bloomProgressRef: MutableRefObject<number>;
  isLite: boolean;
}

function SpruceBodyAssembly({ bloomProgressRef, isLite }: SpruceBodyAssemblyProps) {
  const boughsRef = useRef<THREE.InstancedMesh | null>(null);
  const coreMeshRef = useRef<THREE.Mesh | null>(null);
  const trunkGroupRef = useRef<THREE.Group | null>(null);

  const boughTex = useMemo(() => createSpruceBoughTexture(), []);
  const barkTex = useMemo(() => createPineBarkTexture(), []);
  const boughGeo = useMemo(() => createArchedBoughGeometry(), []);
  const coreGeo = useMemo(() => createInnerSpruceCoreGeometry(), []);

  useEffect(() => {
    return () => {
      boughTex.dispose();
      barkTex.dispose();
      boughGeo.dispose();
      coreGeo.dispose();
    };
  }, [boughTex, barkTex, boughGeo, coreGeo]);

  // Dense, bushy multi-tiered spruce whorls (zero gaps exposing smooth inner core,
  // and lowest tier cleanly grounded right above TREE_BOTTOM_Y so it never hangs below snow in 2.5D!)
  const boughPlacements = useMemo(() => {
    const rnd = createSeededRandom(20261210);
    const items: Array<{ matrix: THREE.Matrix4; hNorm: number }> = [];

    const tierCount = isLite ? 14 : 18;
    const dummy = new THREE.Object3D();

    for (let tier = 0; tier < tierCount; tier++) {
      // Lowest whorl starts cleanly at hBase = 0.065 so drooping tips kiss TREE_BOTTOM_Y + 0.12!
      const hBase = 0.065 + (tier / (tierCount - 1)) * 0.885;
      const tierTaper = Math.pow(1 - hBase, 0.88);
      const boughsInTier = Math.max(
        7,
        Math.round((isLite ? 24 : 34) * (0.30 + 0.70 * tierTaper))
      );
      const tierAngleOffset = tier * 0.78 + rnd() * 0.3;

      for (let j = 0; j < boughsInTier; j++) {
        const theta = tierAngleOffset + (j / boughsInTier) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
        const hNorm = THREE.MathUtils.clamp(hBase + (rnd() - 0.5) * 0.036, 0.055, 0.96);
        const envR = sampleSpruceEnvelopeRadius(hNorm, theta);

        // Start deep inside core (0.14..0.24x) so boughs interlock seamlessly with zero hollow gaps!
        const rootR = envR * (0.14 + rnd() * 0.10);
        const reachLen = Math.max(0.55, (envR - rootR) * (0.94 + rnd() * 0.14));
        const widthScale = reachLen * (0.82 + rnd() * 0.24);

        const y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;
        // Lowest tier droops gently without dipping below TREE_BOTTOM_Y; upper spire lifts gently
        const droopPitch =
          tier === 0
            ? 0.08 + (rnd() - 0.5) * 0.06
            : THREE.MathUtils.lerp(0.18, -0.34, Math.pow(hNorm, 0.88)) + (rnd() - 0.5) * 0.12;
        const roll = (rnd() - 0.5) * 0.32;

        dummy.position.set(Math.cos(theta) * rootR, y, Math.sin(theta) * rootR);
        dummy.rotation.set(0, Math.atan2(Math.cos(theta), Math.sin(theta)), 0);
        dummy.rotateX(droopPitch);
        dummy.rotateZ(roll);
        dummy.scale.set(widthScale, reachLen * 0.92, reachLen);
        dummy.updateMatrix();

        items.push({ matrix: dummy.matrix.clone(), hNorm });
      }
    }

    // Lush spire crown tuft right beneath the star topper
    for (let k = 0; k < 7; k++) {
      const theta = (k / 7) * Math.PI * 2 + 0.15;
      dummy.position.set(Math.cos(theta) * 0.06, TREE_TOP_Y - 0.45, Math.sin(theta) * 0.06);
      dummy.rotation.set(0, Math.atan2(Math.cos(theta), Math.sin(theta)), 0);
      dummy.rotateX(-0.68);
      dummy.scale.set(0.46, 0.56, 0.68);
      dummy.updateMatrix();
      items.push({ matrix: dummy.matrix.clone(), hNorm: 0.97 });
    }

    return items;
  }, [isLite]);

  useEffect(() => {
    const mesh = boughsRef.current;
    if (!mesh) return;
    const heights = new Float32Array(boughPlacements.length);
    for (let i = 0; i < boughPlacements.length; i++) {
      mesh.setMatrixAt(i, boughPlacements[i].matrix);
      heights[i] = boughPlacements[i].hNorm;
    }
    mesh.instanceMatrix.needsUpdate = true;
    boughGeo.setAttribute('aHeightNorm', new THREE.InstancedBufferAttribute(heights, 1));
  }, [boughPlacements, boughGeo]);

  // Deep nocturnal alpine pine shading matching the surrounding snow forest in the Gaussian master!
  // Keeps interior velvety dark so warm golden particles, fairy lights & ribbons shine with rich contrast.
  const boughUniforms = useMemo(
    () => ({
      uMap: { value: boughTex },
      uBloom: { value: 0 },
      uTime: { value: 0 },
    }),
    [boughTex]
  );

  const boughMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: boughUniforms,
        side: THREE.DoubleSide,
        depthWrite: true,
        depthTest: true,
        vertexShader: /* glsl */ `
          attribute float aHeightNorm;
          varying vec2 vUv;
          varying float vHeightNorm;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying vec3 vLocalPos;

          void main() {
            vUv = uv;
            vHeightNorm = aHeightNorm;
            vec4 instPos = instanceMatrix * vec4(position, 1.0);
            vLocalPos = instPos.xyz;
            vec4 worldPos = modelMatrix * instPos;
            vWorldPos = worldPos.xyz;

            mat3 instNormalMat = mat3(instanceMatrix);
            vec3 instNormal = normalize(instNormalMat * normal);
            vWorldNormal = normalize(mat3(modelMatrix) * instNormal);

            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform float uBloom;
          uniform float uTime;

          varying vec2 vUv;
          varying float vHeightNorm;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying vec3 vLocalPos;

          void main() {
            vec4 tex = texture2D(uMap, vUv);
            float dissolveCutoff = 0.34 + uBloom * 0.72;
            if (tex.a < dissolveCutoff) discard;

            vec3 N = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);

            // Strong radial interior occlusion: dark central core -> clearer frosted outer bough tips
            float radialOut = clamp(vUv.y, 0.0, 1.0);
            float coreAO = mix(0.10, 1.0, smoothstep(0.12, 0.88, radialOut));

            // Nocturnal lighting matched to the Gaussian snow forest:
            // Cool moonlight from upper-left-front; deep shadow along back & underside
            vec3 moonDir = normalize(vec3(-0.34, 0.80, 0.48));
            float moonDiff = max(dot(N, moonDir), 0.0);
            float skyUp = smoothstep(-0.2, 0.85, N.y);
            float backDarken = smoothstep(-0.35, 0.70, dot(N, V));

            // Deep midnight blue-emerald spruce body (linear values kept intentionally dark & velvety!)
            vec3 deepShadowPine = vec3(0.003, 0.009, 0.018);
            vec3 litNeedle = tex.rgb * (0.14 + 0.32 * moonDiff + 0.16 * skyUp);
            vec3 col = mix(deepShadowPine, litNeedle, coreAO * (0.28 + 0.72 * backDarken));

            // Delicate cool icy-blue frost catch ONLY on bright snow-dusted outer upper tips
            float isSnowTip = smoothstep(0.18, 0.46, tex.b) * smoothstep(0.55, 0.96, radialOut);
            col += vec3(0.055, 0.095, 0.165) * isSnowTip * (0.35 + 0.65 * skyUp);

            // Subtle, localized warm golden glow along outer crevices (never turning lower tree beige!)
            float lowerWarm = (1.0 - smoothstep(0.0, 0.38, vHeightNorm)) * (0.35 + 0.65 * max(0.0, -N.y));
            col += vec3(0.068, 0.036, 0.011) * lowerWarm * radialOut;

            // Whisper of warm fairy-light subsurface pockets near branch tips
            float pocket = 0.5 + 0.5 * sin(vLocalPos.y * 2.4 + atan(vLocalPos.z, vLocalPos.x) * 4.0 + uTime * 0.4);
            float fairyScatter = smoothstep(0.42, 0.95, radialOut) * pocket * backDarken;
            col += vec3(0.075, 0.042, 0.012) * fairyScatter * 0.65;

            // Fine champagne + moonlight Fresnel rim strictly on outer needle tips
            float fresnel = pow(1.0 - abs(dot(N, V)), 2.8);
            float rimMask = fresnel * smoothstep(0.58, 0.98, radialOut);
            vec3 rimCol = mix(vec3(0.24, 0.15, 0.05), vec3(0.12, 0.19, 0.30), skyUp * 0.55);
            col += rimCol * rimMask * 0.62;

            // Strictly cap foliage below Bloom threshold so spruce stays velvet-crisp
            col = min(col, vec3(0.45));

            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      }),
    [boughUniforms]
  );

  // Ultra-dark midnight shadow core (anchors solid center of gravity without ever looking grey)
  const coreUniforms = useMemo(
    () => ({
      uBloom: { value: 0 },
    }),
    []
  );

  const coreMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: coreUniforms,
        depthWrite: true,
        depthTest: true,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uBloom;
          varying vec2 vUv;
          void main() {
            if (uBloom > 0.62) discard;
            // Rich velvety midnight-pine shadow interior (linear)
            vec3 col = mix(vec3(0.0025, 0.006, 0.012), vec3(0.006, 0.015, 0.024), vUv.y * 0.7);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      }),
    [coreUniforms]
  );

  useEffect(() => {
    return () => {
      boughMaterial.dispose();
      coreMaterial.dispose();
    };
  }, [boughMaterial, coreMaterial]);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const bloom = bloomProgressRef.current;
    const bodyDissolve = THREE.MathUtils.smoothstep(bloom, 0.02, 0.58);

    boughUniforms.uTime.value = t;
    boughUniforms.uBloom.value = bodyDissolve;
    coreUniforms.uBloom.value = bodyDissolve;

    if (boughsRef.current) {
      const s = Math.max(0.001, 1.0 - bodyDissolve * 0.36);
      boughsRef.current.scale.setScalar(s);
      boughsRef.current.visible = bodyDissolve < 0.96;
    }
    if (coreMeshRef.current) {
      const cs = Math.max(0.001, 1.0 - bodyDissolve * 0.72);
      coreMeshRef.current.scale.setScalar(cs);
      coreMeshRef.current.visible = bodyDissolve < 0.62;
    }
    if (trunkGroupRef.current) {
      const ts = Math.max(0.001, 1.0 - THREE.MathUtils.smoothstep(bloom, 0.03, 0.45));
      trunkGroupRef.current.scale.setScalar(ts);
      trunkGroupRef.current.visible = ts > 0.02;
    }
  });

  return (
    <group name="HybridSpruceBody">
      {/* Subtle grounded dark bark trunk glimpsed inside the shadowed lower skirt */}
      <group ref={trunkGroupRef}>
        <mesh position={[0, TREE_BOTTOM_Y + 1.8, 0]} renderOrder={0}>
          <cylinderGeometry args={[0.24, 0.56, 3.8, 12]} />
          <meshStandardMaterial map={barkTex} color="#3b281c" roughness={0.94} metalness={0.02} />
        </mesh>
        <mesh position={[0, TREE_BOTTOM_Y + 0.12, 0]} renderOrder={0}>
          <cylinderGeometry args={[0.52, 0.82, 0.5, 12]} />
          <meshStandardMaterial color="#1a120d" roughness={0.96} metalness={0.0} />
        </mesh>
      </group>

      {/* Deep midnight shadow interior core occluding background snow & back-side lights */}
      <mesh ref={coreMeshRef} geometry={coreGeo} material={coreMaterial} renderOrder={0} />

      {/* Lush, dark snow-kissed evergreen spruce bough fronds */}
      <instancedMesh
        key={`spruce-boughs-${boughPlacements.length}`}
        ref={boughsRef}
        args={[boughGeo, boughMaterial, boughPlacements.length]}
        renderOrder={1}
        frustumCulled={false}
      />
    </group>
  );
}

// ============================================================================
// Component 2: 3-Layer Restructured Luminous Particle System + 3D Star Topper
//   Layer 1: Surface Foliage Shimmer (fine, abundant, restrained glow hugging boughs)
//   Layer 2: Warm Fairy-Light Accents (curated, brighter HDR warm amber bulbs)
//   Layer 3: Sparse Ambient Tree Stardust (restrained dreamy halo around tree)
// ============================================================================

interface LayeredParticlesAndStarProps {
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  color1: string;
  color2: string;
  starColor: string;
  twinkleIntensity: number;
  useBloomComposer: boolean;
  isLite: boolean;
}

const HYBRID_POINT_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aBrightness;
  attribute float aBackDim;

  uniform float uTime;
  uniform float uPointScale;
  uniform float uTwinkleAmp;
  uniform float uAudioBoost;
  uniform float uBloom;
  uniform float uBloomLumBoost;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float wave = sin(uTime * aSpeed + aPhase);
    float twinkle = (1.0 - uTwinkleAmp) + uTwinkleAmp * (0.5 + 0.5 * wave);

    // Clear value hierarchy in Quiet mode:
    // Central axis & back-facing regions stay dimmer; outer silhouette rim & front tips glow brighter!
    vec3 worldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    vec3 treeOrigin = (modelMatrix * vec4(0.0, position.y, 0.0, 1.0)).xyz;
    vec3 outward = normalize(worldPos - treeOrigin + vec3(0.0001));
    vec3 toCam = normalize(cameraPosition - worldPos);
    float frontDot = dot(outward, toCam);
    float rimBoost = 1.0 + 0.34 * (1.0 - abs(frontDot));
    float sideShade = mix(aBackDim, 1.0, smoothstep(-0.45, 0.58, frontDot)) * rimBoost;
    float finalShade = mix(sideShade, uBloomLumBoost, uBloom);

    float lum = aBrightness * twinkle * finalShade * (1.0 + uAudioBoost * 0.22);
    vColor = aColor * lum;
    vAlpha = clamp(0.55 + 0.45 * twinkle, 0.0, 1.0);

    float dist = max(1.4, -mvPos.z);
    float bloomSizeBoost = mix(1.0, 1.24, uBloom);
    float ptSize = aSize * (uPointScale / dist) * (0.90 + 0.16 * twinkle + uAudioBoost * 0.14) * bloomSizeBoost;
    gl_PointSize = clamp(ptSize, 2.0, 48.0);
  }
`;

const HYBRID_POINT_FRAGMENT_SHADER = /* glsl */ `
  uniform float uCoreSharpness;
  uniform float uGlowSoftness;
  uniform float uOpacity;
  uniform float uDirectSrgb;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;

    // Crisp luminous pinpoint core + soft optical falloff (zero hard circular discs!)
    float core = exp(-r * r * uCoreSharpness);
    float halo = exp(-r * r * uGlowSoftness) * 0.44;
    float mask = clamp(core + halo, 0.0, 1.0) * smoothstep(1.0, 0.55, r);
    float alpha = mask * vAlpha * uOpacity;
    if (alpha < 0.004) discard;

    // On direct sRGB canvas (mobile without EffectComposer), additive blending occurs AFTER gamma encoding.
    // Compensate by computing premultiplied linear output cleanly without per-particle sRGB halo inflation!
    vec3 linearOut = vColor * alpha;
    if (uDirectSrgb > 0.5) {
      // Gentle perceptual shoulder matching Desktop EffectComposer's linear-accumulate -> sRGB curve
      vec3 mapped = linearOut / (vec3(1.0) + linearOut * 0.65);
      gl_FragColor = vec4(mapped * 0.72, alpha * 0.78);
    } else {
      gl_FragColor = vec4(linearOut, alpha);
      #include <colorspace_fragment>
    }
  }
`;

interface OrbitalParticleBuffers {
  count: number;
  positions: Float32Array;
  treePos: Float32Array;
  orbitRadius: Float32Array;
  orbitAngle0: Float32Array;
  orbitSpeed: Float32Array;
  orbitBandY: Float32Array;
  orbitTiltSin: Float32Array;
  orbitTiltCos: Float32Array;
  swirlSign: Float32Array;
  sizes: Float32Array;
  colors: Float32Array;
  phases: Float32Array;
  speeds: Float32Array;
  brightness: Float32Array;
  backDim: Float32Array;
}

function LayeredParticlesAndStar({
  bloomProgressRef,
  audioMetricsRef,
  color1,
  color2,
  starColor,
  twinkleIntensity,
  useBloomComposer,
  isLite,
}: LayeredParticlesAndStarProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const foliagePtsRef = useRef<THREE.Points | null>(null);
  const fairyPtsRef = useRef<THREE.Points | null>(null);
  const stardustPtsRef = useRef<THREE.Points | null>(null);
  const starRef = useRef<THREE.Mesh | null>(null);
  const starFlareRef = useRef<THREE.Sprite | null>(null);
  const starLightRef = useRef<THREE.PointLight | null>(null);

  const starGeo = useMemo(() => create3DSculptedStarGeometry(), []);
  const starFlareTex = useMemo(() => createOpticalStarFlareTexture(), []);
  useEffect(() => {
    return () => {
      starGeo.dispose();
      starFlareTex.dispose();
    };
  }, [starGeo, starFlareTex]);

  // ------------------------------------------------------------------
  // Layer 1: 主体粒子层 — Surface Foliage Shimmer (Abundant, Fine, Restrained)
  // ------------------------------------------------------------------
  const foliageData = useMemo<OrbitalParticleBuffers>(() => {
    const count = isLite ? 1650 : 3200;
    const rnd = createSeededRandom(1102027);
    const positions = new Float32Array(count * 3);
    const treePos = new Float32Array(count * 3);
    const orbitRadius = new Float32Array(count);
    const orbitAngle0 = new Float32Array(count);
    const orbitSpeed = new Float32Array(count);
    const orbitBandY = new Float32Array(count);
    const orbitTiltSin = new Float32Array(count);
    const orbitTiltCos = new Float32Array(count);
    const swirlSign = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const brightness = new Float32Array(count);
    const backDim = new Float32Array(count);

    const cGold = new THREE.Color(color1);
    const cIvory = new THREE.Color(color2);
    const cWarmAmber = new THREE.Color('#dfa04c');
    const cFrost = new THREE.Color('#b6d0f0');
    const tmp = new THREE.Color();
    const orbitTilts = [0.24, -0.19, 0.12];

    for (let i = 0; i < count; i++) {
      const hNorm = Math.pow(rnd(), 1.22) * 0.92 + 0.045;
      const theta = rnd() * Math.PI * 2;
      const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
      // Cling cleanly onto & just outside the dark spruce tips (0.94..1.07x) so they sparkle against the pine!
      const shellBias = 0.94 + Math.pow(rnd(), 0.72) * 0.13;
      const r = envR * shellBias;
      const y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + (rnd() - 0.5) * 0.22;

      const tx = Math.cos(theta) * r;
      const ty = y;
      const tz = Math.sin(theta) * r;

      treePos[i * 3] = tx;
      treePos[i * 3 + 1] = ty;
      treePos[i * 3 + 2] = tz;
      positions[i * 3] = tx;
      positions[i * 3 + 1] = ty;
      positions[i * 3 + 2] = tz;

      // Bloom galaxy orbits
      const layer = i % 10 < 3 ? 0 : i % 10 < 7 ? 1 : 2;
      const armOffset = ((i % 3) / 3) * Math.PI * 2;
      const oR = (layer === 0 ? 5.2 : layer === 1 ? 8.2 : 11.6) + rnd() * (layer === 0 ? 2.8 : 4.2);
      orbitRadius[i] = oR;
      orbitAngle0[i] = armOffset + oR * 0.34 + (rnd() - 0.5) * 0.65;
      orbitSpeed[i] = layer === 0 ? 0.22 : layer === 1 ? 0.14 : 0.085;
      orbitBandY[i] = (hNorm - 0.5) * (layer === 0 ? 4.2 : 3.4) + (rnd() - 0.5) * 0.85;
      const tilt = orbitTilts[layer];
      orbitTiltSin[i] = Math.sin(tilt);
      orbitTiltCos[i] = Math.cos(tilt);
      swirlSign[i] = layer === 1 ? -1 : 1;

      // Fine, delicate champagne gold dust — stays BELOW Bloom threshold so it shimmers crisply without fog!
      sizes[i] = 0.14 + Math.pow(rnd(), 2.0) * 0.18;
      const pick = rnd();
      if (pick < 0.11) {
        tmp.copy(cFrost);
      } else if (pick < 0.56) {
        tmp.copy(cGold).lerp(cWarmAmber, rnd() * 0.45);
      } else {
        tmp.copy(cGold).lerp(cIvory, rnd() * 0.48);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 0.9 + rnd() * 1.9;
      const rimFactor = THREE.MathUtils.smoothstep(shellBias, 0.94, 1.06);
      // Restrained linear brightness (0.36..0.84) — never washes out or rivals fairy lights / star!
      brightness[i] = THREE.MathUtils.lerp(0.36, 0.84, rimFactor) * (0.85 + rnd() * 0.24);
      backDim[i] = 0.30;
    }

    return {
      count,
      positions,
      treePos,
      orbitRadius,
      orbitAngle0,
      orbitSpeed,
      orbitBandY,
      orbitTiltSin,
      orbitTiltCos,
      swirlSign,
      sizes,
      colors,
      phases,
      speeds,
      brightness,
      backDim,
    };
  }, [isLite, color1, color2]);

  // ------------------------------------------------------------------
  // Layer 2: 高亮灯点层 — Curated Warm Fairy-Light Accents (Brighter, Rhythmic)
  // ------------------------------------------------------------------
  const fairyData = useMemo<OrbitalParticleBuffers>(() => {
    const count = isLite ? 175 : 310;
    const rnd = createSeededRandom(2202027);
    const positions = new Float32Array(count * 3);
    const treePos = new Float32Array(count * 3);
    const orbitRadius = new Float32Array(count);
    const orbitAngle0 = new Float32Array(count);
    const orbitSpeed = new Float32Array(count);
    const orbitBandY = new Float32Array(count);
    const orbitTiltSin = new Float32Array(count);
    const orbitTiltCos = new Float32Array(count);
    const swirlSign = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const brightness = new Float32Array(count);
    const backDim = new Float32Array(count);

    const cAmber = new THREE.Color('#ffd07a');
    const cWarmIvory = new THREE.Color('#fff1ce');
    const cHoney = new THREE.Color('#ffaf4a');
    const tmp = new THREE.Color();
    const orbitTilts = [0.22, -0.17];

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const frac = i / Math.max(1, count - 1);
      const hNorm = 0.055 + Math.pow(frac, 0.88) * 0.86;
      const theta = i * goldenAngle * 1.18 + (rnd() - 0.5) * 0.24;
      const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
      // Perched right on outer bough tips (1.00..1.07x) so they shine crisply in front of the dark pine!
      const r = envR * (1.00 + rnd() * 0.07) + 0.06;
      const festoonDip = -Math.abs(Math.sin(theta * 3.0 + hNorm * 10.0)) * 0.14 * (1 - hNorm * 0.45);
      const y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + festoonDip;

      const tx = Math.cos(theta) * r;
      const ty = y;
      const tz = Math.sin(theta) * r;

      treePos[i * 3] = tx;
      treePos[i * 3 + 1] = ty;
      treePos[i * 3 + 2] = tz;
      positions[i * 3] = tx;
      positions[i * 3 + 1] = ty;
      positions[i * 3 + 2] = tz;

      const layer = i % 2;
      orbitRadius[i] = (layer === 0 ? 5.8 : 9.4) + rnd() * 3.4;
      orbitAngle0[i] = theta + rnd() * 0.8;
      orbitSpeed[i] = layer === 0 ? 0.2 : -0.13;
      orbitBandY[i] = (hNorm - 0.5) * 4.6 + (rnd() - 0.5) * 0.6;
      orbitTiltSin[i] = Math.sin(orbitTilts[layer]);
      orbitTiltCos[i] = Math.cos(orbitTilts[layer]);
      swirlSign[i] = layer === 0 ? 1 : -1;

      sizes[i] = (0.34 + rnd() * 0.24) * THREE.MathUtils.lerp(1.12, 0.72, hNorm);
      const pCol = rnd();
      if (pCol < 0.46) tmp.copy(cAmber);
      else if (pCol < 0.80) tmp.copy(cWarmIvory);
      else tmp.copy(cHoney);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 1.4 + rnd() * 2.1;
      // Distinct high-contrast fairy-light peaks (1.42..1.98 HDR) with gentle apex yield for Star #1 focus!
      const apexYield = THREE.MathUtils.lerp(1.0, 0.76, THREE.MathUtils.smoothstep(hNorm, 0.72, 0.94));
      brightness[i] = (1.42 + rnd() * 0.56) * apexYield;
      backDim[i] = 0.42;
    }

    return {
      count,
      positions,
      treePos,
      orbitRadius,
      orbitAngle0,
      orbitSpeed,
      orbitBandY,
      orbitTiltSin,
      orbitTiltCos,
      swirlSign,
      sizes,
      colors,
      phases,
      speeds,
      brightness,
      backDim,
    };
  }, [isLite]);

  // ------------------------------------------------------------------
  // Layer 3: 漂浮星尘层 — Sparse Ambient Tree Stardust (Restrained Aura)
  // ------------------------------------------------------------------
  const stardustData = useMemo(() => {
    const count = isLite ? 45 : 84;
    const rnd = createSeededRandom(3302027);
    const positions = new Float32Array(count * 3);
    const baseR = new Float32Array(count);
    const baseAngle = new Float32Array(count);
    const baseH = new Float32Array(count);
    const riseSpeed = new Float32Array(count);
    const driftSpeed = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const brightness = new Float32Array(count);
    const backDim = new Float32Array(count);

    const cGold = new THREE.Color('#f0d49c');
    const cIce = new THREE.Color('#cce0f7');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const hNorm = 0.08 + rnd() * 0.86;
      const theta = rnd() * Math.PI * 2;
      const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
      const r = envR * (1.12 + rnd() * 0.34) + 0.28;
      baseR[i] = r;
      baseAngle[i] = theta;
      baseH[i] = hNorm;
      riseSpeed[i] = 0.012 + rnd() * 0.02;
      driftSpeed[i] = (rnd() > 0.5 ? 1 : -1) * (0.04 + rnd() * 0.07);

      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      sizes[i] = 0.16 + rnd() * 0.16;
      tmp.copy(cGold).lerp(cIce, rnd() < 0.28 ? 0.65 : 0.15);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 0.8 + rnd() * 1.4;
      brightness[i] = 0.58 + rnd() * 0.34;
      backDim[i] = 0.72;
    }

    return {
      count,
      positions,
      baseR,
      baseAngle,
      baseH,
      riseSpeed,
      driftSpeed,
      sizes,
      colors,
      phases,
      speeds,
      brightness,
      backDim,
    };
  }, [isLite]);

  const foliageMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: twinkleIntensity * 0.75 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.55 },
          uCoreSharpness: { value: 5.5 },
          uGlowSoftness: { value: 2.3 },
          uOpacity: { value: 0.86 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: HYBRID_POINT_VERTEX_SHADER,
        fragmentShader: HYBRID_POINT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [twinkleIntensity, useBloomComposer]
  );

  const fairyMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: Math.min(0.46, twinkleIntensity * 1.5) },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.35 },
          uCoreSharpness: { value: 9.0 },
          uGlowSoftness: { value: 2.6 },
          uOpacity: { value: 0.98 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: HYBRID_POINT_VERTEX_SHADER,
        fragmentShader: HYBRID_POINT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [twinkleIntensity, useBloomComposer]
  );

  const stardustMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.34 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.25 },
          uCoreSharpness: { value: 4.8 },
          uGlowSoftness: { value: 2.1 },
          uOpacity: { value: 0.62 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: HYBRID_POINT_VERTEX_SHADER,
        fragmentShader: HYBRID_POINT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [useBloomComposer]
  );

  useEffect(() => {
    return () => {
      foliageMat.dispose();
      fairyMat.dispose();
      stardustMat.dispose();
    };
  }, [foliageMat, fairyMat, stardustMat]);

  const updateOrbitalLayer = (
    pts: THREE.Points | null,
    buf: OrbitalParticleBuffers,
    ease: number,
    transitArc: number,
    time: number
  ) => {
    if (!pts) return;
    const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const {
      count,
      treePos,
      orbitRadius,
      orbitAngle0,
      orbitSpeed,
      orbitBandY,
      orbitTiltSin,
      orbitTiltCos,
      swirlSign,
      phases,
    } = buf;

    if (ease <= 0.0005) {
      if (pts.userData.wasBloomed) {
        arr.set(treePos);
        attr.needsUpdate = true;
        pts.userData.wasBloomed = false;
      }
      return;
    }

    pts.userData.wasBloomed = true;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const tx = treePos[idx];
      const ty = treePos[idx + 1];
      const tz = treePos[idx + 2];

      const ang = orbitAngle0[i] + time * orbitSpeed[i] * swirlSign[i];
      const r = orbitRadius[i];
      const rawX = Math.cos(ang) * r;
      const rawZ = Math.sin(ang) * r;
      const rawY = orbitBandY[i] + Math.sin(time * 0.65 + phases[i]) * 0.25;

      const ox = rawX;
      const oy = rawY * orbitTiltCos[i] - rawZ * orbitTiltSin[i];
      const oz = rawY * orbitTiltSin[i] + rawZ * orbitTiltCos[i];

      const bx = tx + (ox - tx) * ease;
      const by = ty + (oy - ty) * ease;
      const bz = tz + (oz - tz) * ease;

      const swirl = transitArc * 0.92 * swirlSign[i];
      const cs = Math.cos(swirl);
      const sn = Math.sin(swirl);
      arr[idx] = bx * cs - bz * sn;
      arr[idx + 1] = by;
      arr[idx + 2] = bx * sn + bz * cs;
    }
    attr.needsUpdate = true;
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const time = state.clock.getElapsedTime();
    const audioLevel = audioMetricsRef.current.level;
    const bass = audioMetricsRef.current.bassEnergy;
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);

    // True perspective-projection point scaling (accounts for BOTH viewport height AND camera FOV!)
    // Guarantees identical crisp particle proportions across Desktop (36.6° FOV) & Mobile (61.3° FOV)!
    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const focalPixels = (viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5));
    const pointScale = focalPixels * 0.37;

    for (const mat of [foliageMat, fairyMat, stardustMat]) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uPointScale.value = pointScale;
      mat.uniforms.uAudioBoost.value = audioLevel + bass * 0.5;
      mat.uniforms.uBloom.value = ease;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }

    updateOrbitalLayer(foliagePtsRef.current, foliageData, ease, transitArc, time);
    updateOrbitalLayer(fairyPtsRef.current, fairyData, ease, transitArc, time);

    if (stardustPtsRef.current) {
      const attr = stardustPtsRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { count, baseR, baseAngle, baseH, riseSpeed, driftSpeed, phases } = stardustData;
      const expand = 1.0 + ease * 1.45;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const h = (baseH[i] + time * riseSpeed[i]) % 0.94;
        const ang = baseAngle[i] + time * driftSpeed[i];
        const r = baseR[i] * THREE.MathUtils.lerp(1.0, 0.52, h * 0.68) * expand;
        arr[idx] = Math.cos(ang) * r;
        arr[idx + 1] = TREE_BOTTOM_Y + h * TREE_HEIGHT + Math.sin(time * 0.9 + phases[i]) * 0.14;
        arr[idx + 2] = Math.sin(ang) * r;
      }
      attr.needsUpdate = true;
    }

    // 3D Crossed Star Topper — seated cleanly on the frosted pinnacle tip, #1 brightest jewel!
    const targetStarY = THREE.MathUtils.lerp(TREE_TOP_Y + 0.50, 0.35, ease);
    if (starRef.current) {
      starRef.current.rotation.y += delta * (0.55 + ease * 0.45);
      const starScale = (0.94 + Math.sin(time * 2.2) * 0.045 + bass * 0.16) * (1 - ease * 0.1);
      starRef.current.scale.setScalar(starScale);
      starRef.current.position.y += (targetStarY - starRef.current.position.y) * Math.min(1, delta * 4.5);
    }
    if (starFlareRef.current) {
      starFlareRef.current.position.y = starRef.current ? starRef.current.position.y : targetStarY;
      const flareScale = (4.5 + 0.30 * Math.sin(time * 2.2) + bass * 0.45) * (1 - ease * 0.16);
      starFlareRef.current.scale.setScalar(flareScale);
    }
    if (starLightRef.current) {
      starLightRef.current.position.y = (starRef.current ? starRef.current.position.y : targetStarY) + 0.25;
      starLightRef.current.intensity = 11.0 + Math.sin(time * 2.4) * 1.8 + bass * 7.0;
    }
  });

  return (
    <group name="HybridLayeredParticlesAndStar">
      <pointLight
        ref={starLightRef}
        position={[0, TREE_TOP_Y + 0.9, 0]}
        distance={22}
        decay={2}
        color={starColor}
        intensity={11.0}
      />

      {/* 3D Crossed Star Topper — Peak HDR visual focal point */}
      <mesh ref={starRef} position={[0, TREE_TOP_Y + 0.50, 0]} geometry={starGeo} renderOrder={2}>
        <meshStandardMaterial
          color="#fffaf0"
          emissive={starColor}
          emissiveIntensity={useBloomComposer ? 2.35 : 1.55}
          metalness={0.55}
          roughness={0.14}
          toneMapped={false}
        />
      </mesh>

      {/* Smooth Per-Pixel Exponential 4-Ray Starlight Flare (zero visible disc edge!) */}
      <sprite ref={starFlareRef} position={[0, TREE_TOP_Y + 0.50, 0]} scale={4.5} renderOrder={6}>
        <spriteMaterial
          map={starFlareTex}
          transparent
          opacity={0.88}
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Layer 1: Fine Surface Foliage Shimmer */}
      <points ref={foliagePtsRef} material={foliageMat} renderOrder={5} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[foliageData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[foliageData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[foliageData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[foliageData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[foliageData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[foliageData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[foliageData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer 2: Curated Warm Fairy-Light Accents */}
      <points ref={fairyPtsRef} material={fairyMat} renderOrder={5} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[fairyData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[fairyData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[fairyData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[fairyData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[fairyData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[fairyData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[fairyData.backDim, 1]} />
        </bufferGeometry>
      </points>

      {/* Layer 3: Strictly Restrained Ambient Stardust */}
      <points ref={stardustPtsRef} material={stardustMat} renderOrder={6} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[stardustData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[stardustData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[stardustData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[stardustData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[stardustData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[stardustData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[stardustData.backDim, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

// ============================================================================
// Component 3: Sculptural 3-Strand Sweeping & Intermittent Golden Light Ribbons
//   Combines:
//   - Slender tapered glowing silk ribbon meshes sculpting the conical volume
//     (wider & richer at lower skirt, lighter & tighter near crown, organic breaks!)
//   - Sparkling golden stardust trails dissolving smoothly across breaks & Bloom
// ============================================================================

interface RibbonStrandConfig {
  hStart: number;
  hEnd: number;
  turns: number;
  phase0: number;
  rOffset: number;
  widthBottom: number;
  widthTop: number;
  gapFreq: number;
  lumScale: number;
  sparkCount: number;
}

const RIBBON_STRANDS: RibbonStrandConfig[] = [
  // Strand 0: Hero sweeping golden ribbon (2.35 turns, bold sweeping lower drape, tapering crown)
  {
    hStart: 0.08,
    hEnd: 0.88,
    turns: 2.35,
    phase0: 0.12,
    rOffset: 0.28,
    widthBottom: 0.25,
    widthTop: 0.065,
    gapFreq: 3.1,
    lumScale: 1.24,
    sparkCount: 230,
  },
  // Strand 1: Secondary counter-phase golden ribbon sculpting lower-mid conical breadth
  {
    hStart: 0.12,
    hEnd: 0.82,
    turns: 1.9,
    phase0: Math.PI * 1.05,
    rOffset: 0.24,
    widthBottom: 0.21,
    widthTop: 0.055,
    gapFreq: 2.8,
    lumScale: 1.08,
    sparkCount: 175,
  },
  // Strand 2: Airy pale-champagne upper-mid accent filament
  {
    hStart: 0.24,
    hEnd: 0.91,
    turns: 1.5,
    phase0: Math.PI * 0.55,
    rOffset: 0.18,
    widthBottom: 0.12,
    widthTop: 0.042,
    gapFreq: 3.8,
    lumScale: 0.86,
    sparkCount: 105,
  },
];

function buildTaperedRibbonMeshGeometry(strand: RibbonStrandConfig, segs = 128): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const hNorm = THREE.MathUtils.lerp(strand.hStart, strand.hEnd, u);
    const theta = strand.phase0 + Math.pow(u, 0.96) * strand.turns * Math.PI * 2;
    const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
    const taper = THREE.MathUtils.lerp(1.0, 0.42, Math.pow(hNorm, 0.85));
    const r = envR * THREE.MathUtils.lerp(1.09, 1.05, hNorm) + strand.rOffset * taper;
    const yDrape = Math.sin(u * Math.PI * 5.0) * 0.15 * taper;
    const y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + yDrape;

    const cx = Math.cos(theta) * r;
    const cz = Math.sin(theta) * r;
    const halfW = THREE.MathUtils.lerp(strand.widthBottom, strand.widthTop, Math.pow(u, 0.8)) * 0.5;

    // Ribbon stands smoothly tilted outward along the cone slope for full camera visibility
    const nx = Math.cos(theta) * halfW * 0.32;
    const nz = Math.sin(theta) * halfW * 0.32;
    positions.push(cx - nx, y - halfW, cz - nz);
    positions.push(cx + nx, y + halfW, cz + nz);
    uvs.push(u, 0);
    uvs.push(u, 1);

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

interface SculpturalLightRibbonsProps {
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  colors: [string, string, string];
  flowSpeed: number;
  useBloomComposer: boolean;
  isLite: boolean;
}

function SculpturalLightRibbons({
  bloomProgressRef,
  audioMetricsRef,
  colors,
  flowSpeed,
  useBloomComposer,
  isLite,
}: SculpturalLightRibbonsProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const ptsRef = useRef<THREE.Points | null>(null);
  const meshGroupRef = useRef<THREE.Group | null>(null);

  const ribbonGeos = useMemo(
    () => RIBBON_STRANDS.map((st) => buildTaperedRibbonMeshGeometry(st, isLite ? 84 : 128)),
    [isLite]
  );

  const ribbonMaterials = useMemo(() => {
    const cGold = new THREE.Color(colors[0]);
    const cIvory = new THREE.Color(colors[1]);
    return RIBBON_STRANDS.map((st, sIdx) => {
      const baseCol = sIdx === 2 ? cIvory.clone().lerp(cGold, 0.45) : cGold.clone().lerp(new THREE.Color('#ffd88a'), 0.42);
      return new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: baseCol },
          uBloom: { value: 0 },
          uGapFreq: { value: st.gapFreq },
          uSeed: { value: sIdx * 2.15 + 0.6 },
          uLumScale: { value: st.lumScale },
          uFlowSpeed: { value: flowSpeed },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uBloom;
          uniform float uGapFreq;
          uniform float uSeed;
          uniform float uLumScale;
          uniform float uFlowSpeed;
          uniform float uDirectSrgb;

          varying vec2 vUv;
          varying vec3 vWorldPos;

          void main() {
            float u = vUv.x;
            float v = abs(vUv.y - 0.5) * 2.0; // 0 = ribbon core, 1 = edge

            // Tapered silk core profile (bright golden filament center, soft glowing edge)
            float crossCore = exp(-v * v * 5.0);
            float crossHalo = exp(-v * v * 1.8) * 0.36;
            float crossMask = (crossCore + crossHalo) * smoothstep(1.0, 0.52, v);

            // Organic intermittent breaks along the spiral so ribbon breathes & never wraps mechanically!
            float gapWave = sin(u * 3.14159 * uGapFreq + uSeed) * 0.64
                          + cos(u * 3.14159 * (uGapFreq * 1.75) - uSeed * 0.8) * 0.36;
            float continuity = smoothstep(-0.28, 0.22, gapWave);

            // Smooth entry/exit fade & gentle upper-crown lightening
            float ends = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.88, 1.0, u));
            float upperLighten = mix(1.0, 0.62, pow(u, 1.05));

            // Flowing golden light pulse sweeping gracefully up the spiral
            float travel = 0.65 + 0.35 * (0.5 + 0.5 * sin(uTime * uFlowSpeed - u * 12.0 + uSeed));
            float quietVis = 1.0 - smoothstep(0.04, 0.42, uBloom);

            float alpha = crossMask * continuity * ends * upperLighten * quietVis * 0.84;
            if (alpha < 0.004) discard;

            vec3 linearOut = uColor * uLumScale * travel * (0.78 + 0.55 * crossCore) * alpha;
            if (uDirectSrgb > 0.5) {
              vec3 mapped = linearOut / (vec3(1.0) + linearOut * 0.6);
              gl_FragColor = vec4(mapped * 0.78, alpha * 0.82);
            } else {
              gl_FragColor = vec4(linearOut, alpha);
              #include <colorspace_fragment>
            }
          }
        `,
      });
    });
  }, [colors, flowSpeed, useBloomComposer]);

  useEffect(() => {
    return () => {
      ribbonGeos.forEach((g) => g.dispose());
      ribbonMaterials.forEach((m) => m.dispose());
    };
  }, [ribbonGeos, ribbonMaterials]);

  // Companion sparkling golden dust beads tracing the 3 ribbons & filling their breaks delicately
  const sparkData = useMemo(() => {
    const rnd = createSeededRandom(4402027);
    const total = RIBBON_STRANDS.reduce(
      (acc, st) => acc + Math.round(st.sparkCount * (isLite ? 0.55 : 1)),
      0
    );
    const positions = new Float32Array(total * 3);
    const treePos = new Float32Array(total * 3);
    const orbitRadius = new Float32Array(total);
    const orbitAngle0 = new Float32Array(total);
    const orbitY = new Float32Array(total);
    const sizes = new Float32Array(total);
    const colArr = new Float32Array(total * 3);
    const phases = new Float32Array(total);
    const speeds = new Float32Array(total);
    const brightness = new Float32Array(total);
    const backDim = new Float32Array(total);

    const cGold = new THREE.Color(colors[0]);
    const cIvory = new THREE.Color(colors[1]);
    const cWarm = new THREE.Color('#ffda8e');
    const tmp = new THREE.Color();

    let cursor = 0;
    RIBBON_STRANDS.forEach((st, sIdx) => {
      const n = Math.round(st.sparkCount * (isLite ? 0.55 : 1));
      const seed = sIdx * 2.15 + 0.6;
      for (let i = 0; i < n; i++) {
        const u = i / Math.max(1, n - 1);
        const hNorm = THREE.MathUtils.lerp(st.hStart, st.hEnd, u);
        const theta = st.phase0 + Math.pow(u, 0.96) * st.turns * Math.PI * 2;
        const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
        const taper = THREE.MathUtils.lerp(1.0, 0.36, Math.pow(hNorm, 0.85));

        const gapWave =
          Math.sin(u * Math.PI * st.gapFreq + seed) * 0.64 +
          Math.cos(u * Math.PI * (st.gapFreq * 1.75) - seed * 0.8) * 0.36;
        const continuity = THREE.MathUtils.smoothstep(gapWave, -0.26, 0.28);

        const r = envR * THREE.MathUtils.lerp(1.09, 1.05, hNorm) + st.rOffset * taper + (rnd() - 0.5) * 0.14;
        const yDrape = Math.sin(u * Math.PI * 5.0) * 0.15 * taper;
        const y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT + yDrape + (rnd() - 0.5) * 0.20 * taper;

        const tx = Math.cos(theta) * r;
        const ty = y;
        const tz = Math.sin(theta) * r;

        treePos[cursor * 3] = tx;
        treePos[cursor * 3 + 1] = ty;
        treePos[cursor * 3 + 2] = tz;
        positions[cursor * 3] = tx;
        positions[cursor * 3 + 1] = ty;
        positions[cursor * 3 + 2] = tz;

        orbitRadius[cursor] = 6.2 + u * 7.0 + sIdx * 0.85;
        orbitAngle0[cursor] = theta * 0.58 + sIdx * 1.05;
        orbitY[cursor] = Math.sin(u * Math.PI * 2.5 + sIdx) * 1.8;

        const ends = THREE.MathUtils.smoothstep(u, 0.0, 0.08) * (1.0 - THREE.MathUtils.smoothstep(u, 0.9, 1.0));
        const vis = (0.22 + 0.78 * continuity) * ends;
        sizes[cursor] = (0.16 + rnd() * 0.18) * THREE.MathUtils.lerp(1.16, 0.58, hNorm);

        if (sIdx === 2) tmp.copy(cIvory).lerp(cWarm, 0.4);
        else tmp.copy(cGold).lerp(cWarm, 0.45 + rnd() * 0.25);

        colArr[cursor * 3] = tmp.r;
        colArr[cursor * 3 + 1] = tmp.g;
        colArr[cursor * 3 + 2] = tmp.b;

        phases[cursor] = -u * 12.0 + seed;
        speeds[cursor] = flowSpeed * 1.05;
        brightness[cursor] = st.lumScale * vis * (0.95 + rnd() * 0.42);
        backDim[cursor] = 0.28;
        cursor++;
      }
    });

    return {
      count: total,
      positions,
      treePos,
      orbitRadius,
      orbitAngle0,
      orbitY,
      sizes,
      colors: colArr,
      phases,
      speeds,
      brightness,
      backDim,
    };
  }, [isLite, colors, flowSpeed]);

  const sparkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkleAmp: { value: 0.34 },
          uAudioBoost: { value: 0 },
          uBloom: { value: 0 },
          uBloomLumBoost: { value: 1.4 },
          uCoreSharpness: { value: 7.2 },
          uGlowSoftness: { value: 2.4 },
          uOpacity: { value: 0.92 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        vertexShader: HYBRID_POINT_VERTEX_SHADER,
        fragmentShader: HYBRID_POINT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => sparkMat.dispose(), [sparkMat]);

  useFrame((state) => {
    const time = state.clock.getElapsedTime();
    const audioLevel = audioMetricsRef.current.level;
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);
    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const pointScale = ((viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5))) * 0.37;

    for (const mat of ribbonMaterials) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uBloom.value = ease;
      mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }
    if (meshGroupRef.current) {
      meshGroupRef.current.visible = ease < 0.45;
    }

    sparkMat.uniforms.uTime.value = time;
    sparkMat.uniforms.uPointScale.value = pointScale;
    sparkMat.uniforms.uAudioBoost.value = audioLevel;
    sparkMat.uniforms.uBloom.value = ease;
    sparkMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    const pts = ptsRef.current;
    if (!pts) return;
    const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const { count, treePos, orbitRadius, orbitAngle0, orbitY } = sparkData;

    if (ease <= 0.0005) {
      if (pts.userData.wasBloomed) {
        arr.set(treePos);
        attr.needsUpdate = true;
        pts.userData.wasBloomed = false;
      }
      return;
    }

    pts.userData.wasBloomed = true;
    const tiltSin = Math.sin(0.18);
    const tiltCos = Math.cos(0.18);
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const tx = treePos[idx];
      const ty = treePos[idx + 1];
      const tz = treePos[idx + 2];

      const ang = orbitAngle0[i] + time * 0.16;
      const r = orbitRadius[i];
      const rx = Math.cos(ang) * r;
      const rz = Math.sin(ang) * r;
      const ry = orbitY[i];

      const ox = rx;
      const oy = ry * tiltCos - rz * tiltSin;
      const oz = ry * tiltSin + rz * tiltCos;

      const bx = tx + (ox - tx) * ease;
      const by = ty + (oy - ty) * ease;
      const bz = tz + (oz - tz) * ease;

      const swirl = transitArc * 0.72;
      const cs = Math.cos(swirl);
      const sn = Math.sin(swirl);
      arr[idx] = bx * cs - bz * sn;
      arr[idx + 1] = by;
      arr[idx + 2] = bx * sn + bz * cs;
    }
    attr.needsUpdate = true;
  });

  return (
    <group name="SculpturalLightRibbons">
      {/* Tapered, Intermittent Glowing Golden Silk Ribbons */}
      <group ref={meshGroupRef}>
        {ribbonGeos.map((geo, idx) => (
          <mesh key={idx} geometry={geo} material={ribbonMaterials[idx]} renderOrder={5} />
        ))}
      </group>

      {/* Companion Ribbon Stardust Sparks (also unfurls cleanly in Bloom) */}
      <points ref={ptsRef} material={sparkMat} renderOrder={5} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sparkData.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[sparkData.sizes, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[sparkData.colors, 3]} />
          <bufferAttribute attach="attributes-aPhase" args={[sparkData.phases, 1]} />
          <bufferAttribute attach="attributes-aSpeed" args={[sparkData.speeds, 1]} />
          <bufferAttribute attach="attributes-aBrightness" args={[sparkData.brightness, 1]} />
          <bufferAttribute attach="attributes-aBackDim" args={[sparkData.backDim, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

// ============================================================================
// Component 4: Tucked Jewel Baubles + Visible Grounded Snow-Base Gift Cluster
// ============================================================================

interface TreeOrnamentsAndBaseGiftsProps {
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  boxColor1: string;
  boxColor2: string;
  ribbonColor: string;
  bellColor: string;
  isLite: boolean;
}

interface BaubleSpec {
  treePos: THREE.Vector3;
  orbitRadius: number;
  orbitAngle0: number;
  orbitSpeed: number;
  orbitY: number;
  orbitTilt: number;
  swirlSign: number;
  scale: number;
  color: THREE.Color;
}

interface GroundGiftSpec {
  basePos: THREE.Vector3;
  size: [number, number, number];
  yaw: number;
  color: THREE.Color;
  orbitRadius: number;
  orbitAngle0: number;
  orbitSpeed: number;
  orbitY: number;
  orbitTilt: number;
  swirlSign: number;
}

function TreeOrnamentsAndBaseGifts({
  bloomProgressRef,
  audioMetricsRef,
  boxColor1,
  boxColor2,
  ribbonColor,
  bellColor,
  isLite,
}: TreeOrnamentsAndBaseGiftsProps) {
  const baubleRef = useRef<THREE.InstancedMesh | null>(null);
  const giftBodyRef = useRef<THREE.InstancedMesh | null>(null);
  const giftRibARef = useRef<THREE.InstancedMesh | null>(null);
  const giftRibBRef = useRef<THREE.InstancedMesh | null>(null);
  const giftBowRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Restrained, tucked jewel baubles nestled strictly WITHIN the spruce boughs (zero floating outside!)
  const baubles = useMemo<BaubleSpec[]>(() => {
    const count = isLite ? 22 : 38;
    const rnd = createSeededRandom(5502027);
    const cGold = new THREE.Color(bellColor);
    const cBronze = new THREE.Color('#a67844');
    const cVelvet = new THREE.Color('#8c263b');
    const cIvory = new THREE.Color('#e8d6b4');
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    return Array.from({ length: count }, (_, i) => {
      const frac = i / Math.max(1, count - 1);
      const hNorm = 0.14 + Math.pow(frac, 0.9) * 0.68;
      const theta = i * goldenAngle + (rnd() - 0.5) * 0.3;
      const envR = sampleSpruceEnvelopeRadius(hNorm, theta);
      // Tucked snugly inside bough tips (0.78..0.89x) so zero balls ever hover in empty air!
      const r = envR * (0.78 + rnd() * 0.11);
      const y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;

      const pick = rnd();
      const color =
        pick < 0.46
          ? cGold.clone()
          : pick < 0.74
            ? cVelvet.clone()
            : pick < 0.88
              ? cBronze.clone()
              : cIvory.clone();

      const layer = i % 2;
      return {
        treePos: new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r),
        orbitRadius: 5.6 + rnd() * 6.2,
        orbitAngle0: theta,
        orbitSpeed: layer === 0 ? 0.15 : -0.1,
        orbitY: (hNorm - 0.5) * 4.8,
        orbitTilt: layer === 0 ? 0.2 : -0.16,
        swirlSign: layer === 0 ? 1 : -1,
        scale: (0.14 + rnd() * 0.08) * THREE.MathUtils.lerp(1.1, 0.75, hNorm),
        color,
      };
    });
  }, [isLite, bellColor]);

  // Grounded holiday gift cluster framing the outer skirt & front snow arc to anchor visual gravity!
  // Note: parent group has rotation={[0, -Math.PI/4, 0]}, so camera (+Z world) looks along local angle ≈ +Math.PI/4 (+45°).
  const baseGifts = useMemo<GroundGiftSpec[]>(() => {
    const rnd = createSeededRandom(6602028);
    const cBurgundy = new THREE.Color('#8a2638');
    const cMidnight = new THREE.Color('#1d3557');
    const cChampagne = new THREE.Color('#d8be90');
    const cPine = new THREE.Color('#1f433b');
    const palette = [cBurgundy, cChampagne, cMidnight, cBurgundy, cChampagne, cPine];

    // Curated hero-facing front crescent + full skirt wrap so gifts visibly anchor the tree on snow!
    const frontCenter = Math.PI / 4; // Local angle pointing directly toward the hero camera
    const curatedSpecs: Array<{ angOffset: number; r: number; w: number; h: number; d: number; colIdx: number }> = [
      // Front-left welcoming cluster
      { angOffset: -0.92, r: 4.35, w: 1.02, h: 0.78, d: 0.94, colIdx: 0 },
      { angOffset: -0.64, r: 4.58, w: 0.76, h: 0.56, d: 0.74, colIdx: 1 },
      { angOffset: -0.38, r: 4.22, w: 0.92, h: 0.72, d: 0.86, colIdx: 2 },
      // Front-center low framing accents sitting cleanly atop the gentle foreground snow drift
      { angOffset: -0.10, r: 4.35, w: 0.86, h: 0.62, d: 0.78, colIdx: 3 },
      { angOffset: 0.18, r: 4.46, w: 0.74, h: 0.54, d: 0.72, colIdx: 4 },
      // Front-right balanced cluster
      { angOffset: 0.46, r: 4.26, w: 1.05, h: 0.82, d: 0.94, colIdx: 0 },
      { angOffset: 0.74, r: 4.62, w: 0.78, h: 0.58, d: 0.74, colIdx: 1 },
      { angOffset: 1.00, r: 4.30, w: 0.90, h: 0.68, d: 0.84, colIdx: 5 },
      // Side & rear wrap for parallax orbit consistency
      { angOffset: 1.55, r: 4.20, w: 0.95, h: 0.70, d: 0.88, colIdx: 2 },
      { angOffset: 2.25, r: 4.10, w: 0.92, h: 0.68, d: 0.86, colIdx: 0 },
      { angOffset: -1.55, r: 4.20, w: 0.94, h: 0.70, d: 0.86, colIdx: 1 },
      { angOffset: -2.25, r: 4.08, w: 0.88, h: 0.64, d: 0.84, colIdx: 5 },
    ];

    const slice = isLite ? curatedSpecs.slice(0, 9) : curatedSpecs;
    return slice.map((item, i) => {
      const angle = frontCenter + item.angOffset;
      // Gently raised (+0.12 local units) so front gifts clear the gentle foreground snow ripple in Gaussian mode while staying seated in snow!
      const y = TREE_BOTTOM_Y + item.h * 0.48 + 0.12;
      return {
        basePos: new THREE.Vector3(Math.cos(angle) * item.r, y, Math.sin(angle) * item.r),
        size: [item.w, item.h, item.d],
        yaw: angle + (rnd() - 0.5) * 0.58,
        color: palette[item.colIdx % palette.length].clone().offsetHSL(0, 0, (rnd() - 0.5) * 0.04),
        orbitRadius: 6.4 + rnd() * 4.8,
        orbitAngle0: angle,
        orbitSpeed: i % 2 === 0 ? 0.14 : -0.1,
        orbitY: -1.6 + rnd() * 3.8,
        orbitTilt: i % 2 === 0 ? 0.18 : -0.14,
        swirlSign: i % 2 === 0 ? 1 : -1,
      };
    });
  }, [isLite, boxColor1, boxColor2]);

  useEffect(() => {
    if (baubleRef.current) {
      baubles.forEach((b, i) => baubleRef.current!.setColorAt(i, b.color));
      if (baubleRef.current.instanceColor) baubleRef.current.instanceColor.needsUpdate = true;
    }
    if (giftBodyRef.current) {
      baseGifts.forEach((g, i) => giftBodyRef.current!.setColorAt(i, g.color));
      if (giftBodyRef.current.instanceColor) giftBodyRef.current.instanceColor.needsUpdate = true;
    }
  }, [baubles, baseGifts]);

  useFrame((state) => {
    const time = state.clock.getElapsedTime();
    const audioLevel = audioMetricsRef.current.level;
    const p = bloomProgressRef.current;
    const ease = p * p * (3 - 2 * p);
    const transitArc = Math.sin(ease * Math.PI);

    if (baubleRef.current) {
      for (let i = 0; i < baubles.length; i++) {
        const b = baubles[i];
        let px = b.treePos.x;
        let py = b.treePos.y;
        let pz = b.treePos.z;

        if (ease > 0.0005) {
          const ang = b.orbitAngle0 + time * b.orbitSpeed;
          const rx = Math.cos(ang) * b.orbitRadius;
          const rz = Math.sin(ang) * b.orbitRadius;
          const ry = b.orbitY + Math.sin(time * 0.7 + b.orbitAngle0) * 0.22;
          const sinT = Math.sin(b.orbitTilt);
          const cosT = Math.cos(b.orbitTilt);
          const ox = rx;
          const oy = ry * cosT - rz * sinT;
          const oz = ry * sinT + rz * cosT;

          const bx = px + (ox - px) * ease;
          const by = py + (oy - py) * ease;
          const bz = pz + (oz - pz) * ease;
          const sw = transitArc * 0.8 * b.swirlSign;
          const cs = Math.cos(sw);
          const sn = Math.sin(sw);
          px = bx * cs - bz * sn;
          py = by;
          pz = bx * sn + bz * cs;
        }

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, time * 0.22 * ease, 0);
        dummy.scale.setScalar(b.scale * (1 + audioLevel * 0.16));
        dummy.updateMatrix();
        baubleRef.current.setMatrixAt(i, dummy.matrix);
      }
      baubleRef.current.instanceMatrix.needsUpdate = true;
    }

    if (giftBodyRef.current) {
      for (let i = 0; i < baseGifts.length; i++) {
        const g = baseGifts[i];
        let px = g.basePos.x;
        let py = g.basePos.y;
        let pz = g.basePos.z;
        let rx = 0;
        let ry = g.yaw;
        let rz = 0;

        if (ease > 0.0005) {
          const ang = g.orbitAngle0 + time * g.orbitSpeed;
          const ox0 = Math.cos(ang) * g.orbitRadius;
          const oz0 = Math.sin(ang) * g.orbitRadius;
          const oy0 = g.orbitY + Math.sin(time * 0.65 + g.orbitAngle0) * 0.24;
          const sinT = Math.sin(g.orbitTilt);
          const cosT = Math.cos(g.orbitTilt);
          const ox = ox0;
          const oy = oy0 * cosT - oz0 * sinT;
          const oz = oy0 * sinT + oz0 * cosT;

          const bx = px + (ox - px) * ease;
          const by = py + (oy - py) * ease;
          const bz = pz + (oz - pz) * ease;
          const sw = transitArc * 0.85 * g.swirlSign;
          const cs = Math.cos(sw);
          const sn = Math.sin(sw);
          px = bx * cs - bz * sn;
          py = by;
          pz = bx * sn + bz * cs;

          rx = ease * Math.sin(time * 0.5 + i) * 0.45;
          ry = g.yaw + ease * time * 0.25;
          rz = ease * Math.cos(time * 0.45 + i) * 0.32;
        }

        // Compact gifts down to jewel scale in Bloom so galaxy stays light & airy
        const scaleMul = THREE.MathUtils.lerp(1.0, 0.36, ease);
        dummy.position.set(px, py, pz);
        dummy.rotation.set(rx, ry, rz);
        dummy.scale.set(g.size[0] * scaleMul, g.size[1] * scaleMul, g.size[2] * scaleMul);
        dummy.updateMatrix();

        giftBodyRef.current.setMatrixAt(i, dummy.matrix);
        giftRibARef.current?.setMatrixAt(i, dummy.matrix);
        giftRibBRef.current?.setMatrixAt(i, dummy.matrix);

        if (giftBowRef.current) {
          const bowY = g.size[1] * 0.52 * scaleMul;
          dummy.position.set(px, py + bowY * (1 - ease * 0.5), pz);
          dummy.rotation.set(rx, ry + Math.PI / 4, rz);
          const bowS = Math.min(g.size[0], g.size[2]) * 0.24 * scaleMul;
          dummy.scale.set(bowS * 1.4, bowS * 0.72, bowS * 0.9);
          dummy.updateMatrix();
          giftBowRef.current.setMatrixAt(i, dummy.matrix);
        }
      }
      giftBodyRef.current.instanceMatrix.needsUpdate = true;
      if (giftRibARef.current) giftRibARef.current.instanceMatrix.needsUpdate = true;
      if (giftRibBRef.current) giftRibBRef.current.instanceMatrix.needsUpdate = true;
      if (giftBowRef.current) giftBowRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group name="HybridOrnamentsAndGroundedGifts">
      <instancedMesh
        key={`hybrid-baubles-${baubles.length}`}
        ref={baubleRef}
        args={[undefined, undefined, baubles.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.56, 14, 14]} />
        <meshStandardMaterial metalness={0.82} roughness={0.22} envMapIntensity={1.45} />
      </instancedMesh>

      <instancedMesh
        key={`base-gift-body-${baseGifts.length}`}
        ref={giftBodyRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.58} metalness={0.14} envMapIntensity={0.95} />
      </instancedMesh>

      <instancedMesh
        key={`base-gift-riba-${baseGifts.length}`}
        ref={giftRibARef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[1.028, 1.028, 0.14]} />
        <meshStandardMaterial
          color={ribbonColor}
          emissive={ribbonColor}
          emissiveIntensity={0.22}
          metalness={0.82}
          roughness={0.24}
          envMapIntensity={1.4}
        />
      </instancedMesh>

      <instancedMesh
        key={`base-gift-ribb-${baseGifts.length}`}
        ref={giftRibBRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <boxGeometry args={[0.14, 1.028, 1.028]} />
        <meshStandardMaterial
          color={ribbonColor}
          emissive={ribbonColor}
          emissiveIntensity={0.22}
          metalness={0.82}
          roughness={0.24}
          envMapIntensity={1.4}
        />
      </instancedMesh>

      <instancedMesh
        key={`base-gift-bow-${baseGifts.length}`}
        ref={giftBowRef}
        args={[undefined, undefined, baseGifts.length]}
        renderOrder={2}
        frustumCulled={false}
      >
        <torusKnotGeometry args={[0.55, 0.18, 24, 6, 2, 3]} />
        <meshStandardMaterial
          color={ribbonColor}
          emissive={ribbonColor}
          emissiveIntensity={0.24}
          metalness={0.85}
          roughness={0.22}
        />
      </instancedMesh>
    </group>
  );
}

// ============================================================================
// Unified Outdoor V2 Hybrid Spruce-Particle Tree Export
// ============================================================================

export interface OutdoorV2HybridTreeProps {
  bloomProgressRef: MutableRefObject<number>;
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  color1: string;
  color2: string;
  starColor: string;
  garlandColors: [string, string, string];
  boxColor1: string;
  boxColor2: string;
  ribbonColor: string;
  bellColor: string;
  twinkleIntensity: number;
  garlandFlowSpeed: number;
  useBloomComposer: boolean;
  isLite: boolean;
}

export function OutdoorV2HybridTree({
  bloomProgressRef,
  audioMetricsRef,
  color1,
  color2,
  starColor,
  garlandColors,
  boxColor1,
  boxColor2,
  ribbonColor,
  bellColor,
  twinkleIntensity,
  garlandFlowSpeed,
  useBloomComposer,
  isLite,
}: OutdoorV2HybridTreeProps) {
  return (
    <group name="OutdoorV2HybridSpruceTree">
      <SpruceBodyAssembly bloomProgressRef={bloomProgressRef} isLite={isLite} />
      <LayeredParticlesAndStar
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        color1={color1}
        color2={color2}
        starColor={starColor}
        twinkleIntensity={twinkleIntensity}
        useBloomComposer={useBloomComposer}
        isLite={isLite}
      />
      <SculpturalLightRibbons
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        colors={garlandColors}
        flowSpeed={garlandFlowSpeed}
        useBloomComposer={useBloomComposer}
        isLite={isLite}
      />
      <TreeOrnamentsAndBaseGifts
        bloomProgressRef={bloomProgressRef}
        audioMetricsRef={audioMetricsRef}
        boxColor1={boxColor1}
        boxColor2={boxColor2}
        ribbonColor={ribbonColor}
        bellColor={bellColor}
        isLite={isLite}
      />
    </group>
  );
}
