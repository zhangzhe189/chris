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
import { TREE_BOTTOM_Y } from '../constants';
import { StarlightTree } from '../StarlightTree';
import { Ornaments } from '../Ornaments';
import { LightGarland } from '../LightGarland';
import { PhotoGallery3D } from '../PhotoGallery3D';

export interface OutdoorV2TreeCalibration {
  /** Metric 3D position of the tree assembly center in SHARP/Three.js camera space */
  treeCenter: [number, number, number];
  /** Uniform scale transforming the 13.5-unit Midnight Glow tree into real metric space */
  treeScale: number;
  /** Exact metric snow clearing ground Y directly beneath treeCenter.x / treeCenter.z */
  groundY: number;
  /** Reconstructed clearing snow surface normal [nx, ny, nz] */
  groundNormal: [number, number, number];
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
  bloomProgressRef: MutableRefObject<number>;
  groundCoreColor: string;
  isLite: boolean;
}

/**
 * Ground Contact Fusion Proxy placed directly on SHARP's reconstructed clearing snow plane.
 * Combines:
 * 1. Subtle soft base-contact shadow (grounds the tree skirt into the snow with zero floating feel)
 * 2. Multi-lobe additive warm champagne golden contact illumination radiating across the snow drifts
 * 3. Gentle snow-hugging champagne shimmer motes reacting smoothly to Quiet <-> Bloom
 */
