import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CabinTextureBundle } from './cabinTextures';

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

const TREE_BASE_Y = 0.58;
const TREE_TOP_Y = 3.12;
const TREE_HEIGHT = TREE_TOP_Y - TREE_BASE_Y;

/**
 * Exact mathematical outer silhouette radius of the evergreen tree at world-local height y.
 * All ornaments, ribbons, fairy lights & figurines anchor to this envelope so nothing gets buried!
 */
function outerRadiusAtY(y: number): number {
  const h = THREE.MathUtils.clamp((y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
  return 1.14 * Math.pow(1 - h * 0.92, 0.86) + 0.055;
}

/**
 * Gently arched, double-crossed spruce frond card geometry so instanced boughs
 * read as soft, layered, natural pine needles from every viewing angle.
 */
function createPineFrondGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const planes = [
    { rotY: 0, tiltX: 0.12 },
    { rotY: Math.PI * 0.48, tiltX: -0.08 },
  ];

  const width = 0.27;
  const height = 0.34;
  const segY = 3;

  let vOffset = 0;
  for (const p of planes) {
    const cosY = Math.cos(p.rotY);
    const sinY = Math.sin(p.rotY);

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY;
      const y = v * height;
      const archZ = -Math.pow(v, 1.65) * 0.075 + p.tiltX * v * 0.14;
      const halfW = width * 0.5 * (0.94 - v * 0.16);

      for (let ix = 0; ix <= 1; ix++) {
        const u = ix;
        const lx = (u - 0.5) * 2 * halfW;
        const lz = archZ + 0.01;
        const x = lx * cosY + lz * sinY;
        const z = -lx * sinY + lz * cosY;

        positions.push(x, y, z);
        const nx = sinY * 0.45;
        const ny = 0.78;
        const nz = cosY * 0.45;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        normals.push(nx / nLen, ny / nLen, nz / nLen);
        uvs.push(u, v);
      }
    }

    for (let iy = 0; iy < segY; iy++) {
      const a = vOffset + iy * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    vOffset += (segY + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Generates a plush, gently wavy burgundy velvet ribbon strip draping across the outer boughs.
 */
function createVelvetRibbonGeometry(
  points: THREE.Vector3[],
  ribbonWidth: number,
  segments = 48
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const radial = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const binormal = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPoint(t);
    curve.getTangent(t, tangent).normalize();

    radial.set(pt.x, 0.22, pt.z).normalize();
    binormal.crossVectors(tangent, radial).normalize();
    if (binormal.lengthSq() < 0.001) binormal.copy(up);

    const halfW = ribbonWidth * 0.5 * (0.88 + 0.14 * Math.sin(t * Math.PI));
    const pLeft = pt.clone().addScaledVector(binormal, -halfW);
    const pRight = pt.clone().addScaledVector(binormal, halfW);

    positions.push(pLeft.x, pLeft.y, pLeft.z, pRight.x, pRight.y, pRight.z);
    normals.push(radial.x, radial.y, radial.z, radial.x, radial.y, radial.z);
    uvs.push(0, t * 7, 1, t * 7);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Sculpted faceted 3D 5-pointed star topper with crisp raised pyramids on front & back
 * (reads like hammered antique gold metal, not a flat extruded cookie-cutter!).
 */
function createFacetedStarGeometry(): THREE.BufferGeometry {
  const outerR = 0.25;
  const innerR = 0.096;
  const peakZ = 0.072;
  const spikes = 5;

  const ring: [number, number][] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = (i * Math.PI) / spikes + Math.PI / 2;
    ring.push([Math.cos(ang) * r, Math.sin(ang) * r]);
  }

  const positions: number[] = [];
  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number]
  ) => {
    positions.push(...a, ...b, ...c);
  };

  for (let i = 0; i < ring.length; i++) {
    const cur = ring[i];
    const nxt = ring[(i + 1) % ring.length];
    // Front pyramid facet
    pushTri([0, 0, peakZ], [cur[0], cur[1], 0], [nxt[0], nxt[1], 0]);
    // Back pyramid facet
    pushTri([0, 0, -peakZ], [nxt[0], nxt[1], 0], [cur[0], cur[1], 0]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted pinched velvet ribbon bow with realistic folded wings, tight knot, and draped tails. */
function VelvetBow({
  y,
  angle,
  scale = 1,
  velvetBump,
}: {
  y: number;
  angle: number;
  scale?: number;
  velvetBump: THREE.Texture;
}) {
  const r = outerRadiusAtY(y) + 0.058;
  const pos: [number, number, number] = [Math.sin(angle) * r, y, Math.cos(angle) * r];

  const matProps = {
    color: '#6e1726',
    roughness: 0.74,
    metalness: 0.06,
    bumpMap: velvetBump,
    bumpScale: 0.008,
    side: THREE.DoubleSide,
  };

  return (
    <group position={pos} rotation={[0.08, angle, 0]} scale={scale * 0.84}>
      {/* Left & Right folded velvet bow wings (sculpted pinched elliptical ribbon loops) */}
      {[-1, 1].map((side) => (
        <group
          key={side}
          position={[side * 0.064, 0.014, 0.01]}
          rotation={[0.08, -side * 0.22, -side * 0.14]}
        >
          {/* Outer curved velvet loop ribbon */}
          <mesh scale={[1.38, 0.72, 0.42]}>
            <cylinderGeometry args={[0.054, 0.054, 0.068, 16, 1, true]} />
            <meshStandardMaterial {...matProps} />
          </mesh>
          {/* Subtle inner darker fold shadow inside loop */}
          <mesh position={[-side * 0.01, 0, -0.006]} scale={[1.1, 0.45, 0.28]}>
            <sphereGeometry args={[0.036, 10, 8]} />
            <meshStandardMaterial color="#3d0b14" roughness={0.92} />
          </mesh>
        </group>
      ))}
      {/* Tightly pinched velvet center knot */}
      <mesh position={[0, 0.012, 0.022]} scale={[0.92, 1.08, 0.75]}>
        <boxGeometry args={[0.038, 0.044, 0.036]} />
        <meshStandardMaterial color="#58111e" roughness={0.8} />
      </mesh>
      {/* Gracefully sweeping asymmetric ribbon tails */}
      <mesh position={[-0.044, -0.105, 0.016]} rotation={[0.14, 0.12, -0.24]}>
        <boxGeometry args={[0.044, 0.21, 0.006]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      <mesh position={[0.046, -0.118, 0.016]} rotation={[0.16, -0.1, 0.26]}>
        <boxGeometry args={[0.044, 0.23, 0.006]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
    </group>
  );
}

/** Miniature wooden rocking horse heirloom ornament (matching reference center-right). */
function RockingHorseOrnament({ y, angle }: { y: number; angle: number }) {
  const r = outerRadiusAtY(y) + 0.095;
  return (
    <group
      position={[Math.sin(angle) * r, y, Math.cos(angle) * r]}
      rotation={[0.04, angle * 0.75, 0]}
      scale={1.32}
    >
      {/* Curved oak rocker */}
      <mesh position={[0, -0.062, 0]} rotation={[0, 0, Math.PI]}>
        <torusGeometry args={[0.125, 0.011, 8, 22, Math.PI * 0.74]} />
        <meshStandardMaterial color="#cca97e" roughness={0.5} metalness={0.08} />
      </mesh>
      <mesh position={[-0.046, -0.02, 0]} rotation={[0, 0, 0.25]}>
        <cylinderGeometry args={[0.0095, 0.0085, 0.082, 6]} />
        <meshStandardMaterial color="#dac09c" roughness={0.48} />
      </mesh>
      <mesh position={[0.046, -0.02, 0]} rotation={[0, 0, -0.25]}>
        <cylinderGeometry args={[0.0095, 0.0085, 0.082, 6]} />
        <meshStandardMaterial color="#dac09c" roughness={0.48} />
      </mesh>
      <mesh position={[0, 0.022, 0]} rotation={[0, 0, Math.PI / 2]}>
        <capsuleGeometry args={[0.025, 0.074, 6, 10]} />
        <meshStandardMaterial color="#e0c7a4" roughness={0.46} />
      </mesh>
      <mesh position={[0, 0.039, 0]} scale={[1.1, 0.65, 1.08]}>
        <boxGeometry args={[0.048, 0.022, 0.055]} />
        <meshStandardMaterial color="#781c2a" roughness={0.72} />
      </mesh>
      <mesh position={[-0.054, 0.068, 0]} rotation={[0, 0, 0.42]}>
        <cylinderGeometry args={[0.015, 0.021, 0.07, 8]} />
        <meshStandardMaterial color="#e0c7a4" roughness={0.46} />
      </mesh>
      <mesh position={[-0.084, 0.092, 0]} rotation={[0, 0, -0.5]}>
        <capsuleGeometry args={[0.015, 0.028, 6, 8]} />
        <meshStandardMaterial color="#dbc09b" roughness={0.46} />
      </mesh>
      <mesh position={[0.068, 0.024, 0]} rotation={[0, 0, -0.55]}>
        <coneGeometry args={[0.015, 0.058, 6]} />
        <meshStandardMaterial color="#b48f64" roughness={0.58} />
      </mesh>
    </group>
  );
}

/** Heirloom red-coated Nutcracker soldier ornament (matching reference lower-right). */
function NutcrackerOrnament({ y, angle }: { y: number; angle: number }) {
  const r = outerRadiusAtY(y) + 0.09;
  return (
    <group
      position={[Math.sin(angle) * r, y, Math.cos(angle) * r]}
      rotation={[0, angle * 0.7, 0]}
      scale={1.36}
    >
      <mesh position={[0, -0.118, 0]}>
        <cylinderGeometry args={[0.036, 0.04, 0.018, 12]} />
        <meshStandardMaterial color="#cfa861" metalness={0.82} roughness={0.25} />
      </mesh>
      <mesh position={[-0.015, -0.072, 0]}>
        <cylinderGeometry args={[0.012, 0.011, 0.076, 8]} />
        <meshStandardMaterial color="#1d1918" roughness={0.4} />
      </mesh>
      <mesh position={[0.015, -0.072, 0]}>
        <cylinderGeometry args={[0.012, 0.011, 0.076, 8]} />
        <meshStandardMaterial color="#1d1918" roughness={0.4} />
      </mesh>
      <mesh position={[0, -0.004, 0]}>
        <cylinderGeometry args={[0.03, 0.034, 0.08, 12]} />
        <meshStandardMaterial color="#961d2b" roughness={0.44} />
      </mesh>
      <mesh position={[0, -0.024, 0]}>
        <cylinderGeometry args={[0.033, 0.033, 0.013, 12]} />
        <meshStandardMaterial color="#d4ae64" metalness={0.84} roughness={0.22} />
      </mesh>
      {/* Gold frog braids across chest */}
      <mesh position={[0, 0.012, 0.031]}>
        <boxGeometry args={[0.038, 0.007, 0.005]} />
        <meshStandardMaterial color="#dbb76e" metalness={0.86} roughness={0.22} />
      </mesh>
      <mesh position={[-0.038, 0.012, 0]}>
        <cylinderGeometry args={[0.01, 0.01, 0.062, 8]} />
        <meshStandardMaterial color="#961d2b" roughness={0.46} />
      </mesh>
      <mesh position={[0.038, 0.012, 0]}>
        <cylinderGeometry args={[0.01, 0.01, 0.062, 8]} />
        <meshStandardMaterial color="#961d2b" roughness={0.46} />
      </mesh>
      <mesh position={[0, 0.054, 0]}>
        <sphereGeometry args={[0.026, 12, 10]} />
        <meshStandardMaterial color="#ecc9a5" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.038, 0.024]}>
        <coneGeometry args={[0.017, 0.036, 8]} />
        <meshStandardMaterial color="#f5efe3" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.096, 0]}>
        <cylinderGeometry args={[0.027, 0.024, 0.056, 12]} />
        <meshStandardMaterial color="#191617" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.076, 0]}>
        <torusGeometry args={[0.026, 0.004, 6, 14]} />
        <meshStandardMaterial color="#d6b166" metalness={0.86} roughness={0.2} />
      </mesh>
    </group>
  );
}

/** Miniature warmly glowing timber Christmas house hanging ornament. */
function MiniCabinOrnament({ y, angle, scale = 1.24 }: { y: number; angle: number; scale?: number }) {
  const r = outerRadiusAtY(y) + 0.08;
  return (
    <group
      position={[Math.sin(angle) * r, y, Math.cos(angle) * r]}
      rotation={[0, angle * 0.85, 0]}
      scale={scale}
    >
      <mesh>
        <boxGeometry args={[0.11, 0.1, 0.1]} />
        <meshStandardMaterial color="#875f41" roughness={0.74} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[0.098, 0.08, 4]} />
        <meshStandardMaterial color="#ebe0ce" roughness={0.85} />
      </mesh>
      <mesh position={[-0.026, 0.008, 0.052]}>
        <planeGeometry args={[0.024, 0.026]} />
        <meshBasicMaterial color="#ffe4a4" toneMapped={false} />
      </mesh>
      <mesh position={[0.026, 0.008, 0.052]}>
        <planeGeometry args={[0.024, 0.026]} />
        <meshBasicMaterial color="#ffe4a4" toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.02, 0.052]}>
        <planeGeometry args={[0.022, 0.04]} />
        <meshBasicMaterial color="#ffd282" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.125, 0]}>
        <torusGeometry args={[0.014, 0.003, 6, 12]} />
        <meshStandardMaterial color="#d2ad68" metalness={0.86} roughness={0.22} />
      </mesh>
    </group>
  );
}

