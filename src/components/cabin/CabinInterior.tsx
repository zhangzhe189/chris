import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { CabinTextureBundle } from './cabinTextures';
import { resolveVintageTextureUrl } from './vintageAssets';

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
 * Subtle baked interior Ambient Occlusion contact-shadow texture for perimeter baseboards & furniture bases.
 */
function createRoomPerimeterAoTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft darkening along all 4 wall-floor edges (real architectural GI corner shadow)
  const gTop = ctx.createLinearGradient(0, 0, 0, size * 0.18);
  gTop.addColorStop(0, 'rgba(8, 4, 2, 0.72)');
  gTop.addColorStop(1, 'rgba(8, 4, 2, 0)');
  ctx.fillStyle = gTop;
  ctx.fillRect(0, 0, size, size * 0.18);

  const gLeft = ctx.createLinearGradient(0, 0, size * 0.18, 0);
  gLeft.addColorStop(0, 'rgba(8, 4, 2, 0.68)');
  gLeft.addColorStop(1, 'rgba(8, 4, 2, 0)');
  ctx.fillStyle = gLeft;
  ctx.fillRect(0, 0, size * 0.18, size);

  const gRight = ctx.createLinearGradient(size, 0, size * 0.82, 0);
  gRight.addColorStop(0, 'rgba(8, 4, 2, 0.68)');
  gRight.addColorStop(1, 'rgba(8, 4, 2, 0)');
  ctx.fillStyle = gRight;
  ctx.fillRect(size * 0.82, 0, size * 0.18, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface CabinInteriorProps {
  textures: CabinTextureBundle;
  isLite: boolean;
}

/**
 * European Vintage Timber Cabin Architectural Shell (Upgraded with Poly Haven CC0 Photographic PBR):
 * - Authentic photographic weathered dark walnut planks (`dark_wooden_planks` CC0)
 * - Authentic aged hardwood floorboards (`old_wood_floor` CC0)
 * - Soft architectural baseboard/wall-corner AO contact shadows
 * - Antique crimson/emerald/gold Persian hearth rug + exposed ceiling rafters & diagonal brace
 * - Ultra-subtle warm indoor dust motes (NO indoor snow, NO starfield backdrop)
 */
export function CabinInterior({ textures, isLite }: CabinInteriorProps) {
  const dustRef = useRef<THREE.Points | null>(null);

  const [wallDiff, wallNor, wallRough, floorDiff, floorNor, floorRough] = useTexture([
    resolveVintageTextureUrl('wall_wood_diff.webp'),
    resolveVintageTextureUrl('wall_wood_nor.webp'),
    resolveVintageTextureUrl('wall_wood_rough.webp'),
    resolveVintageTextureUrl('floor_wood_diff.webp'),
    resolveVintageTextureUrl('floor_wood_nor.webp'),
    resolveVintageTextureUrl('floor_wood_rough.webp'),
  ]);

  // Configure realistic world-scale tiling & proper linear vs sRGB color spaces
  useEffect(() => {
    const aniso = isLite ? 1 : 4;
    for (const t of [wallDiff, wallNor, wallRough]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(3.2, 2.0);
      t.anisotropy = aniso;
      t.colorSpace = t === wallDiff ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
    }
    for (const t of [floorDiff, floorNor, floorRough]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(3.0, 4.4);
      t.anisotropy = aniso;
      t.colorSpace = t === floorDiff ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
    }
  }, [wallDiff, wallNor, wallRough, floorDiff, floorNor, floorRough, isLite]);

  const wallNormalScale = useMemo(() => new THREE.Vector2(1.15, 1.15), []);
  const floorNormalScale = useMemo(() => new THREE.Vector2(0.95, 0.95), []);
  const roomAoMap = useMemo(() => createRoomPerimeterAoTexture(), []);

  useEffect(() => {
    return () => {
      roomAoMap.dispose();
    };
  }, [roomAoMap]);

  const dustGeo = useMemo(() => {
    const count = isLite ? 36 : 85;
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

  useEffect(() => {
    return () => {
      dustGeo.dispose();
    };
  }, [dustGeo]);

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

  // Rich warm dark-walnut photographic PBR timber walls (no synthetic stripe repetition!)
  const wallMatProps = {
    map: wallDiff,
    normalMap: wallNor,
    normalScale: wallNormalScale,
    roughnessMap: wallRough,
    color: '#8f6951',
    roughness: 0.92,
    metalness: 0.02,
  };

  return (
    <group name="cabin-interior">
      {/* Photographic CC0 aged hardwood plank floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.05, 0, 2.2]} receiveShadow>
        <planeGeometry args={[6.4, 10.4]} />
        <meshStandardMaterial
          map={floorDiff}
          normalMap={floorNor}
          normalScale={floorNormalScale}
          roughnessMap={floorRough}
          color="#a88062"
          roughness={0.72}
          metalness={0.04}
        />
      </mesh>

      {/* Architectural room-perimeter Ambient Occlusion floor contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.05, 0.003, 1.2]}>
        <planeGeometry args={[5.9, 8.2]} />
        <meshBasicMaterial map={roomAoMap} transparent opacity={0.72} depthWrite={false} />
      </mesh>

      {/* Vintage crimson & forest-emerald Persian hearth rug + subtle edge drop shadow */}
      <group position={[-0.04, 0.009, 0.62]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.003, 0]}>
          <planeGeometry args={[4.3, 3.4]} />
          <meshBasicMaterial color="#0b0503" transparent opacity={0.38} depthWrite={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[4.15, 3.25]} />
          <meshStandardMaterial
            map={textures.persianRugMap}
            bumpMap={textures.persianRugBump}
            bumpScale={0.014}
            roughness={0.95}
            metalness={0.0}
          />
        </mesh>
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

      {/* Molded wainscoting rail & baseboards */}
      <mesh position={[0.05, 0.1, -2.71]}>
        <boxGeometry args={[6.1, 0.2, 0.07]} />
        <meshStandardMaterial color="#2a1a12" roughness={0.76} />
      </mesh>
      <mesh position={[-1.4, 1.02, -2.72]}>
        <boxGeometry args={[2.8, 0.06, 0.05]} />
        <meshStandardMaterial color="#2e1d14" roughness={0.74} />
      </mesh>

      {/* Left timber plank wall (x = -2.80) */}
      <mesh position={[-2.8, 2.15, 2.2]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[10.2, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[-2.76, 0.1, 2.2]}>
        <boxGeometry args={[0.07, 0.2, 10.0]} />
        <meshStandardMaterial color="#2a1a12" roughness={0.76} />
      </mesh>

      {/* Right timber wall (x = +2.90) with true architectural window cutout */}
      <mesh position={[2.9, 2.15, -1.95]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[1.8, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[2.9, 2.15, 4.375]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[5.65, 4.4]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[2.9, 0.64, 0.25]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[2.6, 1.28]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[2.9, 4.115, 0.25]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[2.6, 0.47]} />
        <meshStandardMaterial {...wallMatProps} />
      </mesh>
      <mesh position={[2.86, 0.1, 2.2]}>
        <boxGeometry args={[0.07, 0.2, 10.0]} />
        <meshStandardMaterial color="#2a1a12" roughness={0.76} />
      </mesh>

      {/* Behind-camera safety wall */}
      <mesh position={[0.05, 2.15, 7.6]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[6.4, 4.4]} />
        <meshStandardMaterial color="#20130d" roughness={0.92} />
      </mesh>

      {/* Dark timber ceiling & exposed heavy structural walnut ceiling beams */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0.05, 4.25, 2.2]}>
        <planeGeometry args={[6.4, 10.8]} />
        <meshStandardMaterial color="#22140e" roughness={0.9} />
      </mesh>
      {[-2.35, -0.85, 0.65, 2.15].map((bx, i) => (
        <mesh key={i} position={[bx, 4.06, 1.5]}>
          <boxGeometry args={[0.2, 0.28, 9.6]} />
          <meshStandardMaterial map={wallDiff} normalMap={wallNor} roughness={0.84} color="#684530" />
        </mesh>
      ))}
      <mesh position={[0.05, 4.0, -2.52]}>
        <boxGeometry args={[5.9, 0.32, 0.28]} />
        <meshStandardMaterial map={wallDiff} normalMap={wallNor} roughness={0.84} color="#5e3e2b" />
      </mesh>
      {/* Signature diagonal corner timber knee-brace */}
      <mesh position={[-1.65, 3.68, -2.42]} rotation={[0, 0, 0.72]}>
        <boxGeometry args={[0.16, 1.05, 0.18]} />
        <meshStandardMaterial map={wallDiff} normalMap={wallNor} roughness={0.82} color="#66432e" />
      </mesh>
      <mesh position={[-2.62, 2.1, -2.58]}>
        <boxGeometry args={[0.24, 4.2, 0.24]} />
        <meshStandardMaterial map={wallDiff} normalMap={wallNor} roughness={0.86} color="#523524" />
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
          map={textures.softGlowMap}
          color="#f6dbb0"
          size={isLite ? 0.042 : 0.034}
          sizeAttenuation
          transparent
          opacity={0.32}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
