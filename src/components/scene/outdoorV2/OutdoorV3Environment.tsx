import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OutdoorBloomChoreographyState } from './outdoorV2BloomChoreography';
import type { OutdoorMasterRevision, OutdoorV2TreeCalibration } from './outdoorV2Shared';
import type {
  OutdoorV3PropFlags,
  OutdoorV3PropKey,
  OutdoorV3PropMode,
  OutdoorV4TreeMode,
} from './outdoorV3PropsTypes';
import {
  OUTDOOR_V3_ENV_DATA,
  type OutdoorV3EnvVariantData,
  type OutdoorV3LanternAnchor,
  type OutdoorV3WindowAnchor,
} from './outdoorV3EnvData';
import { OUTDOOR_V5_1_ENV_DATA } from './outdoorV51EnvData';
import type { OutdoorLanternRuntimeState } from './outdoorV5Living';

export interface OutdoorUserMeteorRequest {
  nonce: number;
  nx: number;
  ny: number;
}

export type OutdoorV3EnvEffectKey =
  | 'aurora'
  | 'smoke'
  | 'snow'
  | 'bulbs'
  | 'lanterns'
  | 'windows'
  | 'meteors';

export type OutdoorV3EnvFlags = Record<OutdoorV3EnvEffectKey, boolean>;

export type AtticWindowMode = 'hearth-calm' | 'secret-pulse' | 'dim';

export interface OutdoorV3EnvParams {
  auroraIntensity: number;
  smokeOpacity: number;
  snowIntensity: number;
  bulbTwinkle: number;
  lanternFlicker: number;
  hearthWindowFlicker: number;
  /** Independent Secret Attic upper-dormer window control */
  atticWindowIntensity: number;
  atticWindowMode: AtticWindowMode;
  meteorFrequency: number;
  /** Shared courtyard winter breeze (+X left-to-right) synchronizing chimney smoke & snowfall */
  windStrength: number;
}

export const DEFAULT_OUTDOOR_V3_ENV_FLAGS: OutdoorV3EnvFlags = {
  aurora: true,
  smoke: true,
  snow: true,
  bulbs: true,
  lanterns: true,
  windows: true,
  meteors: true,
};

export const DEFAULT_OUTDOOR_V3_ENV_PARAMS: OutdoorV3EnvParams = {
  auroraIntensity: 1.0,
  smokeOpacity: 1.0,
  snowIntensity: 1.0,
  bulbTwinkle: 1.0,
  lanternFlicker: 1.0,
  hearthWindowFlicker: 1.0,
  atticWindowIntensity: 1.0,
  atticWindowMode: 'hearth-calm',
  meteorFrequency: 1.0,
  windStrength: 1.0,
};

/** Resolves optional URL rollback to Outdoor V3 Phase 1 baseline (?v3Phase=1 or ?phase1Baseline=1) */
export function resolveInitialPhase1Baseline(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('v3Phase') === '1' || params.get('phase1Baseline') === '1';
}

/** Resolves optional URL flag to show the interactive Phase 2 Environment Debug Panel (?envDebug=1) */
export function resolveShowEnvDebugPanel(): boolean {
  if (typeof window === 'undefined') return false;
  const v = new URLSearchParams(window.location.search).get('envDebug');
  return v === '1' || v === 'true';
}

/** Resolves optional URL debug overrides (?envFx=off, ?envSolo=aurora|smoke|snow|bulbs|lanterns|windows|meteors, ?pureGaussian=1) */
export function resolveInitialEnvFlags(): OutdoorV3EnvFlags {
  if (typeof window === 'undefined') return { ...DEFAULT_OUTDOOR_V3_ENV_FLAGS };
  const params = new URLSearchParams(window.location.search);
  const envFx = params.get('envFx')?.toLowerCase();
  const solo = params.get('envSolo')?.toLowerCase() as OutdoorV3EnvEffectKey | 'none' | null;
  if (solo) {
    const keys: OutdoorV3EnvEffectKey[] = [
      'aurora',
      'smoke',
      'snow',
      'bulbs',
      'lanterns',
      'windows',
      'meteors',
    ];
    const out = { ...DEFAULT_OUTDOOR_V3_ENV_FLAGS };
    for (const k of keys) out[k] = k === solo;
    return out;
  }
  const pureGaussian = params.get('pureGaussian');
  if (
    envFx === 'off' ||
    envFx === '0' ||
    envFx === 'false' ||
    pureGaussian === '1' ||
    pureGaussian === 'true'
  ) {
    return {
      aurora: false,
      smoke: false,
      snow: false,
      bulbs: false,
      lanterns: false,
      windows: false,
      meteors: false,
    };
  }
  return { ...DEFAULT_OUTDOOR_V3_ENV_FLAGS };
}

export function resolveInitialEnvParams(): OutdoorV3EnvParams {
  if (typeof window === 'undefined') return { ...DEFAULT_OUTDOOR_V3_ENV_PARAMS };
  const params = new URLSearchParams(window.location.search);
  const next = { ...DEFAULT_OUTDOOR_V3_ENV_PARAMS };
  const attic = params.get('atticMode');
  if (attic === 'hearth-calm' || attic === 'secret-pulse' || attic === 'dim') {
    next.atticWindowMode = attic;
  }
  return next;
}

function resolveFreezeTime(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('freezeTime');
  if (raw !== null && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

/** Deterministic PRNG for zero-flicker reproducible snow/bulb attributes */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Shared smooth GLSL 2D value-noise & FBM utilities */
const GLSL_NOISE_2D = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm4(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.04 + vec2(17.1, 31.7);
      a *= 0.50;
    }
    return v;
  }
`;

/** Dual-pipeline linear/sRGB parity helper matching OutdoorV2HybridTree */
const GLSL_OUTPUT_COLOR = /* glsl */ `
  vec4 finalizeEnvColor(vec3 col, float alpha, float directSrgb) {
    if (directSrgb > 0.5) {
      vec3 c = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
      return vec4(c, alpha);
    }
    return vec4(col, alpha);
  }
`;

// ============================================================================
// 0. SHARP 3D Sky Depth Occluder (Hardware Depth-Only Pass at renderOrder = 4)
//    - Renders AFTER SparkRenderer (renderOrder=3) with colorWrite=false, depthWrite=true
//    - Displaces a lightweight grid to exact SHARP metric 3D depth for foreground pine boughs,
//      stone chimney, cabin roof & spruce forest -> 100% parallax-accurate 3D occlusion for
//      Aurora, Meteors & Chimney Smoke across every camera angle (in both Gaussian & 2.5D!)
// ============================================================================

function OutdoorV3SharpDepthOccluder({
  variant,
  masterRev = 'v5_1',
}: {
  variant: 'desktop' | 'mobile';
  masterRev?: OutdoorMasterRevision;
}) {
  const [occTex, setOccTex] = useState<THREE.Texture | null>(null);
  const folder = masterRev === 'v5_1' ? 'outdoor_v5_1' : 'outdoor_v3';
  const path =
    variant === 'mobile'
      ? `./scenes/${folder}/env/sky_occ_mobile.png`
      : `./scenes/${folder}/env/sky_occ_desktop.png`;

  useEffect(() => {
    let active = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      path,
      (tex) => {
        if (!active) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.NoColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        setOccTex(tex);
      },
      undefined,
      () => {
        // Ignore missing mask gracefully
      }
    );
    return () => {
      active = false;
      setOccTex((prev) => {
        prev?.dispose();
        return null;
      });
    };
  }, [path]);

  const inW = variant === 'mobile' ? 576 : 1024;
  const inH = variant === 'mobile' ? 1024 : 576;
  const segX = variant === 'mobile' ? 72 : 128;
  const segY = variant === 'mobile' ? 128 : 72;

  const occMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOccMap: { value: null },
          uInSize: { value: new THREE.Vector2(inW, inH) },
          uFx: { value: 814.635 },
          uDepthMin: { value: 4.0 },
          uDepthMax: { value: 48.0 },
          // Push occluder +0.65m slightly behind exact SHARP surface so bough bulbs, eaves bulbs & cabin windows NEVER clip!
          uSafetyBias: { value: 0.65 },
        },
        transparent: true, // Runs in transparent pass strictly AFTER SparkRenderer (renderOrder=3)!
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          uniform sampler2D uOccMap;
          uniform vec2 uInSize;
          uniform float uFx;
          uniform float uDepthMin;
          uniform float uDepthMax;
          uniform float uSafetyBias;
          varying vec2 vUv;

          void main() {
            vUv = uv;
            float dNorm = texture2D(uOccMap, uv).r;
            float d = mix(uDepthMin, uDepthMax, dNorm) + uSafetyBias;
            // Exact inverse of Apple SHARP OpenCV projection mapped into Three.js (+X right, +Y up, -Z forward)
            vec3 worldPos = vec3(
              ((uv.x - 0.5) * uInSize.x / uFx) * d,
              ((uv.y - 0.5) * uInSize.y / uFx) * d,
              -d
            );
            gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uOccMap;
          varying vec2 vUv;

          void main() {
            float occMask = texture2D(uOccMap, vUv).g;
            if (occMask < 0.68) discard;
            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          }
        `,
      }),
    [inW, inH]
  );

  useEffect(() => {
    occMat.uniforms.uOccMap.value = occTex;
  }, [occTex, occMat]);

  useEffect(() => () => occMat.dispose(), [occMat]);

  if (!occTex) return null;

  return (
    <mesh
      name="OutdoorV3SharpDepthOccluder"
      material={occMat}
      renderOrder={4}
      frustumCulled={false}
    >
      <planeGeometry args={[1, 1, segX, segY]} />
    </mesh>
  );
}

