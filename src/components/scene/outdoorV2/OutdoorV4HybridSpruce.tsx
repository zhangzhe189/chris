import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OutdoorBloomChoreographyState } from './outdoorV2BloomChoreography';
import type { OutdoorV2TreeCalibration } from './outdoorV2Shared';
import type { OutdoorV4TreeTelemetry } from './outdoorV3PropsTypes';

// ============================================================================
// Measured Spruce Contour & Metrics (from public/scenes/outdoor_v4/tree/spruce_manifest.json)
// ============================================================================

const SPRUCE_ASPECT = 0.7646;
const SPRUCE_BOTTOM_MARGIN = 0.01593;
const SPRUCE_USABLE_H_FRAC = 0.9646;

/** 25-slice normalized height -> dense bough half-width (in fraction of total quad height H) */
const SPRUCE_CONTOUR_R: readonly number[] = [
  0.0281, 0.0998, 0.2752, 0.3265, 0.2416,
  0.2389, 0.2575, 0.2446, 0.1774, 0.2042,
  0.1770, 0.1788, 0.1710, 0.1407, 0.1792,
  0.0965, 0.1319, 0.1162, 0.0898, 0.0978,
  0.0805, 0.0575, 0.0354, 0.0292, 0.0018,
];

/** Smoothly interpolated spruce bough half-width fraction at normalized height h in [0..1] */
function sampleSpruceRadiusFrac(h: number): number {
  const hc = THREE.MathUtils.clamp(h, 0, 1);
  const f = hc * (SPRUCE_CONTOUR_R.length - 1);
  const i0 = Math.floor(f);
  const i1 = Math.min(SPRUCE_CONTOUR_R.length - 1, i0 + 1);
  const t = f - i0;
  return SPRUCE_CONTOUR_R[i0] * (1 - t) + SPRUCE_CONTOUR_R[i1] * t;
}

/** Smooth conical envelope for spiral ribbon wrapping (avoids abrupt inward kinks while hugging real tiers!) */
function sampleRibbonRadiusFrac(h: number): number {
  const hc = THREE.MathUtils.clamp(h, 0.06, 0.985);
  const rMid = sampleSpruceRadiusFrac(hc);
  const rLo = sampleSpruceRadiusFrac(Math.max(0.06, hc - 0.048));
  const rHi = sampleSpruceRadiusFrac(Math.min(0.99, hc + 0.048));
  const localSmooth = rLo * 0.28 + rMid * 0.44 + rHi * 0.28;
  const coneEnv = 0.352 * Math.pow(Math.max(0.0, 1.0 - (hc - 0.07) / 0.93), 1.04);
  return Math.max(localSmooth * 0.68 + coneEnv * 0.32, 0.017);
}

/** Deterministic PRNG for repeatable fairy bulb, localized bounce map & flowing stardust placement */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeSlopeQuaternion(normal: [number, number, number]): THREE.Quaternion {
  const n = new THREE.Vector3(...normal).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
}

// ============================================================================
// Cached Texture Loader (WebP primary with PNG fallback + Linear Companion Mask)
// ============================================================================

const loader = new THREE.TextureLoader();
const texCache = new Map<string, Promise<{ texture: THREE.Texture; loadMs: number }>>();

function loadTextureCached(
  url: string,
  maxAniso: number,
  isLinearData: boolean,
  fallbackUrl?: string
): Promise<{ texture: THREE.Texture; loadMs: number }> {
  const key = `${isLinearData ? 'lin' : 'srgb'}:${url}`;
  const existing = texCache.get(key);
  if (existing) return existing;
  const t0 = performance.now();
  const promise = new Promise<{ texture: THREE.Texture; loadMs: number }>((resolve, reject) => {
    const configure = (tex: THREE.Texture) => {
      tex.colorSpace = isLinearData ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      tex.minFilter = isLinearData ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = !isLinearData;
      tex.anisotropy = isLinearData ? 1 : Math.min(8, Math.max(1, maxAniso));
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      resolve({ texture: tex, loadMs: Math.round(performance.now() - t0) });
    };
    loader.load(
      url,
      configure,
      undefined,
      (err) => {
        if (fallbackUrl) {
          loader.load(fallbackUrl, configure, undefined, (err2) => {
            texCache.delete(key);
            reject(err2);
          });
        } else {
          texCache.delete(key);
          reject(err);
        }
      }
    );
  });
  texCache.set(key, promise);
  return promise;
}

function useSpruceTextures(enabled: boolean) {
  const { gl } = useThree();
  const [state, setState] = useState<{
    colorTex: THREE.Texture | null;
    maskTex: THREE.Texture | null;
    loadMs: number;
  }>({ colorTex: null, maskTex: null, loadMs: 0 });

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const maxAniso = gl.capabilities.getMaxAnisotropy?.() ?? 4;
    Promise.all([
      loadTextureCached(
        './scenes/outdoor_v4/tree/spruce_clean.webp',
        maxAniso,
        false,
        './scenes/outdoor_v4/tree/spruce_clean.png'
      ),
      loadTextureCached('./scenes/outdoor_v4/tree/spruce_depth_mask.png', 1, true),
    ])
      .then(([col, msk]) => {
        if (!active) return;
        setState({
          colorTex: col.texture,
          maskTex: msk.texture,
          loadMs: Math.max(col.loadMs, msk.loadMs),
        });
      })
      .catch((err) => {
        console.warn('[OutdoorV4HybridSpruce] Failed to load spruce textures:', err);
      });
    return () => {
      active = false;
    };
  }, [enabled, gl]);

  return state;
}

// ============================================================================
// 1. CPU-Sculpted 3D Conical Spruce Shell Geometry (Full Lower Conifer Volume!)
//    - Guarantees mathematical parity between spruce shell surface zCone(x, h)
//      and 3D fairy bulbs / 3D golden magic ribbon front-back occlusion!
//    - Trunk root anchored cleanly at z=0 on snow; full lower skirt restored
//      now that tree-base gifts are removed in Hybrid V4.1!
// ============================================================================

function computeConicalShellZ(lx: number, h: number, totalH: number, maxReliefZ: number): number {
  const rH = Math.max(0.08, sampleSpruceRadiusFrac(h) * totalH);
  const xRel = lx / rH;
  if (Math.abs(xRel) >= 1.0) return 0.0;
  const dome = Math.sqrt(Math.max(0.0, 1.0 - xRel * xRel));
  // Anchor trunk base cleanly at z=0 on snow while giving the lowest evergreen skirt natural 3D volume!
  const trunkAnchor = THREE.MathUtils.smoothstep(h, 0.022, 0.115);
  const rawZ = dome * Math.min(maxReliefZ, rH * 0.45);
  return rawZ * trunkAnchor;
}