export function SnowContactGlowProxy({
  calibration,
  bloomProgressRef,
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
      uTime: { value: 0 },
    }),
    []
  );

  useEffect(() => {
    glowUniforms.uColorCore.value.set(groundCoreColor);
  }, [groundCoreColor, glowUniforms]);

  const shadowUniforms = useMemo(
    () => ({
      uOpacity: { value: 0.34 },
    }),
    []
  );

  // Subtle snow-hugging golden shimmer motes right around the tree base
  const moteCount = isLite ? 36 : 84;
  const moteData = useMemo(() => {
    const positions = new Float32Array(moteCount * 3);
    const colors = new Float32Array(moteCount * 3);
    const baseColors = new Float32Array(moteCount * 3);
    const phases = new Float32Array(moteCount);
    const c1 = new THREE.Color(groundCoreColor);
    const c2 = new THREE.Color('#fff2d6');
    const tmp = new THREE.Color();

    let s = 20261204;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < moteCount; i++) {
      const r = 0.65 + Math.pow(rnd(), 0.78) * (calibration.glowRadius * 0.72);
      const theta = rnd() * Math.PI * 2;
      positions[i * 3] = Math.cos(theta) * r * 1.15;
      positions[i * 3 + 1] = 0.04 + rnd() * 0.16;
      positions[i * 3 + 2] = Math.sin(theta) * r * 0.88;

      const falloff = Math.max(0.2, 1.0 - r / (calibration.glowRadius * 0.85));
      tmp.copy(c1).lerp(c2, rnd() * 0.65).multiplyScalar(falloff);
      baseColors[i * 3] = tmp.r;
      baseColors[i * 3 + 1] = tmp.g;
      baseColors[i * 3 + 2] = tmp.b;
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
      phases[i] = rnd() * Math.PI * 2;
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
    const bloom = bloomProgressRef.current;
    const treePresence = THREE.MathUtils.lerp(1.0, 0.32, bloom);
    const breath = 0.93 + 0.07 * Math.sin(t * 1.15);

    glowUniforms.uTime.value = t;
    glowUniforms.uStrength.value = treePresence * breath;
    shadowUniforms.uOpacity.value = 0.34 * Math.max(0, 1.0 - bloom * 1.35);

    if (baseLightRef.current) {
      baseLightRef.current.intensity = 6.2 * treePresence * breath;
    }

    if (motesRef.current) {
      const attr = motesRef.current.geometry.attributes.color as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { baseColors, phases } = moteData;
      for (let i = 0; i < moteCount; i++) {
        const idx = i * 3;
        const sh = (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.65 + phases[i]))) * treePresence;
        arr[idx] = baseColors[idx] * sh;
        arr[idx + 1] = baseColors[idx + 1] * sh;
        arr[idx + 2] = baseColors[idx + 2] * sh;
      }
      attr.needsUpdate = true;
    }
  });

  const planeDiameter = calibration.glowRadius * 2.4;

  return (
    <group
      position={[calibration.treeCenter[0], calibration.groundY + 0.03, calibration.treeCenter[2]]}
      quaternion={planeQuat}
    >
      {/* 1. Subtle Grounded Contact AO directly beneath the lower tree skirt */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} renderOrder={4}>
        <planeGeometry args={[calibration.glowRadius * 1.1, calibration.glowRadius * 0.92]} />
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
              float r2 = dot(p, p);
              float ao = exp(-r2 * 4.2) * uOpacity;
              gl_FragColor = vec4(0.05, 0.04, 0.07, ao);
            }
          `}
        />
      </mesh>

      {/* 2. Soft Feathered Warm Champagne Contact Glow painted seamlessly onto the 3D snow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} renderOrder={5}>
        <planeGeometry args={[planeDiameter * 1.18, planeDiameter * 0.92]} />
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
            uniform float uTime;
            varying vec2 vUv;
            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              float r2 = dot(p, p);
              // Inner bright contact ring + wide gentle golden snow spill matching master's snow lighting
              float inner = exp(-r2 * 7.2) * 0.44;
              float mid = exp(-r2 * 2.55) * 0.24;
              float rim = exp(-r2 * 1.15) * 0.09;
              // Gentle organic snow-drift modulation so glow feels cast across uneven snow ripples
              float ripple = 0.92 + 0.08 * sin(p.x * 11.0 + p.y * 7.0 + uTime * 0.35);
              float intensity = (inner + mid + rim) * ripple * uStrength;
              vec3 col = mix(uColorWarm, uColorCore, smoothstep(0.0, 0.55, r2));
              // Clean edge falloff so quad border is 100% invisible on BOTH opaque Gaussian & transparent 2.5D canvases!
              float borderFade = 1.0 - smoothstep(0.58, 0.96, length(p));
              float outAlpha = clamp(intensity * borderFade, 0.0, 1.0);
              gl_FragColor = vec4(col * outAlpha, outAlpha);
            }
          `}
        />
      </mesh>

      {/* 3. Local Warm Point Light illuminating the particle tree's lower ornaments & velvet gifts */}
      <pointLight
        ref={baseLightRef}
        position={[0, 1.15, 0.6]}
        color="#f7cf8c"
        intensity={6.2}
        distance={12}
        decay={2}
      />

      {/* 4. Snow-Hugging Champagne Shimmer Motes */}
      <points ref={motesRef} renderOrder={6} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[moteData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[moteData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={moteTex}
          size={0.11}
          vertexColors
          transparent
          opacity={0.78}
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
  calibration: OutdoorV2TreeCalibration;
  appearance: AppearanceConfig;
  config: SceneConfig;
  photos: GalleryPhoto[];
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  handDataRef: MutableRefObject<HandData>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  isLite: boolean;
}

/**
 * Complete Midnight Glow Real-Time Particle Christmas Tree Assembly mounted cleanly inside
 * Outdoor V2's real metric 3D space (reuses 100% of StarlightTree, Ornaments, LightGarland & PhotoGallery3D).
 */
export function OutdoorV2ParticleTreeAssembly({
  sceneState,
  bloomProgressRef,
  calibration,
  appearance,
  config,
  photos,
  audioMetricsRef,
  handDataRef,
  focusedPhotoId,
  onSelectPhoto,
  isLite,
}: OutdoorV2ParticleTreeAssemblyProps) {
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const trunkRef = useRef<THREE.Mesh | null>(null);
  const starHaloRef = useRef<THREE.Sprite | null>(null);
  const rotVelYRef = useRef(0);
  const pitchRef = useRef(0);
  const pinchLockUntilRef = useRef(0);

  // Smooth exponential optical halo around the star topper (zero visible circular disc edge!)
  const starHaloTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 60);
      g.addColorStop(0, 'rgba(255, 250, 232, 0.85)');
      g.addColorStop(0.16, 'rgba(250, 224, 168, 0.44)');
      g.addColorStop(0.38, 'rgba(232, 192, 122, 0.14)');
      g.addColorStop(0.64, 'rgba(216, 174, 102, 0.035)');
      g.addColorStop(0.88, 'rgba(216, 174, 102, 0)');
      g.addColorStop(1, 'rgba(216, 174, 102, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => starHaloTex.dispose(), [starHaloTex]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();

    // Smooth Quiet <-> Bloom morph
    const bloomTarget = sceneState === 'BLOOM' ? 1 : 0;
    const morphSpeed = bloomTarget > bloomProgressRef.current ? 1.45 : 1.7;
    const diff = bloomTarget - bloomProgressRef.current;
    if (Math.abs(diff) > 0.0005) {
      bloomProgressRef.current += Math.sign(diff) * Math.min(Math.abs(diff), delta * morphSpeed);
    } else {
      bloomProgressRef.current = bloomTarget;
    }

    const bloom = bloomProgressRef.current;

    if (trunkRef.current) {
      const s = Math.max(0.001, 1.0 - THREE.MathUtils.smoothstep(bloom, 0.04, 0.5));
      trunkRef.current.scale.setScalar(s);
      trunkRef.current.visible = s > 0.01;
    }

    if (starHaloRef.current) {
      const ease = bloom * bloom * (3 - 2 * bloom);
      starHaloRef.current.position.y = THREE.MathUtils.lerp(7.47, 0.35, ease);
      const pulse = 3.6 + 0.32 * Math.sin(t * 2.4);
      starHaloRef.current.scale.setScalar(pulse * (1 - ease * 0.2));
    }

    const group = spinGroupRef.current;
    if (!group) return;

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
        const gain = sceneState === 'BLOOM' ? 3.8 : 2.9;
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

    const baseSpin = focusedPhotoId
      ? 0
      : sceneState === 'BLOOM'
        ? appearance.motion.treeRotationSpeed * 0.55
        : appearance.motion.treeRotationSpeed;

    group.rotation.y += (baseSpin + rotVelYRef.current) * delta;
    group.rotation.x += (pitchRef.current - group.rotation.x) * Math.min(1, delta * 4.5);
  });

  return (
    <group name="OutdoorV2ParticleTreeWorld">
      {/* Grounded Contact Glow & Shadow Proxy aligned to reconstructed snow plane */}
      <SnowContactGlowProxy
        calibration={calibration}
        bloomProgressRef={bloomProgressRef}
        groundCoreColor={config.ringColor}
        isLite={isLite}
      />

      {/* Metric-Positioned & Scaled Midnight Glow Particle Tree Assembly */}
      <group
        position={calibration.treeCenter}
        scale={calibration.treeScale}
        rotation={[0, -Math.PI / 4, 0]}
      >
        {/* Whisper-subtle base trunk nested inside the golden skirt (smoothly retracts during Bloom) */}
        <mesh ref={trunkRef} position={[0, TREE_BOTTOM_Y + 0.36, 0]}>
          <cylinderGeometry args={[0.10, 0.20, 0.95, 10]} />
          <meshStandardMaterial color="#4a311e" roughness={0.88} metalness={0.04} />
        </mesh>

        {/* Soft optical golden halation around the star topper */}
        <sprite ref={starHaloRef} position={[0, 7.47, 0]} scale={3.6} renderOrder={6}>
          <spriteMaterial
            map={starHaloTex}
            transparent
            opacity={0.54}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </sprite>

        <group ref={spinGroupRef}>
          <StarlightTree
            bloomProgressRef={bloomProgressRef}
            audioMetricsRef={audioMetricsRef}
            count={config.particleCount}
            color1={config.particleColor1}
            color2={config.particleColor2}
            starColor={config.starColor}
            twinkleIntensity={appearance.motion.twinkleIntensity}
          />
          <Ornaments
            bloomProgressRef={bloomProgressRef}
            audioMetricsRef={audioMetricsRef}
            boxCount={config.boxCount}
            bellCount={config.bellCount}
            boxColor1={config.boxColor1}
            boxColor2={config.boxColor2}
            ribbonColor={config.ribbonColor}
            bellColor={config.bellColor}
            ornamentStyle={appearance.features.ornamentStyle}
            boxMetalness={appearance.defaults.boxMetalness}
            boxRoughness={appearance.defaults.boxRoughness}
            bellMetalness={appearance.defaults.bellMetalness}
            bellRoughness={appearance.defaults.bellRoughness}
          />
          <LightGarland
            bloomProgressRef={bloomProgressRef}
            audioMetricsRef={audioMetricsRef}
            colors={config.garlandColors}
            flowSpeed={appearance.motion.garlandFlowSpeed}
            count={isLite ? 150 : 300}
          />
          <PhotoGallery3D
            photos={photos}
            bloomProgressRef={bloomProgressRef}
            handDataRef={handDataRef}
            focusedPhotoId={focusedPhotoId}
            onSelectPhoto={onSelectPhoto}
            accentColor={config.accentColor}
            polaroidStyle={appearance.features}
            floatAmp={appearance.motion.polaroidFloatAmp}
          />
        </group>
      </group>
    </group>
  );
}