/** Delicate 6-point antique-ivory/gold filigree snowflake pendant. */
function SnowflakeOrnament({ y, angle, scale = 1.2 }: { y: number; angle: number; scale?: number }) {
  const r = outerRadiusAtY(y) + 0.08;
  return (
    <group
      position={[Math.sin(angle) * r, y, Math.cos(angle) * r]}
      rotation={[0.08, angle, 0.1]}
      scale={scale}
    >
      {[0, 1, 2].map((i) => (
        <mesh key={i} rotation={[0, 0, (i * Math.PI) / 3]}>
          <boxGeometry args={[0.145, 0.009, 0.006]} />
          <meshStandardMaterial
            color="#f0e1c2"
            metalness={0.68}
            roughness={0.28}
            emissive="#c9a562"
            emissiveIntensity={0.22}
          />
        </mesh>
      ))}
      <mesh>
        <octahedronGeometry args={[0.02, 0]} />
        <meshStandardMaterial color="#f6ead0" metalness={0.76} roughness={0.2} />
      </mesh>
    </group>
  );
}

/** Hero front-facing glass/gold bauble with antique brass hanger cap. */
function HeroBauble({
  y,
  angle,
  radius,
  variant,
}: {
  y: number;
  angle: number;
  radius: number;
  variant: 'gold' | 'burgundy';
}) {
  const r = outerRadiusAtY(y) + 0.055;
  return (
    <group position={[Math.sin(angle) * r, y, Math.cos(angle) * r]}>
      <mesh>
        <sphereGeometry args={[radius, 20, 16]} />
        {variant === 'gold' ? (
          <meshStandardMaterial
            color="#d9b468"
            metalness={0.86}
            roughness={0.2}
            emissive="#8a6528"
            emissiveIntensity={0.14}
          />
        ) : (
          <meshPhysicalMaterial
            color="#721222"
            metalness={0.25}
            roughness={0.12}
            clearcoat={0.95}
            clearcoatRoughness={0.12}
          />
        )}
      </mesh>
      {/* Antique brass cap & eyelet */}
      <mesh position={[0, radius * 0.96, 0]}>
        <cylinderGeometry args={[radius * 0.24, radius * 0.28, radius * 0.26, 10]} />
        <meshStandardMaterial color="#d2ad68" metalness={0.88} roughness={0.22} />
      </mesh>
    </group>
  );
}

