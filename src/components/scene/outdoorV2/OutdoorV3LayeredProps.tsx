import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OutdoorBloomChoreographyState } from './outdoorV2BloomChoreography';
import {
  getOutdoorReservedAnchors,
  type OutdoorMasterRevision,
  type OutdoorV2TreeCalibration,
} from './outdoorV2Shared';
import type {
  OutdoorV3PropFlags,
  OutdoorV3PropTelemetry,
  OutdoorV3PropTriggerBus,
} from './outdoorV3PropsTypes';
import { playOutdoorAcousticCue } from './outdoorV5Living';

// ============================================================================
// Cached High-Quality Transparent PNG Loader (with Load Telemetry & Anisotropy)
// ============================================================================

const textureLoader = new THREE.TextureLoader();
const textureCache = new Map<string, Promise<{ texture: THREE.Texture; loadMs: number }>>();

function loadCachedTexture(
  url: string,
  maxAnisotropy: number,
  isDataLinear = false
): Promise<{ texture: THREE.Texture; loadMs: number }> {
  const cacheKey = `${isDataLinear ? 'lin' : 'srgb'}:${url}`;
  const existing = textureCache.get(cacheKey);
  if (existing) return existing;
  const t0 = performance.now();
  const promise = new Promise<{ texture: THREE.Texture; loadMs: number }>((resolve, reject) => {
    textureLoader.load(
      url,
      (tex) => {
        tex.colorSpace = isDataLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        tex.minFilter = isDataLinear ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = !isDataLinear;
        tex.anisotropy = isDataLinear ? 1 : Math.min(8, Math.max(1, maxAnisotropy));
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        resolve({ texture: tex, loadMs: Math.round(performance.now() - t0) });
      },
      undefined,
      (err) => {
        textureCache.delete(cacheKey);
        reject(err);
      }
    );
  });
  textureCache.set(cacheKey, promise);
  return promise;
}

function useCachedPngProp(url: string | undefined, enabled: boolean, isDataLinear = false) {
  const { gl } = useThree();
  const [state, setState] = useState<{ texture: THREE.Texture | null; loadMs: number }>({
    texture: null,
    loadMs: 0,
  });

  useEffect(() => {
    if (!enabled || !url) {
      setState({ texture: null, loadMs: 0 });
      return;
    }
    let active = true;
    const maxAniso = gl.capabilities.getMaxAnisotropy?.() ?? 4;
    loadCachedTexture(url, maxAniso, isDataLinear)
      .then(({ texture, loadMs }) => {
        if (!active) return;
        setState({ texture, loadMs });
      })
      .catch((err) => {
        console.warn(`[OutdoorV3LayeredProps] Failed to load ${url}:`, err);
      });
    return () => {
      active = false;
    };
  }, [url, enabled, isDataLinear, gl]);

  return state;
}

// ============================================================================
// SHARP 3D Spatial Grounding Helpers (Shared with Outdoor V3 Anchors)
// ============================================================================

function getReservedAnchorPos(
  variant: 'desktop' | 'mobile',
  anchorId: string,
  fallback: [number, number, number],
  masterRev: OutdoorMasterRevision = 'v5_1'
): [number, number, number] {
  const found = getOutdoorReservedAnchors(variant, masterRev).find((a) => a.id === anchorId);
  return found ? found.pos3 : fallback;
}

function sampleWorldClearingY(x: number, z: number, calibration: OutdoorV2TreeCalibration): number {
  const { a, b, c } = calibration.groundPlane;
  return a * x + b * z + c;
}

function sampleAnchoredSnowY(
  x: number,
  z: number,
  anchor: [number, number, number],
  calibration: OutdoorV2TreeCalibration
): number {
  const { a, b } = calibration.groundPlane;
  return anchor[1] + a * (x - anchor[0]) + b * (z - anchor[2]);
}

function makeSlopeQuaternion(normal: [number, number, number]): THREE.Quaternion {
  const n = new THREE.Vector3(...normal).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
}

// ============================================================================
// 1. SHARP 3D Foreground Depth Occluder (renderOrder = 4, colorWrite = false)
//    Writes exact metric 3D depth of foreground Merry Christmas sign, lanterns,
//    logs, bench & right snowy pine sapling into the hardware Z-buffer so our
//    midground PNG props (renderOrder = 5/6) receive true 3D parallax occlusion!
//    Uses 0.65m safety bias so Phase 2 foreground lantern flames NEVER clip.
// ============================================================================

