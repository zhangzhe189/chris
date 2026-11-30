import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { CabinTextureBundle } from './cabinTextures';
import { resolveVintageModelUrl, resolveVintageTextureUrl } from './vintageAssets';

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

interface SnowyWindowProps {
  textures: CabinTextureBundle;
  isLite: boolean;
  windowSnowLevel?: 'light' | 'heavy';
}

/**
 * Right-wall Winter Window (Upgraded with Blender Cloth Curtain & Cycles 3D Winter Forest Vista):
 * - Genuine Blender Cloth-Simulated heavy deep forest-green velvet curtain + gold braided tieback (`cabin_curtain.glb`)
 * - Genuine Blender Cycles 3D photorealistic moonlit winter pine forest, full moon & glowing alpine cabin (`winter_window_vista.webp`),
 *   positioned right behind the glass so default desktop view IMMEDIATELY showcases moon, snowy conifers & glowing distant cabin!
 * - Multi-depth Three.js animated soft outdoor snowflakes strictly outside the frosted glass.
 */
export function SnowyWindow({
  textures,
  isLite,
  windowSnowLevel = 'light',
}: SnowyWindowProps) {
  const snowRef = useRef<THREE.Points | null>(null);
  const curtainGltf = useGLTF(resolveVintageModelUrl('cabin_curtain.glb'));
  const [winterVista, woodDiff, woodNor] = useTexture([
    resolveVintageTextureUrl('winter_window_vista.webp'),
    resolveVintageTextureUrl('wall_wood_diff.webp'),
    resolveVintageTextureUrl('wall_wood_nor.webp'),
  ]);

  useEffect(() => {
    winterVista.colorSpace = THREE.SRGBColorSpace;
    winterVista.anisotropy = isLite ? 1 : 4;
    winterVista.needsUpdate = true;
    woodDiff.colorSpace = THREE.SRGBColorSpace;
    woodNor.colorSpace = THREE.NoColorSpace;
  }, [winterVista, woodDiff, woodNor, isLite]);

  const curtainScene = useMemo(() => {
    const c = curtainGltf.scene.clone(true);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = !isLite;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [curtainGltf, isLite]);

  // Multi-depth soft outdoor snowflakes strictly confined outside the window glass (x in [3.04, 3.24])
  const snowData = useMemo(() => {
    const count = isLite ? 95 : 240;
    const rand = mulberry32(9128);
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = 3.04 + rand() * 0.24;
      positions[i * 3 + 1] = 1.2 + rand() * 2.8;
      positions[i * 3 + 2] = -1.25 + rand() * 3.0;
      speeds[i] = 0.22 + rand() * 0.34;
      phases[i] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo, speeds, phases };
  }, [isLite]);

  useEffect(() => {
    return () => {
      snowData.geo.dispose();
    };
  }, [snowData.geo]);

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
    map: woodDiff,
    normalMap: woodNor,
    color: '#64402b',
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

        {/* Subtle crisp frost rim hugging only the outer glass perimeter */}
        <mesh position={[0.03, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[2.58, 2.58]} />
          <meshBasicMaterial
            color="#d8ecff"
            transparent
            opacity={0.18}
            alphaMap={textures.frostGlassAlpha}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* BLENDER CLOTH-SIMULATED DEEP EMERALD VELVET CURTAIN + BRASS ROD + BRAIDED GOLD TIEBACK */}
      <group position={[2.68, 1.0, -0.78]} rotation={[0, -Math.PI / 2, 0]}>
        <primitive object={curtainScene} />
      </group>

      {/* PHOTOREALISTIC CYCLES 3D MOONLIT WINTER VISTA (Aligned cleanly so default camera sees moon, snowy pines & glowing cabin!) */}
      <group name="outdoor-winter-scene">
        <mesh position={[3.14, 1.24, winCenterZ]}>
          <boxGeometry args={[0.38, 0.09, 2.75]} />
          <meshStandardMaterial color="#bad0e8" roughness={0.88} />
        </mesh>

        {/* Placed close behind glass (x = 3.28) centered at z = -0.18 so full moon & glowing cabin sit RIGHT inside visible panes! */}
        <mesh position={[3.28, 2.56, -0.18]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[2.95, 2.85]} />
          <meshBasicMaterial map={winterVista} toneMapped={false} />
        </mesh>

        {/* Soft feathery animated falling outdoor snowflakes */}
        <points ref={snowRef} geometry={snowData.geo}>
          <pointsMaterial
            map={textures.softGlowMap}
            color="#e8f3ff"
            size={windowSnowLevel === 'heavy' ? 0.08 : 0.058}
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

useGLTF.preload(resolveVintageModelUrl('cabin_curtain.glb'));