// ============================================================================
// 1. Soft Emerald-Jade Curtain Aurora (Depth-Occluded by Forest, Cabin & Boughs)
// ============================================================================

interface AuroraLayerProps {
  data: OutdoorV3EnvVariantData['aurora'];
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}

function OutdoorV3Aurora({
  data,
  bloomChoreoRef,
  paramsRef,
  useBloomComposer,
  freezeTime,
}: AuroraLayerProps) {
  const matPrimary = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
          uBloomDim: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSeed: { value: 0.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uSeed;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 pos = position;
            // Subtle curved celestial ribbon wave in 3D space (reads gracefully under camera parallax)
            float wave = sin(uv.x * 4.2 + uTime * 0.16 + uSeed) * 1.45
                       + cos(uv.x * 2.1 - uTime * 0.11 + uSeed * 1.7) * 1.10;
            pos.z += wave;
            pos.y += sin(uv.x * 3.14159) * 1.35 + sin(uv.x * 5.6 + uTime * 0.14 + uSeed) * 0.42;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uIntensity;
          uniform float uBloomDim;
          uniform float uDirectSrgb;
          uniform float uSeed;
          varying vec2 vUv;

          ${GLSL_NOISE_2D}
          ${GLSL_OUTPUT_COLOR}

          void main() {
            float u = vUv.x;
            float v = vUv.y;

            // Graceful diagonal serpentine ribbon arcs matching reference aurora sweep
            float ridgeA = 0.28 + 0.13 * sin(u * 4.6 - uTime * 0.12 + uSeed)
                         + 0.06 * cos(u * 8.4 + uTime * 0.08 - uSeed);
            float ridgeB = 0.48 + 0.11 * cos(u * 3.9 + uTime * 0.10 + uSeed * 1.4)
                         + 0.05 * sin(u * 7.6 - uTime * 0.07);

            // Asymmetric vertical curtain: crisp luminous lower edge rising into silky upward rays
            float dvA = v - ridgeA;
            float curtainA = dvA >= 0.0
              ? exp(-dvA * 4.0)
              : exp(-abs(dvA) * 14.5);
            float dvB = v - ridgeB;
            float curtainB = (dvB >= 0.0
              ? exp(-dvB * 4.8)
              : exp(-abs(dvB) * 15.5)) * 0.68;

            // Silky vertical curtain folds & fine polar drapery rays
            vec2 foldCoord = vec2(u * 7.8 - uTime * 0.055 + uSeed, v * 0.85 - uTime * 0.025);
            float n1 = fbm4(foldCoord);
            float n2 = fbm4(vec2(u * 15.0 + uTime * 0.042 + n1 * 0.85, v * 0.55));
            float rays = smoothstep(0.20, 0.86, n1 * 0.58 + n2 * 0.62);
            float verticalStreaks = 0.66 + 0.34 * sin(u * 54.0 + n1 * 8.2 - uTime * 0.36);

            // Slow spatial breathing shimmer across sky span
            float shimmer = 0.78 + 0.22 * sin(u * 3.4 - uTime * 0.21 + uSeed * 2.1);

            // Wide, ultra-soft 4-edge envelope -> ZERO rectangular edge or straight vertical cutoff!
            float edgeX = smoothstep(0.06, 0.30, u) * (1.0 - smoothstep(0.64, 0.94, u));
            float edgeY = smoothstep(0.03, 0.18, v) * (1.0 - smoothstep(0.56, 0.94, v));

            float density = (curtainA + curtainB * (0.62 + 0.38 * n2)) * rays * verticalStreaks * shimmer * edgeX * edgeY;
            float alpha = clamp(density * 0.62 * uIntensity * uBloomDim, 0.0, 0.54);
            if (alpha < 0.003) discard;

            // True linear-space emerald-jade aurora palette (avoids cyan shift after sRGB gamma!)
            // Linear (0.06, 0.64, 0.24) -> sRGB (0.28, 0.82, 0.52) soft luminous emerald green matching refs
            vec3 cEmerald = vec3(0.06, 0.64, 0.24);
            vec3 cJade = vec3(0.05, 0.44, 0.28);
            vec3 cUpperViolet = vec3(0.16, 0.12, 0.34);
            float hTint = clamp((v - ridgeA) * 1.65, 0.0, 1.0);
            vec3 col = mix(cEmerald, cJade, smoothstep(0.08, 0.55, hTint));
            col = mix(col, cUpperViolet, smoothstep(0.52, 0.98, hTint) * 0.55);
            // Strictly below Bloom threshold (0.98) so aurora stays dreamy & translucent
            col *= (0.76 + 0.24 * n2);

            gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  const matSecondary = useMemo(() => {
    const m = matPrimary.clone();
    m.uniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0.68 },
      uBloomDim: { value: 1.0 },
      uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
      uSeed: { value: 3.17 },
    };
    return m;
  }, [matPrimary, useBloomComposer]);

  useEffect(() => {
    return () => {
      matPrimary.dispose();
      matSecondary.dispose();
    };
  }, [matPrimary, matSecondary]);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const choreo = bloomChoreoRef.current;
    // Gently dim aurora during Bloom Galaxy so golden stardust river owns the focal spotlight
    const bloomDim = THREE.MathUtils.lerp(1.0, 0.30, choreo.wGalaxy);
    const inten = paramsRef.current.auroraIntensity;
    const direct = useBloomComposer ? 0.0 : 1.0;

    matPrimary.uniforms.uTime.value = t;
    matPrimary.uniforms.uIntensity.value = inten;
    matPrimary.uniforms.uBloomDim.value = bloomDim;
    matPrimary.uniforms.uDirectSrgb.value = direct;

    matSecondary.uniforms.uTime.value = t * 0.84;
    matSecondary.uniforms.uIntensity.value = inten * 0.62;
    matSecondary.uniforms.uBloomDim.value = bloomDim;
    matSecondary.uniforms.uDirectSrgb.value = direct;
  });

  return (
    <group
      name="OutdoorV3Aurora"
      position={data.center}
      rotation={[0, data.rotY, data.rotZ]}
    >
      <mesh material={matPrimary} renderOrder={5} frustumCulled={false}>
        <planeGeometry args={[data.size[0], data.size[1], 40, 12]} />
      </mesh>
      <mesh
        position={[1.8, 1.1, -3.5]}
        rotation={[0, 0.08, -0.05]}
        material={matSecondary}
        renderOrder={5}
        frustumCulled={false}
      >
        <planeGeometry args={[data.size[0] * 0.86, data.size[1] * 0.88, 32, 10]} />
      </mesh>
    </group>
  );
}

// ============================================================================
// 2. Continuous Wispy Chimney Smoke (Domain-Warped FBM, Zero Particle Balls!)
// ============================================================================

interface ChimneySmokeProps {
  data: OutdoorV3EnvVariantData['chimney'];
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}