interface GiftSpec {
  id: string;
  position: [number, number, number];
  size: [number, number, number];
  rotationY: number;
  wrap: 'kraft' | 'forest' | 'burgundy';
  ribbonColor: string;
  shape?: 'box' | 'round';
  interactive?: boolean;
}

const UNDER_TREE_GIFTS: GiftSpec[] = [
  // Left prominent kraft botanical tall box
  {
    id: 'gift-1',
    position: [-0.66, 0.21, 0.62],
    size: [0.42, 0.42, 0.36],
    rotationY: 0.24,
    wrap: 'kraft',
    ribbonColor: '#6c1b29',
    interactive: true,
  },
  // Center-front signature forest botanical gift with gold bow
  {
    id: 'gift-2',
    position: [-0.34, 0.145, 0.96],
    size: [0.48, 0.29, 0.34],
    rotationY: 0.08,
    wrap: 'forest',
    ribbonColor: '#d2ad66',
    interactive: true,
  },
  // Center-right signature round burgundy velvet hatbox gift
  {
    id: 'gift-3',
    position: [0.22, 0.115, 0.98],
    size: [0.36, 0.23, 0.36],
    rotationY: -0.18,
    wrap: 'burgundy',
    ribbonColor: '#d0aa62',
    shape: 'round',
    interactive: true,
  },
  // Kraft gift directly beside round burgundy box
  {
    id: 'gift-4',
    position: [0.54, 0.115, 0.88],
    size: [0.3, 0.23, 0.28],
    rotationY: -0.32,
    wrap: 'kraft',
    ribbonColor: '#691b28',
  },
  // Forest botanical box right side
  {
    id: 'gift-5',
    position: [0.88, 0.145, 0.68],
    size: [0.38, 0.29, 0.32],
    rotationY: -0.45,
    wrap: 'forest',
    ribbonColor: '#6b1b28',
  },
  // Mid-center burgundy gift behind front row
  {
    id: 'gift-6',
    position: [0.44, 0.21, 0.48],
    size: [0.38, 0.42, 0.34],
    rotationY: 0.15,
    wrap: 'burgundy',
    ribbonColor: '#d2ad66',
  },
  // Center kraft gift behind front forest box
  {
    id: 'gift-7',
    position: [-0.04, 0.17, 0.56],
    size: [0.42, 0.34, 0.36],
    rotationY: -0.06,
    wrap: 'kraft',
    ribbonColor: '#6b1b29',
  },
  // Far left small kraft gift
  {
    id: 'gift-8',
    position: [-1.04, 0.12, 0.66],
    size: [0.28, 0.24, 0.26],
    rotationY: 0.42,
    wrap: 'kraft',
    ribbonColor: '#cfa860',
  },
  // Far left back forest gift
  {
    id: 'gift-9',
    position: [-1.06, 0.16, 0.22],
    size: [0.36, 0.32, 0.34],
    rotationY: 0.62,
    wrap: 'forest',
    ribbonColor: '#d0aa62',
  },
  // Right back kraft gift
  {
    id: 'gift-10',
    position: [0.98, 0.16, 0.22],
    size: [0.36, 0.32, 0.34],
    rotationY: -0.52,
    wrap: 'kraft',
    ribbonColor: '#6b1b28',
  },
  // Small stacked burgundy hatbox resting cleanly on top of gift-7/gift-3
  {
    id: 'gift-11',
    position: [0.38, 0.285, 0.78],
    size: [0.22, 0.11, 0.22],
    rotationY: 0.35,
    wrap: 'burgundy',
    ribbonColor: '#d2ad66',
    shape: 'round',
  },
  // Back-left deep burgundy gift
  {
    id: 'gift-12',
    position: [-0.52, 0.15, -0.05],
    size: [0.36, 0.3, 0.32],
    rotationY: -0.35,
    wrap: 'burgundy',
    ribbonColor: '#d2ad66',
  },
  // Back-right forest gift
  {
    id: 'gift-13',
    position: [0.48, 0.15, -0.08],
    size: [0.38, 0.3, 0.34],
    rotationY: 0.42,
    wrap: 'forest',
    ribbonColor: '#d2ad66',
  },
];

