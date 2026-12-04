import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AppearanceSpaceConfig } from '../../../types';
import { GROUND_BASE_Y } from './outdoorTerrain';

interface OutdoorSnowfallProps {
  space: AppearanceSpaceConfig;
  isLite: boolean;
}

interface FlakeMeta {
  speed: number;
  phase: number;
  driftX: number;
  driftZ: number;
}

function createSnowflakeTexture(kind: 'crisp' | 'bokeh'): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    if (kind === 'crisp') {
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.32, 'rgba(238, 245, 255, 0.82)');
      grad.addColorStop(0.68, 'rgba(196, 216, 244, 0.18)');
      grad.addColorStop(1, 'rgba(196, 216, 244, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 252, 244, 0.66)');
      grad.addColorStop(0.55, 'rgba(232, 238, 248, 0.28)');
      grad.addColorStop(0.84, 'rgba(210, 224, 245, 0.08)');
      grad.addColorStop(1, 'rgba(210, 224, 245, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3-Depth Volumetric Winter Snowfall for Outdoor Hybrid Scene:
 * 1. Far Valley Drift (r = 14..42): fine slow flakes filling the forest & cabin atmosphere
 * 2. Mid Clearing Snow (r = 1.2..24): flakes drifting organically in front of AND behind the tree,
 *    subtly catching champagne golden warmth near the tree clearing
 * 3. Near-Lens Bokeh Snow (r = 8..25): soft defocused foreground snow discs for cinematic depth parallax
 */
export function OutdoorSnowfall({ space, isLite }: OutdoorSnowfallProps) {
  const farRef = useRef<THREE.Points | null>(null);
  const midRef = useRef<THREE.Points | null>(null);
  const bokehRef = useRef<THREE.Points | null>(null);

  const crispTex = useMemo(() => createSnowflakeTexture('crisp'), []);
  const bokehTex = useMemo(() => createSnowflakeTexture('bokeh'), []);
  useEffect(() => {
    return () => {
      crispTex.dispose();
      bokehTex.dispose();
    };
  }, [crispTex, bokehTex]);

  const farCount = isLite ? 200 : 540;
  const midCount = isLite ? 260 : 680;
  const bokehCount = isLite ? 48 : 135;
  const minY = GROUND_BASE_Y - 0.6;
  const maxY = 19.5;

  const buildLayer = (
    count: number,
    rMin: number,
    rMax: number,
    speedMin: number,
    speedSpan: number,
    warmShare: number
  ) => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const meta: FlakeMeta[] = [];
    const cCool = new THREE.Color(space.snowColor);
    const cWarm = new THREE.Color(space.bokehWarmColor);
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const r = rMin + Math.sqrt(Math.random()) * (rMax - rMin);
      const theta = Math.random() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      positions[i * 3] = x;
      positions[i * 3 + 1] = minY + Math.random() * (maxY - minY);
      positions[i * 3 + 2] = z;

      const nearTree = Math.exp(-(r * r) / 72.0);
      const warmMix = Math.random() < warmShare ? 0.82 : nearTree * 0.65;
      tmp.copy(cCool).lerp(cWarm, warmMix);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      meta.push({
        speed: speedMin + Math.random() * speedSpan,
        phase: Math.random() * Math.PI * 2,
        driftX: 0.16 + Math.random() * 0.36,
        driftZ: 0.12 + Math.random() * 0.28,
      });
    }
    return { positions, colors, meta };
  };

  const farData = useMemo(
    () => buildLayer(farCount, 14, 42, 0.36, 0.52, 0.08),
    [farCount, space.snowColor, space.bokehWarmColor]
  );
  const midData = useMemo(
    () => buildLayer(midCount, 1.2, 24, 0.52, 0.82, 0.18),
    [midCount, space.snowColor, space.bokehWarmColor]
  );
  const bokehData = useMemo(
    () => buildLayer(bokehCount, 9, 27, 0.72, 1.05, 0.34),
    [bokehCount, space.snowColor, space.bokehWarmColor]
  );

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const fallMul = space.snowFallMultiplier;

    const stepLayer = (
      pts: THREE.Points | null,
      meta: FlakeMeta[],
      count: number,
      rMin: number,
      rMax: number,
      windGain: number
    ) => {
      if (!pts) return;
      const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const m = meta[i];
        arr[idx + 1] -= m.speed * fallMul * dt;
        arr[idx] += (0.14 * windGain + Math.sin(t * 0.62 + m.phase) * m.driftX) * dt;
        arr[idx + 2] += Math.cos(t * 0.52 + m.phase) * m.driftZ * dt;

        if (arr[idx + 1] < minY) {
          const r = rMin + Math.sqrt(Math.random()) * (rMax - rMin);
          const theta = Math.random() * Math.PI * 2;
          arr[idx] = Math.cos(theta) * r;
          arr[idx + 1] = maxY;
          arr[idx + 2] = Math.sin(theta) * r;
        }
      }
      attr.needsUpdate = true;
    };

    stepLayer(farRef.current, farData.meta, farCount, 14, 42, 0.7);
    stepLayer(midRef.current, midData.meta, midCount, 1.2, 24, 1.0);
    stepLayer(bokehRef.current, bokehData.meta, bokehCount, 9, 27, 1.35);
  });

  return (
    <group name="OutdoorVolumetricSnowfall">
      {/* Far Alpine Valley Snow */}
      <points ref={farRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[farData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[farData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={crispTex}
          size={0.16}
          vertexColors
          transparent
          opacity={0.44}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Mid Clearing Snow */}
      <points ref={midRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[midData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[midData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={crispTex}
          size={0.21}
          vertexColors
          transparent
          opacity={0.62}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Near-Camera Defocused Bokeh Snow */}
      <points ref={bokehRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[bokehData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[bokehData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={bokehTex}
          size={0.56}
          vertexColors
          transparent
          opacity={0.28}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
