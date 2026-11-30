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

/**
 * Generates a plush pleated deep forest-green velvet curtain gathered gracefully by a gold cord.
 */
function createDrapedCurtainGeometry(): THREE.BufferGeometry {
  const segX = 22;
  const segY = 28;
  const width = 1.08;
  const height = 2.98;
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = (x + width * 0.5) / width;
    const v = (y + height * 0.5) / height;

    const tieDist = Math.abs(v - 0.36);
    const pinch = Math.exp(-tieDist * tieDist * 14.0);

    const sweptX = x - u * pinch * 0.44 - u * (1 - v) * 0.08;
    const pleatDepth = 0.095 * (1 - pinch * 0.38);
    const zPleat = Math.sin(u * Math.PI * 8.0) * pleatDepth + pinch * 0.065;

    pos.setXYZ(i, sweptX, y, zPleat);
  }

  geo.computeVertexNormals();
  return geo;
}

interface SnowyWindowProps {
  textures: CabinTextureBundle;
  isLite: boolean;
  windowSnowLevel?: 'light' | 'heavy';
}

/**
 * Right-wall Winter Window with Deep Forest-Green Velvet Curtain, Delicate Frost Rim,
 * High-Detail Moonlit Snowy Forest & Distant Glowing Cottage Vista, and Animated Outdoor Snowfall.
 */
