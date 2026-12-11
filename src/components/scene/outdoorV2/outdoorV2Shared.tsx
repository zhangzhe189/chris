import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  AppearanceConfig,
  AudioMetrics,
  GalleryPhoto,
  HandData,
  SceneConfig,
  SceneState,
} from '../../../types';
import { PhotoGallery3D } from '../PhotoGallery3D';
import { OutdoorV2HybridTree } from './OutdoorV2HybridTree';
import {
  stepBloomChoreography,
  type OutdoorBloomChoreographyState,
} from './outdoorV2BloomChoreography';

export interface OutdoorV2TreeCalibration {
  /** Metric 3D position of the tree assembly center in SHARP/Three.js camera space */
  treeCenter: [number, number, number];
  /** Uniform scale transforming the 13.5-unit Midnight Glow tree into real metric space */
  treeScale: number;
  /** Exact metric snow clearing ground Y directly beneath treeCenter.x / treeCenter.z */
  groundY: number;
  /** Reconstructed clearing snow surface normal [nx, ny, nz] */
  groundNormal: [number, number, number];
  /** Exact SHARP fitted snow plane equation in Three.js world coordinates: y = a*x + b*z + c */
  groundPlane: { a: number; b: number; c: number };
  /** Ground warm contact light radius in meters */
  glowRadius: number;
  /** Snowfall depth envelope [nearZ, farZ] (negative Three.js Z) */
  snowZRange: [number, number];
  /** Snowfall lateral half-span in meters */
  snowHalfX: number;
  /** Snowfall vertical [minY, maxY] in meters */
  snowYRange: [number, number];
}

/**
 * Exact metric calibrations computed directly from Apple SHARP `outdoor_v2_{desktop,mobile}_meta.json`
 * (`clearingPlane` + `clearing_center` + `fg_lantern` + `cabin_facade`).
 */
export const OUTDOOR_V2_CALIBRATION: Record<'desktop' | 'mobile', OutdoorV2TreeCalibration> = {
  desktop: {
    // Clearing ground at (-0.25, -14.2) -> y = -2.651m; scale = 0.445 -> bottom at -2.65m, star at +3.62m
    treeCenter: [-0.25, 0.28, -14.2],
    treeScale: 0.445,
    groundY: -2.65,
    groundNormal: [-0.0052, 0.9972, -0.0749],
    groundPlane: { a: 0.00521, b: 0.07511, c: -1.5829 },
    glowRadius: 5.4,
    snowZRange: [-2.8, -28.0],
    snowHalfX: 11.5,
    snowYRange: [-3.2, 6.8],
  },
  mobile: {
    // Clearing ground at (-0.30, -13.2) -> y = -2.904m; scale = 0.415 -> bottom at -2.90m, star at +2.94m
    treeCenter: [-0.3, -0.15, -13.2],
    treeScale: 0.415,
    groundY: -2.9,
    groundNormal: [-0.0218, 0.9992, -0.0343],
    groundPlane: { a: 0.02181, b: 0.03429, c: -2.4447 },
    glowRadius: 4.8,
    snowZRange: [-2.6, -26.0],
    snowHalfX: 7.2,
    snowYRange: [-3.4, 7.6],
  },
};

export function computeCoverFovDeg(
  nativeFovYDeg: number,
  viewportAspect: number,
  overscan: number,
  artAspect: number
): number {
  const halfTanY = Math.tan(THREE.MathUtils.degToRad(nativeFovYDeg * 0.5));
  const halfTanX = halfTanY * artAspect;
  // Cover: viewport fits strictly inside reconstructed artwork frustum without black bars
  const neededHalfTanY = Math.min(halfTanY, halfTanX / Math.max(0.25, viewportAspect));
  const adjusted = neededHalfTanY / Math.max(1.0, overscan);
  return THREE.MathUtils.radToDeg(2 * Math.atan(adjusted));
}

interface SnowContactGlowProxyProps {
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  groundCoreColor: string;
  isLite: boolean;
}