function OutdoorV3ChimneySmoke({
  data,
  paramsRef,
  useBloomComposer,
  freezeTime,
}: ChimneySmokeProps) {
  const matA = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 1.0 },
          uWind: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
          uSeed: { value: 0.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.NormalBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uOpacity;
          uniform float uWind;
          uniform float uDirectSrgb;
          uniform float uSeed;
          varying vec2 vUv;

          ${GLSL_NOISE_2D}
          ${GLSL_OUTPUT_COLOR}

          void main() {
            // u = 0.16 sits dead-center on stone chimney flue so plume curves diagonally right (+X)
            float u = vUv.x;
            float v = vUv.y;

            // Natural ~38deg rightward winter breeze matching snowfall + gentle organic meander
            float gust = 1.0 + 0.12 * sin(uTime * 0.25 + uSeed);
            float centerX = 0.16
                          + pow(v, 1.12) * 0.58 * uWind * gust
                          + sin(v * 5.0 - uTime * 0.52 + uSeed) * 0.045 * smoothstep(0.05, 0.72, v);

            // Narrow focused exit at flue mouth -> soft billowy expansion into twilight sky
            float halfW = mix(0.052, 0.30, pow(v, 0.78));
            float dx = (u - centerX) / max(halfW, 0.02);

            // Isotropic billowy woodsmoke turbulence (no vertical brush streaks, zero loop jump!)
            vec2 flowCoord = vec2((u - centerX) * 4.4 - uTime * 0.22, v * 3.8 - uTime * 0.42 + uSeed);
            float warpX = fbm4(flowCoord) - 0.5;
            float warpY = fbm4(flowCoord * 1.32 + vec2(9.4, 4.2) - vec2(uTime * 0.08, uTime * 0.21)) - 0.5;

            vec2 billowCoord = vec2((u - centerX) * 6.2 + warpX * 1.45, v * 5.4 - uTime * 0.54 + warpY * 1.25 + uSeed * 2.1);
            float wisp = fbm4(billowCoord);
            float fineCurl = fbm4(billowCoord * 1.85 + vec2(3.1, -uTime * 0.24));

            // Organic curling smoke silhouette with soft wispy ragged edge
            float rDist = abs(dx + warpX * 0.95);
            float radialMask = exp(-rDist * rDist * 1.65) * (1.0 - smoothstep(0.78, 1.42, rDist));

            // Smooth birth at stone rim -> airy dissipation well before viewport top edge
            float birth = smoothstep(0.0, 0.10, v);
            float fadeTop = 1.0 - smoothstep(0.24, 0.90, v);
            float edgeU = smoothstep(0.01, 0.08, u) * (1.0 - smoothstep(0.84, 0.98, u));

            float cloudTex = smoothstep(0.26, 0.82, wisp * 0.64 + fineCurl * 0.50);
            float smokeDensity = radialMask * cloudTex * birth * fadeTop * edgeU;
            float alpha = clamp(smokeDensity * 0.48 * uOpacity, 0.0, 0.38);
            if (alpha < 0.004) discard;

            // Linear-space twilight woodsmoke (soft moonlit blue-grey, NEVER stark chalky white!)
            vec3 warmBase = vec3(0.46, 0.40, 0.36);
            vec3 coolPlume = vec3(0.34, 0.42, 0.56);
            vec3 col = mix(warmBase, coolPlume, smoothstep(0.02, 0.26, v));
            col *= (0.82 + 0.28 * fineCurl);

            gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  const matB = useMemo(() => {
    const m = matA.clone();
    m.uniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0.72 },
      uWind: { value: 1.0 },
      uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
      uSeed: { value: 4.31 },
    };
    return m;
  }, [matA, useBloomComposer]);

  useEffect(() => {
    return () => {
      matA.dispose();
      matB.dispose();
    };
  }, [matA, matB]);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const op = paramsRef.current.smokeOpacity;
    const wind = paramsRef.current.windStrength;
    const direct = useBloomComposer ? 0.0 : 1.0;

    matA.uniforms.uTime.value = t;
    matA.uniforms.uOpacity.value = op;
    matA.uniforms.uWind.value = wind;
    matA.uniforms.uDirectSrgb.value = direct;

    matB.uniforms.uTime.value = t * 0.93;
    matB.uniforms.uOpacity.value = op * 0.68;
    matB.uniforms.uWind.value = wind;
    matB.uniforms.uDirectSrgb.value = direct;
  });

  // Offset geometry so UV (0.16, 0.0) sits dead-center on stone chimney flue rim!
  const offsetX = data.plumeWidth * (0.5 - 0.16);
  const offsetY = data.plumeHeight * 0.5 - 0.14;

  return (
    <group name="OutdoorV3ChimneySmoke" position={data.pos3}>
      <mesh
        position={[offsetX, offsetY, 0]}
        rotation={[0, -0.14, 0]}
        material={matA}
        renderOrder={6}
        frustumCulled={false}
      >
        <planeGeometry args={[data.plumeWidth, data.plumeHeight, 10, 20]} />
      </mesh>
      <mesh
        position={[offsetX + 0.06, offsetY + 0.12, -0.22]}
        rotation={[0, 0.24, 0]}
        material={matB}
        renderOrder={6}
        frustumCulled={false}
      >
        <planeGeometry args={[data.plumeWidth * 1.08, data.plumeHeight * 1.05, 10, 20]} />
      </mesh>
    </group>
  );
}

// ============================================================================
// 3. 100% GPU 3-Depth Snowfall (Far Fine / Mid Crisp / Near Soft Bokeh)
//    - Zero CPU per-frame loop!
//    - Synchronized +X winter breeze with chimney smoke
//    - Real-time GPU proximity warm tinting near tree, lanterns & cabin porch
// ============================================================================

interface GpuSnowfallProps {
  calibration: OutdoorV2TreeCalibration;
  envData: OutdoorV3EnvVariantData;
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  useBloomComposer: boolean;
  freezeTime: number | null;
  isLite: boolean;
}

export function OutdoorV3GpuSnowfall({
  calibration,
  envData,
  paramsRef,
  useBloomComposer,
  freezeTime,
  isLite,
}: GpuSnowfallProps) {
  const { gl, camera, size: viewportSize } = useThree();
  const [zNear, zFar] = calibration.snowZRange;
  const [yMin, yMax] = calibration.snowYRange;
  const halfX = calibration.snowHalfX;

  // Build 5 key warm light centers in Three.js metric space for GPU snow warm-tinting
  const warmLights = useMemo(() => {
    const pts: THREE.Vector4[] = [];
    // 1. Golden stardust tree mid-canopy
    pts.push(
      new THREE.Vector4(
        calibration.treeCenter[0],
        calibration.treeCenter[1],
        calibration.treeCenter[2],
        4.6
      )
    );
    // 2-4. Left/Right kerosene lanterns + streetlamp
    for (const l of envData.lanterns) {
      if (pts.length >= 4) break;
      if (l.kind === 'kerosene' || l.kind === 'streetlamp') {
        pts.push(
          new THREE.Vector4(
            l.pos3[0],
            l.pos3[1],
            l.pos3[2],
            l.kind === 'kerosene' ? 2.6 : 3.2
          )
        );
      }
    }
    // 5. Cabin porch warm center
    const win0 = envData.windows[0];
    if (win0) {
      pts.push(new THREE.Vector4(win0.pos3[0] + 1.2, win0.pos3[1], win0.pos3[2] + 1.0, 5.2));
    }
    while (pts.length < 5) {
      pts.push(new THREE.Vector4(0, -100, -100, 1.0));
    }
    return pts;
  }, [calibration.treeCenter, envData.lanterns, envData.windows]);

  const snowGeoData = useMemo(() => {
    const farCount = isLite ? 110 : 240;
    const midCount = isLite ? 120 : 260;
    const nearCount = isLite ? 10 : 20;
    const total = farCount + midCount + nearCount;

    const rnd = createSeededRandom(20261216);
    const positions = new Float32Array(total * 3);
    const motion = new Float32Array(total * 4); // x: fallSpeed, y: swirlAmp, z: phase, w: layerType (0=far, 0.5=mid, 1=nearBokeh)
    const sizes = new Float32Array(total);
    const alphas = new Float32Array(total);

    let cursor = 0;
    const addStratum = (
      count: number,
      z0: number,
      z1: number,
      speedMin: number,
      speedSpan: number,
      sizeMin: number,
      sizeSpan: number,
      alphaMin: number,
      alphaSpan: number,
      layerType: number
    ) => {
      for (let i = 0; i < count; i++) {
        const z = z0 + rnd() * (z1 - z0);
        const depthScale = Math.max(0.42, Math.abs(z) / 14.5);
        const x = (rnd() * 2 - 1) * halfX * depthScale;
        const y = yMin + rnd() * (yMax - yMin);

        positions[cursor * 3] = x;
        positions[cursor * 3 + 1] = y;
        positions[cursor * 3 + 2] = z;

        motion[cursor * 4] = speedMin + rnd() * speedSpan;
        motion[cursor * 4 + 1] = 0.16 + rnd() * 0.34;
        motion[cursor * 4 + 2] = rnd() * Math.PI * 2;
        motion[cursor * 4 + 3] = layerType;

        sizes[cursor] = sizeMin + rnd() * sizeSpan;
        alphas[cursor] = alphaMin + rnd() * alphaSpan;
        cursor++;
      }
    };

    // Stratum 1: Distant fine powdery snowfall drifting slowly across forest & cabin
    addStratum(farCount, zFar * 0.62, zFar * 1.15, 0.28, 0.28, 0.050, 0.042, 0.24, 0.22, 0.0);
    // Stratum 2: Midground crisp snowflakes around tree, bench & path
    addStratum(midCount, zNear - 4.2, zFar * 0.68, 0.44, 0.42, 0.072, 0.052, 0.36, 0.28, 0.5);
    // Stratum 3: Sparse gossamer foreground soft bokeh flakes (restrained size & translucency!)
    addStratum(nearCount, zNear + 0.5, zNear - 4.4, 0.56, 0.44, 0.11, 0.09, 0.10, 0.10, 1.0);

    return { positions, motion, sizes, alphas };
  }, [isLite, zNear, zFar, yMin, yMax, halfX]);

  const snowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uWind: { value: 1.0 },
          uIntensity: { value: 1.0 },
          uYMin: { value: yMin },
          uYSpan: { value: Math.max(1, yMax - yMin) },
          uHalfX: { value: halfX },
          uWarmLights: { value: warmLights },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aMotion; // fallSpeed, swirlAmp, phase, layerType
          attribute float aSize;
          attribute float aAlpha;

          uniform float uTime;
          uniform float uPointScale;
          uniform float uWind;
          uniform float uIntensity;
          uniform float uYMin;
          uniform float uYSpan;
          uniform float uHalfX;
          uniform vec4 uWarmLights[5];

          varying float vLayer;
          varying float vAlpha;
          varying vec3 vColor;

          void main() {
            float fallSpeed = aMotion.x;
            float swirlAmp = aMotion.y;
            float phase = aMotion.z;
            float layer = aMotion.w;

            // Periodic vertical & horizontal wrap 100% on GPU (zero CPU loop!)
            float yRel = mod((position.y - uYMin) - uTime * fallSpeed, uYSpan);
            float y = uYMin + yRel;

            // Unified +X courtyard winter breeze matching chimney smoke + gentle organic swirl
            float depthScale = max(0.42, abs(position.z) / 14.5);
            float spanX = uHalfX * depthScale * 2.0;
            float breeze = uWind * mix(0.36, 0.72, layer);
            float swirl = sin(uTime * 0.72 + phase + y * 0.45) * swirlAmp;
            float xRel = mod((position.x + spanX * 0.5) + uTime * breeze + swirl, spanX);
            float x = xRel - spanX * 0.5;

            vec3 worldPos = vec3(x, y, position.z);
            vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
            gl_Position = projectionMatrix * mvPos;

            // Proximity warm light tinting when flakes drift near golden tree, lanterns or cabin porch
            float warmAccum = 0.0;
            for (int i = 0; i < 5; i++) {
              vec3 d = worldPos - uWarmLights[i].xyz;
              float r = max(0.8, uWarmLights[i].w);
              warmAccum += exp(-dot(d, d) / (r * r));
            }
            float warmMix = clamp(warmAccum * 0.78, 0.0, 0.90);
            // Linear-space soft twilight cool snow & warm golden lantern-lit snow
            vec3 cCool = vec3(0.56, 0.66, 0.82);
            vec3 cWarm = vec3(0.86, 0.66, 0.34);
            vColor = mix(cCool, cWarm, warmMix);

            // Soft top/bottom wrap fade so flakes never pop abruptly
            float wrapFade = smoothstep(0.0, 0.08, yRel / uYSpan) * (1.0 - smoothstep(0.92, 1.0, yRel / uYSpan));
            vAlpha = aAlpha * wrapFade * uIntensity;
            vLayer = layer;

            float dist = max(1.2, -mvPos.z);
            gl_PointSize = clamp(aSize * (uPointScale / dist), 1.4, layer > 0.75 ? 21.0 : 11.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uDirectSrgb;
          varying float vLayer;
          varying float vAlpha;
          varying vec3 vColor;

          ${GLSL_OUTPUT_COLOR}

          void main() {
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float r = sqrt(r2);

            // Crisp soft flake for far/mid; creamy out-of-focus bokeh disc for near stratum
            float crispMask = exp(-r2 * 4.2) * (1.0 - smoothstep(0.55, 1.0, r));
            float bokehMask = (0.72 * (1.0 - smoothstep(0.45, 0.98, r)) + 0.28 * exp(-r2 * 2.2)) * 0.78;
            float mask = mix(crispMask, bokehMask, smoothstep(0.65, 0.95, vLayer));

            float alpha = mask * vAlpha;
            if (alpha < 0.004) discard;

            gl_FragColor = finalizeEnvColor(vColor, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [yMin, yMax, halfX, warmLights, useBloomComposer]
  );

  useEffect(() => () => snowMat.dispose(), [snowMat]);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const pointScale = (viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5));

    snowMat.uniforms.uTime.value = t;
    snowMat.uniforms.uPointScale.value = pointScale;
    snowMat.uniforms.uWind.value = paramsRef.current.windStrength;
    snowMat.uniforms.uIntensity.value = paramsRef.current.snowIntensity;
    snowMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  });

  return (
    <points name="OutdoorV3GpuSnowfall" material={snowMat} renderOrder={7} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[snowGeoData.positions, 3]} />
        <bufferAttribute attach="attributes-aMotion" args={[snowGeoData.motion, 4]} />
        <bufferAttribute attach="attributes-aSize" args={[snowGeoData.sizes, 1]} />
        <bufferAttribute attach="attributes-aAlpha" args={[snowGeoData.alphas, 1]} />
      </bufferGeometry>
    </points>
  );
}