function OutdoorV3SharpFgOccluder({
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
      ? `./scenes/${folder}/env/fg_occ_mobile.png`
      : `./scenes/${folder}/env/fg_occ_desktop.png`;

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
        // Ignore gracefully if absent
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
  const segX = variant === 'mobile' ? 64 : 112;
  const segY = variant === 'mobile' ? 112 : 64;

  const occMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOccMap: { value: null },
          uInSize: { value: new THREE.Vector2(inW, inH) },
          uFx: { value: 814.635 },
          uDepthMin: { value: 3.5 },
          uDepthMax: { value: 16.0 },
          // +0.65m safety bias matches Phase 2 sky occluder: keeps foreground lantern flames clear
          // while still sitting 4.5m+ in front of midground Snowman/Sled/Gift Cluster!
          uSafetyBias: { value: 0.65 },
        },
        transparent: true,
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
            vec3 sampleData = texture2D(uOccMap, uv).rgb;
            float zMeters = mix(uDepthMin, uDepthMax, sampleData.r) + uSafetyBias;
            float px = uv.x * uInSize.x;
            float py = (1.0 - uv.y) * uInSize.y;
            float wx = ((px - uInSize.x * 0.5) / uFx) * zMeters;
            float wy = -((py - uInSize.y * 0.5) / uFx) * zMeters;
            float wz = -zMeters;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(wx, wy, wz, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uOccMap;
          varying vec2 vUv;
          void main() {
            float mask = texture2D(uOccMap, vUv).g;
            if (mask < 0.45) discard;
            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          }
        `,
      }),
    [inW, inH]
  );

  useEffect(() => {
    occMat.uniforms.uOccMap.value = occTex;
  }, [occMat, occTex]);

  useEffect(() => () => occMat.dispose(), [occMat]);

  if (!occTex) return null;

  return (
    <mesh
      name="OutdoorV3SharpFgDepthOccluder"
      material={occMat}
      renderOrder={4}
      frustumCulled={false}
    >
      <planeGeometry args={[1, 1, segX, segY]} />
    </mesh>
  );
}

// ============================================================================
// 2. Sculpted Snow-Plane Contact Shadow (renderOrder = 4)
//    Tailored cool twilight winter-indigo snow depression AO (zero black mud!)
//    Shapes: 'round' (Snowman), 'sled' (dual-runner angled), 'cluster' (gift mound)
// ============================================================================

type ContactShadowShape = 'round' | 'sled' | 'cluster';

function SnowPlaneContactShadow({
  shape,
  radiusX,
  radiusZ,
  opacity,
  yaw = 0,
  yOffset = 0.015,
  warmRimStrength = 0.0,
  useBloomComposer,
}: {
  shape: ContactShadowShape;
  radiusX: number;
  radiusZ: number;
  opacity: number;
  yaw?: number;
  yOffset?: number;
  warmRimStrength?: number;
  useBloomComposer: boolean;
}) {
  const shapeCode = shape === 'sled' ? 1.0 : shape === 'cluster' ? 2.0 : 0.0;

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: opacity },
          uShape: { value: shapeCode },
          uWarmRim: { value: warmRimStrength },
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
          uniform float uOpacity;
          uniform float uShape;
          uniform float uWarmRim;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float ang = atan(p.y, p.x);
            float organic = 1.0 + 0.06 * sin(ang * 3.0 + 0.7) + 0.035 * cos(ang * 5.0 - 0.5);
            float ao = 0.0;

            if (uShape < 0.5) {
              // Snowman: crisp ambient-occlusion snow-cup directly under snowball + soft moonlit right-rear tail
              vec2 qCore = (p - vec2(0.0, -0.04)) / organic;
              float dCore = length(qCore);
              vec2 qCast = (p - vec2(0.16, 0.04)) * vec2(0.84, 1.08);
              float dCast = length(qCast);
              float crease = exp(-dCore * dCore * 8.5) * 0.75;
              float core = exp(-dCore * dCore * 3.4) * 0.45;
              float castS = exp(-dCast * dCast * 2.4) * 0.34;
              float edge = 1.0 - smoothstep(0.56, 0.98, min(dCore, dCast));
              ao = (crease + core + castS) * edge;
            } else if (uShape < 1.5) {
              // Sled: crisp twin curved runner snow-tracks + soft under-deck occlusion shadow
              // Slight diagonal slant in p.y matches the sled's 3/4 perspective runner footprint!
              float slant = p.x * 0.18;
              float frontRunner = exp(-pow((p.y + 0.22 - slant) / 0.15, 2.0)) * exp(-pow((p.x + 0.02) / 0.82, 2.0));
              float backRunner = exp(-pow((p.y - 0.24 - slant) / 0.17, 2.0)) * exp(-pow((p.x - 0.03) / 0.78, 2.0));
              float deck = exp(-(p.x * p.x * 2.4 + pow(p.y - slant * 0.6, 2.0) * 3.4)) * 0.52;
              float edge = 1.0 - smoothstep(0.68, 0.99, length(p * vec2(0.94, 1.02)));
              ao = (frontRunner * 0.88 + backRunner * 0.62 + deck) * edge;
            } else {
              // Gift Cluster: tight V-contour multi-box footprint hugging front-center kraft box & angled side boxes
              // Remember after -PI/2 X rotation: p.y < 0 is +Z (toward camera), p.y > 0 is -Z (toward tree center)
              vec2 qL = (p - vec2(-0.54, 0.16)) * vec2(2.05, 1.85);
              vec2 qFL = (p - vec2(-0.26, -0.10)) * vec2(1.95, 2.05);
              vec2 qC = (p - vec2(0.05, -0.20)) * vec2(1.80, 2.10);
              vec2 qFR = (p - vec2(0.36, -0.08)) * vec2(1.95, 2.00);
              vec2 qR = (p - vec2(0.60, 0.14)) * vec2(2.15, 1.90);
              float boxes = max(
                max(exp(-dot(qL, qL) * 2.6), exp(-dot(qFL, qFL) * 2.8)),
                max(exp(-dot(qC, qC) * 2.9), max(exp(-dot(qFR, qFR) * 2.8), exp(-dot(qR, qR) * 2.6)))
              );
              float backBed = exp(-(p.x * p.x * 2.0 + pow(p.y - 0.18, 2.0) * 3.4)) * 0.44;
              float edge = 1.0 - smoothstep(0.62, 0.97, length(p * vec2(0.98, 1.05)) / organic);
              ao = (boxes * 0.90 + backBed) * edge;
            }

            float alpha = clamp(ao * uOpacity, 0.0, 0.68);
            if (alpha < 0.004) discard;

            // Cool twilight winter-snow indigo shadow (softly warmed where tree-base golden pool hits the snow)
            vec3 coolSnowShadow = vec3(0.032, 0.062, 0.165);
            vec3 warmTintedShadow = vec3(0.145, 0.098, 0.072);
            vec3 col = mix(coolSnowShadow, warmTintedShadow, uWarmRim * 0.55);
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [opacity, shapeCode, warmRimStrength, useBloomComposer]
  );

  useEffect(() => {
    mat.uniforms.uOpacity.value = opacity;
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  }, [mat, opacity, useBloomComposer]);

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh
      position={[0, yOffset, 0]}
      rotation={[-Math.PI / 2, 0, yaw]}
      material={mat}
      renderOrder={4}
    >
      <planeGeometry args={[radiusX * 2, radiusZ * 2]} />
    </mesh>
  );
}

// ============================================================================
// 2B. Ray-Projected Exact-Contour Gift Ground Fusion
//     - Mesh A (renderOrder = 6, behind card): Deep contact crease AO + cast snow shadow
//       Renders STRICTLY AFTER SnowContactGlowProxy (renderOrder 4-5) so golden floor glow
//       NEVER washes out the crisp dark base contact line underneath each box!
//     - Mesh B (renderOrder = 6, sort-anchored in front of card): Whisper-soft foreground
//       displaced snow-drift wisps hugging the lowest 2-3cm in front of front boxes!
// ============================================================================

interface BakedGroundShadowSpec {
  url: string;
  offsetXZ: [number, number];
  radiusX: number;
  radiusZ: number;
  /** Vertical lift above spec.worldPos[1] so the plane rests strictly on SHARP clearingPlane */
  yLift: number;
  creaseOpacity: number;
  castOpacity: number;
  snowRidgeOpacity: number;
}

function BakedGiftGroundFusion({
  cfg,
  slopeQuat,
  bloomChoreoRef,
  useBloomComposer,
}: {
  cfg: BakedGroundShadowSpec;
  slopeQuat: THREE.Quaternion;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
}) {
  const { texture: shadowMap } = useCachedPngProp(cfg.url, true, true);

  // Mesh A material: razor-tight dark contact crease (R) + directional cast shadow (G)
  const shadowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uShadowMap: { value: null },
          uCreaseOp: { value: cfg.creaseOpacity },
          uCastOp: { value: cfg.castOpacity },
          uTreeWarmth: { value: 1.0 },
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
          uniform sampler2D uShadowMap;
          uniform float uCreaseOp;
          uniform float uCastOp;
          uniform float uTreeWarmth;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec4 sh = texture2D(uShadowMap, vUv);
            float crease = sh.r;
            float castS = sh.g;
            float border = sh.a;

            // Deep physical contact crease directly where boxes press into snow + softer cast shadow penumbra
            float aCrease = pow(clamp(crease, 0.0, 1.0), 1.05) * uCreaseOp;
            float aCast = pow(clamp(castS, 0.0, 1.0), 1.22) * uCastOp * (0.76 + 0.24 * uTreeWarmth);
            float alpha = clamp(max(aCrease, aCast * 0.84) + aCrease * aCast * 0.30, 0.0, 0.86) * border;
            if (alpha < 0.004) discard;

            // Color calibration: deep cool-warm umber-indigo in the tightest base crevice (matches bench & cabin steps),
            // transitioning to natural twilight winter snow-blue in the outer cast penumbra
            vec3 creaseCool = vec3(0.015, 0.028, 0.082);
            vec3 creaseWarm = vec3(0.032, 0.022, 0.024);
            vec3 castCool = vec3(0.036, 0.068, 0.172);
            vec3 castWarm = vec3(0.095, 0.072, 0.076);

            float creaseWeight = clamp(aCrease / max(0.001, aCrease + aCast * 0.65), 0.0, 1.0);
            vec3 colCrease = mix(creaseCool, creaseWarm, uTreeWarmth * 0.58);
            vec3 colCast = mix(castCool, castWarm, uTreeWarmth * 0.42);
            vec3 col = mix(colCast, colCrease, creaseWeight);

            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [cfg.creaseOpacity, cfg.castOpacity, useBloomComposer]
  );

  // Mesh B material: whisper-soft foreground pressed-snow drift wisps (B channel) overlapping lowest front base edge
  const ridgeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uShadowMap: { value: null },
          uRidgeOp: { value: cfg.snowRidgeOpacity },
          uTreeWarmth: { value: 1.0 },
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
          uniform sampler2D uShadowMap;
          uniform float uRidgeOp;
          uniform float uTreeWarmth;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec4 sh = texture2D(uShadowMap, vUv);
            float ridge = sh.b * sh.a;
            if (ridge < 0.02) discard;

            // Subtle fine snow-crystal texture so the displaced snow pillow looks fluffy, never flat!
            float grain = 0.78 + 0.14 * sin(vUv.x * 58.0 + vUv.y * 26.0) + 0.08 * cos(vUv.x * 94.0 - vUv.y * 41.0);
            float alpha = clamp(pow(ridge, 1.25) * grain * uRidgeOp, 0.0, 0.42);
            if (alpha < 0.004) discard;

            // Matches EXACT snow color around tree base (warm ivory-gold in Quiet, moonlit snow-blue in Bloom)
            vec3 snowCool = vec3(0.46, 0.57, 0.74);
            vec3 snowWarm = vec3(0.80, 0.72, 0.56);
            vec3 col = mix(snowCool, snowWarm, uTreeWarmth * 0.85);
            // Soft-knee ceiling strictly below 0.98 HDR Bloom threshold
            col = min(col, vec3(0.86));

            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [cfg.snowRidgeOpacity, useBloomComposer]
  );

  // Foreground snow cushion geometry: vertices occupy exact same world XZ as shadow plane,
  // while mesh origin is anchored at local z = +0.42 (closer to camera than the upright gift card!)
  // so Three.js deterministically draws: Shadow -> Gift Card -> Foreground Snow Ridge -> Front Sparks!
  const ridgeGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(cfg.radiusX * 2, cfg.radiusZ * 2);
    geo.rotateX(-Math.PI / 2);
    geo.translate(cfg.offsetXZ[0], 0.012, cfg.offsetXZ[1] - 0.42);
    return geo;
  }, [cfg.radiusX, cfg.radiusZ, cfg.offsetXZ]);

  useEffect(() => {
    shadowMat.uniforms.uShadowMap.value = shadowMap;
    ridgeMat.uniforms.uShadowMap.value = shadowMap;
  }, [shadowMat, ridgeMat, shadowMap]);

  useEffect(() => {
    shadowMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    ridgeMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  }, [shadowMat, ridgeMat, useBloomComposer]);

  useEffect(
    () => () => {
      shadowMat.dispose();
      ridgeMat.dispose();
      ridgeGeo.dispose();
    },
    [shadowMat, ridgeMat, ridgeGeo]
  );

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const quietTree = bloomChoreoRef.current.rootShadowRetention;
    const breath = 0.95 + 0.05 * Math.sin(t * 1.15);
    const warmth = THREE.MathUtils.clamp(quietTree * breath, 0, 1);
    shadowMat.uniforms.uTreeWarmth.value = warmth;
    ridgeMat.uniforms.uTreeWarmth.value = warmth;
  });

  if (!shadowMap) return null;

  return (
    <group quaternion={slopeQuat}>
      {/* Mesh A: Exact-contour contact AO + cast snow shadow (sort Z ~ -0.95m behind card -> renders BEFORE card, AFTER SnowContactGlowProxy!) */}
      <mesh
        position={[cfg.offsetXZ[0], cfg.yLift, cfg.offsetXZ[1]]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={shadowMat}
        renderOrder={6}
        frustumCulled={false}
      >
        <planeGeometry args={[cfg.radiusX * 2, cfg.radiusZ * 2]} />
      </mesh>

      {/* Mesh B: Subtle foreground pressed-snow drift ridge (sort origin +0.42m ahead of card -> renders right OVER base contact lip!) */}
      <mesh
        position={[0, cfg.yLift, 0.42]}
        geometry={ridgeGeo}
        material={ridgeMat}
        renderOrder={6}
        frustumCulled={false}
      />
    </group>
  );
}

// ============================================================================
// 3. Optical Visual Fusion Layered PNG Prop Card
//    - 12x12 subdivided mesh with subtle 2.5D relief bulge (0 at bottom -> rock-solid grounding!)
//    - Physically calibrated linear/sRGB dual-pipeline output (never trips 0.98 Bloom!)
//    - Twilight ambient cooling + directional cabin/tree warm spill + subtle snow-nest bottom blend
// ============================================================================

interface PropFusionGrading {
  /** Base linear exposure multiplier (keeps art harmonious with twilight clearing) */
  exposure: number;
  /** Subtle saturation tuning (1.0 = original) */
  saturation: number;
  /** Shadow cool twilight blue blending [0..0.45] */
  shadowCool: number;
  /** Directional warm spill from left (cabin/lantern) [0..0.4] */
  warmLeft: number;
  /** Directional warm spill from top (stardust tree canopy) [0..0.4] */
  warmTop: number;
  /** Warm spill color (linear RGB) */
  warmColor: [number, number, number];
  /** Bottom snow-ground contact nest height in UV space [0..0.12] */
  snowEmbedHeight: number;
  /** Bottom snow-ground nest blend opacity [0..0.6] */
  snowEmbedStrength: number;
  /** Subtle 2.5D cylindrical relief depth in meters (0 at bottom contact edge) */
  reliefDepth: number;
  /** Optional dark-ink silhouette outline softening strength [0..1] (used with fusionMaskUrl) */
  inkSoften?: number;
  /** Optional lower-box base ambient occlusion darkening [0..0.35] right above snow lip */
  baseAoStrength?: number;
}

interface LayeredPropSpec {
  name: string;
  propKind?: 'snowman' | 'sled' | 'gifts';
  url: string;
  /** Optional pixel-accurate per-box bottom silhouette & ink-outline mask (linear RGB) */
  fusionMaskUrl?: string;
  /** Optional ray-projected exact-contour ground contact shadow + foreground snow cushion */
  bakedGroundShadow?: BakedGroundShadowSpec;
  aspect: number;
  bottomMarginFrac: number;
  worldPos: [number, number, number];
  heightMeters: number;
  /** Base static Y rotation aligning plane cleanly with courtyard perspective */
  baseYaw: number;
  /** Gentle Y-axis camera-facing blend [0..0.45] inside bounded SHARP cone */
  semiBillboard: number;
  renderOrder: number;
  shadow: {
    shape: ContactShadowShape;
    radiusX: number;
    radiusZ: number;
    opacity: number;
    yaw?: number;
    offsetXZ?: [number, number];
    warmRim?: number;
  };
  grading: PropFusionGrading;
  /** Optional coupling to Bloom choreography (e.g. Tree Base Gifts react softly to tree/galaxy light) */
  coupleTreeGlow?: boolean;
  /** Optional coupling to gentle cabin porch lantern breathing */
  coupleCabinBreath?: boolean;
}

// ============================================================================
// 2C. Lightweight Pre-Allocated Snow Shedding / Powder Kickup Burst
//     - Used by Snowman (hat brim & shoulders) & Sled (wooden runner track)
//     - Zero runtime allocation, additive/soft-white winter snowflakes!
// ============================================================================

function PropSnowPuff({
  kind,
  origin,
  triggerNonceRef,
  useBloomComposer,
}: {
  kind: 'snowman' | 'sled';
  origin: [number, number, number];
  triggerNonceRef: MutableRefObject<number>;
  useBloomComposer: boolean;
}) {
  const count = kind === 'snowman' ? 28 : 30;
  const ptsRef = useRef<THREE.Points | null>(null);
  const stateRef = useRef<{
    active: boolean;
    lastNonce: number;
    elapsed: number;
    duration: number;
    vel: Float32Array;
    initPos: Float32Array;
    delays: Float32Array;
  }>({
    active: false,
    lastNonce: 0,
    elapsed: 0,
    duration: kind === 'snowman' ? 1.85 : 1.75,
    vel: new Float32Array(count * 3),
    initPos: new Float32Array(count * 3),
    delays: new Float32Array(count),
  });

  const buffers = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      sizes[i] = kind === 'snowman' ? 0.048 + (i % 5) * 0.014 : 0.042 + (i % 4) * 0.014;
      alphas[i] = 0;
    }
    return { positions, sizes, alphas };
  }, [count, kind]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uPointScale: { value: 600 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        vertexShader: /* glsl */ `
          attribute float aSize;
          attribute float aAlpha;
          uniform float uPointScale;
          varying float vAlpha;
          void main() {
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp((aSize * uPointScale) / max(1.0, -mv.z), 1.5, 13.0);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uDirectSrgb;
          varying float vAlpha;
          void main() {
            if (vAlpha < 0.005) discard;
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float soft = exp(-r2 * 4.2) * (1.0 - smoothstep(0.55, 1.0, sqrt(r2)));
            float a = clamp(soft * vAlpha, 0.0, 0.82);
            if (a < 0.005) discard;
            vec3 col = vec3(0.84, 0.87, 0.92);
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), a);
            } else {
              gl_FragColor = vec4(col, a);
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const st = stateRef.current;
    const pts = ptsRef.current;
    if (!pts) return;

    if (triggerNonceRef.current !== st.lastNonce) {
      st.lastNonce = triggerNonceRef.current;
      st.active = true;
      st.elapsed = 0;
      let seed = (st.lastNonce * 2654435761 + (kind === 'snowman' ? 137 : 881)) >>> 0;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < count; i++) {
        if (kind === 'snowman') {
          // Shed from black hat brim (y~1.22..1.38) & snowy shoulders (y~0.82..0.98)
          const fromHat = i < Math.floor(count * 0.55);
          const x = (rnd() - 0.5) * (fromHat ? 0.36 : 0.62);
          const y = fromHat ? 1.18 + rnd() * 0.22 : 0.78 + rnd() * 0.22;
          const z = 0.08 + rnd() * 0.14;
          st.initPos[i * 3] = x;
          st.initPos[i * 3 + 1] = y;
          st.initPos[i * 3 + 2] = z;
          st.vel[i * 3] = (x >= 0 ? 1 : -1) * (0.08 + rnd() * 0.18) + (rnd() - 0.5) * 0.08;
          st.vel[i * 3 + 1] = 0.05 + rnd() * 0.12;
          st.vel[i * 3 + 2] = 0.04 + rnd() * 0.10;
          st.delays[i] = rnd() * 0.24;
        } else {
          // Fine snow powder kicking up along the curved wooden sled runners!
          const tTrack = rnd();
          const x = (tTrack - 0.5) * 0.98;
          const y = 0.04 + rnd() * 0.08;
          const z = 0.08 + (rnd() - 0.5) * 0.28;
          st.initPos[i * 3] = x;
          st.initPos[i * 3 + 1] = y;
          st.initPos[i * 3 + 2] = z;
          // Spray backward-right opposite the forward-left glide + light upward puff
          st.vel[i * 3] = 0.14 + rnd() * 0.28;
          st.vel[i * 3 + 1] = 0.18 + rnd() * 0.24;
          st.vel[i * 3 + 2] = -0.06 + (rnd() - 0.5) * 0.18;
          st.delays[i] = rnd() * 0.36;
        }
      }
      pts.visible = true;
    }

    if (!st.active) {
      pts.visible = false;
      return;
    }

    st.elapsed += dt;
    const pr = state.gl.getPixelRatio();
    const fovRad =
      state.camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(state.camera.fov)
        : THREE.MathUtils.degToRad(45);
    mat.uniforms.uPointScale.value = (state.size.height * pr) / (2 * Math.tan(fovRad * 0.5));
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    const posAttr = pts.geometry.attributes.position as THREE.BufferAttribute;
    const alphaAttr = pts.geometry.attributes.aAlpha as THREE.BufferAttribute;
    const pArr = posAttr.array as Float32Array;
    const aArr = alphaAttr.array as Float32Array;
    let anyAlive = false;

    const gravity = kind === 'snowman' ? 0.42 : 0.62;
    for (let i = 0; i < count; i++) {
      const localT = st.elapsed - st.delays[i];
      const lifeDur = st.duration - st.delays[i];
      if (localT <= 0 || localT >= lifeDur) {
        aArr[i] = 0;
        continue;
      }
      anyAlive = true;
      const u = localT / Math.max(0.2, lifeDur);
      const drag = 1.0 - Math.exp(-localT * 1.9);
      const flutter = Math.sin(localT * 5.2 + i * 1.7) * 0.035 * u;
      pArr[i * 3] = st.initPos[i * 3] + st.vel[i * 3] * drag * 0.65 + flutter;
      pArr[i * 3 + 1] = Math.max(
        0.02,
        st.initPos[i * 3 + 1] + st.vel[i * 3 + 1] * localT - 0.5 * gravity * localT * localT
      );
      pArr[i * 3 + 2] = st.initPos[i * 3 + 2] + st.vel[i * 3 + 2] * drag * 0.65;

      const fadeIn = Math.min(1, u / 0.14);
      const fadeOut = Math.pow(Math.max(0, 1 - u), 1.38);
      aArr[i] = fadeIn * fadeOut * (kind === 'snowman' ? 0.90 : 0.78);
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    if (!anyAlive && st.elapsed > st.duration) {
      st.active = false;
      pts.visible = false;
    }
  });

  return (
    <points
      ref={ptsRef}
      position={origin}
      visible={false}
      material={mat}
      renderOrder={7}
      frustumCulled={false}
    >
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[buffers.positions, 3]} />
        <bufferAttribute attach="attributes-aSize" args={[buffers.sizes, 1]} />
        <bufferAttribute attach="attributes-aAlpha" args={[buffers.alphas, 1]} />
      </bufferGeometry>
    </points>
  );
}

