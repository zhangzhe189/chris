import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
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

/** Tailored curved Christmas stocking silhouette mesh cleanly mapped to knit/plaid textures. */
function createStockingGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.095, 0.24);
  shape.lineTo(0.095, 0.24);
  shape.lineTo(0.09, -0.05);
  shape.quadraticCurveTo(0.095, -0.14, 0.145, -0.185);
  shape.quadraticCurveTo(0.185, -0.225, 0.135, -0.275);
  shape.quadraticCurveTo(0.065, -0.31, -0.035, -0.265);
  shape.quadraticCurveTo(-0.11, -0.23, -0.105, -0.13);
  shape.lineTo(-0.095, 0.24);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  geo.center();

  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const dx = Math.max(0.001, bb.max.x - bb.min.x);
  const dy = Math.max(0.001, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - bb.min.x) / dx;
    const v = 1 - (pos.getY(i) - bb.min.y) / dy;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Smooth sculpted curved cloth blanket draping naturally over the armchair cushion & front edge
 * (organic fabric folds, zero sharp box corners!).
 */
function createDrapedKnitThrowGeometry(): THREE.BufferGeometry {
  const segU = 22;
  const segV = 28;
  const geo = new THREE.PlaneGeometry(1, 1, segU, segV);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5; // 0 .. 1 across chair width
    const v = pos.getY(i) + 0.5; // 0 (floor hem) .. 1 (back seat tuck)

    // Drape smoothly from seat cushion forward over the rounded front bullnose down toward floor
    let y: number;
    let z: number;
    if (v > 0.56) {
      // Lying softly across the seat cushion
      const t = (v - 0.56) / 0.44;
      y = 0.625 + Math.sin(t * Math.PI) * 0.03;
      z = 0.38 - t * 0.48;
    } else {
      // Cascading gently over front edge of cushion with natural curved belly
      const t = (0.56 - v) / 0.56; // 0 at lip .. 1 at bottom hem
      y = 0.625 - Math.pow(t, 0.92) * 0.54;
      z = 0.38 + Math.sin(t * Math.PI * 0.72) * 0.14 + t * 0.06;
    }

    // Organic thick knitted cloth folds & soft side curl
    const foldWave = Math.sin(u * Math.PI * 5.0 + v * 2.2) * 0.028 * (1 - Math.abs(v - 0.45));
    const widthCurve = 0.72 + (1 - v) * 0.14;
    const x = (u - 0.5) * widthCurve - 0.06 + Math.sin(v * Math.PI) * 0.05;

    pos.setXYZ(i, x, y + foldWave * 0.5, z + foldWave);
  }

  geo.computeVertexNormals();
  return geo;
}

/** Plump pinched throw pillow geometry (rounded cushion bulge, NOT a hard box). */
function createPlumpPillowGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.24, 24, 18);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = x / 0.24;
    const ny = y / 0.24;
    // Softly square off the silhouette like a plush sewn corner cushion
    const cornerPull = 1 + 0.24 * Math.abs(nx * ny);
    const sx = x * 1.04 * cornerPull;
    const sy = y * 0.96 * cornerPull;
    const sz = z * 0.42 * (1 - 0.25 * (nx * nx + ny * ny));
    pos.setXYZ(i, sx, sy, sz);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Tall ivory taper candle in antique brass holder with soft radial candlelight halo. */