// ============================================================================
// 4. Precision String-Light Bulb Micro-Twinkle (1 GPU Points Draw Call)
//    - Uses DoG-extracted exact bulb coordinates on boughs & cabin eaves
//    - Independent low-frequency asynchronous warm golden breathing
// ============================================================================

interface StringLightsProps {
  bulbs: OutdoorV3EnvVariantData['bulbs'];
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}

function OutdoorV3StringLights({
  bulbs,
  paramsRef,
  useBloomComposer,
  freezeTime,
}: StringLightsProps) {
  const { gl, camera, size: viewportSize } = useThree();

  const bulbBuffers = useMemo(() => {
    const n = bulbs.length;
    const rnd = createSeededRandom(5512026);
    const positions = new Float32Array(n * 3);
    const meta = new Float32Array(n * 4); // x: phase, y: speed1, z: speed2, w: baseSize
    const warmth = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const b = bulbs[i];
      positions[i * 3] = b.pos3[0];
      positions[i * 3 + 1] = b.pos3[1];
      positions[i * 3 + 2] = b.pos3[2];

      meta[i * 4] = rnd() * Math.PI * 2;
      // Independent slow incandescent twinkle speeds (0.45..1.25 rad/s -> natural non-synchronized pulse!)
      meta[i * 4 + 1] = 0.45 + rnd() * 0.80;
      meta[i * 4 + 2] = 1.15 + rnd() * 1.10;
      meta[i * 4 + 3] = b.size * (0.90 + rnd() * 0.24);
      warmth[i] = 0.35 + rnd() * 0.65;
    }
    return { positions, meta, warmth };
  }, [bulbs]);

  const bulbMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 420 },
          uTwinkle: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aMeta; // phase, speed1, speed2, baseSize
          attribute float aWarmth;

          uniform float uTime;
          uniform float uPointScale;
          uniform float uTwinkle;

          varying float vPulse;
          varying float vWarmth;

          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPos;

            // Gentle asynchronous low-frequency warm breath (static bulb already in master; we pulse soft glow!)
            float w1 = 0.5 + 0.5 * sin(uTime * aMeta.y + aMeta.x);
            float w2 = 0.5 + 0.5 * sin(uTime * aMeta.z - aMeta.x * 1.7);
            float breath = pow(w1 * 0.70 + w2 * 0.30, 1.35);
            vPulse = (0.14 + 0.86 * breath) * uTwinkle;
            vWarmth = aWarmth;

            float dist = max(1.2, -mvPos.z);
            float sizeMod = mix(0.86, 1.18, breath);
            gl_PointSize = clamp(aMeta.w * sizeMod * (uPointScale / dist), 5.0, 34.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uDirectSrgb;
          varying float vPulse;
          varying float vWarmth;

          ${GLSL_OUTPUT_COLOR}

          void main() {
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float r = sqrt(r2);

            // Soft incandescent filament halo (zero crisp dot duplicate, blends invisibly onto master bulb!)
            float core = exp(-r2 * 10.5) * 0.68;
            float halo = exp(-r2 * 2.8) * 0.48;
            float edge = 1.0 - smoothstep(0.55, 1.0, r);
            float alpha = clamp((core + halo) * edge * vPulse * 0.66, 0.0, 0.70);
            if (alpha < 0.004) discard;

            vec3 cAmber = vec3(0.94, 0.62, 0.20);
            vec3 cChampagne = vec3(0.96, 0.80, 0.42);
            vec3 col = mix(cAmber, cChampagne, clamp(core * 1.25 + vWarmth * 0.30, 0.0, 1.0)) * 0.84;

            gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => bulbMat.dispose(), [bulbMat]);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    bulbMat.uniforms.uTime.value = t;
    bulbMat.uniforms.uPointScale.value = (viewportSize.height * pr) / (2 * Math.tan(fovRad * 0.5));
    bulbMat.uniforms.uTwinkle.value = paramsRef.current.bulbTwinkle;
    bulbMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  });

  if (bulbs.length === 0) return null;

  return (
    <points name="OutdoorV3StringLights" material={bulbMat} renderOrder={6} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[bulbBuffers.positions, 3]} />
        <bufferAttribute attach="attributes-aMeta" args={[bulbBuffers.meta, 4]} />
        <bufferAttribute attach="attributes-aWarmth" args={[bulbBuffers.warmth, 1]} />
      </bufferGeometry>
    </points>
  );
}

// ============================================================================
// 5. Kerosene Lanterns, Streetlamps & Porch Sconces
//    - Natural flame micro-tremor strictly bounded INSIDE the glass cage
//    - Synchronized glass warm glow + local snow bounce shimmer
// ============================================================================

interface LanternItemProps {
  lantern: OutdoorV3LanternAnchor;
  seed: number;
  groundNormal: [number, number, number];
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  lanternStateRef?: MutableRefObject<OutdoorLanternRuntimeState>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}

