import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';

interface CabinLightingProps {
  isLite: boolean;
  fireplaceLevel?: 'normal' | 'bright';
  deskLampOn?: boolean;
}

/**
 * Three-System Cinematic Cabin Lighting Rig:
 * 1. Localized Warm Orange Fireplace Light (#E69B50) with natural irregular flicker (does NOT flood whole room)
 * 2. Soft Warm Tree & Candle Accent Glow preserving pine needle depth & ornament richness
 * 3. Cool Winter-Blue Moonlight (#6e9ee0 / #14243C) entering from right window for warm-vs-cool contrast
 * + Localized Desk Lamp pool & restrained subtle Bloom (no neon blowout!)
 */
export function CabinLighting({
  isLite,
  fireplaceLevel = 'normal',
  deskLampOn = true,
}: CabinLightingProps) {
  const fireLightRef = useRef<THREE.PointLight | null>(null);
  const candleFillRef = useRef<THREE.PointLight | null>(null);
  const lampLightRef = useRef<THREE.PointLight | null>(null);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const fireBase = fireplaceLevel === 'bright' ? 14.5 : 10.5;

    // Irregular organic multi-harmonic firelight flicker
    const flicker =
      1 +
      0.08 * Math.sin(t * 5.7) +
      0.055 * Math.sin(t * 11.3 + 0.9) +
      0.035 * Math.cos(t * 19.1);

    if (fireLightRef.current) {
      const target = fireBase * flicker;
      fireLightRef.current.intensity += (target - fireLightRef.current.intensity) * Math.min(1, dt * 12);
      // Tiny organic flame centroid sway
      fireLightRef.current.position.y = 0.72 + Math.sin(t * 7.8) * 0.025;
    }

    if (candleFillRef.current) {
      candleFillRef.current.intensity = 2.6 * (1 + 0.045 * Math.sin(t * 6.4 + 1.1));
    }

    if (lampLightRef.current) {
      const targetLamp = deskLampOn ? 6.8 : 0;
      lampLightRef.current.intensity +=
        (targetLamp - lampLightRef.current.intensity) * Math.min(1, dt * 8);
    }
  });

  return (
    <>
      {/* Subtle low-key indoor ambient bounce + warm/cool hemisphere contrast */}
      <ambientLight intensity={0.28} color="#d9bc99" />
      <hemisphereLight args={['#5e4635', '#1c1410', 0.42]} />

      {/* SYSTEM 1: Localized Warm Orange Fireplace Glow (short distance so it stays intimate on hearth/rug/chair) */}
      <pointLight
        ref={fireLightRef}
        position={[-1.78, 0.72, -0.35]}
        color="#ff8d38"
        intensity={10.5}
        distance={5.8}
        decay={1.85}
        castShadow={!isLite}
        shadow-mapSize={[512, 512]}
        shadow-bias={-0.002}
      />

      {/* Mantel candles soft warm upward pool illuminating oil painting & garland */}
      <pointLight
        ref={candleFillRef}
        position={[-1.92, 2.28, -0.35]}
        color="#ffbe6b"
        intensity={2.6}
        distance={3.4}
        decay={2}
      />

      {/* SYSTEM 2: Warm Champagne Tree Key Light (pulled forward so whole tree & gifts are evenly kissed with golden warmth, zero hotspot!) */}
      <pointLight
        position={[-0.12, 2.05, 2.25]}
        color="#ffd89c"
        intensity={9.2}
        distance={8.2}
        decay={1.65}
        castShadow={!isLite}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0012}
      />
      {/* Warm subtle internal tree glow radiating gently from inside the spruce boughs (no center blowout!) */}
      <pointLight
        position={[-0.04, 1.65, -0.58]}
        color="#ffbc64"
        intensity={0.95}
        distance={3.2}
        decay={2.1}
      />
      {/* Gentle warm glow illuminating upper tree spire & beveled gold star (zero white blowout!) */}
      <pointLight
        position={[-0.04, 3.55, 0.25]}
        color="#ffe0a2"
        intensity={1.55}
        distance={3.4}
        decay={2.0}
      />
      {/* Gentle warm foreground fill so Persian rug, gifts & chair textures stay rich & legible */}
      <pointLight
        position={[0.1, 1.25, 3.35]}
        color="#e6b882"
        intensity={3.6}
        distance={6.8}
        decay={1.8}
      />

      {/* SYSTEM 3: Cool Winter Moonlight entering from Right Window (#14243C -> #79a7e6 rim contrast) */}
      <directionalLight
        position={[6.2, 4.1, 0.35]}
        color="#78a9ee"
        intensity={1.75}
        castShadow={false}
      />
      <pointLight
        position={[2.38, 2.6, 0.15]}
        color="#6a9ce2"
        intensity={4.6}
        distance={4.8}
        decay={1.8}
      />

      {/* AUXILIARY: Warm Desk Table Lamp localized golden pool */}
      <pointLight
        ref={lampLightRef}
        position={[1.95, 1.24, 0.72]}
        color="#ffd284"
        intensity={deskLampOn ? 6.8 : 0}
        distance={3.8}
        decay={1.75}
      />

      {/* Subtle Bookshelf warm candle accent so books, reindeer, snow globe & sepia portrait gleam */}
      <pointLight
        position={[1.55, 2.28, -1.78]}
        color="#f8ca84"
        intensity={3.4}
        distance={3.4}
        decay={1.9}
      />

      {/* Interior PBR IBL reflections for brass, glass baubles, cognac leather & polished walnut */}
      <Environment resolution={128}>
        <group>
          {/* Warm fireplace bounce on left */}
          <Lightformer
            intensity={2.2}
            position={[-6, 1.2, 0]}
            rotation-y={Math.PI / 2}
            scale={[5, 3, 1]}
            color="#f59a4a"
          />
          {/* Cool winter moonlight bounce from right window */}
          <Lightformer
            intensity={1.8}
            position={[6, 2.5, 0]}
            rotation-y={-Math.PI / 2}
            scale={[5, 4, 1]}
            color="#72a2e2"
          />
          {/* Warm golden interior canopy bounce */}
          <Lightformer
            intensity={1.1}
            position={[0, 6, 2]}
            rotation-x={Math.PI / 2}
            scale={[6, 6, 1]}
            color="#e8c284"
          />
        </group>
      </Environment>

      {/* Restrained cinematic post-processing (high threshold so ONLY flames/bulbs/lamp softly glow) */}
      {!isLite && (
        <EffectComposer enableNormalPass={false}>
          <Bloom
            luminanceThreshold={0.84}
            mipmapBlur
            intensity={0.28}
            radius={0.44}
          />
          <Vignette eskil={false} offset={0.24} darkness={0.46} />
        </EffectComposer>
      )}
    </>
  );
}