function TaperCandle({
  position,
  height = 0.24,
  phase = 0,
  glowMap,
}: {
  position: [number, number, number];
  height?: number;
  phase?: number;
  glowMap: THREE.Texture;
}) {
  const flameRef = useRef<THREE.Mesh | null>(null);
  useFrame((state) => {
    if (!flameRef.current) return;
    const t = state.clock.getElapsedTime();
    flameRef.current.rotation.z =
      Math.sin(t * 5.2 + phase) * 0.08 + Math.sin(t * 9.7 + phase) * 0.04;
    const sc = 0.94 + 0.12 * Math.sin(t * 7.4 + phase);
    flameRef.current.scale.set(sc * 0.85, sc * 1.15, sc * 0.85);
  });

  const flameY = 0.125 + height + 0.024;

  return (
    <group position={position}>
      <mesh position={[0, 0.014, 0]}>
        <cylinderGeometry args={[0.036, 0.048, 0.028, 12]} />
        <meshStandardMaterial color="#c49e5a" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.065, 0]}>
        <cylinderGeometry args={[0.011, 0.016, 0.09, 10]} />
        <meshStandardMaterial color="#c49e5a" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.112, 0]}>
        <cylinderGeometry args={[0.026, 0.016, 0.022, 12]} />
        <meshStandardMaterial color="#cfa862" metalness={0.85} roughness={0.24} />
      </mesh>
      <mesh position={[0, 0.115 + height * 0.5, 0]}>
        <cylinderGeometry args={[0.012, 0.014, height, 10]} />
        <meshStandardMaterial color="#f2e6cc" roughness={0.6} />
      </mesh>
      <mesh ref={flameRef} position={[0, flameY, 0]}>
        <coneGeometry args={[0.012, 0.048, 8]} />
        <meshBasicMaterial color="#ffe8a8" toneMapped={false} />
      </mesh>
      <sprite position={[0, flameY, 0]} scale={[0.26, 0.26, 1]}>
        <spriteMaterial
          map={glowMap}
          color="#ffc974"
          transparent
          opacity={0.55}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

/** Glowing frosted glass votive candle cup with warm radial glow halo. */
function VotiveCandle({
  position,
  scale = 1,
  phase = 0,
  glowMap,
}: {
  position: [number, number, number];
  scale?: number;
  phase?: number;
  glowMap: THREE.Texture;
}) {
  const coreRef = useRef<THREE.Mesh | null>(null);
  useFrame((state) => {
    if (!coreRef.current) return;
    const t = state.clock.getElapsedTime();
    const mat = coreRef.current.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.min(1, 0.88 + 0.14 * Math.sin(t * 6.3 + phase));
  });

  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.045, 0]}>
        <cylinderGeometry args={[0.044, 0.036, 0.092, 14]} />
        <meshStandardMaterial
          color="#f8cd84"
          emissive="#f4a448"
          emissiveIntensity={0.95}
          roughness={0.28}
          transparent
          opacity={0.82}
        />
      </mesh>
      <mesh ref={coreRef} position={[0, 0.056, 0]}>
        <sphereGeometry args={[0.022, 8, 8]} />
        <meshBasicMaterial color="#fff3cc" transparent opacity={0.95} toneMapped={false} />
      </mesh>
      <sprite position={[0, 0.06, 0]} scale={[0.28, 0.28, 1]}>
        <spriteMaterial
          map={glowMap}
          color="#ffbc5e"
          transparent
          opacity={0.52}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

interface FireplaceProps {
  textures: CabinTextureBundle;
  isLite: boolean;
  fireplaceLevel?: 'normal' | 'bright';
}

/**
 * Left-zone Vintage Stone Fireplace with Open Blazing Fire, Feathery Pine & Berry Mantel Garland,
 * 4 Distinct Knitted/Plaid Stockings, Gilded Winter Oil Painting,
 * Smoothly Sculpted Cognac Leather Wingback Armchair with Curved Cable-Knit Throw & Plump Tartan Pillow,
 * and Foreground Round Side Table with Books, Votive & Porcelain Hot Cocoa Teacup.
 */