function VintageGiftBox({
  spec,
  textures,
}: {
  spec: GiftSpec;
  textures: CabinTextureBundle;
}) {
  const [w, h, d] = spec.size;
  const wrapMap =
    spec.wrap === 'kraft'
      ? textures.giftWrapKraftGold
      : spec.wrap === 'forest'
        ? textures.giftWrapForestBotanical
        : textures.giftWrapBurgundyDamask;
  const isVelvet = spec.wrap === 'burgundy';

  return (
    <group position={spec.position} rotation={[0, spec.rotationY, 0]} name={spec.id}>
      {spec.shape === 'round' ? (
        <>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.5, w * 0.5, h, 24]} />
            <meshStandardMaterial
              map={wrapMap}
              bumpMap={textures.velvetBump}
              bumpScale={0.008}
              roughness={isVelvet ? 0.82 : 0.64}
              metalness={0.04}
            />
          </mesh>
          <mesh position={[0, h * 0.36, 0]} castShadow>
            <cylinderGeometry args={[w * 0.525, w * 0.525, h * 0.28, 24]} />
            <meshStandardMaterial
              map={wrapMap}
              bumpMap={textures.velvetBump}
              bumpScale={0.008}
              roughness={isVelvet ? 0.8 : 0.62}
              metalness={0.05}
            />
          </mesh>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[w * 1.06, h * 1.02, 0.028]} />
            <meshStandardMaterial color={spec.ribbonColor} roughness={0.35} metalness={0.32} />
          </mesh>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[0.028, h * 1.02, d * 1.06]} />
            <meshStandardMaterial color={spec.ribbonColor} roughness={0.35} metalness={0.32} />
          </mesh>
        </>
      ) : (
        <>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial
              map={wrapMap}
              bumpMap={isVelvet ? textures.velvetBump : undefined}
              bumpScale={0.006}
              roughness={isVelvet ? 0.8 : 0.66}
              metalness={0.04}
            />
          </mesh>
          <mesh position={[0, h * 0.42, 0]} castShadow>
            <boxGeometry args={[w + 0.015, h * 0.19, d + 0.015]} />
            <meshStandardMaterial
              map={wrapMap}
              roughness={isVelvet ? 0.78 : 0.62}
              metalness={0.05}
            />
          </mesh>
          <mesh>
            <boxGeometry args={[w + 0.022, h + 0.008, 0.036]} />
            <meshStandardMaterial color={spec.ribbonColor} roughness={0.34} metalness={0.32} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.036, h + 0.008, d + 0.022]} />
            <meshStandardMaterial color={spec.ribbonColor} roughness={0.34} metalness={0.32} />
          </mesh>
        </>
      )}

      {/* Sculpted multi-loop satin bow + tiny evergreen sprig accent */}
      <group position={[0, h * 0.5 + 0.02, 0]}>
        {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((ang, i) => (
          <mesh
            key={i}
            position={[Math.cos(ang) * 0.042, 0.014, Math.sin(ang) * 0.042]}
            rotation={[0.38 * Math.sin(ang), -ang, 0.38 * Math.cos(ang)]}
          >
            <torusGeometry args={[0.038, 0.011, 8, 16]} />
            <meshStandardMaterial color={spec.ribbonColor} roughness={0.32} metalness={0.34} />
          </mesh>
        ))}
        <mesh position={[0, 0.01, 0]}>
          <sphereGeometry args={[0.02, 8, 8]} />
          <meshStandardMaterial color={spec.ribbonColor} roughness={0.3} metalness={0.36} />
        </mesh>
      </group>
    </group>
  );
}