function SingleLanternEffect({
  lantern,
  seed,
  groundNormal,
  paramsRef,
  lanternStateRef,
  useBloomComposer,
  freezeTime,
}: LanternItemProps) {
  const flameMeshRef = useRef<THREE.Mesh | null>(null);
  const haloMeshRef = useRef<THREE.Mesh | null>(null);
  const snowMeshRef = useRef<THREE.Mesh | null>(null);

  const groundQuat = useMemo(() => {
    const n = new THREE.Vector3(...groundNormal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  }, [groundNormal]);

  const flameMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uFlicker: { value: 0.5 },
          uStrength: { value: 1.0 },
          uSeed: { value: seed },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uFlicker;
          uniform float uStrength;
          uniform float uSeed;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          ${GLSL_OUTPUT_COLOR}

          void main() {
            // Centered coordinates strictly inside the lantern glass pane (ZERO spillover past glass frame!)
            vec2 p = (vUv - 0.5) * 2.0;
            // Subtle organic flame sway confined within +-0.09 normalized glass width
            float sway = sin(uTime * 5.2 + uSeed) * 0.055 + sin(uTime * 11.4 + uSeed * 2.1) * 0.030;
            float tipFactor = smoothstep(-0.4, 0.85, p.y);
            float fx = (p.x - sway * tipFactor) / mix(0.62, 0.24, tipFactor);
            float fy = (p.y + 0.08) / mix(0.72, 0.86, uFlicker);
            float d2 = fx * fx + fy * fy;
            if (d2 > 1.0) discard;

            // Strict outer glass-enclosure guard mask so flame NEVER pierces metal hood or lantern frame
            float boxGuard = (1.0 - smoothstep(0.68, 0.98, abs(p.x))) * (1.0 - smoothstep(0.65, 0.96, abs(p.y)));
            float core = exp(-d2 * 5.6);
            float body = exp(-d2 * 2.2) * 0.56;
            float alpha = clamp((core + body) * boxGuard * (0.32 + 0.44 * uFlicker) * uStrength, 0.0, 0.72);
            if (alpha < 0.004) discard;

            vec3 cInner = vec3(0.96, 0.84, 0.54);
            vec3 cOuter = vec3(0.92, 0.52, 0.14);
            vec3 col = mix(cOuter, cInner, clamp(core * 1.15, 0.0, 1.0)) * 0.86;

            gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [seed, useBloomComposer]
  );

  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uFlicker: { value: 0.5 },
          uStrength: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uFlicker;
          uniform float uStrength;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          ${GLSL_OUTPUT_COLOR}

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float r = sqrt(r2);
            float glow = exp(-r2 * 3.4) * (1.0 - smoothstep(0.50, 1.0, r));
            float alpha = clamp(glow * (0.10 + 0.16 * uFlicker) * uStrength, 0.0, 0.28);
            if (alpha < 0.004) discard;
            vec3 col = vec3(0.96, 0.68, 0.28) * 0.78;
            gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  const snowMat = useMemo(
    () =>
      lantern.snowPos3
        ? new THREE.ShaderMaterial({
            uniforms: {
              uFlicker: { value: 0.5 },
              uStrength: { value: 1.0 },
              uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
            },
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: THREE.NormalBlending,
            vertexShader: /* glsl */ `
              varying vec2 vUv;
              void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
            fragmentShader: /* glsl */ `
              uniform float uFlicker;
              uniform float uStrength;
              uniform float uDirectSrgb;
              varying vec2 vUv;

              ${GLSL_OUTPUT_COLOR}

              void main() {
                vec2 p = (vUv - 0.5) * 2.0;
                float r2 = dot(p, p);
                if (r2 > 1.0) discard;
                float r = sqrt(r2);
                float pool = exp(-r2 * 3.6) * (1.0 - smoothstep(0.52, 1.0, r));
                // Subtle warm snow glaze pulsing gently in sync with kerosene flame (never washes snow white!)
                float alpha = clamp(pool * (0.08 + 0.16 * uFlicker) * uStrength, 0.0, 0.26);
                if (alpha < 0.004) discard;
                vec3 col = vec3(0.92, 0.60, 0.20);
                gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
                if (uDirectSrgb <= 0.5) {
                  #include <colorspace_fragment>
                }
              }
            `,
          })
        : null,
    [lantern.snowPos3, useBloomComposer]
  );

  useEffect(() => {
    return () => {
      flameMat.dispose();
      haloMat.dispose();
      snowMat?.dispose();
    };
  }, [flameMat, haloMat, snowMat]);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    // Multi-frequency organic candle/oil-wick flicker (no mechanical sine loop!)
    const fRaw =
      0.52 +
      0.22 * Math.sin(t * 2.7 + seed) +
      0.14 * Math.sin(t * 6.3 + seed * 1.9) +
      0.08 * Math.cos(t * 11.9 - seed * 0.7) +
      0.04 * Math.sin(t * 17.3 + seed * 3.1);

    let lanternLevel = 1.0;
    let lanternFlare = 0.0;
    const ls = lanternStateRef?.current;
    if (ls) {
      if (lantern.id === 'lantern-left') {
        lanternLevel = ls.leftLevel;
        lanternFlare = ls.leftFlare;
      } else if (lantern.id === 'lantern-right') {
        lanternLevel = ls.rightLevel;
        lanternFlare = ls.rightFlare;
      }
    }

    const flicker = THREE.MathUtils.clamp(fRaw + lanternFlare * 0.58, 0.08, 1.0);
    const str = paramsRef.current.lanternFlicker * (lanternLevel + lanternFlare * 0.92);
    const snowStr = paramsRef.current.lanternFlicker * (lanternLevel + lanternFlare * 0.55);
    const direct = useBloomComposer ? 0.0 : 1.0;

    flameMat.uniforms.uTime.value = t;
    flameMat.uniforms.uFlicker.value = flicker;
    flameMat.uniforms.uStrength.value = str;
    flameMat.uniforms.uDirectSrgb.value = direct;

    haloMat.uniforms.uFlicker.value = flicker;
    haloMat.uniforms.uStrength.value = str;
    haloMat.uniforms.uDirectSrgb.value = direct;

    if (snowMat) {
      snowMat.uniforms.uFlicker.value = flicker;
      snowMat.uniforms.uStrength.value = snowStr;
      snowMat.uniforms.uDirectSrgb.value = direct;
    }

    const flameVis = str > 0.004;
    if (flameMeshRef.current) {
      flameMeshRef.current.visible = flameVis;
      if (flameVis) flameMeshRef.current.quaternion.copy(state.camera.quaternion);
    }
    if (haloMeshRef.current) {
      haloMeshRef.current.visible = flameVis;
      if (flameVis) haloMeshRef.current.quaternion.copy(state.camera.quaternion);
    }
    if (snowMeshRef.current) {
      snowMeshRef.current.visible = snowStr > 0.004;
    }
  });

  return (
    <group name={`Lantern_${lantern.id}`}>
      {/* Inner flame strictly inside glass housing */}
      <mesh ref={flameMeshRef} position={lantern.pos3} material={flameMat} renderOrder={6}>
        <planeGeometry args={lantern.flameSize} />
      </mesh>
      {/* Synchronized warm glass halo */}
      <mesh ref={haloMeshRef} position={lantern.pos3} material={haloMat} renderOrder={6}>
        <planeGeometry args={lantern.haloSize} />
      </mesh>
      {/* Ground snow bounce reflection beneath kerosene lanterns */}
      {lantern.snowPos3 && snowMat && (
        <group position={lantern.snowPos3} quaternion={groundQuat}>
          <mesh ref={snowMeshRef} rotation={[-Math.PI / 2, 0, 0]} material={snowMat} renderOrder={4}>
            <planeGeometry args={[lantern.snowRadius * 2.0, lantern.snowRadius * 1.55]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

// ============================================================================
// 6. Cabin Windows Hearth Flicker + Independent Secret Attic Window Control
//    - Uses pixel-exact mullion-preserving glass masks (`win_{variant}_{id}.webp`)
//    - Wooden frames & mullions stay 100% crisp dark while only glass panes breathe
// ============================================================================

interface SingleWindowProps {
  win: OutdoorV3WindowAnchor;
  seed: number;
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}

function SingleCabinWindowEffect({
  win,
  seed,
  paramsRef,
  useBloomComposer,
  freezeTime,
}: SingleWindowProps) {
  const meshRef = useRef<THREE.Mesh | null>(null);
  const [maskTex, setMaskTex] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    let active = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      win.maskPath,
      (tex) => {
        if (!active) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        setMaskTex(tex);
      },
      undefined,
      () => {
        // Ignore missing mask gracefully
      }
    );
    return () => {
      active = false;
      setMaskTex((prev) => {
        prev?.dispose();
        return null;
      });
    };
  }, [win.maskPath]);

  const winMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMask: { value: null },
          uGlow: { value: 0.25 },
          uColor: { value: new THREE.Color('#ffbe62') },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMask;
          uniform float uGlow;
          uniform vec3 uColor;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          ${GLSL_OUTPUT_COLOR}

          void main() {
            vec4 m = texture2D(uMask, vUv);
            // Mullions have alpha = 0 in mask -> completely preserved sharp & dark!
            float alpha = m.a * uGlow;
            if (alpha < 0.004) discard;
            vec3 col = uColor * 0.72;
            gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
            if (uDirectSrgb <= 0.5) {
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => {
    winMat.uniforms.uMask.value = maskTex;
  }, [maskTex, winMat]);

  useEffect(() => () => winMat.dispose(), [winMat]);

  useFrame((state) => {
    if (!maskTex) return;
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const p = paramsRef.current;

    let glow = 0;
    if (win.group === 'attic') {
      // Independent Secret Attic dormer & gable control!
      if (p.atticWindowMode === 'dim') {
        glow = 0.0;
      } else if (p.atticWindowMode === 'secret-pulse') {
        // Slow mysterious beckoning golden candle pulse (reserved for Secret Attic puzzle cue)
        const wave = 0.5 + 0.5 * Math.sin(t * 0.95 + seed * 0.4);
        glow = (0.14 + 0.44 * Math.pow(wave, 1.5)) * p.atticWindowIntensity;
        winMat.uniforms.uColor.value.set('#ffd27a');
      } else {
        // Calm warm upstairs candle/lamp breath distinct from downstairs hearth fire
        const breath =
          0.52 + 0.30 * Math.sin(t * 0.72 + seed) + 0.18 * Math.sin(t * 1.65 - seed * 1.4);
        glow = (0.06 + 0.18 * breath) * p.atticWindowIntensity;
        winMat.uniforms.uColor.value.set('#ffbe66');
      }
    } else {
      // Downstairs fireplace hearth warmth: gentle shared low-frequency fire swell + subtle per-window phase offset
      const hearth =
        0.50 +
        0.26 * Math.sin(t * 1.85 + seed * 0.28) +
        0.14 * Math.sin(t * 4.35 + seed * 0.7) +
        0.10 * Math.cos(t * 7.6 - seed);
      glow = (0.05 + 0.24 * THREE.MathUtils.clamp(hearth, 0, 1)) * p.hearthWindowFlicker;
      winMat.uniforms.uColor.value.set('#ffae48');
    }

    winMat.uniforms.uGlow.value = glow;
    winMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    if (meshRef.current) {
      meshRef.current.lookAt(state.camera.position);
    }
  });

  if (!maskTex) return null;

  return (
    <mesh
      ref={meshRef}
      name={`CabinWindow_${win.id}`}
      position={win.pos3}
      material={winMat}
      renderOrder={5}
    >
      <planeGeometry args={win.size} />
    </mesh>
  );
}

// ============================================================================
// 7. Occasional Shooting Stars / Meteors (Subtle Distant Night Sky Streaks)
// ============================================================================

interface MeteorsProps {
  data: OutdoorV3EnvVariantData['meteor'];
  paramsRef: MutableRefObject<OutdoorV3EnvParams>;
  meteorTriggerRef: MutableRefObject<number>;
  userMeteorRequestRef?: MutableRefObject<OutdoorUserMeteorRequest | null>;
  useBloomComposer: boolean;
  freezeTime: number | null;
  forcePreview?: boolean;
}

function OutdoorV3Meteors({
  data,
  paramsRef,
  meteorTriggerRef,
  userMeteorRequestRef,
  useBloomComposer,
  freezeTime,
  forcePreview = false,
}: MeteorsProps) {
  const meshRef = useRef<THREE.Mesh | null>(null);
  const userMesh0Ref = useRef<THREE.Mesh | null>(null);
  const userMesh1Ref = useRef<THREE.Mesh | null>(null);
  const tmpNear = useMemo(() => new THREE.Vector3(), []);
  const tmpDir = useMemo(() => new THREE.Vector3(), []);

  const activeRef = useRef<{
    active: boolean;
    startTime: number;
    duration: number;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    nextAt: number;
    count: number;
    lastTriggerNonce: number;
  }>({
    active: false,
    startTime: 0,
    duration: 0.95,
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    nextAt: 5.5,
    count: 0,
    lastTriggerNonce: 0,
  });

  const userPoolRef = useRef<{
    lastNonce: number;
    nextSlot: number;
    slots: Array<{
      active: boolean;
      elapsed: number;
      duration: number;
      startPos: THREE.Vector3;
      endPos: THREE.Vector3;
      tailLen: number;
    }>;
  }>({
    lastNonce: 0,
    nextSlot: 0,
    slots: [
      {
        active: false,
        elapsed: 0,
        duration: 1.15,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        tailLen: 4.8,
      },
      {
        active: false,
        elapsed: 0,
        duration: 1.15,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        tailLen: 4.8,
      },
    ],
  });

  const createMeteorMat = (warmWish: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uOpacity: { value: 0 },
        uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform float uOpacity;
        uniform float uDirectSrgb;
        varying vec2 vUv;

        ${GLSL_OUTPUT_COLOR}

        void main() {
          // u = 1 is leading star head, u = 0 is fading gossamer tail; v = 0.5 is razor-thin core
          float dy = abs(vUv.y - 0.5) * 2.0;
          float along = vUv.x;
          float coreWidth = mix(${warmWish ? '0.25' : '0.22'}, 0.055, 1.0 - along);
          float lineMask = exp(-pow(dy / max(0.03, coreWidth), 2.0) * 3.8);
          float tailFade = pow(along, ${warmWish ? '2.1' : '2.35'}) * (1.0 - smoothstep(0.92, 1.0, along));
          float headGlint = exp(-pow((along - 0.91) * 15.0, 2.0) - dy * dy * 16.0) * ${warmWish ? '1.35' : '1.15'};
          ${
            warmWish
              ? `float crossGlint = (exp(-pow((along - 0.91) * 44.0, 2.0) - dy * dy * 4.2) + exp(-pow((along - 0.91) * 12.0, 2.0) - dy * dy * 48.0)) * 0.42;`
              : `float crossGlint = 0.0;`
          }

          float alpha = clamp((lineMask * tailFade + headGlint + crossGlint) * uOpacity, 0.0, ${warmWish ? '0.94' : '0.88'});
          if (alpha < 0.004) discard;

          vec3 cTail = ${warmWish ? 'vec3(0.84, 0.87, 0.96)' : 'vec3(0.70, 0.84, 0.98)'};
          vec3 cHead = ${warmWish ? 'vec3(1.0, 0.96, 0.83)' : 'vec3(1.0, 0.96, 0.86)'};
          vec3 col = mix(cTail, cHead, smoothstep(0.45, 0.94, along)) * ${warmWish ? '0.96' : '0.90'};

          gl_FragColor = finalizeEnvColor(col, alpha, uDirectSrgb);
          if (uDirectSrgb <= 0.5) {
            #include <colorspace_fragment>
          }
        }
      `,
    });

  const meteorMat = useMemo(() => createMeteorMat(false), [useBloomComposer]);
  const userMat0 = useMemo(() => createMeteorMat(true), [useBloomComposer]);
  const userMat1 = useMemo(() => createMeteorMat(true), [useBloomComposer]);

  useEffect(
    () => () => {
      meteorMat.dispose();
      userMat0.dispose();
      userMat1.dispose();
    },
    [meteorMat, userMat0, userMat1]
  );

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const mesh = meshRef.current;
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const direct = useBloomComposer ? 0.0 : 1.0;

    // 1. User-Clicked Open-Sky Wish Shooting Stars (Independent 2-Slot Pool!)
    const pool = userPoolRef.current;
    const req = userMeteorRequestRef?.current;
    if (req && req.nonce !== pool.lastNonce) {
      pool.lastNonce = req.nonce;
      const slot = pool.slots[pool.nextSlot % 2];
      pool.nextSlot += 1;

      const ndcX = THREE.MathUtils.clamp(req.nx * 2 - 1, -0.92, 0.92);
      const ndcY = THREE.MathUtils.clamp(-(req.ny * 2 - 1), -0.2, 0.94);
      tmpNear.set(ndcX, ndcY, 0.5).unproject(state.camera);
      tmpDir.copy(tmpNear).sub(state.camera.position).normalize();
      const tRay = (data.z - state.camera.position.z) / Math.min(-0.08, tmpDir.z);
      const hitX = state.camera.position.x + tmpDir.x * tRay;
      const hitY = state.camera.position.y + tmpDir.y * tRay;

      const [xMin, xMax] = data.xRange;
      const [yMin, yMax] = data.yRange;
      const sx = THREE.MathUtils.clamp(hitX, xMin * 1.12, xMax * 1.12);
      const sy = THREE.MathUtils.clamp(hitY, yMin * 0.72, yMax * 1.15);
      // Sweep inward across the open starry sky so the streak reads gracefully regardless of click side
      const dir = req.nx <= 0.56 ? 1 : -1;
      const rnd = createSeededRandom(5502026 + req.nonce * 6151);
      const lenX = (8.6 + rnd() * 3.8) * dir;
      const lenY = -(2.4 + rnd() * 1.9);

      slot.startPos.set(sx, sy, data.z + 0.6);
      slot.endPos.set(sx + lenX, sy + lenY, data.z - 1.6);
      slot.elapsed = 0;
      slot.duration = 1.12 + rnd() * 0.24;
      slot.tailLen = 5.0 + rnd() * 1.6;
      slot.active = true;
    }

    const userMeshes = [userMesh0Ref.current, userMesh1Ref.current];
    const userMats = [userMat0, userMat1];
    for (let i = 0; i < 2; i++) {
      const slot = pool.slots[i];
      const um = userMeshes[i];
      const uMat = userMats[i];
      if (!um) continue;
      if (!slot.active) {
        um.visible = false;
        continue;
      }
      slot.elapsed += dt;
      const p = slot.elapsed / slot.duration;
      if (p < 0 || p > 1) {
        slot.active = false;
        um.visible = false;
        continue;
      }
      const ease = 1 - Math.pow(1 - p, 2.05);
      const px = THREE.MathUtils.lerp(slot.startPos.x, slot.endPos.x, ease);
      const py = THREE.MathUtils.lerp(slot.startPos.y, slot.endPos.y, ease);
      const pz = THREE.MathUtils.lerp(slot.startPos.z, slot.endPos.z, ease);
      const angle = Math.atan2(slot.endPos.y - slot.startPos.y, slot.endPos.x - slot.startPos.x);
      const fadeIn = Math.min(1, p / 0.14);
      const fadeOut = Math.pow(Math.max(0, 1 - p), 1.25);
      const env = fadeIn * fadeOut;

      um.visible = true;
      um.position.set(px, py, pz);
      um.rotation.set(0, 0, angle);
      um.scale.set(slot.tailLen * (0.72 + 0.62 * env), 0.56, 1);
      uMat.uniforms.uProgress.value = p;
      uMat.uniforms.uOpacity.value = env * 0.96;
      uMat.uniforms.uDirectSrgb.value = direct;
    }

    // 2. Existing Occasional Ambient Shooting Star (Completely Preserved!)
    if (!mesh) return;
    const freq = Math.max(0.1, paramsRef.current.meteorFrequency);
    const st = activeRef.current;

    const spawnMeteor = (nowT: number, idx: number) => {
      const rnd = createSeededRandom(9102026 + idx * 7919);
      const [xMin, xMax] = data.xRange;
      const [yMin, yMax] = data.yRange;
      // Diagonal sweeping trajectory across open upper night sky (left-to-right or right-to-left)
      const dir = idx % 2 === 0 ? 1 : -1;
      const sx = dir > 0 ? xMin * 0.55 + rnd() * (xMax * 0.55) : xMax * 0.55 - rnd() * (xMax * 0.55);
      const sy = yMin + (yMax - yMin) * (0.48 + rnd() * 0.44);
      const lenX = (7.2 + rnd() * 4.8) * dir;
      const lenY = -(2.4 + rnd() * 2.2);

      st.startPos.set(sx, sy, data.z);
      st.endPos.set(sx + lenX, sy + lenY, data.z - 2.0);
      st.startTime = nowT;
      st.duration = 0.85 + rnd() * 0.30;
      st.active = true;
      st.count = idx + 1;
      st.nextAt = nowT + (10.5 + rnd() * 6.5) / freq;
    };

    if (forcePreview) {
      // Deterministic visible mid-flight streak in solo QA mode (?envSolo=meteors)
      const [xMin, xMax] = data.xRange;
      const [yMin, yMax] = data.yRange;
      const sx = xMin * 0.28;
      const sy = yMin + (yMax - yMin) * 0.74;
      const ex = xMax * 0.42;
      const ey = yMin + (yMax - yMin) * 0.34;
      const midX = THREE.MathUtils.lerp(sx, ex, 0.52);
      const midY = THREE.MathUtils.lerp(sy, ey, 0.52);
      const angle = Math.atan2(ey - sy, ex - sx);
      mesh.visible = true;
      mesh.position.set(midX, midY, data.z);
      mesh.rotation.set(0, 0, angle);
      mesh.scale.set(5.4, 0.42, 1);
      meteorMat.uniforms.uProgress.value = 0.52;
      meteorMat.uniforms.uOpacity.value = 0.86;
      meteorMat.uniforms.uDirectSrgb.value = direct;
      return;
    }

    if (meteorTriggerRef.current !== st.lastTriggerNonce) {
      st.lastTriggerNonce = meteorTriggerRef.current;
      spawnMeteor(t, st.count);
    } else if (!st.active && t >= st.nextAt && freezeTime === null) {
      spawnMeteor(t, st.count);
    }

    if (!st.active) {
      mesh.visible = false;
      return;
    }

    const p = (t - st.startTime) / st.duration;
    if (p < 0 || p > 1) {
      st.active = false;
      mesh.visible = false;
      return;
    }

    const ease = p * (2.0 - p);
    const px = THREE.MathUtils.lerp(st.startPos.x, st.endPos.x, ease);
    const py = THREE.MathUtils.lerp(st.startPos.y, st.endPos.y, ease);
    const pz = THREE.MathUtils.lerp(st.startPos.z, st.endPos.z, ease);
    const angle = Math.atan2(st.endPos.y - st.startPos.y, st.endPos.x - st.startPos.x);
    const env = Math.sin(p * Math.PI);

    mesh.visible = true;
    mesh.position.set(px, py, pz);
    mesh.rotation.set(0, 0, angle);
    mesh.scale.set(3.4 + 2.8 * env, 0.36, 1);
    meteorMat.uniforms.uProgress.value = p;
    meteorMat.uniforms.uOpacity.value = env * 0.86;
    meteorMat.uniforms.uDirectSrgb.value = direct;
  });

  return (
    <group name="OutdoorV3MeteorsGroup">
      <mesh
        ref={meshRef}
        name="OutdoorV3Meteors"
        visible={false}
        material={meteorMat}
        renderOrder={5}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh
        ref={userMesh0Ref}
        name="OutdoorV5UserMeteor0"
        visible={false}
        material={userMat0}
        renderOrder={5}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh
        ref={userMesh1Ref}
        name="OutdoorV5UserMeteor1"
        visible={false}
        material={userMat1}
        renderOrder={5}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}

// ============================================================================
// Unified Outdoor V3 Dynamic Environment Assembly
// ============================================================================

export interface OutdoorV3EnvironmentProps {
  variant: 'desktop' | 'mobile';
  masterRev?: OutdoorMasterRevision;
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  envFlags: OutdoorV3EnvFlags;
  envParamsRef: MutableRefObject<OutdoorV3EnvParams>;
  meteorTriggerRef: MutableRefObject<number>;
  lanternStateRef?: MutableRefObject<OutdoorLanternRuntimeState>;
  userMeteorRequestRef?: MutableRefObject<OutdoorUserMeteorRequest | null>;
  useBloomComposer: boolean;
  isLite: boolean;
}

export function OutdoorV3Environment({
  variant,
  masterRev = 'v5_1',
  calibration,
  bloomChoreoRef,
  envFlags,
  envParamsRef,
  meteorTriggerRef,
  lanternStateRef,
  userMeteorRequestRef,
  useBloomComposer,
  isLite,
}: OutdoorV3EnvironmentProps) {
  const envData =
    masterRev === 'v5_1' ? OUTDOOR_V5_1_ENV_DATA[variant] : OUTDOOR_V3_ENV_DATA[variant];
  const freezeTime = useMemo(() => resolveFreezeTime(), []);
  const soloMeteorPreview =
    envFlags.meteors &&
    !envFlags.aurora &&
    !envFlags.smoke &&
    !envFlags.snow &&
    !envFlags.bulbs &&
    !envFlags.lanterns &&
    !envFlags.windows;

  return (
    <group name="OutdoorV3DynamicEnvironment">
      {(envFlags.aurora || envFlags.meteors || envFlags.smoke) && (
        <OutdoorV3SharpDepthOccluder variant={variant} masterRev={masterRev} />
      )}

      {envFlags.aurora && (
        <OutdoorV3Aurora
          data={envData.aurora}
          bloomChoreoRef={bloomChoreoRef}
          paramsRef={envParamsRef}
          useBloomComposer={useBloomComposer}
          freezeTime={freezeTime}
        />
      )}

      {envFlags.meteors && (
        <OutdoorV3Meteors
          data={envData.meteor}
          paramsRef={envParamsRef}
          meteorTriggerRef={meteorTriggerRef}
          userMeteorRequestRef={userMeteorRequestRef}
          useBloomComposer={useBloomComposer}
          freezeTime={freezeTime}
          forcePreview={soloMeteorPreview}
        />
      )}

      {envFlags.smoke && (
        <OutdoorV3ChimneySmoke
          data={envData.chimney}
          paramsRef={envParamsRef}
          useBloomComposer={useBloomComposer}
          freezeTime={freezeTime}
        />
      )}

      {envFlags.windows && (
        <group name="OutdoorV3CabinWindows">
          {envData.windows.map((win, idx) => (
            <SingleCabinWindowEffect
              key={`${variant}-${win.id}`}
              win={win}
              seed={1.3 + idx * 2.17}
              paramsRef={envParamsRef}
              useBloomComposer={useBloomComposer}
              freezeTime={freezeTime}
            />
          ))}
        </group>
      )}

      {envFlags.lanterns && (
        <group name="OutdoorV3Lanterns">
          {envData.lanterns.map((lantern, idx) => (
            <SingleLanternEffect
              key={`${variant}-${lantern.id}`}
              lantern={lantern}
              seed={0.7 + idx * 2.41}
              groundNormal={calibration.groundNormal}
              paramsRef={envParamsRef}
              lanternStateRef={lanternStateRef}
              useBloomComposer={useBloomComposer}
              freezeTime={freezeTime}
            />
          ))}
        </group>
      )}

      {envFlags.bulbs && (
        <OutdoorV3StringLights
          bulbs={envData.bulbs}
          paramsRef={envParamsRef}
          useBloomComposer={useBloomComposer}
          freezeTime={freezeTime}
        />
      )}

      {envFlags.snow && (
        <OutdoorV3GpuSnowfall
          calibration={calibration}
          envData={envData}
          paramsRef={envParamsRef}
          useBloomComposer={useBloomComposer}
          freezeTime={freezeTime}
          isLite={isLite}
        />
      )}
    </group>
  );
}

// ============================================================================
// Opt-in Phase 2 Environment Debug Drawer (ONLY mounted when ?envDebug=1)
// Zero impact on default editorial magazine UI!
// ============================================================================

const ENV_EFFECT_META: Array<{ key: OutdoorV3EnvEffectKey; label: string }> = [
  { key: 'aurora', label: 'Aurora 极光' },
  { key: 'smoke', label: 'Smoke 炊烟' },
  { key: 'snow', label: 'Snow 飘雪' },
  { key: 'bulbs', label: 'Bulbs 灯串' },
  { key: 'lanterns', label: 'Lanterns 煤油灯' },
  { key: 'windows', label: 'Windows 窗户' },
  { key: 'meteors', label: 'Meteors 流星' },
];

const PROP_DEBUG_META: Array<{ key: OutdoorV3PropKey; label: string }> = [
  { key: 'snowman', label: 'Snowman 雪人' },
  { key: 'sled', label: 'Sled 载礼雪橇' },
  { key: 'gifts', label: 'Tree Gifts 树下礼盒' },
];

export interface OutdoorV3EnvDebugPanelProps {
  v3Phase?: 1 | 2 | 3;
  onSetV3Phase?: (phase: 1 | 2 | 3) => void;
  phase1Baseline: boolean;
  onTogglePhase1Baseline: (next: boolean) => void;
  envFlags: OutdoorV3EnvFlags;
  onSetEnvFlags: (patch: Partial<OutdoorV3EnvFlags>) => void;
  onSetEnvSolo: (key: OutdoorV3EnvEffectKey | 'all' | 'none') => void;
  envParamsRef: MutableRefObject<OutdoorV3EnvParams>;
  onTriggerMeteor: () => void;
  treeMode?: OutdoorV4TreeMode;
  onSetTreeMode?: (mode: OutdoorV4TreeMode) => void;
  propMode?: OutdoorV3PropMode;
  onSetPropMode?: (mode: OutdoorV3PropMode) => void;
  propFlags?: OutdoorV3PropFlags;
  onSetPropFlags?: (patch: Partial<OutdoorV3PropFlags>) => void;
  onTriggerProp?: (target: 'snowman' | 'sled' | number) => void;
}

export function OutdoorV3EnvDebugPanel({
  v3Phase = 3,
  onSetV3Phase,
  phase1Baseline,
  onTogglePhase1Baseline,
  envFlags,
  onSetEnvFlags,
  onSetEnvSolo,
  envParamsRef,
  onTriggerMeteor,
  treeMode = 'particle',
  onSetTreeMode,
  propMode = 'layered',
  onSetPropMode,
  propFlags,
  onSetPropFlags,
  onTriggerProp,
}: OutdoorV3EnvDebugPanelProps) {
  const [params, setParams] = useState<OutdoorV3EnvParams>(() => ({ ...envParamsRef.current }));

  const updateParam = <K extends keyof OutdoorV3EnvParams>(key: K, value: OutdoorV3EnvParams[K]) => {
    envParamsRef.current[key] = value;
    setParams({ ...envParamsRef.current });
  };

  return (
    <div
      className="fixed right-3 top-16 z-40 w-[268px] max-h-[78vh] overflow-y-auto rounded-lg border border-[#E6D2A8]/25 bg-[#071122]/82 backdrop-blur-md p-3 text-[11px] text-[#F4E9D2] shadow-2xl pointer-events-auto"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
        <span className="font-cinzel tracking-[0.14em] uppercase text-[#E9C98A]">
          Outdoor V3 · Env Debug
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px]"
            onClick={() => onSetEnvSolo('all')}
          >
            All
          </button>
          <button
            type="button"
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px]"
            onClick={() => onSetEnvSolo('none')}
          >
            None
          </button>
        </div>
      </div>

      {onSetV3Phase ? (
        <div className="flex items-center justify-between py-1 mb-1.5 border-b border-white/10">
          <span className="text-[#F0D59C]">V3 阶段回退 (Phase)</span>
          <div className="flex gap-1">
            {([1, 2, 3] as const).map((ph) => (
              <button
                key={ph}
                type="button"
                className={`px-2 py-0.5 rounded text-[10px] ${
                  v3Phase === ph
                    ? 'bg-[#D8B77B]/45 text-white border border-[#D8B77B]/70'
                    : 'bg-white/10 hover:bg-white/20 text-white/75'
                }`}
                onClick={() => onSetV3Phase(ph)}
              >
                P{ph}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <label className="flex items-center justify-between py-1 mb-1.5 border-b border-white/10 cursor-pointer">
          <span className="text-[#F0D59C]">Phase 1 回退基线 (Rollback)</span>
          <input
            type="checkbox"
            checked={phase1Baseline}
            onChange={(e) => onTogglePhase1Baseline(e.target.checked)}
          />
        </label>
      )}

      {onSetTreeMode && (
        <div className="flex items-center justify-between py-1 mb-1.5 border-b border-white/10">
          <span className="text-[#F0D59C]">V4 · 圣诞树模式</span>
          <div className="flex gap-1">
            {(
              [
                ['particle', '粒子'],
                ['image', '实体'],
                ['hybrid', '混合'],
              ] as const
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                className={`px-1.5 py-0.5 rounded text-[10px] ${
                  treeMode === m
                    ? 'bg-[#D8B77B]/45 text-white border border-[#D8B77B]/70'
                    : 'bg-white/10 hover:bg-white/20 text-white/75'
                }`}
                onClick={() => onSetTreeMode(m)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      )}

      {propFlags && onSetPropFlags && (
        <div className="space-y-1 pb-2 mb-2 border-b border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-wider text-[#E9C98A]/85">
              Phase 3 · {propMode === 'layered' ? 'Layered PNG Props' : 'GLB Props (Fallback)'}
            </span>
            {onSetPropMode && (
              <div className="flex gap-1">
                {(['layered', 'glb'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={v3Phase < 3}
                    className={`px-1.5 py-0.5 rounded text-[9px] uppercase ${
                      propMode === m
                        ? 'bg-[#D8B77B]/45 text-white border border-[#D8B77B]/70'
                        : 'bg-white/10 hover:bg-white/20 text-white/75'
                    } disabled:opacity-35`}
                    onClick={() => onSetPropMode(m)}
                  >
                    {m === 'layered' ? 'PNG' : 'GLB'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {PROP_DEBUG_META.map(({ key, label }) => {
            const showAct = Boolean(onTriggerProp) && (propMode === 'glb' || key === 'snowman');
            return (
              <div key={key} className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={propFlags[key]}
                    disabled={v3Phase < 3}
                    onChange={(e) => onSetPropFlags({ [key]: e.target.checked })}
                  />
                  <span className={v3Phase < 3 ? 'opacity-45' : ''}>{label}</span>
                </label>
                {showAct && (
                  <button
                    type="button"
                    disabled={v3Phase < 3 || !propFlags[key]}
                    className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-[#D8B77B]/30 text-[10px] disabled:opacity-35"
                    onClick={() => onTriggerProp?.(key === 'gifts' ? 0 : key)}
                  >
                    {propMode === 'layered' ? 'Sway' : 'Act'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-1 mb-2.5">
        {ENV_EFFECT_META.map(({ key, label }) => (
          <div key={key} className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 cursor-pointer flex-1">
              <input
                type="checkbox"
                checked={envFlags[key]}
                disabled={phase1Baseline}
                onChange={(e) => onSetEnvFlags({ [key]: e.target.checked })}
              />
              <span className={phase1Baseline ? 'opacity-45' : ''}>{label}</span>
            </label>
            <button
              type="button"
              disabled={phase1Baseline}
              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-[#D8B77B]/30 text-[10px] disabled:opacity-35"
              onClick={() => onSetEnvSolo(key)}
            >
              Solo
            </button>
          </div>
        ))}
      </div>

      <div className="space-y-1.5 pt-2 border-t border-white/10">
        {(
          [
            ['auroraIntensity', 'Aurora 极光强度', 0, 2, 0.05],
            ['smokeOpacity', 'Smoke 炊烟浓度', 0, 2, 0.05],
            ['snowIntensity', 'Snow 飘雪强度', 0, 2, 0.05],
            ['bulbTwinkle', 'Bulbs 灯串微动', 0, 2, 0.05],
            ['lanternFlicker', 'Lanterns 火焰微颤', 0, 2, 0.05],
            ['hearthWindowFlicker', 'Hearth 窗户暖光', 0, 2, 0.05],
            ['atticWindowIntensity', 'Attic 阁楼窗亮度', 0, 2, 0.05],
            ['windStrength', 'Wind 统一风速', 0, 2.5, 0.05],
          ] as const
        ).map(([k, label, min, max, step]) => (
          <label key={k} className="block">
            <div className="flex justify-between text-[10px] text-white/80">
              <span>{label}</span>
              <span>{Number(params[k]).toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={params[k]}
              onChange={(e) => updateParam(k, Number(e.target.value))}
              className="w-full accent-[#D8B77B]"
            />
          </label>
        ))}

        <div className="pt-1 flex items-center justify-between gap-2">
          <span className="text-[10px] text-white/80">Attic 阁楼模式</span>
          <select
            value={params.atticWindowMode}
            onChange={(e) => updateParam('atticWindowMode', e.target.value as AtticWindowMode)}
            className="rounded bg-[#0d1c36] border border-white/20 px-1.5 py-0.5 text-[10px] text-[#F4E9D2]"
          >
            <option value="hearth-calm">hearth-calm</option>
            <option value="secret-pulse">secret-pulse</option>
            <option value="dim">dim</option>
          </select>
        </div>

        <button
          type="button"
          className="w-full mt-1.5 py-1 rounded bg-[#D8B77B]/25 hover:bg-[#D8B77B]/40 border border-[#D8B77B]/40 text-[#F7E9C8] text-[10px] tracking-wider uppercase"
          onClick={onTriggerMeteor}
        >
          Trigger Meteor 触发流星
        </button>
      </div>
    </div>
  );
}