interface SnowmanMotionState {
  active: boolean;
  elapsed: number;
  duration: number;
  dir: number;
}

interface SledMotionState {
  active: boolean;
  elapsed: number;
  duration: number;
}

function LayeredPropCard({
  spec,
  calibration,
  bloomChoreoRef,
  useBloomComposer,
  onLoaded,
  snowmanMotionRef,
  sledMotionRef,
  onClickProp,
  onHoverProp,
}: {
  spec: LayeredPropSpec;
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  onLoaded?: (loadMs: number) => void;
  snowmanMotionRef?: MutableRefObject<SnowmanMotionState>;
  sledMotionRef?: MutableRefObject<SledMotionState>;
  onClickProp?: () => void;
  onHoverProp?: (hovered: boolean) => void;
}) {
  const { texture, loadMs } = useCachedPngProp(spec.url, true, false);
  const { texture: fusionMask } = useCachedPngProp(
    spec.fusionMaskUrl,
    Boolean(spec.fusionMaskUrl),
    true
  );
  const slopeQuat = useMemo(
    () => makeSlopeQuaternion(calibration.groundNormal),
    [calibration.groundNormal]
  );

  useEffect(() => {
    if (texture) {
      onLoaded?.(loadMs);
    }
  }, [texture, loadMs, onLoaded]);

  const widthMeters = spec.heightMeters * spec.aspect;
  // Offset vertical mesh center so the actual lowest painted pixel (above transparent bottom margin)
  // sits strictly at local y = 0 directly on the clearing snow plane!
  const yCenterOffset = spec.heightMeters * (0.5 - spec.bottomMarginFrac);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uFusionMask: { value: null },
          uHasFusionMask: { value: 0.0 },
          uTexelSize: { value: new THREE.Vector2(1 / 938, 1 / 395) },
          uExposure: { value: spec.grading.exposure },
          uSaturation: { value: spec.grading.saturation },
          uShadowCool: { value: spec.grading.shadowCool },
          uWarmLeft: { value: spec.grading.warmLeft },
          uWarmTop: { value: spec.grading.warmTop },
          uWarmColor: { value: new THREE.Color(...spec.grading.warmColor) },
          uSnowEmbedH: { value: spec.grading.snowEmbedHeight },
          uSnowEmbedStr: { value: spec.grading.snowEmbedStrength },
          uInkSoften: { value: spec.grading.inkSoften ?? 0.0 },
          uBaseAo: { value: spec.grading.baseAoStrength ?? 0.0 },
          uReliefDepth: { value: spec.grading.reliefDepth },
          uBottomMargin: { value: spec.bottomMarginFrac },
          uLightPulse: { value: 1.0 },
          uGalaxyReflect: { value: 0.0 },
          uSwayRad: { value: 0.0 },
          uHeadTiltRad: { value: 0.0 },
          uScarfWave: { value: 0.0 },
          uHoverGlow: { value: 0.0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.FrontSide,
        vertexShader: /* glsl */ `
          uniform float uReliefDepth;
          uniform float uSwayRad;
          uniform float uHeadTiltRad;
          uniform float uScarfWave;
          uniform float uBottomMargin;
          varying vec2 vUv;

          void main() {
            vUv = uv;
            vec3 pos = position;
            float propH = ${spec.heightMeters.toFixed(4)};

            // Subtle 2.5D rounded relief curvature (peaks gently at mid-center, strictly 0 along bottom ground line!)
            float hNorm = clamp((uv.y - uBottomMargin) / max(0.01, 1.0 - uBottomMargin), 0.0, 1.0);
            float xArch = max(0.0, 1.0 - pow((uv.x - 0.5) * 2.0, 2.0));
            float yArch = sin(hNorm * 3.14159265);
            pos.z += uReliefDepth * xArch * yArch;

            // 1. Snowman neck-articulated head tilt & scarf tail follow-through (zero head/body split!)
            if (abs(uHeadTiltRad) > 0.0001) {
              // Neck sits right inside thick knit red scarf collar (hNorm ~ 0.62)
              float headW = smoothstep(0.56, 0.69, hNorm);
              if (headW > 0.001) {
                float ang = uHeadTiltRad * headW;
                float s = sin(ang);
                float c = cos(ang);
                float neckY = (0.61 - 0.5) * propH;
                float dy = pos.y - neckY;
                float nx = pos.x * c - dy * s;
                float ny = pos.x * s + dy * c + neckY;
                pos.x = nx;
                pos.y = ny;
              }
            }

            if (abs(uScarfWave) > 0.0001) {
              // Localized to hanging right knit scarf tails (uv.x in [0.46..0.67], uv.y in [0.37..0.58])
              float scarfU = smoothstep(0.45, 0.52, uv.x) * smoothstep(0.69, 0.61, uv.x);
              float scarfV = smoothstep(0.35, 0.43, uv.y) * smoothstep(0.60, 0.52, uv.y);
              float tailHang = 1.0 - smoothstep(0.38, 0.57, uv.y);
              pos.x += uScarfWave * scarfU * scarfV * (0.45 + 0.55 * tailHang);
              pos.z += abs(uScarfWave) * 0.45 * scarfU * scarfV;
            }

            // 2. Ground-anchored gentle body sway (snowman) or subtle inertia rock (sled)
            if (abs(uSwayRad) > 0.0001) {
              float flex = smoothstep(0.06, 0.34, hNorm) * (0.55 + 0.45 * hNorm);
              float ang = uSwayRad * flex;
              float s = sin(ang);
              float c = cos(ang);
              float yFromBase = pos.y + 0.5 * propH;
              float nx = pos.x * c - yFromBase * s;
              float ny = pos.x * s + yFromBase * c - 0.5 * propH;
              pos.x = nx;
              pos.y = ny;
            }

            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform sampler2D uFusionMask;
          uniform float uHasFusionMask;
          uniform vec2 uTexelSize;
          uniform float uExposure;
          uniform float uSaturation;
          uniform float uShadowCool;
          uniform float uWarmLeft;
          uniform float uWarmTop;
          uniform vec3 uWarmColor;
          uniform float uSnowEmbedH;
          uniform float uSnowEmbedStr;
          uniform float uInkSoften;
          uniform float uBaseAo;
          uniform float uBottomMargin;
          uniform float uLightPulse;
          uniform float uGalaxyReflect;
          uniform float uHoverGlow;
          uniform float uDirectSrgb;
          varying vec2 vUv;

          void main() {
            vec4 tex = texture2D(uMap, vUv);
            float alpha = tex.a;
            if (alpha < 0.015) discard;

            // Already decoded to linear light space via THREE.SRGBColorSpace
            vec3 col = tex.rgb;
            float hNorm = clamp((vUv.y - uBottomMargin) / max(0.01, 1.0 - uBottomMargin), 0.0, 1.0);

            // Optional per-box exact silhouette mask:
            //   R = normalized height dh above THIS specific box's bottom snow-contact edge [0..1 over 16% H]
            //   G = outer dark-ink contour outline weight [0..1]
            //   B = per-column base depth proxy [0 = frontmost center box, 1 = rear side boxes]
            float localDh = hNorm;
            float inkMask = 0.0;
            float rearDepth = 0.0;

            if (uHasFusionMask > 0.5) {
              vec3 fm = texture2D(uFusionMask, vUv).rgb;
              localDh = fm.r;
              inkMask = fm.g;
              rearDepth = fm.b;

              // Subtle lens-matching micro-softening ONLY along outer dark ink edges & lowest snow contact
              // (keeps interior ribbons, tags & pinecones crisp while removing cartoon cutout sharpness!)
              float softWeight = clamp((inkMask * 0.85 + (1.0 - smoothstep(0.0, 0.35, localDh)) * 0.45) * uInkSoften, 0.0, 0.72);
              if (softWeight > 0.01) {
                vec2 off = uTexelSize * 1.15;
                vec4 s1 = texture2D(uMap, vUv + vec2(off.x, 0.0));
                vec4 s2 = texture2D(uMap, vUv - vec2(off.x, 0.0));
                vec4 s3 = texture2D(uMap, vUv + vec2(0.0, off.y));
                vec4 s4 = texture2D(uMap, vUv - vec2(0.0, off.y));
                float wSum = max(0.001, s1.a + s2.a + s3.a + s4.a);
                vec3 avgRgb = (s1.rgb * s1.a + s2.rgb * s2.a + s3.rgb * s3.a + s4.rgb * s4.a) / wSum;
                col = mix(col, avgRgb, softWeight * 0.65);
              }
            }

            // 1. Subtle saturation harmonization with twilight photography
            float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(vec3(luma), col, uSaturation);

            // 2. Dissolve harsh dark illustration ink contours into local ambient twilight/gold light
            if (inkMask > 0.01 && uInkSoften > 0.01) {
              vec3 ambientLift = mix(vec3(0.075, 0.105, 0.175), vec3(0.16, 0.13, 0.095), clamp(uLightPulse * 0.75, 0.0, 1.0));
              col = mix(col, max(col, ambientLift) * 1.06, inkMask * uInkSoften * 0.68);
            }

            // 3. Twilight winter-blue ambient shadow tinting (heavier in dark/shadow folds, gentle on highlights)
            float shadowMask = 1.0 - smoothstep(0.08, 0.62, luma);
            vec3 twilightAmbient = vec3(0.46, 0.60, 0.88);
            col = mix(col, col * twilightAmbient * 1.18 + vec3(0.010, 0.018, 0.042), shadowMask * uShadowCool);

            // 4. Directional courtyard warm light spill (cabin/lamp left glow + luminous stardust tree overhead/back warmth)
            float leftWeight = smoothstep(0.78, 0.08, vUv.x) * (0.45 + 0.55 * sin(hNorm * 3.14159));
            float topWeight = smoothstep(0.16, 0.90, hNorm) * (0.68 + 0.32 * (1.0 - abs(vUv.x - 0.5) * 1.5));
            // Rear boxes sitting closer to the tree trunk catch slightly richer warm starlight wrap!
            float treeProximityBoost = 1.0 + rearDepth * 0.28;
            float warmMix = (leftWeight * uWarmLeft + topWeight * uWarmTop * treeProximityBoost) * uLightPulse;
            col += col * uWarmColor * warmMix + uWarmColor * (warmMix * 0.026);

            // Subtle cool-gold overhead reflection when Bloom Galaxy unfolds overhead
            if (uGalaxyReflect > 0.01) {
              col += uWarmColor * (topWeight * uGalaxyReflect * 0.068);
            }

            // 5. Physical lower-box contact ambient occlusion right above the snow line (grounds cardboard volume!)
            if (uHasFusionMask > 0.5 && uBaseAo > 0.001) {
              float baseCrease = (1.0 - smoothstep(0.10, 0.68, localDh)) * smoothstep(0.02, 0.18, localDh);
              vec3 aoTint = mix(vec3(0.55, 0.65, 0.84), vec3(0.72, 0.66, 0.58), clamp(uLightPulse * 0.6, 0.0, 1.0));
              col *= mix(vec3(1.0), aoTint, baseCrease * uBaseAo);
            }

            // 6. Overall exposure match + subtle hover catchlight + soft-knee highlight ceiling (< 0.93)
            col *= uExposure * (1.0 + uHoverGlow * 0.95);
            if (uHoverGlow > 0.002) {
              col += vec3(0.048, 0.036, 0.016) * uHoverGlow;
            }
            col = col / (1.0 + max(vec3(0.0), col - vec3(0.76)) * 0.75);
            col = min(col, vec3(0.92));

            // 7. Natural snow-ground burial along EVERY box's true bottom contour:
            //    - For fusionMask props (gift_cluster), the bottom edge merges into the DARK SHADOWED SNOW CREASE
            //      (eliminating any pale halo line between dark box bases & their dark contact shadow!),
            //      with only sporadic soft snow-drift specks where fluffy snow clumps touch the lower corners.
            if (uSnowEmbedH > 0.001 && uSnowEmbedStr > 0.001) {
              float driftWave = 0.70
                + 0.20 * sin(vUv.x * 23.0 + 0.8)
                + 0.10 * cos(vUv.x * 41.0 - 0.5) * sin(vUv.x * 13.0 + 1.2);
              float heightCoord = uHasFusionMask > 0.5 ? localDh : hNorm;
              float embedBand = 1.0 - smoothstep(0.0, uSnowEmbedH * driftWave, heightCoord);

              if (uHasFusionMask > 0.5) {
                // Dark shadowed snow-contact crease tone matching BakedGiftGroundFusion Mesh A!
                vec3 shadowCreaseCool = vec3(0.075, 0.115, 0.215);
                vec3 shadowCreaseWarm = vec3(0.145, 0.120, 0.105);
                float treeWarmth = clamp(uWarmTop * 1.9 * uLightPulse, 0.0, 0.85);
                vec3 baseMergeCol = mix(shadowCreaseCool, shadowCreaseWarm, treeWarmth);
                // Very subtle organic snow-dust flecks only at localized snow-clump crests (never a continuous pale border!)
                float clumpCrest = smoothstep(0.68, 0.96, 0.5 + 0.30 * sin(vUv.x * 37.0 + 1.1) + 0.20 * cos(vUv.x * 63.0 - 0.7));
                vec3 dustTint = mix(vec3(0.32, 0.40, 0.54), vec3(0.50, 0.44, 0.34), treeWarmth);
                vec3 contactCol = mix(baseMergeCol, dustTint, clumpCrest * 0.28);
                col = mix(col, contactCol, embedBand * uSnowEmbedStr * 0.62);
                // Crisp yet organic bottom feather strictly on the lowest ~1.6% edge so cardboard melts into snow shadow
                float microFeather = smoothstep(0.0, uSnowEmbedH * 0.28 * driftWave, heightCoord);
                alpha *= mix(1.0, microFeather, uSnowEmbedStr * 0.82);
              } else {
                vec3 coolSnowLip = vec3(0.42, 0.52, 0.68) * (0.94 + 0.12 * uWarmLeft);
                vec3 warmSnowLip = vec3(0.76, 0.68, 0.52);
                float treeSnowWarmth = clamp(uWarmTop * 2.2 * uLightPulse, 0.0, 0.88);
                vec3 snowLipColor = mix(coolSnowLip, warmSnowLip, treeSnowWarmth);
                float snowGrain = 0.94 + 0.06 * sin(vUv.x * 95.0 + vUv.y * 62.0);
                col = mix(col, snowLipColor * snowGrain, embedBand * uSnowEmbedStr * 0.76);
                float microFeather = smoothstep(0.0, uSnowEmbedH * 0.22 * driftWave, heightCoord);
                alpha *= mix(1.0, microFeather, uSnowEmbedStr * 0.52);
              }
            }

            if (alpha < 0.012) discard;

            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
            }
          }
        `,
      }),
    [spec.grading, spec.bottomMarginFrac, spec.heightMeters, useBloomComposer]
  );

  useEffect(() => {
    mat.uniforms.uMap.value = texture;
    if (texture?.image && texture.image.width > 0 && texture.image.height > 0) {
      mat.uniforms.uTexelSize.value.set(1 / texture.image.width, 1 / texture.image.height);
    }
  }, [mat, texture]);

  useEffect(() => {
    mat.uniforms.uFusionMask.value = fusionMask;
    mat.uniforms.uHasFusionMask.value = fusionMask ? 1.0 : 0.0;
  }, [mat, fusionMask]);

  useEffect(() => {
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
  }, [mat, useBloomComposer]);

  useEffect(() => () => mat.dispose(), [mat]);

  const rootGroupRef = useRef<THREE.Group | null>(null);
  const cardGroupRef = useRef<THREE.Group | null>(null);
  const worldVec = useMemo(() => new THREE.Vector3(), []);
  const hoveredRef = useRef(false);
  const downPtRef = useRef<{ x: number; y: number } | null>(null);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();

    // Gentle camera-facing semi-billboard strictly around Y axis inside bounded SHARP cone
    const grp = cardGroupRef.current;
    if (grp && spec.semiBillboard > 0) {
      grp.getWorldPosition(worldVec);
      const dx = state.camera.position.x - worldVec.x;
      const dz = state.camera.position.z - worldVec.z;
      const camYaw = Math.atan2(dx, dz);
      grp.rotation.y = spec.baseYaw + (camYaw - spec.baseYaw) * spec.semiBillboard;
    }

    // Smooth whisper-soft hover highlight
    const targetHover = hoveredRef.current ? 0.065 : 0.0;
    mat.uniforms.uHoverGlow.value +=
      (targetHover - mat.uniforms.uHoverGlow.value) * Math.min(1, dt * 10);

    // Harmonize live courtyard lighting rhythm (tree warmth / cabin hearth breathing)
    const choreo = bloomChoreoRef.current;
    if (spec.coupleTreeGlow) {
      const quietTree = choreo.rootShadowRetention;
      const galaxy = choreo.snowStarlightReflect;
      const breath = 0.94 + 0.06 * Math.sin(t * 1.15);
      mat.uniforms.uLightPulse.value = (0.35 + 0.65 * quietTree) * breath;
      mat.uniforms.uGalaxyReflect.value = galaxy * breath;
    } else if (spec.coupleCabinBreath) {
      mat.uniforms.uLightPulse.value = 0.96 + 0.04 * Math.sin(t * 1.9 + 0.7);
      mat.uniforms.uGalaxyReflect.value = choreo.snowStarlightReflect * 0.45;
    }

    // 01. Snowman articulated greeting: curious head tilt + gentle grounded sway + delayed scarf tail wave!
    const sm = snowmanMotionRef?.current;
    if (sm && sm.active) {
      sm.elapsed += dt;
      const u = Math.min(1, sm.elapsed / sm.duration);
      // Warm friendly curve: brisk curious tilt -> cheerful brief hold -> soft counter-sway -> calm settle
      const env = Math.sin(u * Math.PI);
      const damp = Math.exp(-u * 1.95);
      const headWave =
        Math.sin(u * Math.PI * 1.85) * 0.78 + Math.sin(u * Math.PI * 3.7) * 0.22;
      const bodyWave = Math.sin(u * Math.PI * 2.0 - 0.25);
      const scarfLag = Math.sin(Math.max(0, u - 0.06) * Math.PI * 3.2);

      mat.uniforms.uHeadTiltRad.value = sm.dir * 0.125 * headWave * damp * Math.pow(env, 0.55);
      mat.uniforms.uSwayRad.value = sm.dir * 0.048 * bodyWave * damp * env;
      mat.uniforms.uScarfWave.value = sm.dir * 0.028 * scarfLag * Math.exp(-u * 1.6) * env;

      if (u >= 1) {
        sm.active = false;
        mat.uniforms.uHeadTiltRad.value = 0.0;
        mat.uniforms.uSwayRad.value = 0.0;
        mat.uniforms.uScarfWave.value = 0.0;
      }
    }

    // 02. Sled runner glide strictly along SHARP clearingPlane slope (card + shadow move together -> 0 float!)
    const sl = sledMotionRef?.current;
    const rootGrp = rootGroupRef.current;
    if (sl && rootGrp) {
      if (sl.active) {
        sl.elapsed += dt;
        const u = Math.min(1, sl.elapsed / sl.duration);
        // Smooth asymmetric glide: crisp slide forward along curved runners (~0.38) -> gentle snow catch -> smooth return
        const forward = u < 0.42
          ? Math.sin((u / 0.42) * Math.PI * 0.5)
          : Math.pow(0.5 + 0.5 * Math.cos(((u - 0.42) / 0.58) * Math.PI), 1.15);
        const glideDist = 0.175 * forward;
        // Sled front runners glide diagonally forward-left, cleanly clear of snowman's base
        const dirX = -0.68;
        const dirZ = 0.73;
        const dx = dirX * glideDist;
        const dz = dirZ * glideDist;
        const dy = calibration.groundPlane.a * dx + calibration.groundPlane.b * dz;
        rootGrp.position.set(
          spec.worldPos[0] + dx,
          spec.worldPos[1] + dy,
          spec.worldPos[2] + dz
        );
        // Subtle inertia pitch/roll rock as runners bite into snow & ease back
        const rockEnv = Math.sin(u * Math.PI);
        const rockWave = Math.sin(u * Math.PI * 3.0) * Math.exp(-u * 1.7);
        mat.uniforms.uSwayRad.value = 0.036 * rockWave * rockEnv;

        if (u >= 1) {
          sl.active = false;
          rootGrp.position.set(spec.worldPos[0], spec.worldPos[1], spec.worldPos[2]);
          mat.uniforms.uSwayRad.value = 0.0;
        }
      } else {
        rootGrp.position.set(spec.worldPos[0], spec.worldPos[1], spec.worldPos[2]);
      }
    }
  });

  if (!texture) return null;

  const shOff = spec.shadow.offsetXZ ?? [0, 0];
  const segX = spec.propKind === 'snowman' ? 20 : 14;
  const segY = spec.propKind === 'snowman' ? 28 : 14;

  return (
    <group ref={rootGroupRef} name={spec.name} position={spec.worldPos}>
      {/* Ground Contact Shadow aligned strictly to SHARP clearingPlane surface (co-moves with sliding sled!) */}
      {spec.bakedGroundShadow ? (
        <BakedGiftGroundFusion
          cfg={spec.bakedGroundShadow}
          slopeQuat={slopeQuat}
          bloomChoreoRef={bloomChoreoRef}
          useBloomComposer={useBloomComposer}
        />
      ) : (
        <group position={[shOff[0], 0, shOff[1]]} quaternion={slopeQuat}>
          <SnowPlaneContactShadow
            shape={spec.shadow.shape}
            radiusX={spec.shadow.radiusX}
            radiusZ={spec.shadow.radiusZ}
            opacity={spec.shadow.opacity}
            yaw={spec.shadow.yaw ?? 0}
            yOffset={0.016}
            warmRimStrength={spec.shadow.warmRim ?? 0}
            useBloomComposer={useBloomComposer}
          />
        </group>
      )}

      {/* Upright 2.5D-Relief Transparent PNG Prop Card */}
      <group ref={cardGroupRef} rotation={[0, spec.baseYaw, 0]}>
        <mesh
          position={[0, yCenterOffset, 0]}
          material={mat}
          renderOrder={spec.renderOrder}
          frustumCulled={false}
          onPointerOver={
            onHoverProp
              ? (e) => {
                  e.stopPropagation();
                  hoveredRef.current = true;
                  onHoverProp(true);
                }
              : undefined
          }
          onPointerOut={
            onHoverProp
              ? (e) => {
                  e.stopPropagation();
                  hoveredRef.current = false;
                  onHoverProp(false);
                }
              : undefined
          }
          onPointerDown={
            onClickProp
              ? (e) => {
                  downPtRef.current = { x: e.clientX, y: e.clientY };
                }
              : undefined
          }
          onPointerUp={
            onClickProp
              ? (e) => {
                  const down = downPtRef.current;
                  downPtRef.current = null;
                  if (!down) return;
                  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) return;
                  e.stopPropagation();
                  onClickProp();
                }
              : undefined
          }
        >
          <planeGeometry args={[widthMeters, spec.heightMeters, segX, segY]} />
        </mesh>
      </group>
    </group>
  );
}