interface RealisticChristmasTreeProps {
  textures: CabinTextureBundle;
  isLite: boolean;
  treeLightsMode?: 'twinkle' | 'steady';
}

export function RealisticChristmasTree({
  textures,
  isLite,
  treeLightsMode = 'twinkle',
}: RealisticChristmasTreeProps) {
  const branchesRef = useRef<THREE.InstancedMesh | null>(null);
  const frondsRef = useRef<THREE.InstancedMesh | null>(null);
  const lightsRef = useRef<THREE.InstancedMesh | null>(null);
  const goldBaublesRef = useRef<THREE.InstancedMesh | null>(null);
  const redBaublesRef = useRef<THREE.InstancedMesh | null>(null);
  const bellsRef = useRef<THREE.InstancedMesh | null>(null);
  const pineconesRef = useRef<THREE.InstancedMesh | null>(null);
  const starRef = useRef<THREE.Mesh | null>(null);

  const frondGeo = useMemo(() => createPineFrondGeometry(), []);
  const topperStarGeo = useMemo(() => createFacetedStarGeometry(), []);

  // Build sweeping burgundy velvet ribbons organically weaving across & slightly nestled into boughs
  const ribbonGeos = useMemo(() => {
    const makeSwag = (
      yStart: number,
      yEnd: number,
      aStart: number,
      aEnd: number,
      dip: number,
      width: number
    ) => {
      const pts: THREE.Vector3[] = [];
      const steps = 13;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const ang = aStart + (aEnd - aStart) * t;
        const y = yStart + (yEnd - yStart) * t - Math.sin(t * Math.PI) * dip;
        // Organic inward/outward tuck so needles softly embrace parts of the ribbon
        const r = outerRadiusAtY(y) + 0.044 + Math.sin(t * Math.PI * 3) * 0.026;
        pts.push(new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r));
      }
      return createVelvetRibbonGeometry(pts, width, 46);
    };

    return [
      // Upper front sweeping ribbon swag
      makeSwag(2.68, 2.34, -0.78, 0.88, 0.14, 0.075),
      // Upper-mid counter-draped burgundy swag
      makeSwag(2.24, 1.82, 0.96, -0.96, 0.17, 0.088),
      // Iconic mid-tree plush velvet drape (prominent in reference!)
      makeSwag(1.74, 1.28, -1.04, 1.02, 0.22, 0.096),
      // Lower skirt graceful velvet wave
      makeSwag(1.16, 0.88, 1.12, -1.16, 0.16, 0.098),
      // Side & back continuity ribbons for orbit exploration
      makeSwag(2.12, 1.56, 0.92, 2.7, 0.18, 0.08),
      makeSwag(1.42, 0.96, -1.0, -2.75, 0.18, 0.084),
    ];
  }, []);

  useEffect(() => {
    return () => {
      frondGeo.dispose();
      topperStarGeo.dispose();
      ribbonGeos.forEach((g) => g.dispose());
    };
  }, [frondGeo, topperStarGeo, ribbonGeos]);

  const treeData = useMemo(() => {
    const rand = mulberry32(251226);

    interface InstanceTransform {
      pos: THREE.Vector3;
      quat: THREE.Quaternion;
      scale: THREE.Vector3;
      color: THREE.Color;
    }

    const branches: InstanceTransform[] = [];
    const fronds: InstanceTransform[] = [];
    const lightPositions: THREE.Vector3[] = [];
    const lightPhases: number[] = [];
    const lightBaseColors: THREE.Color[] = [];
    const goldBaubles: { pos: THREE.Vector3; scale: number }[] = [];
    const redBaubles: { pos: THREE.Vector3; scale: number }[] = [];
    const bells: { pos: THREE.Vector3; rotY: number; scale: number }[] = [];
    const pinecones: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];

    const tiers = 13;
    const up = new THREE.Vector3(0, 1, 0);
    const tmpDir = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();
    const rollQuat = new THREE.Quaternion();
    const frondDensityFactor = isLite ? 0.48 : 1.0;

    for (let tier = 0; tier < tiers; tier++) {
      const hFrac = tier / (tiers - 1);
      const yBase = TREE_BASE_Y + hFrac * TREE_HEIGHT * 0.96;

      // Woody bough stops ~0.18m inside outerRadiusAtY so frond tips naturally define the silhouette!
      const targetOuter = outerRadiusAtY(yBase);
      const tierBoughLen = Math.max(0.08, targetOuter - 0.17);
      const boughCount = Math.max(5, Math.round(13 - hFrac * 7.2));
      const angleOffset = tier * 0.61 + rand() * 0.3;

      for (let b = 0; b < boughCount; b++) {
        const theta = angleOffset + (b / boughCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
        const bLen = tierBoughLen * (0.86 + rand() * 0.25);
        const droop = (0.1 + (1 - hFrac) * 0.16) * bLen;

        const dirX = Math.sin(theta);
        const dirZ = Math.cos(theta);

        const startPos = new THREE.Vector3(dirX * 0.035, yBase, dirZ * 0.035);
        const endPos = new THREE.Vector3(dirX * bLen, yBase - droop, dirZ * bLen);
        const midPos = startPos.clone().lerp(endPos, 0.5);
        tmpDir.subVectors(endPos, startPos).normalize();
        tmpQuat.setFromUnitVectors(up, tmpDir);

        const bThick = 0.022 * (1 - hFrac * 0.65);
        branches.push({
          pos: midPos,
          quat: tmpQuat.clone(),
          scale: new THREE.Vector3(bThick, startPos.distanceTo(endPos), bThick),
          color: new THREE.Color('#3b2619'),
        });

        // Layered outward-fanning spruce bough fronds (wider horizontal pitch for distinct branch shelves!)
        const stepsAlongBough = Math.max(
          4,
          Math.round((5 + (1 - hFrac) * 8) * frondDensityFactor)
        );
        for (let s = 0; s < stepsAlongBough; s++) {
          const frac = 0.16 + (s / Math.max(1, stepsAlongBough - 1)) * 0.84;
          const curveDrop = Math.pow(frac, 1.45) * droop;
          const bx = dirX * bLen * frac;
          const by = yBase - curveDrop + (rand() - 0.5) * 0.04;
          const bz = dirZ * bLen * frac;

          const subCount = s === stepsAlongBough - 1 ? 3 : 2;
          for (let sub = 0; sub < subCount; sub++) {
            const sideAngle =
              sub === 0
                ? -0.58 - rand() * 0.22
                : sub === 1
                  ? 0.58 + rand() * 0.22
                  : (rand() - 0.5) * 0.25;
            const shootYaw = theta + sideAngle;
            // More horizontal/gracefully drooping pitch (62°..84° from vertical) -> layered pine tiers!
            const pitch = 1.02 + (1 - hFrac) * 0.36 + (rand() - 0.5) * 0.24;
            tmpDir
              .set(
                Math.sin(shootYaw) * Math.sin(pitch),
                Math.cos(pitch),
                Math.cos(shootYaw) * Math.sin(pitch)
              )
              .normalize();
            tmpQuat.setFromUnitVectors(up, tmpDir);
            rollQuat.setFromAxisAngle(tmpDir, (rand() - 0.5) * 0.85);
            tmpQuat.premultiply(rollQuat);

            const frondScale =
              (0.62 + (1 - hFrac) * 0.46) * (0.72 + frac * 0.38) * (0.86 + rand() * 0.26);

            // Deep vintage forest shadow inside -> warm olive-spruce needle tips outside
            const c = new THREE.Color();
            const outerMix = frac * 0.65 + rand() * 0.28;
            c.setRGB(
              0.38 + outerMix * 0.42,
              0.50 + outerMix * 0.36,
              0.36 + outerMix * 0.22
            );

            fronds.push({
              pos: new THREE.Vector3(
                bx + (rand() - 0.5) * 0.06,
                by + (rand() - 0.5) * 0.04,
                bz + (rand() - 0.5) * 0.06
              ),
              quat: tmpQuat.clone(),
              scale: new THREE.Vector3(frondScale, frondScale * (0.9 + rand() * 0.2), frondScale),
              color: c,
            });
          }
        }

        // Secondary ambient baubles/bells/pinecones hanging cleanly at outer bough envelope!
        if (tier >= 1 && tier <= tiers - 2 && rand() > 0.38) {
          const oy = yBase - droop * 0.85 - 0.025;
          const oAng = theta + (rand() - 0.5) * 0.24;
          const oRad = outerRadiusAtY(oy) + 0.032;
          const oPos = new THREE.Vector3(Math.sin(oAng) * oRad, oy, Math.cos(oAng) * oRad);
          const pick = rand();
          if (pick < 0.34) {
            goldBaubles.push({ pos: oPos, scale: 0.056 + rand() * 0.024 });
          } else if (pick < 0.66) {
            redBaubles.push({ pos: oPos, scale: 0.058 + rand() * 0.024 });
          } else if (pick < 0.84) {
            bells.push({ pos: oPos, rotY: oAng, scale: 0.95 + rand() * 0.3 });
          } else {
            tmpEuler.set((rand() - 0.5) * 0.4, oAng, (rand() - 0.5) * 0.35);
            pinecones.push({ pos: oPos, rot: tmpEuler.clone(), scale: 0.95 + rand() * 0.3 });
          }
        }
      }
    }

    // Crisp tapering crown tip sprigs cradling the star topper gracefully
    for (let i = 0; i < (isLite ? 12 : 20); i++) {
      const ang = (i / 20) * Math.PI * 2 + rand() * 0.3;
      const pitch = 0.25 + rand() * 0.36;
      tmpDir
        .set(Math.sin(ang) * Math.sin(pitch), Math.cos(pitch), Math.cos(ang) * Math.sin(pitch))
        .normalize();
      tmpQuat.setFromUnitVectors(up, tmpDir);
      const y = TREE_TOP_Y - 0.32 + rand() * 0.22;
      const r = 0.015 + (TREE_TOP_Y - y) * 0.26;
      fronds.push({
        pos: new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r),
        quat: tmpQuat.clone(),
        scale: new THREE.Vector3(0.32, 0.36, 0.32),
        color: new THREE.Color(0.54, 0.64, 0.44),
      });
    }

    // Abundant warm golden & champagne fairy micro-lights nestled right along the outer bough tips!
    const totalLights = isLite ? 175 : 380;
    const haloPositions = new Float32Array(totalLights * 3);
    for (let i = 0; i < totalLights; i++) {
      const frontBiased = i < totalLights * 0.68;
      const hFrac = 1 - Math.sqrt(rand() * 0.96 + 0.02);
      const y = TREE_BASE_Y + 0.04 + hFrac * (TREE_HEIGHT - 0.08);
      const ang = frontBiased
        ? (rand() - 0.5) * Math.PI * 1.25
        : Math.PI + (rand() - 0.5) * Math.PI * 0.95;
      const r = outerRadiusAtY(y) + (rand() * 0.068 - 0.006);
      const lx = Math.sin(ang) * r;
      const lz = Math.cos(ang) * r;
      lightPositions.push(new THREE.Vector3(lx, y, lz));
      haloPositions[i * 3] = lx;
      haloPositions[i * 3 + 1] = y;
      haloPositions[i * 3 + 2] = lz;
      lightPhases.push(rand() * Math.PI * 2);

      const roll = rand();
      const col =
        roll < 0.42
          ? new THREE.Color('#fff4d4')
          : roll < 0.78
            ? new THREE.Color('#ffd37a')
            : new THREE.Color('#ffad46');
      lightBaseColors.push(col);
    }

    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));

    return {
      branches,
      fronds,
      lightPositions,
      lightPhases,
      lightBaseColors,
      haloGeo,
      goldBaubles,
      redBaubles,
      bells,
      pinecones,
    };
  }, [isLite]);

  useEffect(() => {
    return () => {
      treeData.haloGeo.dispose();
    };
  }, [treeData]);

  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (branchesRef.current) {
      treeData.branches.forEach((b, i) => {
        dummy.position.copy(b.pos);
        dummy.quaternion.copy(b.quat);
        dummy.scale.copy(b.scale);
        dummy.updateMatrix();
        branchesRef.current!.setMatrixAt(i, dummy.matrix);
      });
      branchesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (frondsRef.current) {
      treeData.fronds.forEach((f, i) => {
        dummy.position.copy(f.pos);
        dummy.quaternion.copy(f.quat);
        dummy.scale.copy(f.scale);
        dummy.updateMatrix();
        frondsRef.current!.setMatrixAt(i, dummy.matrix);
        frondsRef.current!.setColorAt(i, f.color);
      });
      frondsRef.current.instanceMatrix.needsUpdate = true;
      if (frondsRef.current.instanceColor) frondsRef.current.instanceColor.needsUpdate = true;
    }

    if (goldBaublesRef.current) {
      treeData.goldBaubles.forEach((b, i) => {
        dummy.position.copy(b.pos);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        goldBaublesRef.current!.setMatrixAt(i, dummy.matrix);
      });
      goldBaublesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (redBaublesRef.current) {
      treeData.redBaubles.forEach((b, i) => {
        dummy.position.copy(b.pos);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        redBaublesRef.current!.setMatrixAt(i, dummy.matrix);
      });
      redBaublesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (bellsRef.current) {
      treeData.bells.forEach((b, i) => {
        dummy.position.copy(b.pos);
        dummy.rotation.set(0.12, b.rotY, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        bellsRef.current!.setMatrixAt(i, dummy.matrix);
      });
      bellsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pineconesRef.current) {
      treeData.pinecones.forEach((p, i) => {
        dummy.position.copy(p.pos);
        dummy.rotation.copy(p.rot);
        dummy.scale.set(0.032 * p.scale, 0.052 * p.scale, 0.032 * p.scale);
        dummy.updateMatrix();
        pineconesRef.current!.setMatrixAt(i, dummy.matrix);
      });
      pineconesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (lightsRef.current) {
      treeData.lightPositions.forEach((pos, i) => {
        dummy.position.copy(pos);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lightsRef.current!.setMatrixAt(i, dummy.matrix);
        lightsRef.current!.setColorAt(i, treeData.lightBaseColors[i]);
      });
      lightsRef.current.instanceMatrix.needsUpdate = true;
      if (lightsRef.current.instanceColor) lightsRef.current.instanceColor.needsUpdate = true;
    }
  }, [treeData]);

  const tmpColor = useMemo(() => new THREE.Color(), []);
  useFrame((state) => {
    const t = state.clock.getElapsedTime();

    if (lightsRef.current) {
      const count = treeData.lightPositions.length;
      for (let i = 0; i < count; i++) {
        const phase = treeData.lightPhases[i];
        const shimmer =
          treeLightsMode === 'steady'
            ? 1.85
            : 1.45 + 0.65 * Math.sin(t * (1.4 + (i % 5) * 0.25) + phase);
        tmpColor.copy(treeData.lightBaseColors[i]).multiplyScalar(shimmer);
        lightsRef.current.setColorAt(i, tmpColor);
      }
      if (lightsRef.current.instanceColor) lightsRef.current.instanceColor.needsUpdate = true;
    }

    if (starRef.current) {
      const mat = starRef.current.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 0.72 + 0.14 * Math.sin(t * 1.4);
    }
  });

  return (
    <group position={[-0.04, 0, -0.78]} name="realistic-christmas-tree">
      {/* Dark bark tree trunk & sturdy cast-iron base stand */}
      <mesh position={[0, 1.56, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.105, 3.12, 12]} />
        <meshStandardMaterial color="#362217" roughness={0.92} metalness={0.02} />
      </mesh>
      <mesh position={[0, 0.08, 0]}>
        <cylinderGeometry args={[0.14, 0.22, 0.16, 12]} />
        <meshStandardMaterial color="#1f1a18" roughness={0.62} metalness={0.55} />
      </mesh>

      {/* Woody radiating inner branch skeleton */}
      <instancedMesh
        ref={branchesRef}
        args={[undefined, undefined, treeData.branches.length]}
        castShadow={!isLite}
      >
        <cylinderGeometry args={[0.55, 1, 1, 6]} />
        <meshStandardMaterial color="#3b261a" roughness={0.92} />
      </instancedMesh>

      {/* Dense volumetric feathered evergreen spruce fronds */}
      <instancedMesh
        ref={frondsRef}
        args={[frondGeo, undefined, treeData.fronds.length]}
        castShadow={!isLite}
        receiveShadow
      >
        <meshStandardMaterial
          map={textures.pineNeedleMap}
          color="#ffffff"
          alphaTest={0.34}
          side={THREE.DoubleSide}
          roughness={0.88}
          metalness={0.02}
        />
      </instancedMesh>

      {/* Organic branch-tip warm fairy micro-lights (crisp warm bulb core + soft radial bokeh glow) */}
      <instancedMesh
        ref={lightsRef}
        args={[undefined, undefined, treeData.lightPositions.length]}
        name="tree-lights"
      >
        <sphereGeometry args={[0.011, 7, 7]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>
      <points geometry={treeData.haloGeo}>
        <pointsMaterial
          map={textures.softGlowMap}
          color="#ffd280"
          size={isLite ? 0.13 : 0.155}
          sizeAttenuation
          transparent
          opacity={0.72}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </points>

      {/* Sweeping burgundy velvet ribbons */}
      {ribbonGeos.map((geo, idx) => (
        <mesh key={idx} geometry={geo}>
          <meshStandardMaterial
            color="#6f1927"
            roughness={0.72}
            metalness={0.08}
            bumpMap={textures.velvetBump}
            bumpScale={0.009}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}

      {/* Prominent sculpted burgundy velvet bows at ribbon peaks */}
      <VelvetBow y={2.58} angle={-0.38} scale={1.25} velvetBump={textures.velvetBump} />
      <VelvetBow y={1.76} angle={-0.44} scale={1.48} velvetBump={textures.velvetBump} />
      <VelvetBow y={1.58} angle={0.42} scale={1.12} velvetBump={textures.velvetBump} />
      <VelvetBow y={2.18} angle={0.56} scale={1.08} velvetBump={textures.velvetBump} />
      <VelvetBow y={1.08} angle={-0.68} scale={1.14} velvetBump={textures.velvetBump} />
      <VelvetBow y={1.06} angle={0.62} scale={1.06} velvetBump={textures.velvetBump} />

      {/* Curated Hero Front Baubles (matching the large antique-gold & glossy wine-red spheres in reference!) */}
      <HeroBauble y={2.48} angle={0.14} radius={0.072} variant="gold" />
      <HeroBauble y={2.26} angle={-0.64} radius={0.078} variant="burgundy" />
      <HeroBauble y={2.12} angle={0.64} radius={0.075} variant="burgundy" />
      <HeroBauble y={1.96} angle={-0.18} radius={0.082} variant="gold" />
      <HeroBauble y={1.72} angle={0.22} radius={0.086} variant="gold" />
      <HeroBauble y={1.52} angle={-0.58} radius={0.086} variant="burgundy" />
      <HeroBauble y={1.48} angle={-0.16} radius={0.088} variant="gold" />
      <HeroBauble y={1.34} angle={0.08} radius={0.092} variant="gold" />
      <HeroBauble y={1.18} angle={0.78} radius={0.082} variant="burgundy" />
      <HeroBauble y={0.98} angle={0.34} radius={0.092} variant="gold" />
      <HeroBauble y={0.92} angle={-0.84} radius={0.084} variant="burgundy" />
      <HeroBauble y={0.86} angle={0.88} radius={0.085} variant="burgundy" />

      {/* Instanced secondary antique-gold & burgundy glass baubles around full circumference */}
      <instancedMesh
        ref={goldBaublesRef}
        args={[undefined, undefined, treeData.goldBaubles.length]}
      >
        <sphereGeometry args={[1, 16, 14]} />
        <meshStandardMaterial color="#d6b267" metalness={0.85} roughness={0.22} />
      </instancedMesh>
      <instancedMesh
        ref={redBaublesRef}
        args={[undefined, undefined, treeData.redBaubles.length]}
      >
        <sphereGeometry args={[1, 16, 14]} />
        <meshStandardMaterial color="#721423" metalness={0.3} roughness={0.16} />
      </instancedMesh>

      {/* Vintage brass bells & natural pinecones */}
      <instancedMesh ref={bellsRef} args={[undefined, undefined, treeData.bells.length]}>
        <coneGeometry args={[0.036, 0.062, 12]} />
        <meshStandardMaterial color="#cfa861" metalness={0.86} roughness={0.24} />
      </instancedMesh>
      <instancedMesh
        ref={pineconesRef}
        args={[undefined, undefined, treeData.pinecones.length]}
      >
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#4e3221" roughness={0.92} metalness={0.02} />
      </instancedMesh>

      {/* Signature Handcrafted Heirloom Ornaments (prominently anchored to outer front boughs!) */}
      <RockingHorseOrnament y={1.86} angle={0.34} />
      <NutcrackerOrnament y={1.36} angle={0.56} />
      <MiniCabinOrnament y={2.24} angle={-0.28} scale={1.22} />
      <MiniCabinOrnament y={1.0} angle={-0.34} scale={1.28} />

      {/* Delicate filigree snowflake pendants */}
      <SnowflakeOrnament y={2.64} angle={0.34} scale={0.95} />
      <SnowflakeOrnament y={1.96} angle={-0.56} scale={1.18} />
      <SnowflakeOrnament y={2.36} angle={0.58} scale={1.06} />
      <SnowflakeOrnament y={1.12} angle={-0.78} scale={1.24} />
      <SnowflakeOrnament y={1.22} angle={0.86} scale={1.14} />

      {/* Faceted 3D antique-gold Christmas star topper perched cleanly above crown */}
      <group position={[0, 3.32, 0]}>
        <mesh ref={starRef} geometry={topperStarGeo}>
          <meshStandardMaterial
            color="#e7c67f"
            metalness={0.86}
            roughness={0.2}
            emissive="#f4c468"
            emissiveIntensity={0.78}
          />
        </mesh>
        {/* Smooth radial Gaussian warm starlight glow (ZERO circular disk edge!) */}
        <sprite position={[0, 0, -0.02]} scale={[0.92, 0.92, 1]}>
          <spriteMaterial
            map={textures.softGlowMap}
            color="#ffda8e"
            transparent
            opacity={0.56}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
        <mesh position={[0, -0.2, 0]}>
          <cylinderGeometry args={[0.014, 0.024, 0.14, 8]} />
          <meshStandardMaterial color="#c49d56" metalness={0.86} roughness={0.24} />
        </mesh>
      </group>

      {/* Clustered vintage wrapped gifts beneath the tree */}
      <group name="under-tree-gifts">
        {UNDER_TREE_GIFTS.map((spec) => (
          <VintageGiftBox key={spec.id} spec={spec} textures={textures} />
        ))}
      </group>
    </group>
  );
}