export function SnowyWindow({
  textures,
  isLite,
  windowSnowLevel = 'light',
}: SnowyWindowProps) {
  const curtainGeo = useMemo(() => createDrapedCurtainGeometry(), []);
  const snowRef = useRef<THREE.Points | null>(null);

  // Soft animated outdoor snowflakes strictly confined outside the glass (x in [3.08, 3.65])
  const snowData = useMemo(() => {
    const count = isLite ? 95 : 220;
    const rand = mulberry32(9128);
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = 3.08 + rand() * 0.65;
      positions[i * 3 + 1] = 1.2 + rand() * 2.8;
      positions[i * 3 + 2] = -1.25 + rand() * 3.0;
      speeds[i] = 0.22 + rand() * 0.32;
      phases[i] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo, speeds, phases };
  }, [isLite]);

  useEffect(() => {
    return () => {
      curtainGeo.dispose();
      snowData.geo.dispose();
    };
  }, [curtainGeo, snowData.geo]);

  useFrame((state, rawDelta) => {
    if (!snowRef.current) return;
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const mult = windowSnowLevel === 'heavy' ? 1.65 : 1.0;
    const pos = snowRef.current.geometry.attributes.position as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) - snowData.speeds[i] * mult * dt;
      let z = pos.getZ(i) + Math.sin(t * 0.8 + snowData.phases[i]) * dt * 0.12;
      if (y < 1.18) {
        y = 4.02;
        z = -1.25 + ((i * 0.31) % 3.0);
      }
      pos.setY(i, y);
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;
  });

  const frameWoodProps = {
    map: textures.furnitureWood.map,
    color: '#4e3120',
    roughness: 0.62,
    metalness: 0.05,
  };

  const winCenterZ = 0.25;
  const winCenterY = 2.58;

  return (
    <group name="window">
      {/* WOODEN WINDOW CASING, SILL & 3×4 MUNTIN MULLION GRID */}
      <group position={[2.88, winCenterY, winCenterZ]}>
        <mesh position={[-0.06, -1.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.28, 0.09, 2.82]} />
          <meshStandardMaterial {...frameWoodProps} />
        </mesh>
        <mesh position={[-0.02, 1.32, 0]}>
          <boxGeometry args={[0.18, 0.12, 2.82]} />
          <meshStandardMaterial {...frameWoodProps} />
        </mesh>
        <mesh position={[-0.02, 0, -1.33]}>
          <boxGeometry args={[0.18, 2.7, 0.14]} />
          <meshStandardMaterial {...frameWoodProps} />
        </mesh>
        <mesh position={[-0.02, 0, 1.33]}>
          <boxGeometry args={[0.18, 2.7, 0.14]} />
          <meshStandardMaterial {...frameWoodProps} />
        </mesh>

        {/* Vertical muntin mullions */}
        {[-0.43, 0.43].map((mz, idx) => (
          <mesh key={`vm-${idx}`} position={[0.02, 0, mz]}>
            <boxGeometry args={[0.065, 2.6, 0.048]} />
            <meshStandardMaterial {...frameWoodProps} />
          </mesh>
        ))}

        {/* Horizontal muntin bars */}
        {[-0.65, 0, 0.65].map((my, idx) => (
          <mesh key={`hm-${idx}`} position={[0.02, my, 0]}>
            <boxGeometry args={[0.065, 0.048, 2.6]} />
            <meshStandardMaterial {...frameWoodProps} />
          </mesh>
        ))}

        {/* Subtle crisp frost rim hugging only the very outer perimeter of glass */}
        <mesh position={[0.03, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[2.58, 2.58]} />
          <meshBasicMaterial
            color="#d8ecff"
            transparent
            opacity={0.2}
            alphaMap={textures.frostGlassAlpha}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* HEAVY DEEP FOREST-GREEN VELVET CURTAIN + GOLD BRAIDED TIEBACK */}
      <group position={[2.68, 2.55, -1.04]}>
        <mesh position={[0, 1.44, 1.34]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 3.1, 10]} />
          <meshStandardMaterial color="#c49e5a" metalness={0.86} roughness={0.24} />
        </mesh>
        <mesh position={[0, 1.44, -0.22]}>
          <sphereGeometry args={[0.045, 10, 10]} />
          <meshStandardMaterial color="#cfa862" metalness={0.86} roughness={0.22} />
        </mesh>

        <mesh
          geometry={curtainGeo}
          position={[0.04, -0.06, 0.1]}
          rotation={[0, -Math.PI / 2, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color="#1c4734"
            bumpMap={textures.velvetBump}
            bumpScale={0.01}
            roughness={0.76}
            metalness={0.08}
            side={THREE.DoubleSide}
          />
        </mesh>

        <mesh position={[-0.04, -0.48, -0.14]} rotation={[0.42, 0.25, 0.1]}>
          <torusGeometry args={[0.17, 0.018, 8, 20, Math.PI * 1.15]} />
          <meshStandardMaterial color="#cfa862" metalness={0.58} roughness={0.38} />
        </mesh>
        <mesh position={[-0.05, -0.68, -0.02]}>
          <coneGeometry args={[0.032, 0.14, 8]} />
          <meshStandardMaterial color="#c49e58" metalness={0.48} roughness={0.45} />
        </mesh>
      </group>

      {/* OUTDOOR MOONLIT WINTER NIGHT VISTA (Strictly outside glass x > 3.0) */}
      <group name="outdoor-winter-scene">
        {/* Snow-laden outdoor sill ledge */}
        <mesh position={[3.14, 1.24, winCenterZ]}>
          <boxGeometry args={[0.38, 0.09, 2.75]} />
          <meshStandardMaterial color="#bad0e8" roughness={0.88} />
        </mesh>

        {/* Richly painted 1024px sapphire winter moon, feathered snow pines & glowing distant cabin */}
        <mesh position={[3.32, 2.62, -0.32]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[3.45, 3.1]} />
          <meshBasicMaterial map={textures.winterNightBackdrop} toneMapped={false} />
        </mesh>

        {/* Soft feathery falling outdoor snowflakes (soft radial sprites, NEVER square pixels!) */}
        <points ref={snowRef} geometry={snowData.geo}>
          <pointsMaterial
            map={textures.softGlowMap}
            color="#e8f3ff"
            size={windowSnowLevel === 'heavy' ? 0.085 : 0.062}
            sizeAttenuation
            transparent
            opacity={windowSnowLevel === 'heavy' ? 0.88 : 0.72}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </points>
      </group>
    </group>
  );
}
