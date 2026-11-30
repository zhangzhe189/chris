import { useMemo, useRef } from 'react';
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

interface CabinInteriorProps {
  textures: CabinTextureBundle;
  isLite: boolean;
}

/**
 * Cozy European timber cabin architectural shell:
 * - Dark walnut plank walls with architectural window cutout on the right wall
 * - Exposed dark-wood ceiling beams & diagonal corner knee-brace
 * - Warm hardwood plank floor + intricate crimson/emerald/gold Persian hearth rug
 * - Small framed botanical pine etching on back-left wall
 * - Ultra-subtle indoor warm dust motes catching firelight (NO indoor snow, NO starfield)
 */
export function CabinInterior({ textures, isLite }: CabinInteriorProps) {
  const dustRef = useRef<THREE.Points | null>(null);

  const dustGeo = useMemo(() => {
    const count = isLite ? 38 : 90;
    const rand = mulberry32(5512);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 4.8;
      positions[i * 3 + 1] = 0.45 + rand() * 3.1;
      positions[i * 3 + 2] = -2.1 + rand() * 4.8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [isLite]);

  useFrame((state, rawDelta) => {
    if (!dustRef.current) return;
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const pos = dustRef.current.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + dt * (0.018 + (i % 5) * 0.004);
      const x = pos.getX(i) + Math.sin(t * 0.35 + i * 1.7) * dt * 0.012;
      if (y > 3.65) y = 0.45;
      pos.setXY(i, x, y);
    }
    pos.needsUpdate = true;
  });

  const wallMatProps = {
    map: textures.walnutWall.map,
    bumpMap: textures.walnutWall.bumpMap,
    bumpScale: 0.018,
    roughnessMap: textures.walnutWall.roughnessMap,
    roughness: 0.88,
    metalness: 0.03,
  };

  return (
    <group name="cabin-interior">
      {/* Warm satin hardwood floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.05, 0, 2.2]} receiveShadow>
        <planeGeometry args={[6.4, 10.4]} />
        <meshStandardMaterial
          map={textures.hardwoodFloor.map}
          bumpMap={textures.hardwoodFloor.bumpMap}
          bumpScale={0.014}
          roughnessMap={textures.hardwoodFloor.roughnessMap}
          roughness={0.62}
          metalness={0.05}
        />
      </mesh>

      {/* Vintage crimson & forest-emerald Persian hearth rug */}
      <group position={[-0.04, 0.009, 0.62]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[4.15, 3.25]} />
          <meshStandardMaterial
            map={textures.persianRugMap}
            bumpMap={textures.persianRugBump}
            bumpScale={0.012}
            roughness={0.94}
            metalness={0.0}
          />
        </mesh>
        {/* Subtle braided cream rug fringe trims on left/right edges */}
        <mesh position={[-2.1, -0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.065, 3.22]} />
          <meshStandardMaterial color="#cbb999" roughness={0.95} />
        </mesh>
        <mesh position={[2.1, -0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.065, 3.22]} />
          <meshStandardMaterial color="#cbb999" roughness={0.95} />
        </mesh>
      </group>

      {/* Back timber plank wall (z = -2.75) */}
      <mesh position={[0.05, 2.15, -2.75]} receiveShadow>
        <planeGeometry args={[6.4, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>

      {/* Back-wall molded wainscoting trim & baseboard */}
      <mesh position={[0.05, 0.1, -2.71]}>
        <boxGeometry args={[6.1, 0.2, 0.07]} />
        <meshStandardMaterial color="#2a1a12" roughness={0.74} />
      </mesh>
      <mesh position={[-1.4, 1.02, -2.72]}>
        <boxGeometry args={[2.8, 0.06, 0.05]} />
        <meshStandardMaterial color="#2e1d14" roughness={0.72} />
      </mesh>

      {/* Left timber plank wall (x = -2.80) */}
      <mesh position={[-2.8, 2.15, 2.2]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[10.2, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[-2.76, 0.1, 2.2]}>
        <boxGeometry args={[0.07, 0.2, 10.0]} />
        <meshStandardMaterial color="#2a1a12" roughness={0.74} />
      </mesh>

      {/* Right timber wall (x = +2.90) built with true architectural window cutout:
          Window opening: Z in [-1.05, +1.55], Y in [1.28, 3.88] */}
      {/* Segment 1: Back section behind window (z from -2.85 to -1.05) */}
      <mesh position={[2.9, 2.15, -1.95]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[1.8, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      {/* Segment 2: Front section in front of window (z from +1.55 to +7.2) */}
      <mesh position={[2.9, 2.15, 4.375]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[5.65, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      {/* Segment 3: Wall below window sill (y from 0 to 1.28) */}
      <mesh position={[2.9, 0.64, 0.25]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[2.6, 1.28]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      {/* Segment 4: Wall header above window (y from 3.88 to 4.35) */}
      <mesh position={[2.9, 4.115, 0.25]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[2.6, 0.47]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[2.86, 0.1, 2.2]}>
        <boxGeometry args={[0.07, 0.2, 10.0]} />
        <meshStandardMaterial color="#2a1a12" roughness={0.74} />
      </mesh>

      {/* Behind-camera safety backstop wall (prevents ever seeing void) */}
      <mesh position={[0.05, 2.15, 7.1]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[6.4, 4.4]} />
        <meshStandardMaterial color="#241610" roughness={0.9} />
      </mesh>

      {/* Dark timber ceiling & exposed heavy structural ceiling beams */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0.05, 4.25, 2.2]}>
        <planeGeometry args={[6.4, 10.4]} />
        <meshStandardMaterial color="#241610" roughness={0.88} />
      </mesh>

      {/* Longitudinal ceiling rafters along Z */}
      {[-2.35, -0.85, 0.65, 2.15].map((bx, i) => (
        <mesh key={i} position={[bx, 4.06, 1.5]}>
          <boxGeometry args={[0.2, 0.28, 9.2]} />
          <meshStandardMaterial
            map={textures.furnitureWood.map}
            roughness={0.82}
            color="#4a2f20"
          />
        </mesh>
      ))}
      {/* Cross header timber beam above back wall */}
      <mesh position={[0.05, 4.0, -2.52]}>
        <boxGeometry args={[5.9, 0.32, 0.28]} />
        <meshStandardMaterial
          map={textures.furnitureWood.map}
          roughness={0.82}
          color="#462d1e"
        />
      </mesh>
      {/* Signature diagonal timber knee-brace visible upper-left behind tree (matching reference!) */}
      <mesh position={[-1.65, 3.68, -2.42]} rotation={[0, 0, 0.72]}>
        <boxGeometry args={[0.16, 1.05, 0.18]} />
        <meshStandardMaterial
          map={textures.furnitureWood.map}
          roughness={0.8}
          color="#4d3121"
        />
      </mesh>
      {/* Back-left vertical corner timber post */}
      <mesh position={[-2.62, 2.1, -2.58]}>
        <boxGeometry args={[0.24, 4.2, 0.24]} />
        <meshStandardMaterial
          map={textures.furnitureWood.map}
          roughness={0.84}
          color="#3b2519"
        />
      </mesh>

      {/* Small vintage framed botanical evergreen print on back-left wall */}
      <group position={[-1.28, 2.52, -2.71]}>
        <mesh>
          <boxGeometry args={[0.56, 0.7, 0.032]} />
          <meshStandardMaterial color="#382318" roughness={0.62} />
        </mesh>
        <mesh position={[0, 0, 0.018]}>
          <planeGeometry args={[0.45, 0.58]} />
          <meshStandardMaterial map={textures.smallTreePrintMap} roughness={0.78} />
        </mesh>
      </group>

      {/* Subtle warm indoor dust motes gently drifting in firelight */}
      <points ref={dustRef} geometry={dustGeo}>
        <pointsMaterial
          color="#f6dbb0"
          size={isLite ? 0.018 : 0.015}
          transparent
          opacity={0.34}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