// ============================================================================
// 4. Dual-Variant (Desktop 16:9 & Mobile 9:16) Calibrated Scene Placements
// ============================================================================

function buildOutdoorV3LayeredSpecs(
  variant: 'desktop' | 'mobile',
  calibration: OutdoorV2TreeCalibration,
  masterRev: OutdoorMasterRevision = 'v5_1'
): { snowman: LayeredPropSpec; sled: LayeredPropSpec; gifts: LayeredPropSpec } {
  const padAnchor = getReservedAnchorPos(
    variant,
    'prop-snowman-sled',
    variant === 'mobile' ? [3.59, -3.295, -14.752] : [4.785, -1.959, -11.762],
    masterRev
  );
  // Scale offsets & metric sizes proportionally to V5.1 SHARP depth ratio so 1:1 visual screen framing is preserved!
  const padScale = masterRev === 'v5_1' ? (variant === 'mobile' ? 0.919 : 0.949) : 1.0;
  const treeDepthScale = masterRev === 'v5_1' ? (variant === 'mobile' ? 0.923 : 0.946) : 1.0;
  const treeX = calibration.treeCenter[0];
  const treeZ = calibration.treeCenter[2];

  if (variant === 'mobile') {
    // --- MOBILE 9:16 (and 390x844 narrow portrait safe framing) ---
    // 1. Snowman: front-right clearing beside cabin porch, clear of steps & Merry sign
    const smX = padAnchor[0] - 1.12 * padScale;
    const smZ = padAnchor[2] - 0.46 * padScale;
    const smY = sampleAnchoredSnowY(smX, smZ, padAnchor, calibration) - 0.05 * padScale;

    // 2. Sled with Gifts: snuggled warmly beside snowman with crisp breathing space, 100% inside 390x844 margin!
    const slX = padAnchor[0] - 0.24 * padScale;
    const slZ = padAnchor[2] + 0.02 * padScale;
    const slY = sampleAnchoredSnowY(slX, slZ, padAnchor, calibration) - 0.05 * padScale;

    // 3. Tree Base Gift Cluster (Particle rollback mode only)
    const gfX = treeX + 0.05 * treeDepthScale;
    const gfZ = treeZ + 0.92 * treeDepthScale;
    const gfY = sampleWorldClearingY(gfX, gfZ, calibration) - 0.095 * treeDepthScale;

    return {
      snowman: {
        name: 'OutdoorV3LayeredSnowman',
        propKind: 'snowman',
        url: './scenes/outdoor_v3/props/snowman_clean.png',
        aspect: 0.7581,
        bottomMarginFrac: 0.0341,
        worldPos: [smX, smY, smZ],
        heightMeters: Number((1.68 * padScale).toFixed(3)),
        baseYaw: -0.14,
        semiBillboard: 0.30,
        renderOrder: 5,
        shadow: {
          shape: 'round',
          radiusX: Number((0.54 * padScale).toFixed(3)),
          radiusZ: Number((0.38 * padScale).toFixed(3)),
          opacity: 0.58,
          offsetXZ: [0.05 * padScale, -0.02 * padScale],
        },
        grading: {
          exposure: 0.90,
          saturation: 0.96,
          shadowCool: 0.14,
          warmLeft: 0.19,
          warmTop: 0.04,
          warmColor: [1.0, 0.78, 0.44],
          snowEmbedHeight: 0.052,
          snowEmbedStrength: 0.54,
          reliefDepth: 0.07,
        },
        coupleCabinBreath: true,
      },
      sled: {
        name: 'OutdoorV3LayeredSledGifts',
        propKind: 'sled',
        url: './scenes/outdoor_v3/props/sled_gifts_clean.png',
        aspect: 1.6809,
        bottomMarginFrac: 0.0331,
        worldPos: [slX, slY, slZ],
        heightMeters: Number((0.82 * padScale).toFixed(3)),
        baseYaw: -0.18,
        semiBillboard: 0.24,
        renderOrder: 5,
        shadow: {
          shape: 'sled',
          radiusX: Number((0.72 * padScale).toFixed(3)),
          radiusZ: Number((0.38 * padScale).toFixed(3)),
          opacity: 0.62,
          yaw: 0.22,
          offsetXZ: [0.01 * padScale, -0.04 * padScale],
        },
        grading: {
          exposure: 0.88,
          saturation: 0.93,
          shadowCool: 0.24,
          warmLeft: 0.22,
          warmTop: 0.06,
          warmColor: [1.0, 0.76, 0.42],
          snowEmbedHeight: 0.052,
          snowEmbedStrength: 0.52,
          reliefDepth: 0.05,
        },
        coupleCabinBreath: true,
      },
      gifts: {
        name: 'OutdoorV3LayeredGiftCluster',
        url: './scenes/outdoor_v3/props/gift_cluster_clean.png',
        fusionMaskUrl: './scenes/outdoor_v3/props/gift_cluster_fusion_mask.png',
        bakedGroundShadow: {
          url: './scenes/outdoor_v3/props/gift_cluster_ground_shadow_mobile.png',
          offsetXZ: [-0.2282 * treeDepthScale, -0.9429 * treeDepthScale],
          radiusX: 1.9501 * treeDepthScale,
          radiusZ: 2.0361 * treeDepthScale,
          yLift: 0.106 * treeDepthScale,
          creaseOpacity: 0.88,
          castOpacity: 0.55,
          snowRidgeOpacity: 0.08,
        },
        aspect: 2.3747,
        bottomMarginFrac: 0.043,
        worldPos: [gfX, gfY, gfZ],
        heightMeters: Number((1.14 * treeDepthScale).toFixed(3)),
        baseYaw: 0.08,
        semiBillboard: 0.22,
        renderOrder: 6, // Renders strictly after SnowContactGlowProxy (4-5) & behind front stardust sparks/ribbons/snow (7)!
        shadow: {
          shape: 'cluster',
          radiusX: 1.08 * treeDepthScale,
          radiusZ: 0.48 * treeDepthScale,
          opacity: 0.52,
          offsetXZ: [0.0, -0.06 * treeDepthScale],
          warmRim: 0.72,
        },
        grading: {
          exposure: 0.84,
          saturation: 0.87,
          shadowCool: 0.26,
          warmLeft: 0.10,
          warmTop: 0.42,
          warmColor: [1.0, 0.79, 0.42],
          snowEmbedHeight: 0.30, // Local dh [0..1] over 16% H -> ~4.8% organic snow burial along EVERY box's bottom!
          snowEmbedStrength: 0.74,
          inkSoften: 0.82,
          baseAoStrength: 0.34,
          reliefDepth: 0.075,
        },
        coupleTreeGlow: true,
      },
    };
  }

  // --- DESKTOP 16:9 (1440x810 / 1280x720) ---
  // 1. Snowman: right courtyard pad in front of cabin corner, clear of Merry Christmas sign & steps
  const smX = padAnchor[0] - 0.68 * padScale;
  const smZ = padAnchor[2] + 0.16 * padScale;
  const smY = sampleAnchoredSnowY(smX, smZ, padAnchor, calibration) - 0.045 * padScale;

  // 2. Sled with Gifts: snuggled warmly beside snowman with crisp breathing gap, cleanly clear of foreground pine
  const slX = padAnchor[0] + 0.36 * padScale;
  const slZ = padAnchor[2] + 0.46 * padScale;
  const slY = sampleAnchoredSnowY(slX, slZ, padAnchor, calibration) - 0.045 * padScale;

  // 3. Tree Base Gift Cluster (Particle rollback mode only)
  const gfX = treeX + 0.02 * treeDepthScale;
  const gfZ = treeZ + 0.82 * treeDepthScale;
  const gfY = sampleWorldClearingY(gfX, gfZ, calibration) - 0.085 * treeDepthScale;

  return {
    snowman: {
      name: 'OutdoorV3LayeredSnowman',
      propKind: 'snowman',
      url: './scenes/outdoor_v3/props/snowman_clean.png',
      aspect: 0.7581,
      bottomMarginFrac: 0.0341,
      worldPos: [smX, smY, smZ],
      heightMeters: Number((1.52 * padScale).toFixed(3)),
      baseYaw: -0.22,
      semiBillboard: 0.28,
      renderOrder: 5,
      shadow: {
        shape: 'round',
        radiusX: Number((0.50 * padScale).toFixed(3)),
        radiusZ: Number((0.35 * padScale).toFixed(3)),
        opacity: 0.58,
        offsetXZ: [0.05 * padScale, -0.02 * padScale],
      },
      grading: {
        exposure: 0.90,
        saturation: 0.96,
        shadowCool: 0.14,
        warmLeft: 0.19,
        warmTop: 0.04,
        warmColor: [1.0, 0.78, 0.44],
        snowEmbedHeight: 0.052,
        snowEmbedStrength: 0.54,
        reliefDepth: 0.065,
      },
      coupleCabinBreath: true,
    },
    sled: {
      name: 'OutdoorV3LayeredSledGifts',
      propKind: 'sled',
      url: './scenes/outdoor_v3/props/sled_gifts_clean.png',
      aspect: 1.6809,
      bottomMarginFrac: 0.0331,
      worldPos: [slX, slY, slZ],
      heightMeters: Number((0.84 * padScale).toFixed(3)),
      baseYaw: -0.24,
      semiBillboard: 0.22,
      renderOrder: 5,
      shadow: {
        shape: 'sled',
        radiusX: Number((0.74 * padScale).toFixed(3)),
        radiusZ: Number((0.37 * padScale).toFixed(3)),
        opacity: 0.62,
        yaw: 0.24,
        offsetXZ: [0.01 * padScale, -0.05 * padScale],
      },
      grading: {
        exposure: 0.88,
        saturation: 0.93,
        shadowCool: 0.24,
        warmLeft: 0.22,
        warmTop: 0.06,
        warmColor: [1.0, 0.76, 0.42],
        snowEmbedHeight: 0.052,
        snowEmbedStrength: 0.52,
        reliefDepth: 0.05,
      },
      coupleCabinBreath: true,
    },
    gifts: {
      name: 'OutdoorV3LayeredGiftCluster',
      url: './scenes/outdoor_v3/props/gift_cluster_clean.png',
      fusionMaskUrl: './scenes/outdoor_v3/props/gift_cluster_fusion_mask.png',
      bakedGroundShadow: {
        url: './scenes/outdoor_v3/props/gift_cluster_ground_shadow_desktop.png',
        offsetXZ: [-0.3078 * treeDepthScale, -0.7263 * treeDepthScale],
        radiusX: 1.9477 * treeDepthScale,
        radiusZ: 1.7232 * treeDepthScale,
        yLift: 0.096 * treeDepthScale,
        creaseOpacity: 0.90,
        castOpacity: 0.56,
        snowRidgeOpacity: 0.08,
      },
      aspect: 2.3747,
      bottomMarginFrac: 0.043,
      worldPos: [gfX, gfY, gfZ],
      heightMeters: Number((1.12 * treeDepthScale).toFixed(3)),
      baseYaw: 0.09,
      semiBillboard: 0.20,
      renderOrder: 6,
      shadow: {
        shape: 'cluster',
        radiusX: 1.06 * treeDepthScale,
        radiusZ: 0.46 * treeDepthScale,
        opacity: 0.52,
        offsetXZ: [0.0, -0.06 * treeDepthScale],
        warmRim: 0.72,
      },
      grading: {
        exposure: 0.84,
        saturation: 0.87,
        shadowCool: 0.26,
        warmLeft: 0.10,
        warmTop: 0.42,
        warmColor: [1.0, 0.79, 0.42],
        snowEmbedHeight: 0.30, // Local dh [0..1] over 16% H -> ~4.8% organic snow burial along EVERY box's bottom!
        snowEmbedStrength: 0.74,
        inkSoften: 0.82,
        baseAoStrength: 0.34,
        reliefDepth: 0.08,
      },
      coupleTreeGlow: true,
    },
  };
}