function createConicalSpruceGeometry(
  totalW: number,
  totalH: number,
  maxReliefZ: number
): THREE.BufferGeometry {
  const segX = 32;
  const segY = 48;
  const geo = new THREE.PlaneGeometry(totalW, totalH, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const yCenterOffset = totalH * (0.5 - SPRUCE_BOTTOM_MARGIN);

  for (let i = 0; i < pos.count; i++) {
    const v = uv.getY(i);
    const lx = pos.getX(i);
    // Shift Y so trunk base (v = SPRUCE_BOTTOM_MARGIN) sits strictly at local y = 0!
    const ly = pos.getY(i) + yCenterOffset;
    const h = THREE.MathUtils.clamp((v - SPRUCE_BOTTOM_MARGIN) / SPRUCE_USABLE_H_FRAC, 0, 1);
    const lz = computeConicalShellZ(lx, h, totalH, maxReliefZ);
    pos.setXYZ(i, lx, ly, lz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// 2. Ground-Locked Trunk-Root Contact Shadow & Tree-Well Shade (renderOrder = 4)
//    - Anchored strictly ABOVE SHARP Gaussian snow surface (localY = groundSink + 0.062)
//      so hardware depthTest NEVER clips the contact crease beneath snow splats!
//    - Renders AFTER SnowContactGlowProxy's warm golden bounce pool so the tight
//      bark-snow shadow crease stays crisp while surrounding snow stays warmly lit!
// ============================================================================

function HybridSpruceGroundShadow({
  radiusX,
  radiusZ,
  groundLiftY,
  slopeQuat,
  bloomChoreoRef,
  useBloomComposer,
}: {
  radiusX: number;
  radiusZ: number;
  groundLiftY: number;
  slopeQuat: THREE.Quaternion;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
}) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uVis: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uVis;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float ang = atan(p.y, p.x);
            float organic = 1.0 + 0.11 * sin(ang * 3.0 + 0.55) + 0.065 * cos(ang * 5.0 - 0.9) + 0.035 * sin(ang * 7.0 + 1.2);

            // 1. Tight grounded trunk-root contact crease hugging directly around the bark & low snow cushion
            vec2 qTrunk = (p - vec2(0.012, -0.008)) * vec2(5.8, 9.2) / (0.94 + 0.06 * organic);
            float trunkAo = exp(-dot(qTrunk, qTrunk) * 2.05) * 0.48;

            // 2. Subtle pressed-snow tree-well indentation & soft back-right cast shadow (away from left streetlamp)
            vec2 qWell = (p - vec2(0.055, -0.038)) * vec2(3.25, 4.75) / organic;
            float dWell = length(qWell);
            float castDir = clamp((qWell.x * 0.45 - qWell.y * 0.58) * 0.85 + 0.56, 0.0, 1.0);
            float treeWell = exp(-dWell * dWell * 2.75) * (0.12 + 0.10 * castDir);

            // 3. Very gentle feathered lower-bough canopy shade (preserves luminous warm snow bounce!)
            vec2 qCanopy = (p - vec2(0.05, -0.035)) * vec2(1.16, 1.38) / organic;
            float dC = length(qCanopy);
            float canopyShade = exp(-dC * dC * 3.55) * 0.095 * (1.0 - smoothstep(0.52, 0.92, dC));

            float alpha = clamp((trunkAo + treeWell + canopyShade) * uVis, 0.0, 0.52);
            if (alpha < 0.002) discard;

            // Natural warm-cool winter snow shade (cool twilight slate outer -> soft warm-umber shadow at root crease)
            vec3 colOuter = vec3(0.088, 0.112, 0.192);
            vec3 colCrease = vec3(0.040, 0.040, 0.062);
            vec3 col = mix(colOuter, colCrease, clamp(trunkAo * 1.65, 0.0, 1.0));
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => {
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  }, [mat, useBloomComposer]);

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame(() => {
    const u = bloomChoreoRef.current.u;
    mat.uniforms.uVis.value = 1.0 - THREE.MathUtils.smoothstep(u, 0.04, 0.30);
  });

  return (
    <group position={[0, groundLiftY, 0]} quaternion={slopeQuat}>
      <mesh
        position={[0, 0, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={mat}
        renderOrder={4}
        frustumCulled={false}
      >
        <planeGeometry args={[radiusX * 2, radiusZ * 2]} />
      </mesh>
    </group>
  );
}

// ============================================================================
// 2B. Sculpted 3D Foreground Trunk Snow-Drift Collar (renderOrder = 6)
//     - Wraps organically IN FRONT OF & around the lower trunk root flare
//       so real tactile winter snow buries the cutout corners with genuine 3D parallax!
//     - Matched directly to surrounding lit clearing snow (warm champagne-cream in Hybrid
//       Quiet, cool moonlit snow in Image/Bloom) with feathered drift perimeter!
// ============================================================================

function createTrunkSnowCollarGeometry(
  collarWidth: number,
  collarDepth: number,
  peakHeight: number
): THREE.BufferGeometry {
  const segX = 32;
  const segZ = 14;
  // Built in XZ ground space (u in [0..1] left->right, v in [0..1] back near trunk -> front snow clearing)
  const geo = new THREE.PlaneGeometry(collarWidth, collarDepth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i); // 0 = left, 1 = right
    const v = uv.getY(i); // 0 = front clearing edge (+Z), 1 = back ridge hugging trunk (+0.055m Z)
    const xn = (u - 0.5) * 2.0; // [-1..+1]

    // Shift Z so back ridge sits cleanly right in front of trunk (z = +0.055m) and rolls gently forward into snow clearing
    const lz = 0.055 + (1.0 - v) * collarDepth;

    // Low, soft, wide natural snow-bank cushion cradling the root collar (zero pointy pyramid!)
    const lateralEnv = Math.exp(-xn * xn * 2.25);
    const leftDrift = Math.exp(-Math.pow((xn + 0.40) * 2.1, 2.0)) * 0.34;
    const rightDrift = Math.exp(-Math.pow((xn - 0.36) * 2.2, 2.0)) * 0.28;
    // Gentle broad rounded cushion sloping smoothly to 0 at BOTH front edge (v=0) and back-top edge (v=1)
    const smoothRoll = Math.sin(THREE.MathUtils.clamp(v, 0.0, 1.0) * Math.PI * 0.92);

    // Subtle windblown winter snow-drift unevenness
    const driftLumps =
      1.0 +
      0.14 * Math.sin(xn * 4.8 + 0.7) * (0.35 + 0.65 * v) +
      0.08 * Math.cos(xn * 10.5 - v * 3.2 + 0.35);

    const ly = peakHeight * (lateralEnv * 0.78 + leftDrift + rightDrift) * smoothRoll * driftLumps;

    // Subtle cylindrical wrap around trunk root for authentic left/right drag parallax
    const wrapZ = lz - Math.exp(-xn * xn * 3.0) * 0.022 * v;
    pos.setXYZ(i, pos.getX(i), Math.max(0.0, ly), wrapZ);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function HybridTrunkSnowCollar({
  variant,
  groundLiftY,
  slopeQuat,
  mode,
  bloomChoreoRef,
  useBloomComposer,
  freezeTime,
}: {
  variant: 'desktop' | 'mobile';
  groundLiftY: number;
  slopeQuat: THREE.Quaternion;
  mode: 'image' | 'hybrid';
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}) {
  const isMobile = variant === 'mobile';
  const collarW = isMobile ? 1.48 : 1.32;
  const collarD = isMobile ? 0.58 : 0.50;
  // Subtle low-profile winter snow cushion (~5.8cm Desktop / 6.8cm Mobile) hugging bark naturally!
  const peakH = isMobile ? 0.068 : 0.058;

  const geo = useMemo(
    () => createTrunkSnowCollarGeometry(collarW, collarD, peakH),
    [collarW, collarD, peakH]
  );

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uVis: { value: 1.0 },
          uWarmth: { value: mode === 'hybrid' ? 1.0 : 0.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.FrontSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vWorldPos;
          varying float vHeightNorm;
          void main() {
            vUv = uv;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vHeightNorm = clamp(position.y / ${peakH.toFixed(4)}, 0.0, 1.0);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uVis;
          uniform float uWarmth;
          uniform float uDirectSrgb;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vWorldPos;
          varying float vHeightNorm;

          void main() {
            // u in [-1..1] across width, v in [0..1] from front snow clearing -> back ridge touching bark
            float xn = (vUv.x - 0.5) * 2.0;
            float v = vUv.y;

            // Organic irregular drift contour (zero oval sticker border!)
            float driftNoise =
              0.085 * sin(xn * 6.5 + 0.7) +
              0.052 * cos(xn * 13.5 - v * 4.2 + 0.4) +
              0.028 * sin(xn * 25.0 + v * 9.5);

            // Distance envelope: fullest right around the trunk base (|xn| < 0.42), melting seamlessly into clearing snow!
            float radX = abs(xn) + driftNoise * 0.48;
            float sideFade = 1.0 - smoothstep(0.18, 0.90, radX);
            float frontFade = smoothstep(0.05, 0.48, v + driftNoise * 0.42);
            // Soft organic snow lip wrapping the lower trunk
            float backLipNoise = 0.045 * sin(xn * 15.0 + 0.9) + 0.025 * cos(xn * 29.0 - 0.4);
            float backLip = 1.0 - smoothstep(0.68 + backLipNoise, 0.98, v);

            // Grazing-angle silhouette antialiasing (eliminates 1px polygon step along the snow mound crest under antialias:false!)
            vec3 V = normalize(cameraPosition - vWorldPos);
            float ndv = abs(dot(normalize(vNormalW), V));
            float horizonAA = smoothstep(0.02, 0.36, ndv);

            float bodyMask = sideFade * frontFade * backLip * horizonAA;
            float trunkFocus = 0.46 + 0.54 * exp(-xn * xn * 5.2);
            float alpha = clamp(bodyMask * trunkFocus * 0.90 * uVis, 0.0, 0.88);
            if (alpha < 0.004) discard;

            // Tactile micro-bump snow grain shading matching the snowdrifts along the stone path!
            vec3 N = normalize(vNormalW + vec3(
              0.08 * sin(xn * 24.0 + v * 16.0),
              0.0,
              0.08 * cos(xn * 19.0 - v * 21.0)
            ));

            // Key lights: warm tree canopy directly overhead + subtle warm left bench lamp
            vec3 Ltree = normalize(vec3(0.04, 0.88, 0.46));
            vec3 Llamp = normalize(vec3(-0.78, 0.44, 0.44));
            float ndTree = clamp(dot(N, Ltree) * 0.58 + 0.42, 0.0, 1.0);
            float ndLamp = clamp(dot(N, Llamp), 0.0, 1.0);

            // Calibrated 1-to-1 to measured surrounding SHARP snow right around the tree trunk!
            vec3 snowCrestWarm = vec3(0.74, 0.62, 0.50);
            vec3 snowCrestCool = vec3(0.49, 0.58, 0.72);
            vec3 snowShadeWarm = vec3(0.48, 0.44, 0.46);
            vec3 snowShadeCool = vec3(0.30, 0.38, 0.54);

            vec3 crestCol = mix(snowCrestCool, snowCrestWarm, uWarmth);
            vec3 shadeCol = mix(snowShadeCool, snowShadeWarm, uWarmth);

            float litFactor = clamp(ndTree * 0.76 + ndLamp * 0.14 + vHeightNorm * 0.18, 0.0, 1.0);
            vec3 col = mix(shadeCol, crestCol, smoothstep(0.16, 0.86, litFactor));

            // Gentle warm honey kiss from lowest Christmas tree lights onto snow shoulder
            float upperKiss = smoothstep(0.32, 0.88, vHeightNorm) * smoothstep(0.28, 0.82, v);
            col += vec3(0.065, 0.046, 0.018) * (upperKiss * uWarmth);

            // Delicate soft contact occlusion right along the back seam where bark emerges out of the snow pillow
            float trunkSpan = 1.0 - smoothstep(0.12, 0.36, abs(xn));
            float barkKissAO = smoothstep(0.56, 0.90, v) * trunkSpan;
            col *= mix(1.0, 0.74, barkKissAO);

            // Fine icy snow sparkle grain
            float microGrain = 0.975 + 0.025 * sin(xn * 68.0 + v * 54.0);
            col *= microGrain;
            col = min(col, vec3(0.88)); // Strictly below 0.98 HDR Bloom threshold!

            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [mode, peakH, useBloomComposer]
  );

  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat]
  );

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const u = bloomChoreoRef.current.u;
    const vis = 1.0 - THREE.MathUtils.smoothstep(u, 0.04, 0.28);
    const breath = 0.95 + 0.05 * Math.sin(t * 1.2);
    mat.uniforms.uVis.value = vis;
    mat.uniforms.uWarmth.value = mode === 'hybrid' ? breath * (1.0 - THREE.MathUtils.smoothstep(u, 0.03, 0.26)) : 0.0;
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  });

  return (
    <group position={[0, groundLiftY, 0]} quaternion={slopeQuat}>
      <mesh
        name="HybridTrunkSnowCollar"
        geometry={geo}
        material={mat}
        renderOrder={6}
        frustumCulled={false}
      />
    </group>
  );
}

// ============================================================================
// 3. Shared Fairy Bulb Field + CPU-Baked Localized Per-Bulb Foliage Lightmap!
//    - Every single 3D bulb coordinate maps 1-to-1 onto a 256x335 linear CanvasTexture
//      sampled by the spruce foliage shader so pine needles & snow tufts RIGHT AROUND
//      each bulb glow in warm honey-gold (eliminating "pasted floating dots"!).
//    - R channel = twinkle group A local needle bounce
//    - G channel = twinkle group B local needle bounce (out-of-phase living glow)
//    - B channel = soft warm bough-pocket interior candlelight cushion
// ============================================================================

interface HybridBulbFieldData {
  positions: Float32Array;
  /** [size, phase, speed, warmth] */
  meta: Float32Array;
  /** [embedFactor (0=front twig, 1=deep recessed), heroFlag (0 or 1)] */
  embed: Float32Array;
  lightmapTex: THREE.CanvasTexture;
}

function createHybridBulbFieldAndLightmap(
  totalW: number,
  totalH: number,
  maxReliefZ: number,
  bulbCount: number
): HybridBulbFieldData {
  const rng = createSeededRandom(20261218);
  const positions = new Float32Array(bulbCount * 3);
  const meta = new Float32Array(bulbCount * 4);
  const embed = new Float32Array(bulbCount * 2);
  const usableH = totalH * SPRUCE_USABLE_H_FRAC;
  const goldenAngle = 2.39996323;

  // Offscreen lightmap canvas (linear data texture: R=groupA, G=groupB, B=cluster cushion)
  const mapW = 256;
  const mapH = 335;
  const canvas = document.createElement('canvas');
  canvas.width = mapW;
  canvas.height = mapH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, mapW, mapH);
    ctx.globalCompositeOperation = 'lighter';
  }

  for (let i = 0; i < bulbCount; i++) {
    // Rich natural distribution all the way down to lowest drooping skirt (h=0.085) up to crown (0.955)
    const t = (i + 0.5) / bulbCount;
    const hRaw = 0.085 + Math.pow(t, 0.76) * 0.87;
    // Slight organic tier clustering so bulbs nestle naturally along real drooping bough sprays!
    const tierSnap = Math.sin(hRaw * Math.PI * 15.0) * 0.011;
    const h = THREE.MathUtils.clamp(hRaw + tierSnap, 0.082, 0.958);
    const rH = sampleSpruceRadiusFrac(h) * totalH;

    const angleBase = ((i * goldenAngle) % (Math.PI * 2)) - Math.PI;
    const lateralNorm = Math.sin(angleBase) * (0.14 + 0.82 * Math.sqrt(rng()));
    const lx = lateralNorm * rH * 0.93;
    const ly = h * usableH + (rng() - 0.5) * 0.055;

    // Exact spruce shell depth at (lx, h)
    const zShell = computeConicalShellZ(lx, h, totalH, maxReliefZ);
    // 46% tucked deeply inside pine needle pockets (-0.075..+0.022m), 54% nestled along outer twigs (+0.018..+0.072m)
    const isRecessed = rng() < 0.46;
    const zOffset = isRecessed ? -0.075 + rng() * 0.097 : 0.018 + rng() * 0.054;
    const lz = zShell + zOffset;

    positions[i * 3] = lx;
    positions[i * 3 + 1] = ly;
    positions[i * 3 + 2] = lz;

    // Jewel-like miniature fairy bulbs: 16% warm accent hero bulbs + 84% fine cozy incandescent pinpoints
    const isHero = rng() < 0.16;
    const size =
      (isHero ? 0.112 + rng() * 0.042 : 0.054 + rng() * 0.036) * (isRecessed ? 0.86 : 1.0);
    const phase = rng() * Math.PI * 2;
    const speed = 0.78 + rng() * 1.32;
    const warmth = rng(); // 0 = deep warm vintage tungsten-amber, 1 = honey-champagne gold

    meta[i * 4] = size;
    meta[i * 4 + 1] = phase;
    meta[i * 4 + 2] = speed;
    meta[i * 4 + 3] = warmth;
    embed[i * 2] = isRecessed ? 1.0 : 0.0;
    embed[i * 2 + 1] = isHero ? 1.0 : 0.0;

    // Paint exact 1-to-1 localized needle & snow warm bounce pocket onto the lightmap!
    // Taper radius & intensity cleanly with tree height h so narrow upper crown NEVER over-stacks into yellow-white!
    if (ctx) {
      const u = 0.5 + lx / totalW;
      const v = SPRUCE_BOTTOM_MARGIN + ly / totalH;
      const px = u * mapW;
      const py = (1.0 - v) * mapH;
      const crownTaper = 1.0 - 0.52 * Math.pow(h, 1.25);

      // Recessed bulbs cast slightly richer warm backlight through surrounding pine needles!
      const localRad = (7.2 + size * 44.0) * (isRecessed ? 1.14 : 0.94) * (0.58 + 0.42 * crownTaper);
      const localPeak = (isHero ? 0.42 : 0.27) * (isRecessed ? 1.12 : 0.90) * crownTaper;
      const groupA = i % 2 === 0;
      const gradLocal = ctx.createRadialGradient(px, py, 0, px, py, localRad);
      if (groupA) {
        gradLocal.addColorStop(0.0, `rgba(255, 0, 0, ${Math.min(0.70, localPeak).toFixed(3)})`);
        gradLocal.addColorStop(0.45, `rgba(255, 0, 0, ${(localPeak * 0.32).toFixed(3)})`);
        gradLocal.addColorStop(1.0, 'rgba(255, 0, 0, 0)');
      } else {
        gradLocal.addColorStop(0.0, `rgba(0, 255, 0, ${Math.min(0.70, localPeak).toFixed(3)})`);
        gradLocal.addColorStop(0.45, `rgba(0, 255, 0, ${(localPeak * 0.32).toFixed(3)})`);
        gradLocal.addColorStop(1.0, 'rgba(0, 255, 0, 0)');
      }
      ctx.fillStyle = gradLocal;
      ctx.beginPath();
      ctx.arc(px, py, localRad, 0, Math.PI * 2);
      ctx.fill();

      // Broad warm bough-cluster interior bounce into Blue channel (restrained at spire so dark needles read clearly!)
      const broadRad = (17.0 + size * 64.0) * (0.55 + 0.45 * crownTaper);
      const broadPeak = (isHero ? 0.095 : 0.058) * crownTaper;
      const gradBroad = ctx.createRadialGradient(px, py, 0, px, py, broadRad);
      gradBroad.addColorStop(0.0, `rgba(0, 0, 255, ${broadPeak.toFixed(3)})`);
      gradBroad.addColorStop(0.55, `rgba(0, 0, 255, ${(broadPeak * 0.32).toFixed(3)})`);
      gradBroad.addColorStop(1.0, 'rgba(0, 0, 255, 0)');
      ctx.fillStyle = gradBroad;
      ctx.beginPath();
      ctx.arc(px, py, broadRad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const lightmapTex = new THREE.CanvasTexture(canvas);
  lightmapTex.colorSpace = THREE.NoColorSpace;
  lightmapTex.minFilter = THREE.LinearFilter;
  lightmapTex.magFilter = THREE.LinearFilter;
  lightmapTex.generateMipmaps = false;
  lightmapTex.wrapS = THREE.ClampToEdgeWrapping;
  lightmapTex.wrapT = THREE.ClampToEdgeWrapping;
  lightmapTex.needsUpdate = true;

  return { positions, meta, embed, lightmapTex };
}

function HybridTreeFairyBulbs({
  bulbField,
  bloomChoreoRef,
  useBloomComposer,
  freezeTime,
}: {
  bulbField: HybridBulbFieldData;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}) {
  const { gl, camera, size: vpSize } = useThree();
  const pointsRef = useRef<THREE.Points | null>(null);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 600 },
          uOpacity: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aMeta;
          attribute vec2 aEmbed;
          uniform float uTime;
          uniform float uPointScale;
          varying float vPulse;
          varying float vWarmth;
          varying float vRecessed;
          varying float vHero;

          void main() {
            float sz = aMeta.x;
            float phase = aMeta.y;
            float speed = aMeta.z;
            vWarmth = aMeta.w;
            vRecessed = aEmbed.x;
            vHero = aEmbed.y;

            // Calm, cozy independent incandescent fairy-light breathing
            float wave = 0.5 + 0.5 * sin(uTime * speed + phase);
            float micro = 0.5 + 0.5 * sin(uTime * (speed * 2.05) + phase * 1.65);
            vPulse = 0.54 + 0.34 * wave + 0.12 * micro;

            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            float dist = max(1.0, -mvPos.z);
            gl_PointSize = clamp((sz * (0.86 + 0.20 * vPulse) * uPointScale) / dist, 1.6, 17.5);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          uniform float uDirectSrgb;
          varying float vPulse;
          varying float vWarmth;
          varying float vRecessed;
          varying float vHero;

          void main() {
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;

            // Miniature glass tungsten filament core + warm honey-gold halo nestled into pine twigs
            float core = exp(-r2 * mix(22.0, 17.0, vRecessed));
            float halo = exp(-r2 * mix(4.8, 3.8, vRecessed)) * mix(0.42, 0.50, vRecessed);
            // Hairline subtle micro-glint ONLY on a small subset of hero accent bulbs
            float microCross =
              (exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.8) +
               exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 3.8)) * 0.14 * vHero;

            float edge = 1.0 - smoothstep(0.56, 1.0, sqrt(r2));
            // Recessed bulbs soften slightly as they glow warmly through evergreen needles
            float depthDim = mix(1.0, 0.80, vRecessed);
            float alpha = clamp((core + halo + microCross) * edge * vPulse * depthDim * uOpacity, 0.0, 0.92);
            if (alpha < 0.005) discard;

            vec3 cAmber = vec3(1.00, 0.52, 0.12);
            vec3 cHoney = vec3(1.00, 0.74, 0.30);
            vec3 cPearl = vec3(1.00, 0.91, 0.68);
            vec3 baseCol = mix(cAmber, cHoney, vWarmth);
            // Recessed bulbs shift slightly deeper amber like light filtering through warm needles
            baseCol = mix(baseCol, cAmber * 1.04, vRecessed * 0.32);
            vec3 col = mix(baseCol * 0.88, cPearl * 1.12, clamp(core * 1.18, 0.0, 1.0));

            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    mat.uniforms.uTime.value = t;
    mat.uniforms.uPointScale.value = (vpSize.height * pr) / (2 * Math.tan(fovRad * 0.5));
    const fade = 1.0 - THREE.MathUtils.smoothstep(bloomChoreoRef.current.u, 0.02, 0.24);
    mat.uniforms.uOpacity.value = fade;
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    if (pointsRef.current) pointsRef.current.visible = fade > 0.005;
  });

  return (
    <points ref={pointsRef} name="HybridTreeFairyBulbs" material={mat} renderOrder={6} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[bulbField.positions, 3]} />
        <bufferAttribute attach="attributes-aMeta" args={[bulbField.meta, 4]} />
        <bufferAttribute attach="attributes-aEmbed" args={[bulbField.embed, 2]} />
      </bufferGeometry>
    </points>
  );
}