export function Fireplace({
  textures,
  isLite,
  fireplaceLevel = 'normal',
}: FireplaceProps) {
  const stockingGeo = useMemo(() => createStockingGeometry(), []);
  const throwGeo = useMemo(() => createDrapedKnitThrowGeometry(), []);
  const pillowGeo = useMemo(() => createPlumpPillowGeometry(), []);
  const garlandSprigsRef = useRef<THREE.InstancedMesh | null>(null);
  const flameGroupRef = useRef<THREE.Group | null>(null);
  const fireGlowRef = useRef<THREE.Sprite | null>(null);
  const embersRef = useRef<THREE.Points | null>(null);

  // Feathery evergreen sprigs draping lushly across the mantel shelf & cascading softly down both sides
  const mantelGarlandData = useMemo(() => {
    const rand = mulberry32(6401);
    const sprigs: { pos: THREE.Vector3; rot: THREE.Euler; scale: number; color: THREE.Color }[] = [];
    const lightPositions: number[] = [];

    const count = isLite ? 38 : 74;
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      const z = -1.24 + f * 2.48;
      // Graceful slight swag dip along front edge + deeper cascade at far left/right ends
      const endDrop = Math.pow(Math.max(0, Math.abs(f - 0.5) * 2 - 0.8), 1.6) * 1.1;
      const y = 1.94 - Math.sin(f * Math.PI) * 0.04 - endDrop * 0.36 + (rand() - 0.5) * 0.05;
      const x = 0.44 + (rand() - 0.5) * 0.09;

      sprigs.push({
        pos: new THREE.Vector3(x, y, z),
        rot: new THREE.Euler(
          (rand() - 0.5) * 1.3 + (f < 0.12 ? 0.8 : f > 0.88 ? -0.8 : 0),
          Math.PI / 2 + (rand() - 0.5) * 0.9,
          (rand() - 0.5) * 1.1
        ),
        scale: 0.24 + rand() * 0.14,
        color: new THREE.Color().setRGB(
          0.52 + rand() * 0.26,
          0.66 + rand() * 0.22,
          0.46 + rand() * 0.16
        ),
      });

      if (i % 3 === 0) {
        lightPositions.push(x + 0.06, y + 0.01, z);
      }
    }

    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lightPositions, 3));
    return { sprigs, lightGeo };
  }, [isLite]);

  const emberGeo = useMemo(() => {
    const count = isLite ? 18 : 38;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 0.24;
      arr[i * 3 + 1] = Math.random() * 0.68;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 0.62;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return g;
  }, [isLite]);

  useEffect(() => {
    if (garlandSprigsRef.current) {
      const dummy = new THREE.Object3D();
      mantelGarlandData.sprigs.forEach((s, i) => {
        dummy.position.copy(s.pos);
        dummy.rotation.copy(s.rot);
        dummy.scale.set(s.scale, s.scale * 1.15, s.scale);
        dummy.updateMatrix();
        garlandSprigsRef.current!.setMatrixAt(i, dummy.matrix);
        garlandSprigsRef.current!.setColorAt(i, s.color);
      });
      garlandSprigsRef.current.instanceMatrix.needsUpdate = true;
      if (garlandSprigsRef.current.instanceColor) {
        garlandSprigsRef.current.instanceColor.needsUpdate = true;
      }
    }
    return () => {
      stockingGeo.dispose();
      throwGeo.dispose();
      pillowGeo.dispose();
      mantelGarlandData.lightGeo.dispose();
      emberGeo.dispose();
    };
  }, [mantelGarlandData, stockingGeo, throwGeo, pillowGeo, emberGeo]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const boost = fireplaceLevel === 'bright' ? 1.24 : 1.0;

    if (flameGroupRef.current) {
      flameGroupRef.current.children.forEach((child, idx) => {
        const sY =
          (0.88 +
            0.22 * Math.sin(t * (7.2 + idx * 1.9) + idx * 2.1) +
            0.09 * Math.sin(t * 14.3 + idx)) *
          boost;
        const sXZ = 0.92 + 0.1 * Math.cos(t * (5.8 + idx * 1.4) + idx);
        child.scale.set(sXZ, sY, sXZ);
        child.rotation.z = Math.sin(t * (4.5 + idx) + idx) * 0.09;
      });
    }

    if (fireGlowRef.current) {
      const mat = fireGlowRef.current.material as THREE.SpriteMaterial;
      mat.opacity = (0.68 + 0.14 * Math.sin(t * 8.4) + 0.06 * Math.cos(t * 15.2)) * Math.min(1.15, boost);
    }

    if (embersRef.current) {
      const pos = embersRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * (0.3 + (i % 4) * 0.08) * boost;
        let z = pos.getZ(i) + Math.sin(t * 3.1 + i) * dt * 0.08;
        if (y > 0.85) {
          y = 0.04;
          z = ((i % 7) - 3) * 0.09;
        }
        pos.setY(i, y);
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }
  });

  const stoneMatProps = {
    map: textures.stoneHearth.map,
    bumpMap: textures.stoneHearth.bumpMap,
    bumpScale: 0.036,
    roughnessMap: textures.stoneHearth.roughnessMap,
    roughness: 0.93,
    metalness: 0.02,
  };

  const stockingPositionsZ = [-1.02, -0.52, -0.02, 0.48];

  return (
    <group name="fireplace-and-reading-nook">
      {/* =====================================================================
          STONE FIREPLACE & WOODEN MANTELPIECE (Left Wall x = -2.80)
         ===================================================================== */}
      <group position={[-2.42, 0, -0.35]} name="fireplace">
        {/* Stepped rustic fieldstone hearth slab */}
        <mesh position={[0.18, 0.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.08, 0.16, 2.52]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>

        {/* Left & Right stone piers flanking a generous open firebox */}
        <mesh position={[0, 0.96, -0.94]} castShadow receiveShadow>
          <boxGeometry args={[0.76, 1.66, 0.52]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>
        <mesh position={[0, 0.96, 0.94]} castShadow receiveShadow>
          <boxGeometry args={[0.76, 1.66, 0.52]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>

        {/* Stone header lintel spanning across firebox */}
        <mesh position={[0, 1.56, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.78, 0.46, 1.38]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>

        {/* Recessed soot-blackened firebox chamber with warm reflective backbrick */}
        <mesh position={[-0.24, 0.78, 0]}>
          <boxGeometry args={[0.12, 1.24, 1.38]} />
          <meshStandardMaterial
            color="#221712"
            emissive="#6e2809"
            emissiveIntensity={0.22}
            roughness={0.95}
          />
        </mesh>
        <mesh position={[0.02, 0.78, -0.66]}>
          <boxGeometry args={[0.64, 1.24, 0.06]} />
          <meshStandardMaterial color="#1f1612" roughness={0.95} />
        </mesh>
        <mesh position={[0.02, 0.78, 0.66]}>
          <boxGeometry args={[0.64, 1.24, 0.06]} />
          <meshStandardMaterial color="#1f1612" roughness={0.95} />
        </mesh>

        {/* Wrought-iron grate, charred glowing oak logs & prominent leaping flames (shifted slightly forward so clearly visible!) */}
        <group position={[0.12, 0.2, 0.06]}>
          {[-0.36, -0.18, 0, 0.18, 0.36].map((gz, idx) => (
            <mesh key={idx} position={[0, 0.05, gz]}>
              <boxGeometry args={[0.42, 0.022, 0.022]} />
              <meshStandardMaterial color="#1c1816" roughness={0.55} metalness={0.8} />
            </mesh>
          ))}
          <mesh position={[0.22, 0.14, -0.38]}>
            <cylinderGeometry args={[0.015, 0.018, 0.28, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.48} metalness={0.82} />
          </mesh>
          <mesh position={[0.22, 0.14, 0.38]}>
            <cylinderGeometry args={[0.015, 0.018, 0.28, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.48} metalness={0.82} />
          </mesh>
          <mesh position={[0.22, 0.28, -0.38]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.44} metalness={0.85} />
          </mesh>
          <mesh position={[0.22, 0.28, 0.38]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.44} metalness={0.85} />
          </mesh>

          {/* Stacked burning oak logs */}
          <mesh position={[-0.02, 0.12, -0.09]} rotation={[Math.PI / 2, 0.12, 0.24]}>
            <cylinderGeometry args={[0.072, 0.08, 0.72, 10]} />
            <meshStandardMaterial
              color="#2d1b12"
              emissive="#e45814"
              emissiveIntensity={0.62}
              roughness={0.92}
            />
          </mesh>
          <mesh position={[0.08, 0.11, 0.11]} rotation={[Math.PI / 2, -0.18, -0.16]}>
            <cylinderGeometry args={[0.064, 0.072, 0.66, 10]} />
            <meshStandardMaterial
              color="#2a1911"
              emissive="#f26b1b"
              emissiveIntensity={0.7}
              roughness={0.92}
            />
          </mesh>
          <mesh position={[0.03, 0.2, 0.02]} rotation={[Math.PI / 2 - 0.16, 0.28, 0.48]}>
            <cylinderGeometry args={[0.056, 0.062, 0.6, 10]} />
            <meshStandardMaterial
              color="#341f14"
              emissive="#f67a22"
              emissiveIntensity={0.65}
              roughness={0.9}
            />
          </mesh>

          {/* Bright glowing coal & ember bed */}
          <mesh position={[0.02, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.42, 16]} />
            <meshBasicMaterial color="#ff7e26" toneMapped={false} />
          </mesh>

          {/* Prominent warm radial hearth glow sprite illuminating the firebox */}
          <sprite ref={fireGlowRef} position={[0.08, 0.38, 0.02]} scale={[1.25, 1.15, 1]}>
            <spriteMaterial
              map={textures.softGlowMap}
              color="#ff9938"
              transparent
              opacity={0.72}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>

          {/* Painterly multi-layered organic flickering wood fire (replaces hard geometric cones!) */}
          <group ref={flameGroupRef} position={[0.04, 0.24, 0.02]}>
            <mesh position={[0, 0.28, 0]} rotation={[0, Math.PI / 2 - 0.12, 0]}>
              <planeGeometry args={[0.68, 0.84]} />
              <meshBasicMaterial
                map={textures.flameSpriteMap}
                transparent
                opacity={0.94}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[-0.03, 0.24, -0.14]} rotation={[0, Math.PI / 2 + 0.34, 0.08]}>
              <planeGeometry args={[0.52, 0.66]} />
              <meshBasicMaterial
                map={textures.flameSpriteMap}
                color="#ffa54a"
                transparent
                opacity={0.82}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0.03, 0.22, 0.14]} rotation={[0, Math.PI / 2 - 0.38, -0.06]}>
              <planeGeometry args={[0.5, 0.62]} />
              <meshBasicMaterial
                map={textures.flameSpriteMap}
                color="#ffc26a"
                transparent
                opacity={0.82}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
          </group>

          {/* Soft rising glowing fire sparks */}
          <points ref={embersRef} geometry={emberGeo} position={[0.06, 0.18, 0]}>
            <pointsMaterial
              map={textures.softGlowMap}
              color="#ffc366"
              size={0.055}
              sizeAttenuation
              transparent
              opacity={0.9}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </points>
        </group>

        {/* Thick carved warm walnut mantelpiece shelf + decorative corbels */}
        <mesh position={[0.1, 1.85, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.94, 0.14, 2.62]} />
          <meshStandardMaterial
            map={textures.furnitureWood.map}
            bumpMap={textures.furnitureWood.bumpMap}
            bumpScale={0.015}
            color="#72482e"
            roughness={0.56}
          />
        </mesh>
        <mesh position={[0.06, 1.76, 0]}>
          <boxGeometry args={[0.84, 0.06, 2.46]} />
          <meshStandardMaterial color="#553420" roughness={0.62} />
        </mesh>
        {[-0.98, 0.98].map((cz, idx) => (
          <mesh key={idx} position={[0.4, 1.68, cz]}>
            <boxGeometry args={[0.16, 0.22, 0.14]} />
            <meshStandardMaterial color="#583723" roughness={0.62} />
          </mesh>
        ))}

        {/* LUSH FEATHERY EVERGREEN PINE MANTEL GARLAND + RED BERRIES + WARM FAIRY LIGHTS */}
        <instancedMesh
          ref={garlandSprigsRef}
          args={[undefined, undefined, mantelGarlandData.sprigs.length]}
        >
          <planeGeometry args={[1, 1]} />
          <meshStandardMaterial
            map={textures.pineNeedleMap}
            color="#ffffff"
            alphaTest={0.34}
            side={THREE.DoubleSide}
            roughness={0.86}
          />
        </instancedMesh>
        {/* Crimson winter berry clusters nestled into pine garland */}
        {[-0.96, -0.62, -0.26, 0.12, 0.48, 0.84, 1.12].map((bz, idx) => (
          <group key={idx} position={[0.5, 1.94 - Math.abs(bz) * 0.04, bz]}>
            <mesh>
              <sphereGeometry args={[0.022, 7, 7]} />
              <meshStandardMaterial color="#961c28" roughness={0.28} />
            </mesh>
            <mesh position={[0.012, 0.018, 0.024]}>
              <sphereGeometry args={[0.018, 7, 7]} />
              <meshStandardMaterial color="#7d1621" roughness={0.3} />
            </mesh>
            <mesh position={[-0.01, -0.014, -0.022]}>
              <sphereGeometry args={[0.018, 7, 7]} />
              <meshStandardMaterial color="#a4202d" roughness={0.28} />
            </mesh>
          </group>
        ))}
        {/* Twinkling warm golden fairy lights woven through mantel garland */}
        <points geometry={mantelGarlandData.lightGeo}>
          <pointsMaterial
            map={textures.softGlowMap}
            color="#ffda8e"
            size={0.14}
            sizeAttenuation
            transparent
            opacity={0.86}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </points>

        {/* Mantelpiece candles & votives with soft radial golden glow */}
        <TaperCandle position={[0.2, 1.92, -0.82]} height={0.22} phase={0.3} glowMap={textures.softGlowMap} />
        <TaperCandle position={[0.24, 1.92, -0.66]} height={0.28} phase={1.4} glowMap={textures.softGlowMap} />
        <VotiveCandle position={[0.32, 1.92, -0.44]} scale={0.95} phase={2.1} glowMap={textures.softGlowMap} />
        <VotiveCandle position={[0.32, 1.92, 0.56]} scale={0.92} phase={0.8} glowMap={textures.softGlowMap} />
        <TaperCandle position={[0.22, 1.92, 0.76]} height={0.24} phase={2.7} glowMap={textures.softGlowMap} />
        <TaperCandle position={[0.18, 1.92, 0.92]} height={0.19} phase={3.6} glowMap={textures.softGlowMap} />

        {/* Small row of vintage books on far-front mantel end */}
        <group position={[0.18, 2.04, 1.1]}>
          {[0, 0.05, 0.1].map((dz, i) => (
            <mesh key={i} position={[0, 0, dz]}>
              <boxGeometry args={[0.16, 0.23 - i * 0.015, 0.042]} />
              <meshStandardMaterial
                color={i === 0 ? '#68202a' : i === 1 ? '#4a3122' : '#243e2f'}
                roughness={0.76}
              />
            </mesh>
          ))}
        </group>

        {/* 4 Distinct Hanging Vintage Christmas Stockings */}
        {stockingPositionsZ.map((sz, idx) => (
          <group
            key={idx}
            position={[0.5, 1.48, sz]}
            rotation={[0, Math.PI / 2 - 0.16, 0.04 * (idx % 2 === 0 ? 1 : -1)]}
            name={`stocking-${idx + 1}`}
          >
            <mesh position={[0, 0.31, 0]}>
              <torusGeometry args={[0.022, 0.005, 6, 12]} />
              <meshStandardMaterial color="#cfa862" metalness={0.85} roughness={0.25} />
            </mesh>
            <mesh geometry={stockingGeo} castShadow>
              <meshStandardMaterial
                map={textures.stockingMaps[idx]}
                roughness={0.94}
                metalness={0.0}
              />
            </mesh>
          </group>
        ))}

        {/* Ornate Gilded Framed Winter Cabin Oil Painting above Mantel */}
        <group position={[-0.28, 2.74, 0.04]} rotation={[0, Math.PI / 2, 0]}>
          <RoundedBox args={[1.3, 0.96, 0.068]} radius={0.025} smoothness={3} castShadow>
            <meshStandardMaterial color="#aa8448" metalness={0.74} roughness={0.32} />
          </RoundedBox>
          <mesh position={[0, 0, 0.024]}>
            <boxGeometry args={[1.14, 0.8, 0.036]} />
            <meshStandardMaterial color="#5c4224" metalness={0.55} roughness={0.42} />
          </mesh>
          <mesh position={[0, 0, 0.044]}>
            <planeGeometry args={[1.08, 0.74]} />
            <meshStandardMaterial map={textures.oilPaintingMap} roughness={0.54} metalness={0.04} />
          </mesh>
          <mesh position={[0, 0.49, 0.03]}>
            <sphereGeometry args={[0.052, 10, 8]} />
            <meshStandardMaterial color="#c49e58" metalness={0.8} roughness={0.26} />
          </mesh>
        </group>
      </group>

      {/* =====================================================================
          FOREGROUND-LEFT SCULPTED COGNAC LEATHER WINGBACK ARMCHAIR
          (Positioned cleanly left-foreground so roaring fireplace stays completely visible!)
         ===================================================================== */}
      <group
        position={[-2.16, 0, 2.12]}
        rotation={[0, 0.82, 0]}
        scale={0.88}
        name="leather-armchair"
      >
        {[
          [-0.36, 0.14, -0.34],
          [0.36, 0.14, -0.34],
          [-0.36, 0.14, 0.34],
          [0.36, 0.14, 0.34],
        ].map(([lx, ly, lz], i) => (
          <mesh key={i} position={[lx, ly, lz]} castShadow>
            <cylinderGeometry args={[0.034, 0.022, 0.28, 10]} />
            <meshStandardMaterial color="#341f14" roughness={0.5} />
          </mesh>
        ))}

        {/* Softly beveled upholstered seat deck & plump seat cushion */}
        <RoundedBox args={[0.88, 0.22, 0.84]} radius={0.05} smoothness={4} position={[0, 0.38, 0]} castShadow receiveShadow>
          <meshStandardMaterial
            color="#582b18"
            bumpMap={textures.leatherBump}
            bumpScale={0.009}
            roughness={0.42}
            metalness={0.08}
          />
        </RoundedBox>
        <RoundedBox args={[0.76, 0.17, 0.76]} radius={0.065} smoothness={4} position={[0, 0.53, 0.04]} castShadow receiveShadow>
          <meshStandardMaterial
            color="#6e361e"
            bumpMap={textures.leatherBump}
            bumpScale={0.009}
            roughness={0.36}
            metalness={0.08}
          />
        </RoundedBox>

        {/* Rounded upholstered wingback backrest */}
        <RoundedBox
          args={[0.86, 0.94, 0.22]}
          radius={0.085}
          smoothness={4}
          position={[0, 0.96, -0.36]}
          rotation={[-0.14, 0, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color="#622f1a"
            bumpMap={textures.leatherBump}
            bumpScale={0.009}
            roughness={0.38}
            metalness={0.08}
          />
        </RoundedBox>

        {/* Smoothly contoured curved side wings & rolled armrests */}
        {[-1, 1].map((side) => (
          <group key={side}>
            <RoundedBox
              args={[0.14, 0.64, 0.36]}
              radius={0.055}
              smoothness={4}
              position={[side * 0.42, 1.04, -0.18]}
              rotation={[0, -side * 0.2, 0]}
              castShadow
            >
              <meshStandardMaterial
                color="#5f2e1a"
                bumpMap={textures.leatherBump}
                bumpScale={0.009}
                roughness={0.38}
              />
            </RoundedBox>
            <RoundedBox
              args={[0.17, 0.34, 0.76]}
              radius={0.05}
              smoothness={4}
              position={[side * 0.42, 0.61, 0.05]}
              castShadow
            >
              <meshStandardMaterial
                color="#5c2c18"
                bumpMap={textures.leatherBump}
                bumpScale={0.008}
                roughness={0.4}
              />
            </RoundedBox>
            <mesh position={[side * 0.44, 0.78, 0.06]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <capsuleGeometry args={[0.095, 0.62, 8, 14]} />
              <meshStandardMaterial
                color="#70381f"
                bumpMap={textures.leatherBump}
                bumpScale={0.008}
                roughness={0.34}
              />
            </mesh>
          </group>
        ))}

        {/* Plump sculpted tartan plaid throw pillow */}
        <mesh
          geometry={pillowGeo}
          position={[-0.08, 0.78, -0.06]}
          rotation={[-0.24, 0.28, -0.14]}
          castShadow
        >
          <meshStandardMaterial
            map={textures.tartanMap}
            bumpMap={textures.tartanBump}
            bumpScale={0.014}
            roughness={0.92}
          />
        </mesh>

        {/* Smoothly draped curved chunky cream cable-knit blanket (ZERO sharp box edges!) */}
        <mesh geometry={throwGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={textures.cableKnitMap}
            bumpMap={textures.cableKnitBump}
            bumpScale={0.028}
            roughness={0.96}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* FOREGROUND-LEFT ROUND WALNUT SIDE TABLE WITH BOOKS, VOTIVE & TEACUP */}
      <group position={[-1.88, 0, 2.84]} name="side-table">
        <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.36, 0.34, 0.04, 24]} />
          <meshStandardMaterial
            map={textures.furnitureWood.map}
            color="#684129"
            roughness={0.4}
            metalness={0.06}
          />
        </mesh>
        <mesh position={[0, 0.28, 0]} castShadow>
          <cylinderGeometry args={[0.042, 0.055, 0.52, 12]} />
          <meshStandardMaterial color="#4a2c1c" roughness={0.48} />
        </mesh>
        {[0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((ang, i) => (
          <mesh
            key={i}
            position={[Math.cos(ang) * 0.14, 0.07, Math.sin(ang) * 0.14]}
            rotation={[0, -ang, 0.35]}
          >
            <boxGeometry args={[0.28, 0.036, 0.042]} />
            <meshStandardMaterial color="#422719" roughness={0.52} />
          </mesh>
        ))}

        {/* Stack of 3 vintage books */}
        <group position={[-0.14, 0.58, 0.04]} rotation={[0, 0.32, 0]}>
          <mesh position={[0, 0.022, 0]}>
            <boxGeometry args={[0.24, 0.044, 0.17]} />
            <meshStandardMaterial color="#4f2d1e" roughness={0.78} />
          </mesh>
          <mesh position={[0.01, 0.062, -0.01]} rotation={[0, -0.08, 0]}>
            <boxGeometry args={[0.22, 0.038, 0.16]} />
            <meshStandardMaterial color="#66202c" roughness={0.76} />
          </mesh>
          <mesh position={[-0.01, 0.098, 0.005]} rotation={[0, 0.1, 0]}>
            <boxGeometry args={[0.2, 0.034, 0.15]} />
            <meshStandardMaterial color="#253f2f" roughness={0.78} />
          </mesh>
        </group>

        <VotiveCandle position={[0.02, 0.58, 0.14]} scale={0.95} phase={1.7} glowMap={textures.softGlowMap} />

        {/* Painted porcelain winter teacup & saucer with hot cocoa */}
        <group position={[0.14, 0.58, -0.04]}>
          <mesh position={[0, 0.008, 0]}>
            <cylinderGeometry args={[0.084, 0.056, 0.015, 16]} />
            <meshStandardMaterial color="#efe4cf" roughness={0.22} metalness={0.05} />
          </mesh>
          <mesh position={[0, 0.056, 0]}>
            <cylinderGeometry args={[0.055, 0.042, 0.088, 16]} />
            <meshStandardMaterial color="#f2e8d4" roughness={0.2} metalness={0.04} />
          </mesh>
          <mesh position={[0, 0.098, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.054, 0.003, 6, 18]} />
            <meshStandardMaterial color="#cfa862" metalness={0.85} roughness={0.22} />
          </mesh>
          <mesh position={[0, 0.088, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.048, 14]} />
            <meshStandardMaterial color="#4c2918" roughness={0.24} />
          </mesh>
          <mesh position={[0.058, 0.056, 0]}>
            <torusGeometry args={[0.024, 0.006, 6, 12, Math.PI * 1.4]} />
            <meshStandardMaterial color="#efe4cf" roughness={0.22} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