/**
 * Ground Contact Fusion Proxy placed directly on SHARP's reconstructed clearing snow plane.
 * Combines:
 * 1. Subtle soft base-contact shadow (grounds the tree skirt in Quiet, releases gracefully in Galaxy)
 * 2. Restrained snow-hugging broken stardust shimmer in Quiet + wide low-glow warm reflection in Galaxy (zero disc!)
 * 3. Warm point light softly illuminating the snow-nestled gift boxes across all 5 Bloom stages
 */
export function SnowContactGlowProxy({
  calibration,
  bloomChoreoRef,
  groundCoreColor,
  isLite,
}: SnowContactGlowProxyProps) {
  const planeQuat = useMemo(() => {
    const n = new THREE.Vector3(...calibration.groundNormal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  }, [calibration.groundNormal]);

  const glowUniforms = useMemo(
    () => ({
      uColorCore: { value: new THREE.Color(groundCoreColor) },
      uColorWarm: { value: new THREE.Color('#ffbe66') },
      uStrength: { value: 1.0 },
      uGalaxyReflect: { value: 0.0 },
      uTime: { value: 0 },
    }),
    []
  );

  useEffect(() => {
    glowUniforms.uColorCore.value.set(groundCoreColor);
  }, [groundCoreColor, glowUniforms]);

  const shadowUniforms = useMemo(
    () => ({
      uOpacity: { value: 0.42 },
    }),
    []
  );

  // Subtle irregular snow-hugging stardust specks along broken ground curves (zero glowing pad!)
  const moteCount = isLite ? 16 : 28;
  const moteData = useMemo(() => {
    const positions = new Float32Array(moteCount * 3);
    const colors = new Float32Array(moteCount * 3);
    const baseColors = new Float32Array(moteCount * 3);
    const phases = new Float32Array(moteCount);
    const c1 = new THREE.Color('#e6d2a4');
    const c2 = new THREE.Color('#fbf2dc');
    const tmp = new THREE.Color();

    let s = 20261210;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    // Place motes along 3 broken asymmetrical ground drift arcs hugging the snow
    const arcCenters = [-2.42, -0.32, 1.82];
    for (let i = 0; i < moteCount; i++) {
      const arcIdx = i % arcCenters.length;
      const arcSpan = arcIdx === 1 ? 1.18 : 0.96;
      const u = rnd();
      const theta = arcCenters[arcIdx] + (u - 0.5) * arcSpan + (rnd() - 0.5) * 0.16;
      const rNorm = 0.26 + u * 0.44 + (rnd() - 0.5) * 0.12;
      const r = rNorm * calibration.glowRadius * 0.72;
      positions[i * 3] = Math.cos(theta) * r * 1.08;
      // Hug right onto the snow drifts (1.8cm..6.5cm above snow)
      positions[i * 3 + 1] = 0.018 + Math.pow(rnd(), 1.6) * 0.048;
      positions[i * 3 + 2] = Math.sin(theta) * r * 0.88;

      const edgeFade = Math.sin(u * Math.PI);
      const falloff = Math.max(0.18, edgeFade * (1.0 - rNorm * 0.55));
      tmp.copy(c1).lerp(c2, rnd() * 0.55).multiplyScalar(falloff);
      baseColors[i * 3] = tmp.r;
      baseColors[i * 3 + 1] = tmp.g;
      baseColors[i * 3 + 2] = tmp.b;
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
      phases[i] = u * 6.0 + arcIdx * 2.1 + rnd() * 0.8;
    }
    return { positions, colors, baseColors, phases };
  }, [moteCount, groundCoreColor, calibration.glowRadius]);

  const moteTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,250,236,1)');
      g.addColorStop(0.35, 'rgba(248,214,148,0.75)');
      g.addColorStop(1, 'rgba(248,214,148,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => moteTex.dispose(), [moteTex]);

  const motesRef = useRef<THREE.Points | null>(null);
  const baseLightRef = useRef<THREE.PointLight | null>(null);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const choreo = bloomChoreoRef.current;
    const quietTreeStrength = choreo.rootShadowRetention;
    const galaxyReflect = choreo.snowStarlightReflect;
    const breath = 0.93 + 0.07 * Math.sin(t * 1.15);

    glowUniforms.uTime.value = t;
    glowUniforms.uStrength.value = quietTreeStrength * breath;
    glowUniforms.uGalaxyReflect.value = galaxyReflect * breath;
    shadowUniforms.uOpacity.value = 0.42 * quietTreeStrength;

    if (baseLightRef.current) {
      // Gifts remain on snow: warm overhead starlight gently lifts gift satin sheen in Stage 3/4!
      baseLightRef.current.intensity = (5.0 + choreo.wAwaken * 0.8 + galaxyReflect * 1.3) * breath;
    }

    if (motesRef.current) {
      const attr = motesRef.current.geometry.attributes.color as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { baseColors, phases } = moteData;
      const moteVis = Math.max(quietTreeStrength, galaxyReflect * 0.42);
      for (let i = 0; i < moteCount; i++) {
        const idx = i * 3;
        const sh = (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.65 + phases[i]))) * moteVis;
        arr[idx] = baseColors[idx] * sh;
        arr[idx + 1] = baseColors[idx + 1] * sh;
        arr[idx + 2] = baseColors[idx + 2] * sh;
      }
      attr.needsUpdate = true;
    }
  });

  // Tighter, natural footprint directly cradling the tree root & inner snow hollow
  const planeDiameter = calibration.glowRadius * 1.62;

  return (
    <group
      position={[calibration.treeCenter[0], calibration.groundY + 0.042, calibration.treeCenter[2]]}
      quaternion={planeQuat}
    >
      {/* 1. True Tree-Root Contact Shadow (AO) + Pressed-Snow Depression Hollow (eliminates floating disc!) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} renderOrder={4}>
        <planeGeometry args={[calibration.glowRadius * 1.34, calibration.glowRadius * 1.16]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          depthTest
          uniforms={shadowUniforms}
          vertexShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            uniform float uOpacity;
            varying vec2 vUv;
            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              // Organic irregular conifer-skirt snow footprint (avoids geometric compass circle!)
              float ang = atan(p.y, p.x);
              float wobble = 1.0 + 0.095 * sin(ang * 3.0 + 0.6) + 0.065 * cos(ang * 5.0 - 1.1) + 0.04 * sin(ang * 7.0 + 0.3);
              vec2 q = p * vec2(1.0, 1.12);
              float dist = length(q) / wobble;

              // 1) Central Tree-Root Contact AO: rich cool winter shadow directly beneath the trunk & root mound
              float rootShadow = exp(-dist * dist * 6.4) * 0.96;
              // 2) Pressed-Snow Depression Shading: deeper cool shadow along the back-left concave slope of the snow dimple
              //    (away from the front-left lantern & moonlight) creating genuine concave snow compression!
              float slopeDir = clamp((-q.y * 0.76 + q.x * 0.44) * 1.45 + 0.32, 0.0, 1.0);
              float dimpleWall = exp(-pow(dist - 0.32, 2.0) * 22.0) * slopeDir * 0.88;
              // 3) Soft wide conifer-skirt canopy shade anchoring the lower drooping boughs & inner gift edge onto snow
              float skirtShade = exp(-dist * dist * 2.35) * 0.44;
              float giftArcAO = exp(-pow(dist - 0.58, 2.0) * 16.0) * 0.24;

              float borderFade = 1.0 - smoothstep(0.62, 0.97, dist);
              float ao = clamp((rootShadow + dimpleWall + skirtShade + giftArcAO) * uOpacity * borderFade, 0.0, 0.46);
              if (ao < 0.004) discard;
              // Cool moonlit snow shadow indigo (natural winter snow shade, never muddy black!)
              gl_FragColor = vec4(0.052, 0.092, 0.225, ao);
            }
          `}
        />
      </mesh>

      {/* 2. Broken, Organic Ground-Flowing Stardust Drift Trails + Subtle Pressed-Snow Rim Light
             (ZERO complete circular ring, ZERO magic-circle hover pad!) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.020, 0]} renderOrder={5}>
        <planeGeometry args={[planeDiameter * 1.02, planeDiameter * 0.88]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
          uniforms={glowUniforms}
          vertexShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            uniform vec3 uColorCore;
            uniform vec3 uColorWarm;
            uniform float uStrength;
            uniform float uGalaxyReflect;
            uniform float uTime;
            varying vec2 vUv;
            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              float r2 = dot(p, p);
              float r = sqrt(r2);
              float ang = atan(p.y, p.x);

              // A) Subtle concave snow-dimple front rim highlight (catches delicate pale starlight on pressed snow lip)
              float frontLipDir = clamp(p.y * 0.82 - p.x * 0.46 + 0.16, 0.0, 1.0);
              float snowLipRim = exp(-pow(r - 0.36, 2.0) * 34.0) * frontLipDir * 0.068;

              // B) Whisper-soft uneven root reflection (NO golden mist pool, NO glowing floor pad!)
              float rootBounce = exp(-r2 * 26.0) * (0.032 + 0.014 * sin(ang * 2.0 + 0.9));

              // C) 2 Ultra-Subtle Broken Snow-Surface Stardust Trails (>60% empty snow gaps — never a ring!)
              float rWarp1 = r + 0.068 * sin(ang * 2.0 + 0.8) + 0.036 * cos(ang * 3.0 - 0.5);
              float strand1 = exp(-pow(rWarp1 - 0.38, 2.0) * 155.0);
              float break1 = smoothstep(0.28, 0.84, sin(ang * 2.0 - 0.65) * 0.58 + cos(ang * 3.0 + 1.1) * 0.42);
              float flow1 = 0.66 + 0.34 * sin(ang * 6.0 - uTime * 1.15);

              float rWarp2 = r + 0.075 * cos(ang * 2.0 - 1.2) - 0.036 * sin(ang * 4.0 + 0.4);
              float strand2 = exp(-pow(rWarp2 - 0.54, 2.0) * 135.0);
              float break2 = smoothstep(0.36, 0.88, cos(ang * 2.0 + 1.45) * 0.62 + sin(ang * 3.0 - 0.9) * 0.38);
              float flow2 = 0.62 + 0.38 * sin(ang * 5.0 - uTime * 0.92 + 2.0);

              // Fine grainy shimmer texture along the broken snow-drift trails
              float dustGrain = 0.70 + 0.30 * sin(p.x * 38.0 + p.y * 29.0 - uTime * 0.7);
              float driftTrails = (strand1 * break1 * flow1 * 0.095 + strand2 * break2 * flow2 * 0.062) * dustGrain;

              // D) Stage 3/4 Restrained Wide Warm Champagne Reflection on Snowdrifts from Overhead Galaxy
              //    (broad, soft, non-circular snow-ripple wash — strictly capped <= 0.13 so ZERO bright disc!)
              float rippleMod = 0.76 + 0.24 * sin(p.x * 7.5 + p.y * 5.2 + 0.6);
              float galaxySnowWash = exp(-r2 * 2.65) * rippleMod * 0.115 * uGalaxyReflect;

              float borderFade = 1.0 - smoothstep(0.58, 0.94, r);
              float quietPart = (rootBounce + snowLipRim + driftTrails) * uStrength;
              float intensity = (quietPart + galaxySnowWash) * borderFade;

              // Crisp pale champagne & warm ivory tint (zero heavy yellow fog!)
              vec3 col = mix(
                vec3(0.98, 0.92, 0.78),
                mix(vec3(0.96, 0.87, 0.68), uColorCore, smoothstep(0.22, 0.58, r)),
                smoothstep(0.0, 0.34, r)
              );
              col = mix(col, vec3(0.97, 0.94, 0.88), clamp(snowLipRim * 8.0, 0.0, 0.55));

              float outAlpha = clamp(intensity, 0.0, 0.16);
              if (outAlpha < 0.003) discard;
              gl_FragColor = vec4(col, outAlpha);
            }
          `}
        />
      </mesh>

      {/* 3. Balanced Warm Point Light illuminating the inner faces & satin lids of the flanking gifts */}
      <pointLight
        ref={baseLightRef}
        position={[0, 0.90, 0.45]}
        color="#f7cf86"
        intensity={5.0}
        distance={10}
        decay={2}
      />

      {/* 4. Broken Ground-Flowing Snow-Hugging Stardust Motes */}
      <points ref={motesRef} renderOrder={6} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[moteData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[moteData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={moteTex}
          size={0.048}
          vertexColors
          transparent
          opacity={0.30}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}

interface OutdoorV2SnowfallProps {
  calibration: OutdoorV2TreeCalibration;
  isLite: boolean;
}

/**
 * Lightweight 3-depth volumetric snowfall calibrated directly into SHARP metric camera space
 * so flakes drift naturally in front of the lantern, around/behind the particle Christmas tree,
 * and across the snowy clearing without overwhelming the photographic master.
 */
export function OutdoorV2Snowfall({ calibration, isLite }: OutdoorV2SnowfallProps) {
  const nearRef = useRef<THREE.Points | null>(null);
  const midRef = useRef<THREE.Points | null>(null);

  const [crispTex, bokehTex] = useMemo(() => {
    const makeTex = (bokeh: boolean) => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
        if (!bokeh) {
          g.addColorStop(0, 'rgba(255,255,255,0.98)');
          g.addColorStop(0.32, 'rgba(232,242,255,0.72)');
          g.addColorStop(1, 'rgba(200,220,248,0)');
        } else {
          g.addColorStop(0, 'rgba(255,250,240,0.58)');
          g.addColorStop(0.55, 'rgba(225,235,250,0.22)');
          g.addColorStop(1, 'rgba(210,224,245,0)');
        }
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    };
    return [makeTex(false), makeTex(true)];
  }, []);

  useEffect(() => {
    return () => {
      crispTex.dispose();
      bokehTex.dispose();
    };
  }, [crispTex, bokehTex]);

  const midCount = isLite ? 180 : 420;
  const nearCount = isLite ? 32 : 76;
  const [zNear, zFar] = calibration.snowZRange;
  const [yMin, yMax] = calibration.snowYRange;
  const halfX = calibration.snowHalfX;

  const buildLayer = (count: number, z0: number, z1: number, speedMin: number, speedSpan: number) => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const meta: Array<{ speed: number; phase: number; drift: number }> = [];
    const cCool = new THREE.Color('#e6f0ff');
    const cWarm = new THREE.Color('#ffebc6');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const z = z0 + Math.random() * (z1 - z0);
      const depthScale = Math.abs(z) / 14.0;
      const x = (Math.random() * 2 - 1) * halfX * Math.max(0.45, depthScale);
      const y = yMin + Math.random() * (yMax - yMin);
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const dTree = Math.hypot(x - calibration.treeCenter[0], z - calibration.treeCenter[2]);
      const warmMix = Math.exp(-(dTree * dTree) / 22.0) * 0.72 + (Math.random() < 0.16 ? 0.45 : 0);
      tmp.copy(cCool).lerp(cWarm, Math.min(1, warmMix));
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      meta.push({
        speed: speedMin + Math.random() * speedSpan,
        phase: Math.random() * Math.PI * 2,
        drift: 0.14 + Math.random() * 0.28,
      });
    }
    return { positions, colors, meta };
  };

  const midData = useMemo(
    () => buildLayer(midCount, zNear - 3.5, zFar, 0.42, 0.65),
    [midCount, zNear, zFar, halfX, yMin, yMax]
  );
  const nearData = useMemo(
    () => buildLayer(nearCount, zNear, zNear - 5.5, 0.58, 0.72),
    [nearCount, zNear, halfX, yMin, yMax]
  );

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();

    const step = (
      pts: THREE.Points | null,
      meta: Array<{ speed: number; phase: number; drift: number }>,
      count: number
    ) => {
      if (!pts) return;
      const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const m = meta[i];
        arr[idx + 1] -= m.speed * dt;
        arr[idx] += (0.08 + Math.sin(t * 0.7 + m.phase) * m.drift) * dt;
        if (arr[idx + 1] < yMin) {
          arr[idx + 1] = yMax;
          const depthScale = Math.abs(arr[idx + 2]) / 14.0;
          arr[idx] = (Math.random() * 2 - 1) * halfX * Math.max(0.45, depthScale);
        }
      }
      attr.needsUpdate = true;
    };

    step(midRef.current, midData.meta, midCount);
    step(nearRef.current, nearData.meta, nearCount);
  });

  return (
    <group name="OutdoorV2VolumetricSnowfall">
      <points ref={midRef} renderOrder={7} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[midData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[midData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={crispTex}
          size={0.11}
          vertexColors
          transparent
          opacity={0.58}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      <points ref={nearRef} renderOrder={8} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[nearData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[nearData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={bokehTex}
          size={0.28}
          vertexColors
          transparent
          opacity={0.26}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}

interface OutdoorV2ParticleTreeAssemblyProps {
  sceneState: SceneState;
  bloomProgressRef: MutableRefObject<number>;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  calibration: OutdoorV2TreeCalibration;
  appearance: AppearanceConfig;
  config: SceneConfig;
  photos: GalleryPhoto[];
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  handDataRef: MutableRefObject<HandData>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  useBloomComposer?: boolean;
  isLite: boolean;
}

/**
 * Midnight Glow Outdoor V2 Stardust-Sculpted Tree Assembly mounted in SHARP metric 3D space:
 * Drives the reversible 5-stage Bloom choreography (3.8s forward / 2.4s return),
 * GPU-accelerated 40k particles + galaxy main-vein ribbons, snow-grounded gifts, and mobile-adaptive Polaroids.
 */
export function OutdoorV2ParticleTreeAssembly({
  sceneState,
  bloomProgressRef,
  bloomChoreoRef,
  calibration,
  appearance,
  config,
  photos,
  audioMetricsRef,
  handDataRef,
  focusedPhotoId,
  onSelectPhoto,
  useBloomComposer = true,
  isLite,
}: OutdoorV2ParticleTreeAssemblyProps) {
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const galaxySpinRef = useRef(0);
  const rotVelYRef = useRef(0);
  const pitchRef = useRef(0);
  const pinchLockUntilRef = useRef(0);

  // Cleanly release any residual hand spin & stage override on unmount / scene exit
  useEffect(() => {
    return () => {
      rotVelYRef.current = 0;
      pitchRef.current = 0;
    };
  }, []);

  useFrame((_state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);

    // Advance continuous reversible 5-stage Bloom timeline (3.8s forward / 2.4s return)
    // Pass unclamped rawDelta so stepBloomChoreography's 100ms spike guard keeps wall-clock pacing accurate down to 10 FPS
    const choreo = bloomChoreoRef.current;
    stepBloomChoreography(choreo, sceneState, rawDelta);
    bloomProgressRef.current = choreo.u;

    const hand = handDataRef.current;
    const nowMs = performance.now();
    if (hand.source === 'camera' && hand.gesture === 'PINCH') {
      pinchLockUntilRef.current = nowMs + 480;
    }

    const allowHandExplore =
      hand.source === 'camera' &&
      hand.isPresent &&
      !focusedPhotoId &&
      nowMs > pinchLockUntilRef.current &&
      hand.gesture !== 'PINCH';

    if (allowHandExplore) {
      if (Math.abs(hand.vx) > 0.0001) {
        const gain = choreo.wGalaxy > 0.3 ? 3.8 : 2.9;
        rotVelYRef.current = THREE.MathUtils.clamp(rotVelYRef.current + hand.vx * gain, -2.4, 2.4);
      }
      if (Math.abs(hand.vy) > 0.0001) {
        pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + hand.vy * 0.55, -0.22, 0.22);
      }
    }

    rotVelYRef.current *= Math.exp(-delta * 3.4);
    if (Math.abs(rotVelYRef.current) < 0.0005) rotVelYRef.current = 0;
    if (!allowHandExplore || Math.abs(hand.vy) < 0.0001) {
      pitchRef.current *= Math.exp(-delta * 1.8);
    }

    // In Bloom galaxy mode, hand swipe & calm orbital drift spin directly along the tilted galaxy normal
    // (preserving the diagonal galaxy plane without wobbling the grounded gift ring!)
    if (choreo.wGalaxy > 0.02 && !focusedPhotoId && choreo.stageOverride === null) {
      const calmDrift = appearance.motion.treeRotationSpeed * 0.18 * choreo.wGalaxy;
      galaxySpinRef.current += (calmDrift + rotVelYRef.current * 0.72) * delta;
    } else if (choreo.u <= 0.002) {
      galaxySpinRef.current = 0;
    }

    const group = spinGroupRef.current;
    if (!group) return;
    // Subtle hand pitch tilt only; keep tree & grounded gifts firmly anchored to snow clearing orientation
    const quietSpin = choreo.wGalaxy < 0.15 ? rotVelYRef.current * 0.45 : 0;
    if (Math.abs(quietSpin) > 0.0005) {
      group.rotation.y += quietSpin * delta;
    } else if (Math.abs(group.rotation.y) > 0.0005) {
      // Gently recenter toward 0 when returning to Quiet so default framing stays pristine
      group.rotation.y *= Math.exp(-delta * 3.5);
    }
    group.rotation.x += (pitchRef.current * (1.0 - choreo.wGalaxy * 0.6) - group.rotation.x) * Math.min(1, delta * 4.5);
  });

  return (
    <group name="OutdoorV2ParticleTreeWorld">
      {/* Grounded Contact Shadow & Restrained Golden Snow Reflection aligned to reconstructed snow plane */}
      <SnowContactGlowProxy
        calibration={calibration}
        bloomChoreoRef={bloomChoreoRef}
        groundCoreColor={config.ringColor}
        isLite={isLite}
      />

      {/* Metric-Positioned & Scaled Midnight Glow Stardust Tree + Tilted Galaxy Polaroids */}
      <group
        position={calibration.treeCenter}
        scale={calibration.treeScale}
        rotation={[0, -Math.PI / 4, 0]}
      >
        <group ref={spinGroupRef}>
          <OutdoorV2HybridTree
            bloomChoreoRef={bloomChoreoRef}
            galaxySpinRef={galaxySpinRef}
            audioMetricsRef={audioMetricsRef}
            calibration={calibration}
            color1={config.particleColor1}
            color2={config.particleColor2}
            starColor={config.starColor}
            garlandColors={config.garlandColors}
            boxColor1={config.boxColor1}
            boxColor2={config.boxColor2}
            ribbonColor={config.ribbonColor}
            bellColor={config.bellColor}
            twinkleIntensity={appearance.motion.twinkleIntensity}
            garlandFlowSpeed={appearance.motion.garlandFlowSpeed}
            useBloomComposer={useBloomComposer}
            isLite={isLite}
          />
          <PhotoGallery3D
            photos={photos}
            bloomProgressRef={bloomProgressRef}
            bloomChoreoRef={bloomChoreoRef}
            galaxySpinRef={galaxySpinRef}
            handDataRef={handDataRef}
            focusedPhotoId={focusedPhotoId}
            onSelectPhoto={onSelectPhoto}
            accentColor={config.accentColor}
            polaroidStyle={appearance.features}
            floatAmp={appearance.motion.polaroidFloatAmp}
            revealInBloomOnly
          />
        </group>
      </group>
    </group>
  );
}