// ============================================================================
// 4. Silky Golden Magic Spiral Ribbon + Flowing Accompanying Stardust Stream
//    - Refines V4.0's uniform tube into an airy, hand-draped magic silk ribbon:
//      * Graceful full-height diagonal sweep (4.65 turns from h=0.092 to 0.956)
//      * Organic calligraphic width pinch-and-swell + elliptical silky cross-section
//      * Whisper-soft golden mist veil + gossamer companion outer magic wisp
//      * Flowing animated stardust motes streaming gently upward along the ribbon
//    - Preserves exact 3D contour wrapping & hardware depth occlusion behind spruce!
// ============================================================================

const SPIRAL_TURNS = 4.28;
const SPIRAL_H_START = 0.102;
const SPIRAL_H_END = 0.954;
const SPIRAL_PHASE0 = -0.52;

function evalSpiralPoint(
  s: number,
  totalH: number,
  rPadMeters: number,
  phaseOffset: number,
  target: THREE.Vector3,
  outerWispFlare = 0.0
) {
  const usableH = totalH * SPRUCE_USABLE_H_FRAC;
  const h = SPIRAL_H_START + s * (SPIRAL_H_END - SPIRAL_H_START);
  const theta = SPIRAL_PHASE0 + phaseOffset + s * SPIRAL_TURNS * Math.PI * 2;
  // Hand-draped organic bough-sag + subtle multi-harmonic wave (zero rigid CNC helix!)
  const drapeDip =
    (Math.sin(theta * 2.0 + 0.55) * 0.015 + Math.cos(theta * 3.0 - 0.85) * 0.006) *
    (1.0 - s * 0.62);
  const hDraped = THREE.MathUtils.clamp(h + drapeDip, 0.078, 0.968);

  // Subtle radial undulation hugging protruding pine boughs & tucking into recesses
  const rWave = 1.0 + 0.044 * Math.sin(theta * 2.0 - 0.5) + 0.024 * Math.cos(theta * 3.0 + 1.15);
  const wispArc =
    outerWispFlare > 0
      ? outerWispFlare * Math.pow(0.5 + 0.5 * Math.sin(s * 14.5 + 0.4), 2.0) * (1.0 - s * 0.35)
      : 0.0;
  const r =
    sampleRibbonRadiusFrac(hDraped) * totalH * 0.945 * rWave +
    (rPadMeters + wispArc) * (1.0 - s * 0.42);
  const x = Math.cos(theta) * r;
  const z = Math.sin(theta) * r * 0.72;
  const y = hDraped * usableH;
  target.set(x, y, z);
}