// ============================================================================
// 5. Unified Outdoor V3 Layered PNG Decorative Props Assembly
// ============================================================================

export interface OutdoorV3LayeredPropsProps {
  variant: 'desktop' | 'mobile';
  masterRev?: OutdoorMasterRevision;
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  propFlags: OutdoorV3PropFlags;
  useBloomComposer: boolean;
  /** Disable SHARP foreground depth occluder in 2.5D mode (2.5D uses HTML fg cutout layer) */
  enableFgDepthOccluder?: boolean;
  soundEnabled?: boolean;
  onPropInteract?: () => void;
  onHoverTargetChange?: (
    target: 'snowman' | 'sled' | null,
    labelPos?: [number, number, number]
  ) => void;
  propBusRef?: MutableRefObject<OutdoorV3PropTriggerBus | null>;
}

export function OutdoorV3LayeredProps({
  variant,
  masterRev = 'v5_1',
  calibration,
  bloomChoreoRef,
  propFlags,
  useBloomComposer,
  enableFgDepthOccluder = true,
  soundEnabled = true,
  onPropInteract,
  onHoverTargetChange,
  propBusRef,
}: OutdoorV3LayeredPropsProps) {
  const specs = useMemo(
    () => buildOutdoorV3LayeredSpecs(variant, calibration, masterRev),
    [variant, calibration, masterRev]
  );

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // 01. Snowman greeting + snow shedding state
  const snowmanMotionRef = useRef<SnowmanMotionState>({
    active: false,
    elapsed: 0,
    duration: 2.15,
    dir: 1,
  });
  const snowmanPuffNonceRef = useRef(0);

  // 02. Sled grounded runner glide + snow powder kickup state
  const sledMotionRef = useRef<SledMotionState>({
    active: false,
    elapsed: 0,
    duration: 2.15,
  });
  const sledPuffNonceRef = useRef(0);

  const telemetryRef = useRef<OutdoorV3PropTelemetry>({
    loaded: { snowman: false, sled: false, gifts: false },
    loadMs: { snowman: 0, sled: 0, gifts: 0 },
    snowmanState: 'idle',
    sledState: 'idle',
    openGifts: {},
    interactions: {
      snowmanClicks: 0,
      sledClicks: 0,
      giftClicks: 0,
      lastGiftEvent: null,
    },
  });

  const triggerSnowmanAction = useMemo(
    () => () => {
      onPropInteract?.();
      telemetryRef.current.interactions.snowmanClicks += 1;
      const m = snowmanMotionRef.current;
      m.active = true;
      m.elapsed = 0;
      m.dir = -m.dir;
      snowmanPuffNonceRef.current += 1;
      playOutdoorAcousticCue('snowman', soundEnabledRef.current, m.dir > 0 ? 1.04 : 0.96);
    },
    [onPropInteract]
  );

  const triggerSledAction = useMemo(
    () => () => {
      onPropInteract?.();
      telemetryRef.current.interactions.sledClicks += 1;
      const m = sledMotionRef.current;
      m.active = true;
      m.elapsed = 0;
      sledPuffNonceRef.current += 1;
      playOutdoorAcousticCue('sled', soundEnabledRef.current, 1.0);
    },
    [onPropInteract]
  );

  useEffect(() => {
    if (!propBusRef) return;
    propBusRef.current = {
      triggerSnowman: triggerSnowmanAction,
      triggerSled: triggerSledAction,
      triggerGift: () => {},
      getTelemetry: () => ({
        loaded: { ...telemetryRef.current.loaded },
        loadMs: { ...telemetryRef.current.loadMs },
        snowmanState: snowmanMotionRef.current.active ? 'acting' : 'idle',
        sledState: sledMotionRef.current.active ? 'acting' : 'idle',
        openGifts: {},
        interactions: { ...telemetryRef.current.interactions },
      }),
    };
    return () => {
      propBusRef.current = null;
    };
  }, [propBusRef, triggerSnowmanAction, triggerSledAction]);

  const anyVisible = propFlags.snowman || propFlags.sled || propFlags.gifts;
  const snowmanLabelPos: [number, number, number] = [
    specs.snowman.worldPos[0],
    specs.snowman.worldPos[1] + specs.snowman.heightMeters + 0.14,
    specs.snowman.worldPos[2],
  ];
  const sledLabelPos: [number, number, number] = [
    specs.sled.worldPos[0],
    specs.sled.worldPos[1] + specs.sled.heightMeters + 0.14,
    specs.sled.worldPos[2],
  ];

  return (
    <group name="OutdoorV3LayeredPngPropsAssembly">
      {/* SHARP 3D Foreground Depth Occluder so Merry Christmas sign, lanterns & pine sapling occlude midground PNGs */}
      {enableFgDepthOccluder && anyVisible && (
        <OutdoorV3SharpFgOccluder variant={variant} masterRev={masterRev} />
      )}

      {propFlags.snowman && (
        <>
          <LayeredPropCard
            spec={specs.snowman}
            calibration={calibration}
            bloomChoreoRef={bloomChoreoRef}
            useBloomComposer={useBloomComposer}
            snowmanMotionRef={snowmanMotionRef}
            onClickProp={triggerSnowmanAction}
            onHoverProp={(hovered) =>
              onHoverTargetChange?.(hovered ? 'snowman' : null, hovered ? snowmanLabelPos : undefined)
            }
            onLoaded={(ms) => {
              telemetryRef.current.loaded.snowman = true;
              telemetryRef.current.loadMs.snowman = ms;
            }}
          />
          <PropSnowPuff
            kind="snowman"
            origin={specs.snowman.worldPos}
            triggerNonceRef={snowmanPuffNonceRef}
            useBloomComposer={useBloomComposer}
          />
        </>
      )}

      {propFlags.sled && (
        <>
          <LayeredPropCard
            spec={specs.sled}
            calibration={calibration}
            bloomChoreoRef={bloomChoreoRef}
            useBloomComposer={useBloomComposer}
            sledMotionRef={sledMotionRef}
            onClickProp={triggerSledAction}
            onHoverProp={(hovered) =>
              onHoverTargetChange?.(hovered ? 'sled' : null, hovered ? sledLabelPos : undefined)
            }
            onLoaded={(ms) => {
              telemetryRef.current.loaded.sled = true;
              telemetryRef.current.loadMs.sled = ms;
            }}
          />
          <PropSnowPuff
            kind="sled"
            origin={specs.sled.worldPos}
            triggerNonceRef={sledPuffNonceRef}
            useBloomComposer={useBloomComposer}
          />
        </>
      )}

      {propFlags.gifts && (
        <LayeredPropCard
          spec={specs.gifts}
          calibration={calibration}
          bloomChoreoRef={bloomChoreoRef}
          useBloomComposer={useBloomComposer}
          onLoaded={(ms) => {
            telemetryRef.current.loaded.gifts = true;
            telemetryRef.current.loadMs.gifts = ms;
          }}
        />
      )}
    </group>
  );
}

export default OutdoorV3LayeredProps;