function buildOrganicSilkRibbon(
  totalH: number,
  rPadMeters: number,
  phaseOffset: number,
  radiusBottom: number,
  radiusTop: number,
  tubularSegments = 300,
  radialSegments = 8,
  outerWispFlare = 0.0
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= tubularSegments; i++) {
    const p = new THREE.Vector3();
    evalSpiralPoint(i / tubularSegments, totalH, rPadMeters, phaseOffset, p, outerWispFlare);
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(tubularSegments, false);

  const vertCount = (tubularSegments + 1) * (radialSegments + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const sideAxis = new THREE.Vector3();
  const ribbonUp = new THREE.Vector3();
  let vIdx = 0;
  let uvIdx = 0;

  for (let i = 0; i <= tubularSegments; i++) {
    const s = i / tubularSegments;
    curve.getPointAt(s, P);
    curve.getTangentAt(s, tangent).normalize();

    // Build stable ribbon-upright frame (taller vertically like silk ribbon, thinner radially!)
    sideAxis.crossVectors(tangent, upVec);
    if (sideAxis.lengthSq() < 1e-5) sideAxis.copy(frames.normals[i]);
    else sideAxis.normalize();
    ribbonUp.crossVectors(sideAxis, tangent).normalize();

    // Organic calligraphic width pinch-and-swell along the spiral (eliminates uniform LED-pipe feel!)
    const widthWave =
      0.74 +
      0.30 * Math.sin(s * 22.0 + 0.8 + phaseOffset * 3.0) +
      0.14 * Math.cos(s * 41.0 - 0.6);
    const baseRad = THREE.MathUtils.lerp(radiusBottom, radiusTop, Math.pow(s, 0.84)) * widthWave;
    const radVertical = baseRad * 1.38;
    const radDepth = baseRad * 0.72;

    for (let j = 0; j <= radialSegments; j++) {
      const vAng = (j / radialSegments) * Math.PI * 2;
      const cosV = Math.cos(vAng);
      const sinV = Math.sin(vAng);

      positions[vIdx] = P.x + cosV * radDepth * sideAxis.x + sinV * radVertical * ribbonUp.x;
      positions[vIdx + 1] = P.y + cosV * radDepth * sideAxis.y + sinV * radVertical * ribbonUp.y;
      positions[vIdx + 2] = P.z + cosV * radDepth * sideAxis.z + sinV * radVertical * ribbonUp.z;

      N.set(
        (cosV / Math.max(0.001, radDepth)) * sideAxis.x +
          (sinV / Math.max(0.001, radVertical)) * ribbonUp.x,
        (cosV / Math.max(0.001, radDepth)) * sideAxis.y +
          (sinV / Math.max(0.001, radVertical)) * ribbonUp.y,
        (cosV / Math.max(0.001, radDepth)) * sideAxis.z +
          (sinV / Math.max(0.001, radVertical)) * ribbonUp.z
      ).normalize();

      normals[vIdx] = N.x;
      normals[vIdx + 1] = N.y;
      normals[vIdx + 2] = N.z;
      vIdx += 3;

      uvs[uvIdx] = s;
      uvs[uvIdx + 1] = j / radialSegments;
      uvIdx += 2;
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * (radialSegments + 1) + j;
      const b = (i + 1) * (radialSegments + 1) + j;
      const c = (i + 1) * (radialSegments + 1) + (j + 1);
      const d = i * (radialSegments + 1) + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function HybridTreeSpiralGarland({
  totalH,
  isLite,
  variant,
  bloomChoreoRef,
  useBloomComposer,
  freezeTime,
}: {
  totalH: number;
  isLite: boolean;
  variant: 'desktop' | 'mobile';
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}) {
  const { gl, camera, size: vpSize } = useThree();
  const groupRef = useRef<THREE.Group | null>(null);

  // Layer 1: Whisper-soft golden magic mist veil (broad, heavily feathered, zero pipe border!)
  const auraGeo = useMemo(
    () => buildOrganicSilkRibbon(totalH, 0.044, 0.0, 0.128, 0.046, 240, 8, 0.0),
    [totalH]
  );
  // Layer 2: Luminous flowing champagne silk core ribbon (organic calligraphic width swell!)
  const mainGeo = useMemo(
    () => buildOrganicSilkRibbon(totalH, 0.044, 0.0, 0.032, 0.012, 300, 8, 0.0),
    [totalH]
  );
  // Layer 3: Gossamer secondary magic silk edge gently weaving alongside the main stream
  const wispGeo = useMemo(
    () => buildOrganicSilkRibbon(totalH, 0.058, 0.19, 0.014, 0.0055, 220, 6, 0.072),
    [totalH]
  );

  // Layer 4: Flowing golden stardust stream drifting gracefully along the spiral ribbon tangent!
  const stardustCount = isLite ? 150 : variant === 'mobile' ? 240 : 340;
  const stardustBuffers = useMemo(() => {
    const rng = createSeededRandom(987654);
    const positions = new Float32Array(stardustCount * 3);
    const flowDirs = new Float32Array(stardustCount * 3);
    // aMeta: [size, phase, speed, sNorm]
    const meta = new Float32Array(stardustCount * 4);
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const tang = new THREE.Vector3();

    for (let i = 0; i < stardustCount; i++) {
      const s = 0.018 + (i / stardustCount) * 0.964 + (rng() - 0.5) * 0.006;
      const sc = THREE.MathUtils.clamp(s, 0.01, 0.99);
      const isAiryWisp = rng() < 0.28;
      const pad = isAiryWisp ? 0.075 + rng() * 0.065 : 0.044 + (rng() - 0.5) * 0.02;
      const phOff = isAiryWisp ? 0.22 + (rng() - 0.5) * 0.28 : (rng() - 0.5) * 0.09;

      evalSpiralPoint(sc, totalH, pad, phOff, p0, isAiryWisp ? 0.08 : 0.0);
      evalSpiralPoint(Math.min(0.996, sc + 0.014), totalH, pad, phOff, p1, isAiryWisp ? 0.08 : 0.0);
      tang.subVectors(p1, p0).normalize();

      const spread = (isAiryWisp ? 0.13 : 0.055) * (1.0 - sc * 0.42);
      positions[i * 3] = p0.x + (rng() - 0.5) * spread * 2.0;
      positions[i * 3 + 1] = p0.y + (rng() - 0.5) * spread * 1.45;
      positions[i * 3 + 2] = p0.z + (rng() - 0.5) * spread * 1.15;

      // Gentle upward flowing tangent drift + whisper of outward magic float
      const travel = (0.14 + rng() * 0.18) * (1.0 - sc * 0.35);
      flowDirs[i * 3] = tang.x * travel + (rng() - 0.5) * 0.035;
      flowDirs[i * 3 + 1] = tang.y * travel + 0.035 + rng() * 0.035;
      flowDirs[i * 3 + 2] = tang.z * travel + (rng() - 0.5) * 0.025;

      meta[i * 4] = (isAiryWisp ? 0.034 + rng() * 0.042 : 0.042 + rng() * 0.052) * (1.0 - sc * 0.25);
      meta[i * 4 + 1] = rng(); // normalized flow cycle phase [0..1]
      meta[i * 4 + 2] = 0.18 + rng() * 0.24; // calm silk-stream flow speed
      meta[i * 4 + 3] = sc;
    }
    return { positions, flowDirs, meta };
  }, [stardustCount, totalH]);

  const makeRibbonMat = (
    intensity: number,
    coreSharpness: number,
    flowAmp: number,
    wispPulse: number
  ) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uIntensity: { value: intensity },
        uCoreSharp: { value: coreSharpness },
        uFlowAmp: { value: flowAmp },
        uWispPulse: { value: wispPulse },
        uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vNormalV = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uIntensity;
        uniform float uCoreSharp;
        uniform float uFlowAmp;
        uniform float uWispPulse;
        uniform float uDirectSrgb;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;

        void main() {
          float s = vUv.x;
          float endFade = smoothstep(0.0, 0.07, s) * (1.0 - smoothstep(0.92, 1.0, s));
          vec3 V = normalize(vViewPos);
          float ndv = abs(dot(normalize(vNormalV), V));
          // Silky feathered falloff so ribbon melts softly into golden light (zero rigid pipe edge!)
          float core = pow(clamp(ndv, 0.0, 1.0), uCoreSharp);

          // Multi-harmonic upward flowing magic silk shimmer + gentle organic intensity cadence
          float flow1 = 0.5 + 0.5 * sin(s * 26.0 - uTime * 1.95);
          float flow2 = 0.5 + 0.5 * sin(s * 52.0 - uTime * 3.15 + 1.4);
          float silkGrain = 0.86 + 0.14 * sin(s * 120.0 + vUv.y * 12.56 - uTime * 2.4);
          float shimmer = (1.0 - uFlowAmp + uFlowAmp * (0.64 * flow1 + 0.36 * flow2)) * silkGrain;

          // Optional gossamer wisp intermittent breathing so outer magic thread feels ethereal
          float wispEnv = mix(1.0, 0.32 + 0.68 * pow(0.5 + 0.5 * sin(s * 15.0 - uTime * 0.95 + 0.8), 1.4), uWispPulse);

          float alpha = clamp(core * endFade * shimmer * wispEnv * uIntensity * uOpacity, 0.0, 0.94);
          if (alpha < 0.004) discard;

          vec3 cAmber = vec3(1.00, 0.58, 0.14);
          vec3 cGold = vec3(1.00, 0.80, 0.36);
          vec3 cChampagne = vec3(1.00, 0.94, 0.76);
          vec3 col = mix(cAmber, cGold, smoothstep(0.10, 0.62, core));
          col = mix(col, cChampagne * 1.13, smoothstep(0.66, 0.98, core) * (0.72 + 0.28 * flow1));

          if (uDirectSrgb > 0.5) {
            gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), alpha);
          } else {
            gl_FragColor = vec4(col, alpha);
          }
        }
      `,
    });

  const auraMat = useMemo(() => makeRibbonMat(0.32, 4.2, 0.34, 0.0), [useBloomComposer]);
  const mainMat = useMemo(() => makeRibbonMat(0.95, 2.05, 0.32, 0.0), [useBloomComposer]);
  const wispMat = useMemo(() => makeRibbonMat(0.30, 2.35, 0.42, 1.0), [useBloomComposer]);

  const stardustMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPointScale: { value: 600 },
          uOpacity: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec3 aFlowDir;
          attribute vec4 aMeta;
          uniform float uTime;
          uniform float uPointScale;
          varying float vLife;
          varying float vTwinkle;
          varying float vEndFade;
          void main() {
            float sz = aMeta.x;
            float ph = aMeta.y;
            float sp = aMeta.z;
            float s = aMeta.w;

            // Smooth cyclic upward drift along the magic ribbon tangent!
            float cycle = fract(ph + uTime * sp);
            vLife = sin(cycle * 3.14159265);
            vEndFade = smoothstep(0.0, 0.075, s) * (1.0 - smoothstep(0.92, 1.0, s));
            vTwinkle = 0.50 + 0.50 * pow(0.5 + 0.5 * sin(uTime * (2.2 + sp * 6.0) + ph * 24.0), 1.6);

            vec3 pos = position + aFlowDir * (cycle - 0.5);
            vec4 mv = modelViewMatrix * vec4(pos, 1.0);
            gl_PointSize = clamp((sz * (0.72 + 0.48 * vLife * vTwinkle) * uPointScale) / max(1.0, -mv.z), 1.5, 12.5);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          uniform float uDirectSrgb;
          varying float vLife;
          varying float vTwinkle;
          varying float vEndFade;
          void main() {
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float core = exp(-r2 * 11.5);
            float alpha = clamp(core * vLife * vTwinkle * vEndFade * uOpacity * 0.86, 0.0, 0.90);
            if (alpha < 0.005) discard;
            vec3 col = mix(vec3(1.0, 0.68, 0.22), vec3(1.0, 0.93, 0.74) * 1.10, core);
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(
    () => () => {
      auraGeo.dispose();
      mainGeo.dispose();
      wispGeo.dispose();
      auraMat.dispose();
      mainMat.dispose();
      wispMat.dispose();
      stardustMat.dispose();
    },
    [auraGeo, mainGeo, wispGeo, auraMat, mainMat, wispMat, stardustMat]
  );

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const fade = 1.0 - THREE.MathUtils.smoothstep(bloomChoreoRef.current.u, 0.02, 0.22);
    const pr = gl.getPixelRatio();
    const fovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(45);
    const ptScale = (vpSize.height * pr) / (2 * Math.tan(fovRad * 0.5));

    for (const m of [auraMat, mainMat, wispMat]) {
      m.uniforms.uTime.value = t;
      m.uniforms.uOpacity.value = fade;
      m.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    }
    stardustMat.uniforms.uTime.value = t;
    stardustMat.uniforms.uPointScale.value = ptScale;
    stardustMat.uniforms.uOpacity.value = fade;
    stardustMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    if (groupRef.current) groupRef.current.visible = fade > 0.005;
  });

  return (
    <group ref={groupRef} name="HybridTreeSpiralGarland">
      <mesh geometry={auraGeo} material={auraMat} renderOrder={6} frustumCulled={false} />
      <mesh geometry={mainGeo} material={mainMat} renderOrder={6} frustumCulled={false} />
      <mesh geometry={wispGeo} material={wispMat} renderOrder={6} frustumCulled={false} />
      <points material={stardustMat} renderOrder={6} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[stardustBuffers.positions, 3]} />
          <bufferAttribute attach="attributes-aFlowDir" args={[stardustBuffers.flowDirs, 3]} />
          <bufferAttribute attach="attributes-aMeta" args={[stardustBuffers.meta, 4]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

// ============================================================================
// 5. Refined Sculpted 5-Pointed Golden Treetop Star (Reference-Matched!)
//    - Iconic crisp 5-pointed faceted gold star silhouette (matches courtyard refs!)
//    - Layer A (renderOrder=6, behind star): zero-ring exponential golden aura
//    - Layer B (renderOrder=7, NormalBlending): crisp beveled 3D gold star facets
//      -> NEVER blows out to an indistinct white dot on Desktop HDR OR Mobile sRGB!
//    - Layer C (renderOrder=7, restrained Additive): whisper-fine golden crest glint
//    - Smooth fade handoff to V6-B's Bethlehem Star during Bloom / Galaxy!
// ============================================================================

function createSculptedFivePointStarGeometry(outerR: number): THREE.BufferGeometry {
  const pts = 10; // 5 outer tips + 5 inner valleys
  const rOuter = outerR;
  const rInner = outerR * 0.405;
  const zApex = outerR * 0.28;

  const ring: Array<[number, number]> = [];
  for (let i = 0; i < pts; i++) {
    // Point 0 strictly vertical upward (+Y)
    const ang = Math.PI * 0.5 + (i / pts) * Math.PI * 2;
    const rad = i % 2 === 0 ? rOuter : rInner;
    ring.push([Math.cos(ang) * rad, Math.sin(ang) * rad]);
  }

  const positions: number[] = [];
  const colors: number[] = [];

  const pushFacet = (
    center: [number, number, number],
    v1: [number, number, number],
    v2: [number, number, number],
    isLitSide: boolean,
    isOuterFirst: boolean
  ) => {
    positions.push(...center, ...v1, ...v2);
    // Warm sunlit champagne-gold on lit facet vs rich antique honey-gold on shaded facet
    // so every single 3D beveled arm ridge stays razor-clear!
    const cCenter: [number, number, number] = isLitSide ? [1.0, 0.94, 0.72] : [0.95, 0.78, 0.42];
    const cTip: [number, number, number] = isLitSide ? [1.0, 0.84, 0.42] : [0.84, 0.58, 0.20];
    const cValley: [number, number, number] = isLitSide ? [0.92, 0.68, 0.26] : [0.70, 0.44, 0.14];
    const c1 = isOuterFirst ? cTip : cValley;
    const c2 = isOuterFirst ? cValley : cTip;
    colors.push(...cCenter, ...c1, ...c2);
  };

  for (let i = 0; i < pts; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % pts];
    const isOuterFirst = i % 2 === 0;
    // Left half of each star arm catches bright gold light; right half holds sculpted warm gold shade
    const isLitSide = isOuterFirst;
    pushFacet([0, 0, zApex], [x0, y0, 0], [x1, y1, 0], isLitSide, isOuterFirst);
    pushFacet([0, 0, -zApex], [x1, y1, 0], [x0, y0, 0], !isLitSide, !isOuterFirst);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function HybridTreeTopStar({
  apexY,
  starRadius,
  bloomChoreoRef,
  useBloomComposer,
  freezeTime,
}: {
  apexY: number;
  starRadius: number;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  freezeTime: number | null;
}) {
  const groupRef = useRef<THREE.Group | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const auraMeshRef = useRef<THREE.Mesh | null>(null);
  const glintMeshRef = useRef<THREE.Mesh | null>(null);

  const starGeo = useMemo(() => createSculptedFivePointStarGeometry(starRadius), [starRadius]);

  // Sculpted 5-pointed gold star material (NormalBlending ON TOP of back aura -> crisp silhouette!)
  const starMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 1.0 },
          uPulse: { value: 1.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec3 color;
          varying vec3 vCol;
          varying float vRad;
          void main() {
            vCol = color;
            vRad = length(position.xy);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          uniform float uPulse;
          uniform float uDirectSrgb;
          varying vec3 vCol;
          varying float vRad;
          void main() {
            // Keep rich beveled gold contrast clearly legible (strictly bounded below blowout!)
            float centerWarm = exp(-vRad * vRad * 26.0);
            vec3 col = vCol * (0.90 + 0.10 * uPulse);
            // Delicate pearlescent inner hub gleam that gently kisses HDR bloom without white-washing arms
            col = mix(col, vec3(1.04, 0.95, 0.72), centerWarm * 0.42);
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), uOpacity);
            } else {
              gl_FragColor = vec4(col, uOpacity);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  // Seamless zero-circle back golden aura (strictly decays to 0.000 well before quad edge!)
  const auraMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 1.0 },
          uPulse: { value: 1.0 },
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
          uniform float uOpacity;
          uniform float uPulse;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            if (r >= 0.98) discard;
            float r2 = r * r;

            // Smooth quintic border-zeroing envelope with ZERO abrupt linear-HDR alpha discard cutoff!
            // (In EffectComposer linear HDR, discarding at alpha=0.003 creates an ~18/255 sRGB ring jump!)
            float tEdge = clamp(1.0 - smoothstep(0.05, 0.94, r), 0.0, 1.0);
            float safeEdge = tEdge * tEdge * tEdge * tEdge;

            // Soft golden exponential aura cradling the 5-pointed star
            float corona = (exp(-r2 * 26.0) * 0.46 + exp(-r2 * 9.5) * 0.12) * safeEdge;

            // Subtle delicate 5-fold aligned golden glow whispers radiating softly behind the star arms
            float ang = atan(p.y, p.x) - 1.5707963;
            float fiveLobe = pow(0.5 + 0.5 * cos(ang * 5.0), 6.0);
            float rayWhisper = fiveLobe * exp(-r * 6.0) * 0.22 * safeEdge;

            // Very delicate thin vertical/horizontal starlight veil
            float rayV = exp(-abs(p.x) * 36.0) * exp(-abs(p.y) * 5.2) * safeEdge * 0.32;
            float rayH = exp(-abs(p.y) * 36.0) * exp(-abs(p.x) * 5.4) * safeEdge * 0.24;

            float intensity = (corona + rayWhisper + rayV + rayH) * (0.88 + 0.12 * uPulse) * uOpacity;
            float alpha = clamp(intensity, 0.0, 0.85);

            vec3 cAmber = vec3(1.00, 0.60, 0.16);
            vec3 cGold = vec3(1.00, 0.82, 0.40);
            vec3 cWarm = vec3(1.00, 0.93, 0.72);
            vec3 col = mix(cAmber, cGold, smoothstep(0.03, 0.38, intensity));
            col = mix(col, cWarm, smoothstep(0.45, 0.88, intensity));

            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  // Restrained delicate front sparkle glint (adds fairy jewel shimmer without obscuring any gold star facet!)
  const glintMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 1.0 },
          uPulse: { value: 1.0 },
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
          uniform float uOpacity;
          uniform float uPulse;
          uniform float uDirectSrgb;
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            if (r >= 0.96) discard;
            float tEdge = clamp(1.0 - smoothstep(0.06, 0.92, r), 0.0, 1.0);
            float safeEdge = tEdge * tEdge * tEdge * tEdge;

            float pinpoint = exp(-dot(p, p) * 56.0) * 0.30;
            float fineV = exp(-abs(p.x) * 44.0) * exp(-abs(p.y) * 6.0) * 0.22;
            float fineH = exp(-abs(p.y) * 44.0) * exp(-abs(p.x) * 6.2) * 0.18;
            float alpha = clamp((pinpoint + fineV + fineH) * safeEdge * (0.82 + 0.18 * uPulse) * uOpacity, 0.0, 0.38);

            vec3 col = mix(vec3(1.00, 0.84, 0.46), vec3(1.00, 0.96, 0.82), pinpoint * 2.2);
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(
    () => () => {
      starGeo.dispose();
      starMat.dispose();
      auraMat.dispose();
      glintMat.dispose();
    },
    [starGeo, starMat, auraMat, glintMat]
  );

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const fade = 1.0 - THREE.MathUtils.smoothstep(bloomChoreoRef.current.u, 0.02, 0.24);
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.05);

    if (groupRef.current) groupRef.current.visible = fade > 0.005;
    if (meshRef.current) {
      meshRef.current.rotation.y = Math.sin(t * 0.52) * 0.16;
      meshRef.current.scale.setScalar(0.98 + 0.03 * pulse);
    }
    starMat.uniforms.uOpacity.value = fade;
    starMat.uniforms.uPulse.value = pulse;
    starMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    if (auraMeshRef.current) {
      auraMeshRef.current.lookAt(state.camera.position);
      auraMeshRef.current.scale.setScalar(1.0 + 0.05 * pulse);
    }
    auraMat.uniforms.uOpacity.value = fade * 0.88;
    auraMat.uniforms.uPulse.value = pulse;
    auraMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    if (glintMeshRef.current) {
      glintMeshRef.current.lookAt(state.camera.position);
    }
    glintMat.uniforms.uOpacity.value = fade * 0.78;
    glintMat.uniforms.uPulse.value = pulse;
    glintMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  });

  return (
    <group ref={groupRef} name="HybridTreeTopStar" position={[0, apexY + starRadius * 0.16, 0.05]}>
      {/* Layer A: Seamless zero-circle warm golden aura strictly BEHIND the star */}
      <mesh ref={auraMeshRef} position={[0, 0, -0.025]} material={auraMat} renderOrder={6} frustumCulled={false}>
        <planeGeometry args={[starRadius * 7.2, starRadius * 7.2]} />
      </mesh>
      {/* Layer B: Crisp 3D sculpted 5-pointed golden star mesh ON TOP of back aura */}
      <mesh ref={meshRef} geometry={starGeo} material={starMat} renderOrder={7} frustumCulled={false} />
      {/* Layer C: Whisper-delicate front starlight crest glint */}
      <mesh ref={glintMeshRef} position={[0, 0, 0.06]} material={glintMat} renderOrder={7} frustumCulled={false}>
        <planeGeometry args={[starRadius * 3.8, starRadius * 3.8]} />
      </mesh>
    </group>
  );
}

// ============================================================================
// 6. Main Outdoor V4.1 Hybrid Spruce Assembly
//    - Supports mode='image' (pure real spruce control) and mode='hybrid' (refined V4.1 fusion!)
//    - Two-pass spruce rendering (depth prepass @ renderOrder=4 + smooth foliage @ renderOrder=5)
//    - 1-to-1 per-bulb localized foliage bounce lightmap + synced spiral ribbon warm spill
//    - Natural trunk-to-snow contact drift rim + warm upward snow-bounce reflection on lower boughs
//    - Built-in organic edge-to-core dissolve handoff during Bloom/Gather (zero double tree!)
// ============================================================================

export interface OutdoorV4HybridSpruceProps {
  mode: 'image' | 'hybrid';
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  isLite?: boolean;
  freezeTime?: number | null;
  telemetryRef?: MutableRefObject<OutdoorV4TreeTelemetry>;
}

export function OutdoorV4HybridSpruce({
  mode,
  variant,
  calibration,
  bloomChoreoRef,
  useBloomComposer,
  isLite = false,
  freezeTime = null,
  telemetryRef,
}: OutdoorV4HybridSpruceProps) {
  const { colorTex, maskTex, loadMs } = useSpruceTextures(true);
  const slopeQuat = useMemo(
    () => makeSlopeQuaternion(calibration.groundNormal),
    [calibration.groundNormal]
  );

  // Dual-platform spatial calibration matching both V6-B particle tree & finalized reference artwork!
  const spec = useMemo(() => {
    const isMobile = variant === 'mobile';
    const totalH = isMobile ? 6.54 : 5.84;
    const totalW = totalH * SPRUCE_ASPECT;
    const usableH = totalH * SPRUCE_USABLE_H_FRAC;
    const maxReliefZ = isMobile ? 0.78 : 0.70;
    const groundSink = isMobile ? 0.095 : 0.08;
    const worldPos: [number, number, number] = [
      calibration.treeCenter[0],
      calibration.groundY - groundSink,
      calibration.treeCenter[2],
    ];
    const bulbCount = isLite ? 140 : isMobile ? 225 : 275;
    const starRadius = isMobile ? 0.40 : 0.35;
    const shadowRadiusX = totalW * 0.60;
    const shadowRadiusZ = totalW * 0.46;
    return {
      totalH,
      totalW,
      usableH,
      apexY: usableH,
      maxReliefZ,
      groundSink,
      worldPos,
      bulbCount,
      starRadius,
      shadowRadiusX,
      shadowRadiusZ,
    };
  }, [variant, calibration, isLite]);

  const shellGeo = useMemo(
    () => createConicalSpruceGeometry(spec.totalW, spec.totalH, spec.maxReliefZ),
    [spec.totalW, spec.totalH, spec.maxReliefZ]
  );

  // Shared 3D fairy bulbs + exact 1-to-1 CPU-painted localized needle/snow warm bounce lightmap
  const bulbField = useMemo(
    () => createHybridBulbFieldAndLightmap(spec.totalW, spec.totalH, spec.maxReliefZ, spec.bulbCount),
    [spec.totalW, spec.totalH, spec.maxReliefZ, spec.bulbCount]
  );

  useEffect(() => () => bulbField.lightmapTex.dispose(), [bulbField]);

  // Pass 1: Hardware Depth Prepass (renderOrder = 4, colorWrite = false, depthWrite = true)
  const depthPrepassMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uMask: { value: null },
          uDissolve: { value: 0.0 },
        },
        transparent: true,
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        side: THREE.FrontSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform sampler2D uMask;
          uniform float uDissolve;
          varying vec2 vUv;
          void main() {
            float a = texture2D(uMap, vUv).a;
            if (a < 0.58) discard;
            // Sync wavy snow-burial contour strictly INSIDE snow collar height (zero trunk pixels poking below snow!)
            float hNorm = clamp((vUv.y - ${SPRUCE_BOTTOM_MARGIN.toFixed(5)}) / ${SPRUCE_USABLE_H_FRAC.toFixed(5)}, 0.0, 1.0);
            if (hNorm < 0.036) {
              float tx = clamp((vUv.x - 0.5) / 0.044, -1.35, 1.35);
              float snowBurial = 0.0215 + tx * tx * 0.0042
                + 0.0022 * sin(vUv.x * 92.0 + 0.5)
                + 0.0012 * cos(vUv.x * 188.0 - 0.8);
              if (hNorm < snowBurial - 0.0025) discard;
            }
            if (uDissolve > 0.005) {
              float seed = texture2D(uMask, vUv).g;
              if (seed < uDissolve) discard;
            }
            gl_FragColor = vec4(0.0);
          }
        `,
      }),
    []
  );

  // Pass 2: Optical Fusion Foliage Color Pass (renderOrder = 5)
  // Combines nocturnal shadow harmonization + 1-to-1 per-bulb local needle/snow warm bounce +
  // spiral ribbon warm bounce + organic trunk snow-drift grounding & upward warm snow reflection!
  const foliageMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uMask: { value: null },
          uBulbGlowMap: { value: bulbField.lightmapTex },
          uTime: { value: 0.0 },
          uLightsStrength: { value: mode === 'hybrid' ? 1.0 : 0.0 },
          uDissolve: { value: 0.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.FrontSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform sampler2D uMask;
          uniform sampler2D uBulbGlowMap;
          uniform float uTime;
          uniform float uLightsStrength;
          uniform float uDissolve;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec4 tex = texture2D(uMap, vUv);
            float alpha = tex.a;
            if (alpha < 0.03) discard;

            vec3 mask = texture2D(uMask, vUv).rgb;
            float zRelief = mask.r;
            float dissolveSeed = mask.g;
            float snowMask = mask.b;

            // Organic edge-to-core dissolve during Bloom Stage 1
            float dissolveGlow = 0.0;
            if (uDissolve > 0.002) {
              float edge = smoothstep(uDissolve - 0.08, uDissolve + 0.03, dissolveSeed);
              if (edge < 0.01) discard;
              dissolveGlow = (1.0 - smoothstep(0.0, 0.45, edge)) * smoothstep(0.0, 0.14, uDissolve);
              alpha *= edge;
            }

            vec3 col = tex.rgb;
            float hNorm = clamp((vUv.y - ${SPRUCE_BOTTOM_MARGIN.toFixed(5)}) / ${SPRUCE_USABLE_H_FRAC.toFixed(5)}, 0.0, 1.0);
            float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
            float needleMask = 1.0 - snowMask;

            // 1. Nocturnal Winter Atmosphere Harmonization (deep forest shadow contrast + moonlit snow tips)
            float shadowMask = 1.0 - smoothstep(0.05, 0.48, luma);
            col = mix(vec3(luma), col, mix(0.90, 0.96, snowMask));
            vec3 nightBlue = vec3(0.38, 0.56, 0.90);
            col = mix(col, col * nightBlue * 1.10 + vec3(0.005, 0.013, 0.034), shadowMask * 0.30);

            // Subtle moonlit silver-blue rim strictly along unlit outer snow-dusted tips
            float outerRim = (1.0 - smoothstep(0.12, 0.68, zRelief)) * (0.42 + 0.58 * snowMask);
            col += vec3(0.042, 0.072, 0.132) * outerRim * (0.55 + 0.45 * hNorm);

            // Subtle left-side warm bench streetlamp kiss on lower-left boughs
            float leftLamp = smoothstep(0.66, 0.08, vUv.x) * (1.0 - smoothstep(0.08, 0.56, hNorm));
            col += col * vec3(1.0, 0.74, 0.38) * (leftLamp * 0.14);

            // 2. Hybrid Mode Localized Embedded Warm-Gold Illumination on Real Pine Needles & Branch Snow!
            if (uLightsStrength > 0.005) {
              float breath = 0.94 + 0.06 * sin(uTime * 1.22);
              float canopyBand = smoothstep(0.065, 0.16, hNorm) * (1.0 - smoothstep(0.93, 0.996, hNorm));
              // Preserve deep evergreen needle richness in upper spire so the narrow crown NEVER overexposes!
              float crownGuard = 1.0 - 0.36 * smoothstep(0.62, 0.96, hNorm);

              // A) Exact 1-to-1 Per-Bulb Localized Needle & Snow Warm-Gold Illumination (uBulbGlowMap!)
              vec3 bGlow = texture2D(uBulbGlowMap, vUv).rgb;
              float twA = 0.87 + 0.13 * sin(uTime * 1.38 + 0.4);
              float twB = 0.87 + 0.13 * sin(uTime * 1.16 + 2.3);
              float localBulbLight = clamp((bGlow.r * twA + bGlow.g * twB) * 1.18, 0.0, 1.05);
              float clusterWarmth = clamp(bGlow.b * 1.25, 0.0, 0.85);

              // Needles immediately around each bulb glow rich translucent golden-olive (preserving deep dark crevices!)
              vec3 needleSpill = (col * vec3(1.32, 0.96, 0.36) + vec3(0.052, 0.032, 0.006)) * needleMask;
              // Snow tufts right beside each bulb catch warm champagne-apricot candlelight without clipping to yellow-white!
              vec3 snowSpill = (mix(col * 0.92, vec3(0.98, 0.74, 0.36), 0.56) + vec3(0.032, 0.018, 0.004)) * snowMask;
              col += (needleSpill + snowSpill) * (localBulbLight * 0.52 * crownGuard * uLightsStrength);

              // Cozy interior bough-pocket warm candlelight cushion (keeps outer unlit shadows deep nocturnal emerald!)
              float coreWrap = (0.24 + 0.76 * zRelief) * canopyBand;
              vec3 warmInterior = vec3(1.00, 0.68, 0.24);
              col += (col * 0.98 + vec3(0.036, 0.020, 0.004)) * warmInterior *
                ((coreWrap * 0.26 + clusterWarmth * 0.34) * crownGuard * breath * uLightsStrength);

              // B) Analytical proximity spill synced to the 4.28-turn Golden Magic Silk Ribbon!
              float sApprox = clamp((hNorm - ${SPIRAL_H_START.toFixed(4)}) / ${(SPIRAL_H_END - SPIRAL_H_START).toFixed(4)}, 0.0, 1.0);
              float ribTheta = ${SPIRAL_PHASE0.toFixed(4)} + sApprox * ${(SPIRAL_TURNS * Math.PI * 2).toFixed(5)};
              float frontness = smoothstep(-0.14, 0.36, sin(ribTheta));
              float rConeFrac = max(0.04, 0.32 * pow(max(0.0, 1.0 - (hNorm - 0.07) / 0.93), 1.04));
              float ribU = 0.5 + (cos(ribTheta) * rConeFrac) / ${SPRUCE_ASPECT.toFixed(4)};
              float distU = abs(vUv.x - ribU);
              float spiralSpill = exp(-distU * distU * 24.0) * frontness * canopyBand;
              col += (mix(col * 1.12, vec3(0.98, 0.74, 0.34), snowMask * 0.52) + vec3(0.034, 0.018, 0.004))
                * vec3(1.0, 0.72, 0.28)
                * (spiralSpill * 0.50 * crownGuard * breath * uLightsStrength);

              // C) Warm upward golden snow-bounce illuminating trunk bark & undersides of lowest drooping boughs!
              float bottomBounce = smoothstep(0.018, 0.068, hNorm) * (1.0 - smoothstep(0.085, 0.24, hNorm));
              col += (col * 0.95 + vec3(0.028, 0.016, 0.004)) * vec3(1.00, 0.72, 0.30) * (bottomBounce * 0.44 * breath * uLightsStrength);

              // D) Restrained warm 5-point crown star spill illuminating topmost spire tips cleanly!
              float starCrown = smoothstep(0.87, 0.994, hNorm) * exp(-pow((vUv.x - 0.5) * 8.5, 2.0));
              col += vec3(1.0, 0.84, 0.48) * (starCrown * 0.18 * breath * uLightsStrength);
            }

            // 3. Organic Snow-Buried Trunk Grounding (eliminates flat cutout corners & fuses bark strictly inside snow collar!)
            if (hNorm < 0.052) {
              // Normalized lateral offset across the trunk width ([-1..+1])
              float tx = clamp((vUv.x - 0.5) / 0.044, -1.35, 1.35);
              // Undulating snow-bank burial line positioned strictly INSIDE HybridTrunkSnowCollar (worldY > groundY+0.025m!)
              // Completely buries studio cutout corners so ZERO dark pixels ever poke below the snow cushion!
              float snowBurial = 0.0215 + tx * tx * 0.0042
                + 0.0022 * sin(vUv.x * 92.0 + 0.5)
                + 0.0012 * cos(vUv.x * 188.0 - 0.8);
              float dSnow = hNorm - snowBurial;

              // A) Subtle dark wet-bark contact AO directly above the wavy snow lip
              float contactBand = exp(-max(dSnow, 0.0) * 155.0) * smoothstep(-0.004, 0.0025, dSnow);
              col *= mix(1.0, 0.66, contactBand * 0.84);

              // B) Subtle windblown snow frost flecks nestled in the lowest bark crevices right above snow line
              float barkCrevice = smoothstep(0.34, 0.92, sin(vUv.x * 260.0 + hNorm * 90.0) * cos(vUv.x * 145.0 - hNorm * 160.0));
              float nearSnowLip = (1.0 - smoothstep(0.0, 0.016, max(dSnow, 0.0))) * smoothstep(-0.003, 0.002, dSnow);
              vec3 matchedSnow = mix(vec3(0.46, 0.54, 0.68), vec3(0.68, 0.57, 0.47), uLightsStrength);
              col = mix(col, matchedSnow, barkCrevice * nearSnowLip * 0.30);

              // C) Smoothly fuse the buried bottom rim into exact matched snow color & feather alpha cleanly inside snow collar!
              float buryBlend = 1.0 - smoothstep(-0.002, 0.0068, dSnow);
              col = mix(col, matchedSnow * 0.95, buryBlend * 0.82);
              alpha *= smoothstep(-0.0038, 0.0055, dSnow);
            }

            // 4. Refined Exposure + Soft-Knee Ceiling (< 0.91 so deep evergreen depth & crisp needles shine!)
            float baseExp = mix(0.82, 0.87, uLightsStrength);
            col *= baseExp;
            if (dissolveGlow > 0.005) {
              col += vec3(1.15, 0.86, 0.42) * dissolveGlow * 1.1;
            } else {
              col = col / (1.0 + max(vec3(0.0), col - vec3(0.72)) * 0.86);
              col = min(col, vec3(0.91));
            }

            if (alpha < 0.015) discard;
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [mode, useBloomComposer, bulbField.lightmapTex]
  );

  useEffect(() => {
    depthPrepassMat.uniforms.uMap.value = colorTex;
    depthPrepassMat.uniforms.uMask.value = maskTex;
    foliageMat.uniforms.uMap.value = colorTex;
    foliageMat.uniforms.uMask.value = maskTex;
    foliageMat.uniforms.uBulbGlowMap.value = bulbField.lightmapTex;
  }, [depthPrepassMat, foliageMat, colorTex, maskTex, bulbField.lightmapTex]);

  useEffect(() => {
    foliageMat.uniforms.uLightsStrength.value = mode === 'hybrid' ? 1.0 : 0.0;
    foliageMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  }, [foliageMat, mode, useBloomComposer]);

  useEffect(
    () => () => {
      shellGeo.dispose();
      depthPrepassMat.dispose();
      foliageMat.dispose();
    },
    [shellGeo, depthPrepassMat, foliageMat]
  );

  const treeGroupRef = useRef<THREE.Group | null>(null);
  const depthMeshRef = useRef<THREE.Mesh | null>(null);
  const colorMeshRef = useRef<THREE.Mesh | null>(null);
  const worldVec = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const t = freezeTime !== null ? freezeTime : state.clock.getElapsedTime();
    const u = bloomChoreoRef.current.u;

    const dissolve = THREE.MathUtils.smoothstep(u, 0.03, 0.30);
    const visible = dissolve < 0.995;

    depthPrepassMat.uniforms.uDissolve.value = dissolve;
    foliageMat.uniforms.uTime.value = t;
    foliageMat.uniforms.uDissolve.value = dissolve;
    foliageMat.uniforms.uLightsStrength.value = mode === 'hybrid' ? 1.0 - dissolve * 0.4 : 0.0;
    foliageMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    if (depthMeshRef.current) depthMeshRef.current.visible = visible;
    if (colorMeshRef.current) colorMeshRef.current.visible = visible;

    const grp = treeGroupRef.current;
    if (grp) {
      grp.getWorldPosition(worldVec);
      const dx = state.camera.position.x - worldVec.x;
      const dz = state.camera.position.z - worldVec.z;
      const camYaw = Math.atan2(dx, dz);
      grp.rotation.y = 0.08 + (camYaw - 0.08) * 0.16;
    }

    if (telemetryRef) {
      telemetryRef.current = {
        mode,
        loaded: Boolean(colorTex && maskTex),
        loadMs,
        dissolve: Number(dissolve.toFixed(3)),
        bulbCount: mode === 'hybrid' ? spec.bulbCount : 0,
        ribbonTurns: mode === 'hybrid' ? SPIRAL_TURNS : 0,
      };
    }
  });

  if (!colorTex || !maskTex) return null;

  return (
    <group name="OutdoorV4HybridSpruceRoot" position={spec.worldPos}>
      {/* Ground-Locked Trunk Contact Shadow & Tree-Well Shade (strictly ABOVE Gaussian snow floor @ groundY+0.062m!) */}
      <HybridSpruceGroundShadow
        radiusX={spec.shadowRadiusX}
        radiusZ={spec.shadowRadiusZ}
        groundLiftY={spec.groundSink + 0.062}
        slopeQuat={slopeQuat}
        bloomChoreoRef={bloomChoreoRef}
        useBloomComposer={useBloomComposer}
      />

      {/* 3D Sculpted Foreground Snow-Drift Collar wrapping around lower trunk root flare (renderOrder = 6) */}
      <HybridTrunkSnowCollar
        variant={variant}
        groundLiftY={spec.groundSink + 0.036}
        slopeQuat={slopeQuat}
        mode={mode}
        bloomChoreoRef={bloomChoreoRef}
        useBloomComposer={useBloomComposer}
        freezeTime={freezeTime}
      />

      {/* 3D Conical-Shell Spruce + Embedded Bulbs + Silky Magic Ribbon + Sculpted 5-Point Star */}
      <group ref={treeGroupRef}>
        <mesh
          ref={depthMeshRef}
          name="HybridSpruceDepthPrepass"
          geometry={shellGeo}
          material={depthPrepassMat}
          renderOrder={4}
          frustumCulled={false}
        />
        <mesh
          ref={colorMeshRef}
          name="HybridSpruceFoliage"
          geometry={shellGeo}
          material={foliageMat}
          renderOrder={5}
          frustumCulled={false}
        />

        {mode === 'hybrid' && (
          <>
            <HybridTreeFairyBulbs
              bulbField={bulbField}
              bloomChoreoRef={bloomChoreoRef}
              useBloomComposer={useBloomComposer}
              freezeTime={freezeTime}
            />
            <HybridTreeSpiralGarland
              totalH={spec.totalH}
              isLite={isLite}
              variant={variant}
              bloomChoreoRef={bloomChoreoRef}
              useBloomComposer={useBloomComposer}
              freezeTime={freezeTime}
            />
            <HybridTreeTopStar
              apexY={spec.apexY}
              starRadius={spec.starRadius}
              bloomChoreoRef={bloomChoreoRef}
              useBloomComposer={useBloomComposer}
              freezeTime={freezeTime}
            />
          </>
        )}
      </group>
    </group>
  );
}

export default OutdoorV4HybridSpruce;
