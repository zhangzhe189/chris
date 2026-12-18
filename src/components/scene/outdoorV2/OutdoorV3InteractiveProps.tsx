import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { OutdoorBloomChoreographyState } from './outdoorV2BloomChoreography';
import {
  OUTDOOR_V3_RESERVED_ANCHORS,
  type OutdoorV2TreeCalibration,
} from './outdoorV2Shared';
import type {
  OutdoorV3GiftOpenEvent,
  OutdoorV3PropFlags,
  OutdoorV3PropTelemetry,
  OutdoorV3PropTriggerBus,
} from './outdoorV3PropsTypes';

export type {
  OutdoorV3GiftOpenEvent,
  OutdoorV3PropFlags,
  OutdoorV3PropKey,
  OutdoorV3PropTelemetry,
  OutdoorV3PropTriggerBus,
} from './outdoorV3PropsTypes';

// ============================================================================
// Cached Lazy GLTF Loader with Load-Duration Telemetry
// ============================================================================

const gltfLoader = new GLTFLoader();
const gltfCache = new Map<string, Promise<{ gltf: GLTF; loadMs: number }>>();

function loadCachedGlb(url: string): Promise<{ gltf: GLTF; loadMs: number }> {
  const existing = gltfCache.get(url);
  if (existing) return existing;
  const t0 = performance.now();
  const promise = new Promise<{ gltf: GLTF; loadMs: number }>((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        resolve({ gltf, loadMs: Math.round(performance.now() - t0) });
      },
      undefined,
      (err) => {
        gltfCache.delete(url);
        reject(err);
      }
    );
  });
  gltfCache.set(url, promise);
  return promise;
}

function useLazyGlb(url: string, enabled: boolean) {
  const [state, setState] = useState<{ scene: THREE.Group | null; loadMs: number }>({
    scene: null,
    loadMs: 0,
  });

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadCachedGlb(url)
      .then(({ gltf, loadMs }) => {
        if (!active) return;
        const cloned = gltf.scene.clone(true);
        // Configure every opaque mesh to render at renderOrder = 2 (depthWrite = true)
        // strictly BEFORE SparkRenderer (renderOrder = 3) so foreground Gaussian splats
        // (sign, right lantern, pine sapling, snow crests) automatically occlude our props!
        cloned.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.renderOrder = 2;
            obj.frustumCulled = false;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.depthWrite = true;
                m.depthTest = true;
                m.transparent = false;
                // Restrained cozy winter lighting response (avoids plastic shine or HDR Bloom blowout)
                m.envMapIntensity = 0.85;
              }
            });
          }
        });
        setState({ scene: cloned, loadMs });
      })
      .catch((err) => {
        console.warn(`[OutdoorV3Props] Failed to lazy-load ${url}:`, err);
      });
    return () => {
      active = false;
    };
  }, [url, enabled]);

  return state;
}

// ============================================================================
// Spatial Grounding Helpers (Aligned to OUTDOOR_V3_RESERVED_ANCHORS & clearingPlane)
// ============================================================================

function getReservedAnchorPos(
  variant: 'desktop' | 'mobile',
  anchorId: string,
  fallback: [number, number, number]
): [number, number, number] {
  const found = OUTDOOR_V3_RESERVED_ANCHORS[variant].find((a) => a.id === anchorId);
  return found ? found.pos3 : fallback;
}

function sampleWorldClearingY(x: number, z: number, calibration: OutdoorV2TreeCalibration): number {
  const { a, b, c } = calibration.groundPlane;
  return a * x + b * z + c;
}

/** Computes world snow Y anchored to a local SHARP bank point (x0, y0, z0) sloped by clearingPlane */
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
// Reusable Dynamic Contact Shadow (Soft Moonlit Snow AO, renderOrder = 4)
// ============================================================================

function DynamicContactShadow({
  radiusX,
  radiusZ,
  opacity = 0.48,
  yOffset = 0.028,
}: {
  radiusX: number;
  radiusZ: number;
  opacity?: number;
  yOffset?: number;
}) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: opacity },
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
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float r = sqrt(r2);
            // Tight cool-indigo contact AO beneath prop + ultra-soft feathered outer penumbra
            float core = exp(-r2 * 4.4);
            float spread = exp(-r2 * 1.9) * 0.42;
            float edge = 1.0 - smoothstep(0.54, 1.0, r);
            float alpha = clamp((core + spread) * edge * uOpacity, 0.0, 0.56);
            if (alpha < 0.004) discard;
            // Cool winter twilight snow shadow indigo (matches SnowContactGlowProxy!)
            gl_FragColor = vec4(0.045, 0.082, 0.20, alpha);
          }
        `,
      }),
    [opacity]
  );

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, yOffset, 0]}
      material={mat}
      renderOrder={4}
      frustumCulled={false}
    >
      <planeGeometry args={[radiusX * 2, radiusZ * 2]} />
    </mesh>
  );
}

// ============================================================================
// Reusable Lightweight Interactive Particle Burst (Snow / Warm Stardust)
// ============================================================================

interface BurstParticleState {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  size: number;
  warm: number;
}

function InteractiveParticlePuff({
  burstNonceRef,
  count = 26,
  spreadXZ = 0.55,
  originY = 0.85,
  riseSpeed = 0.95,
  warmRatio = 0.45,
  continuousEmit = false,
  useBloomComposer,
}: {
  burstNonceRef?: MutableRefObject<number>;
  count?: number;
  spreadXZ?: number;
  originY?: number;
  riseSpeed?: number;
  warmRatio?: number;
  continuousEmit?: boolean;
  useBloomComposer: boolean;
}) {
  const pointsRef = useRef<THREE.Points | null>(null);
  const lastNonceRef = useRef(0);
  const emitCursorRef = useRef(0);
  const emitAccumRef = useRef(0);

  const particles = useMemo<BurstParticleState[]>(() => {
    return Array.from({ length: count }, () => ({
      active: false,
      age: 0,
      life: 1.4,
      pos: new THREE.Vector3(0, -999, 0),
      vel: new THREE.Vector3(),
      size: 0.08,
      warm: 0.5,
    }));
  }, [count]);

  const buffers = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const alphas = new Float32Array(count);
    const sizes = new Float32Array(count);
    const warms = new Float32Array(count);
    positions.fill(-999);
    return { positions, alphas, sizes, warms };
  }, [count]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uPointScale: { value: 360 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          attribute float aSize;
          attribute float aWarm;
          uniform float uPointScale;
          varying float vAlpha;
          varying float vWarm;
          void main() {
            vAlpha = aAlpha;
            vWarm = aWarm;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPos;
            float dist = max(1.0, -mvPos.z);
            gl_PointSize = clamp(aSize * (uPointScale / dist), 1.5, 22.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uDirectSrgb;
          varying float vAlpha;
          varying float vWarm;
          void main() {
            if (vAlpha < 0.005) discard;
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float r = sqrt(r2);
            float core = exp(-r2 * 5.2);
            float halo = exp(-r2 * 2.1) * 0.45;
            float mask = (core + halo) * (1.0 - smoothstep(0.55, 1.0, r));
            float alpha = clamp(mask * vAlpha, 0.0, 0.85);
            if (alpha < 0.004) discard;
            vec3 cSnow = vec3(0.76, 0.85, 0.96);
            vec3 cGold = vec3(0.96, 0.78, 0.40);
            vec3 col = mix(cSnow, cGold, vWarm) * 0.88;
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => mat.dispose(), [mat]);

  const spawnOne = useCallback(
    (p: BurstParticleState, burstMode: boolean) => {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.pow(Math.random(), 0.7) * spreadXZ;
      p.active = true;
      p.age = 0;
      p.life = burstMode ? 1.05 + Math.random() * 0.85 : 1.15 + Math.random() * 0.85;
      p.pos.set(
        Math.cos(ang) * rad,
        originY + (Math.random() - 0.35) * (burstMode ? 0.35 : 0.08),
        Math.sin(ang) * rad
      );
      const outV = burstMode ? 0.25 + Math.random() * 0.55 : 0.08 + Math.random() * 0.16;
      p.vel.set(
        Math.cos(ang) * outV + 0.12, // slight +X winter breeze match
        riseSpeed * (0.45 + Math.random() * 0.75),
        Math.sin(ang) * outV
      );
      p.size = 0.055 + Math.random() * 0.065;
      p.warm = Math.random() < warmRatio ? 0.85 + Math.random() * 0.15 : Math.random() * 0.25;
    },
    [originY, riseSpeed, spreadXZ, warmRatio]
  );

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const pts = pointsRef.current;
    if (!pts) return;

    const pr = state.gl.getPixelRatio();
    const fovRad =
      state.camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(state.camera.fov)
        : THREE.MathUtils.degToRad(45);
    mat.uniforms.uPointScale.value = (state.size.height * pr) / (2 * Math.tan(fovRad * 0.5));
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    // Trigger burst when nonce increments
    if (burstNonceRef && burstNonceRef.current !== lastNonceRef.current) {
      lastNonceRef.current = burstNonceRef.current;
      for (let i = 0; i < count; i++) {
        spawnOne(particles[i], true);
      }
    }

    // Gentle continuous emission while a gift lid is open
    if (continuousEmit) {
      emitAccumRef.current += dt * 9.5;
      while (emitAccumRef.current >= 1) {
        emitAccumRef.current -= 1;
        const idx = emitCursorRef.current % count;
        emitCursorRef.current += 1;
        spawnOne(particles[idx], false);
      }
    }

    let anyActive = false;
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      if (!p.active) {
        buffers.alphas[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        buffers.alphas[i] = 0;
        buffers.positions[i * 3 + 1] = -999;
        continue;
      }
      anyActive = true;
      const u = p.age / p.life;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.y -= (continuousEmit ? 0.12 : 0.42) * dt;
      p.vel.x *= Math.exp(-dt * 0.9);
      p.vel.z *= Math.exp(-dt * 0.9);

      buffers.positions[i * 3] = p.pos.x;
      buffers.positions[i * 3 + 1] = p.pos.y;
      buffers.positions[i * 3 + 2] = p.pos.z;
      buffers.sizes[i] = p.size * (0.75 + 0.45 * Math.sin(u * Math.PI));
      buffers.warms[i] = p.warm;
      buffers.alphas[i] = Math.sin(u * Math.PI) * (continuousEmit ? 0.72 : 0.85);
    }

    pts.visible = anyActive;
    if (anyActive) {
      (pts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (pts.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      (pts.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (pts.geometry.attributes.aWarm as THREE.BufferAttribute).needsUpdate = true;
    }
  });

  return (
    <points ref={pointsRef} material={mat} renderOrder={6} visible={false} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[buffers.positions, 3]} />
        <bufferAttribute attach="attributes-aAlpha" args={[buffers.alphas, 1]} />
        <bufferAttribute attach="attributes-aSize" args={[buffers.sizes, 1]} />
        <bufferAttribute attach="attributes-aWarm" args={[buffers.warms, 1]} />
      </bufferGeometry>
    </points>
  );
}

// ============================================================================
// Prop A: Interactive Vintage Woodland Snowman (`snowman.glb`)
//   - Independent HeadGroup tilt/nod + gentle grounded BodyGroup sway
//   - Soft snow & warm-gold particle flutter on click/tap
// ============================================================================

interface SnowmanPlacement {
  pos: [number, number, number];
  scale: number;
  yaw: number;
}

function getSnowmanPlacement(
  variant: 'desktop' | 'mobile',
  calibration: OutdoorV2TreeCalibration
): SnowmanPlacement {
  const padAnchor = getReservedAnchorPos(
    variant,
    'prop-snowman-sled',
    variant === 'mobile' ? [3.88, -3.57, -16.05] : [5.04, -2.06, -12.39]
  );

  if (variant === 'mobile') {
    // Grounded beside cabin right porch & cleanly inside 390x844 safe viewport, clear of stone path & Merry sign
    const x = padAnchor[0] - 0.88; // ~3.00 (leaves generous room on right for the entire sled inside 390px!)
    const z = padAnchor[2] - 0.35; // ~-16.40
    const y = sampleAnchoredSnowY(x, z, padAnchor, calibration) - 0.03;
    return { pos: [x, y, z], scale: 0.98, yaw: -0.34 };
  }

  // Desktop: right of Merry Christmas sign, front of right cabin snowy bush, matching full-effect ref!
  const x = padAnchor[0] - 0.56; // ~4.48
  const z = padAnchor[2] + 0.34; // ~-12.05
  const y = sampleAnchoredSnowY(x, z, padAnchor, calibration) - 0.025;
  return { pos: [x, y, z], scale: 0.90, yaw: -0.38 };
}

function SnowmanProp({
  variant,
  calibration,
  useBloomComposer,
  onPropInteract,
  triggerRef,
  telemetryRef,
}: {
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  useBloomComposer: boolean;
  onPropInteract: () => void;
  triggerRef: MutableRefObject<(() => void) | null>;
  telemetryRef: MutableRefObject<OutdoorV3PropTelemetry>;
}) {
  const { scene: glbScene, loadMs } = useLazyGlb('./models/outdoor_v3/snowman.glb', true);
  const placement = useMemo(() => getSnowmanPlacement(variant, calibration), [variant, calibration]);
  const slopeQuat = useMemo(
    () => makeSlopeQuaternion(calibration.groundNormal),
    [calibration.groundNormal]
  );

  const animRef = useRef<{ active: boolean; elapsed: number; duration: number; dir: number }>({
    active: false,
    elapsed: 0,
    duration: 1.75,
    dir: 1,
  });
  const burstNonceRef = useRef(0);
  const headNodeRef = useRef<THREE.Object3D | null>(null);
  const bodyNodeRef = useRef<THREE.Object3D | null>(null);
  const shadowGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    if (!glbScene) return;
    headNodeRef.current = glbScene.getObjectByName('HeadGroup') ?? null;
    bodyNodeRef.current = glbScene.getObjectByName('BodyGroup') ?? null;
    telemetryRef.current.loaded.snowman = true;
    telemetryRef.current.loadMs.snowman = loadMs;
  }, [glbScene, loadMs, telemetryRef]);

  const trigger = useCallback(() => {
    animRef.current.active = true;
    animRef.current.elapsed = 0;
    animRef.current.dir = -animRef.current.dir; // Alternate gentle left/right head tilt naturally!
    burstNonceRef.current += 1;
    telemetryRef.current.snowmanState = 'acting';
    telemetryRef.current.interactions.snowmanClicks += 1;
  }, [telemetryRef]);

  useEffect(() => {
    triggerRef.current = trigger;
    return () => {
      if (triggerRef.current === trigger) triggerRef.current = null;
    };
  }, [trigger, triggerRef]);

  useEffect(() => {
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, []);

  useFrame((_state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const st = animRef.current;
    if (!st.active) return;

    st.elapsed += dt;
    const u = Math.min(1, st.elapsed / st.duration);
    // Natural damped cosine envelope: gentle friendly head tilt + warm nod + subtle grounded body sway
    const env = Math.sin(u * Math.PI);
    const damping = Math.exp(-u * 2.1);
    const swayWave = Math.sin(u * Math.PI * 2.5) * damping;

    const head = headNodeRef.current;
    const body = bodyNodeRef.current;
    if (head) {
      // Friendly ~12deg tilt + gentle ~7deg greeting nod (ZERO cartoon stretch or jumping!)
      head.rotation.z = st.dir * (0.19 * env + 0.07 * swayWave);
      head.rotation.x = 0.11 * Math.sin(u * Math.PI * 2.0) * env;
      head.rotation.y = st.dir * 0.12 * env;
    }
    if (body) {
      // Subtle grounded 3.5deg body counter-rock
      body.rotation.z = st.dir * (0.055 * swayWave + 0.025 * env);
      body.rotation.x = 0.028 * Math.sin(u * Math.PI * 2.0) * env;
    }
    if (shadowGroupRef.current) {
      shadowGroupRef.current.position.x = -st.dir * 0.03 * swayWave;
    }

    if (u >= 1) {
      st.active = false;
      telemetryRef.current.snowmanState = 'idle';
      if (head) head.rotation.set(0, 0, 0);
      if (body) body.rotation.set(0, 0, 0);
      if (shadowGroupRef.current) shadowGroupRef.current.position.set(0, 0, 0);
    }
  });

  const handleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 7) return; // Ignore camera orbit drags
      e.stopPropagation();
      onPropInteract();
      trigger();
    },
    [onPropInteract, trigger]
  );

  if (!glbScene) return null;

  return (
    <group
      name="OutdoorV3SnowmanProp"
      position={placement.pos}
      quaternion={slopeQuat}
      scale={placement.scale}
    >
      {/* Dynamic Contact Shadow directly aligned to clearing snow surface */}
      <group ref={shadowGroupRef}>
        <DynamicContactShadow radiusX={0.66} radiusZ={0.62} opacity={0.56} yOffset={0.018} />
      </group>

      {/* Sculpted GLB Snowman + Generous Invisible Click/Touch Hit Capsule */}
      <group rotation={[0, placement.yaw, 0]}>
        <primitive object={glbScene} onClick={handleClick} />
        <mesh
          name="SnowmanHitTarget"
          position={[0, 0.82, 0]}
          visible={false}
          onClick={handleClick}
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            document.body.style.cursor = 'auto';
          }}
        >
          <cylinderGeometry args={[0.52, 0.58, 1.72, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>

        {/* Subtle Snow & Warm-Gold Particle Flutter */}
        <InteractiveParticlePuff
          burstNonceRef={burstNonceRef}
          count={28}
          spreadXZ={0.56}
          originY={0.95}
          riseSpeed={0.85}
          warmRatio={0.45}
          useBloomComposer={useBloomComposer}
        />
      </group>
    </group>
  );
}

// ============================================================================
// Prop B: Interactive Traditional Wooden Sled + Kraft Gifts (`sled.glb`)
//   - Independent SledBody short snow glide + SledGiftsGroup physical inertia
//   - Dynamic shadow glides smoothly along snow surface + snow spray particles
// ============================================================================

interface SledPlacement {
  pos: [number, number, number];
  scale: number;
  yaw: number;
}

function getSledPlacement(
  variant: 'desktop' | 'mobile',
  calibration: OutdoorV2TreeCalibration
): SledPlacement {
  const padAnchor = getReservedAnchorPos(
    variant,
    'prop-snowman-sled',
    variant === 'mobile' ? [3.88, -3.57, -16.05] : [5.04, -2.06, -12.39]
  );

  if (variant === 'mobile') {
    // Nested cleanly beside Snowman with comfortable right margin inside 390x844 portrait frame!
    const x = padAnchor[0] - 0.14; // ~3.74
    const z = padAnchor[2] + 0.32; // ~-15.73
    const y = sampleAnchoredSnowY(x, z, padAnchor, calibration) - 0.025;
    return { pos: [x, y, z], scale: 0.92, yaw: 0.28 };
  }

  // Desktop: right beside snowman, cleanly behind foreground pine & log, clear of wooden sign
  const x = padAnchor[0] + 0.42; // ~5.46
  const z = padAnchor[2] + 0.72; // ~-11.67
  const y = sampleAnchoredSnowY(x, z, padAnchor, calibration) - 0.015;
  return { pos: [x, y, z], scale: 0.96, yaw: 0.22 };
}

function SledProp({
  variant,
  calibration,
  useBloomComposer,
  onPropInteract,
  triggerRef,
  telemetryRef,
}: {
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  useBloomComposer: boolean;
  onPropInteract: () => void;
  triggerRef: MutableRefObject<(() => void) | null>;
  telemetryRef: MutableRefObject<OutdoorV3PropTelemetry>;
}) {
  const { scene: glbScene, loadMs } = useLazyGlb('./models/outdoor_v3/sled.glb', true);
  const placement = useMemo(() => getSledPlacement(variant, calibration), [variant, calibration]);
  const slopeQuat = useMemo(
    () => makeSlopeQuaternion(calibration.groundNormal),
    [calibration.groundNormal]
  );

  const animRef = useRef<{ active: boolean; elapsed: number; duration: number }>({
    active: false,
    elapsed: 0,
    duration: 1.95,
  });
  const burstNonceRef = useRef(0);
  const slideGroupRef = useRef<THREE.Group | null>(null);
  const giftsGroupRef = useRef<THREE.Object3D | null>(null);
  const individualGiftsRef = useRef<THREE.Object3D[]>([]);

  useEffect(() => {
    if (!glbScene) return;
    giftsGroupRef.current = glbScene.getObjectByName('SledGiftsGroup') ?? null;
    individualGiftsRef.current = [0, 1, 2]
      .map((i) => glbScene.getObjectByName(`SledGift_${i}`))
      .filter((x): x is THREE.Object3D => Boolean(x));
    telemetryRef.current.loaded.sled = true;
    telemetryRef.current.loadMs.sled = loadMs;
  }, [glbScene, loadMs, telemetryRef]);

  const trigger = useCallback(() => {
    animRef.current.active = true;
    animRef.current.elapsed = 0;
    burstNonceRef.current += 1;
    telemetryRef.current.sledState = 'acting';
    telemetryRef.current.interactions.sledClicks += 1;
  }, [telemetryRef]);

  useEffect(() => {
    triggerRef.current = trigger;
    return () => {
      if (triggerRef.current === trigger) triggerRef.current = null;
    };
  }, [trigger, triggerRef]);

  useFrame((_state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const st = animRef.current;
    if (!st.active) return;

    st.elapsed += dt;
    const u = Math.min(1, st.elapsed / st.duration);

    // Smooth forward glide along sled runners (-X prow direction) and serene return back to rest
    // Peak glide at u ~ 0.36 (~0.26m), then gently settles back to 0!
    const glide = Math.sin(Math.pow(u, 0.78) * Math.PI);
    const rock = Math.sin(u * Math.PI * 3.0) * Math.exp(-u * 2.2);

    if (slideGroupRef.current) {
      slideGroupRef.current.position.x = -0.26 * glide;
      slideGroupRef.current.rotation.z = 0.032 * rock;
      slideGroupRef.current.rotation.x = 0.022 * Math.sin(u * Math.PI * 2.0) * (1 - u);
    }

    // Independent inertia jostle on the kraft parcels sitting on the sled deck!
    if (giftsGroupRef.current) {
      const inertia = Math.sin((u - 0.06) * Math.PI * 2.5) * Math.exp(-u * 2.0) * Math.sin(u * Math.PI);
      giftsGroupRef.current.rotation.z = -0.055 * inertia;
      giftsGroupRef.current.position.y = 0.248 + Math.max(0, Math.sin(u * Math.PI * 2.0)) * 0.012 * (1 - u);
    }
    individualGiftsRef.current.forEach((g, idx) => {
      const lag = Math.sin(u * Math.PI * (2.6 + idx * 0.45)) * Math.exp(-u * 2.4) * Math.sin(u * Math.PI);
      g.rotation.x = 0.04 * lag * (idx % 2 === 0 ? 1 : -1);
    });

    if (u >= 1) {
      st.active = false;
      telemetryRef.current.sledState = 'idle';
      if (slideGroupRef.current) {
        slideGroupRef.current.position.set(0, 0, 0);
        slideGroupRef.current.rotation.set(0, 0, 0);
      }
      if (giftsGroupRef.current) {
        giftsGroupRef.current.rotation.set(0, 0, 0);
        giftsGroupRef.current.position.y = 0.248;
      }
      individualGiftsRef.current.forEach((g) => {
        g.rotation.x = 0;
      });
    }
  });

  const handleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 7) return;
      e.stopPropagation();
      onPropInteract();
      trigger();
    },
    [onPropInteract, trigger]
  );

  if (!glbScene) return null;

  return (
    <group
      name="OutdoorV3SledProp"
      position={placement.pos}
      quaternion={slopeQuat}
      scale={placement.scale}
    >
      <group rotation={[0, placement.yaw, 0]}>
        {/* Both sled mesh AND its contact shadow slide together along the snow! */}
        <group ref={slideGroupRef}>
          <DynamicContactShadow radiusX={0.88} radiusZ={0.48} opacity={0.54} yOffset={0.016} />
          <primitive object={glbScene} onClick={handleClick} />

          <mesh
            name="SledHitTarget"
            position={[0, 0.36, 0]}
            visible={false}
            onClick={handleClick}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              document.body.style.cursor = 'auto';
            }}
          >
            <boxGeometry args={[1.55, 0.85, 0.78]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>

          {/* Subtle Snow Spray Particles along wooden runners */}
          <InteractiveParticlePuff
            burstNonceRef={burstNonceRef}
            count={24}
            spreadXZ={0.62}
            originY={0.14}
            riseSpeed={0.55}
            warmRatio={0.18}
            useBloomComposer={useBloomComposer}
          />
        </group>
      </group>
    </group>
  );
}

// ============================================================================
// Prop C: Interactive Hinged Kraft Tree-Base Gifts (`gift_box.glb`)
//   - 5 well-spaced kraft parcels flanking the V6-B stardust tree base
//   - Unified palette with sled gifts (wine-red, forest-green, warm champagne-gold)
//   - Independent hinged LidPivot open/close + warm inner golden glow + rising sparkles
//   - Emits reserved `onGiftOpen` callback without inventing extra text/popups!
// ============================================================================

interface TreeGiftPlacement {
  id: string;
  offsetXZ: [number, number]; // metric offset from treeCenter X/Z
  scale: [number, number, number]; // metric [width, height, depth]
  yaw: number;
  ribbonTheme: 'wine' | 'forest' | 'gold';
  kraftTint: string;
}

const RIBBON_PALETTE: Record<'wine' | 'forest' | 'gold', { color: string; roughness: number; metalness: number }> = {
  wine: { color: '#7a1925', roughness: 0.46, metalness: 0.08 },
  forest: { color: '#1b4a31', roughness: 0.48, metalness: 0.07 },
  gold: { color: '#c89f52', roughness: 0.36, metalness: 0.28 },
};

function getTreeBaseGiftSpecs(variant: 'desktop' | 'mobile'): TreeGiftPlacement[] {
  if (variant === 'mobile') {
    // 5 well-spaced, uncrowded kraft gifts framing the front-left & front-right of the mobile tree clearing
    return [
      { id: 'gift-left-outer', offsetXZ: [-1.42, 0.42], scale: [0.44, 0.40, 0.42], yaw: 0.38, ribbonTheme: 'wine', kraftTint: '#ffffff' },
      { id: 'gift-left-inner', offsetXZ: [-0.82, 0.88], scale: [0.35, 0.44, 0.34], yaw: 0.16, ribbonTheme: 'forest', kraftTint: '#f2e6d6' },
      { id: 'gift-center-low', offsetXZ: [0.06, 1.06], scale: [0.46, 0.32, 0.40], yaw: -0.14, ribbonTheme: 'gold', kraftTint: '#f8efe2' },
      { id: 'gift-right-inner', offsetXZ: [0.88, 0.86], scale: [0.42, 0.42, 0.40], yaw: -0.32, ribbonTheme: 'wine', kraftTint: '#efe0cd' },
      { id: 'gift-right-outer', offsetXZ: [1.48, 0.36], scale: [0.36, 0.35, 0.34], yaw: -0.58, ribbonTheme: 'forest', kraftTint: '#ffffff' },
    ];
  }

  // Desktop: generous breathing room around [-2.34, -2.16, -13.76], clear of stone path & bench!
  return [
    { id: 'gift-left-outer', offsetXZ: [-1.48, 0.34], scale: [0.44, 0.38, 0.40], yaw: 0.42, ribbonTheme: 'wine', kraftTint: '#ffffff' },
    { id: 'gift-left-inner', offsetXZ: [-0.84, 0.86], scale: [0.34, 0.42, 0.32], yaw: 0.18, ribbonTheme: 'forest', kraftTint: '#f3e7d8' },
    { id: 'gift-center-low', offsetXZ: [0.04, 1.02], scale: [0.46, 0.31, 0.38], yaw: -0.12, ribbonTheme: 'gold', kraftTint: '#faf2e5' },
    { id: 'gift-right-inner', offsetXZ: [0.88, 0.82], scale: [0.42, 0.40, 0.38], yaw: -0.28, ribbonTheme: 'wine', kraftTint: '#efe0cd' },
    { id: 'gift-right-outer', offsetXZ: [1.46, 0.28], scale: [0.36, 0.34, 0.34], yaw: -0.54, ribbonTheme: 'forest', kraftTint: '#ffffff' },
  ];
}

function SingleTreeGiftBox({
  spec,
  index,
  templateScene,
  variant,
  calibration,
  bloomChoreoRef,
  useBloomComposer,
  onPropInteract,
  onGiftOpen,
  registerTrigger,
  telemetryRef,
}: {
  spec: TreeGiftPlacement;
  index: number;
  templateScene: THREE.Group;
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  onPropInteract: () => void;
  onGiftOpen?: (ev: OutdoorV3GiftOpenEvent) => void;
  registerTrigger: (index: number, id: string, fn: () => void) => void;
  telemetryRef: MutableRefObject<OutdoorV3PropTelemetry>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const isOpenRef = useRef(false);
  const openProgRef = useRef(0);
  const pulseRef = useRef(0);
  const burstNonceRef = useRef(0);

  const worldPos = useMemo<[number, number, number]>(() => {
    const wx = calibration.treeCenter[0] + spec.offsetXZ[0];
    const wz = calibration.treeCenter[2] + spec.offsetXZ[1];
    // Nestle bottom ~1.5cm gently into fresh clearingPlane snow (zero float, zero clipping!)
    const wy = sampleWorldClearingY(wx, wz, calibration) - 0.014;
    return [wx, wy, wz];
  }, [calibration, spec.offsetXZ]);

  const slopeQuat = useMemo(
    () => makeSlopeQuaternion(calibration.groundNormal),
    [calibration.groundNormal]
  );

  // Clone template GLB cleanly and customize ONLY Mat_Ribbon + subtle Mat_KraftPaper tint per box
  const { clonedScene, lidPivot, clonedMaterials } = useMemo(() => {
    const clone = templateScene.clone(true);
    const createdMats: THREE.Material[] = [];
    const ribCfg = RIBBON_PALETTE[spec.ribbonTheme];

    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.renderOrder = 2;
      obj.frustumCulled = false;

      const swapMat = (m: THREE.Material) => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m;
        const c = m.clone();
        c.depthWrite = true;
        c.depthTest = true;
        c.transparent = false;
        c.envMapIntensity = 0.85;
        if (m.name.includes('Mat_Ribbon')) {
          c.color.set(ribCfg.color);
          c.roughness = ribCfg.roughness;
          c.metalness = ribCfg.metalness;
        } else if (m.name.includes('Mat_KraftPaper')) {
          c.color.set(spec.kraftTint);
        } else if (m.name.includes('Mat_InnerLining')) {
          c.emissive.set('#ffbc52');
          c.emissiveIntensity = 0.25;
        }
        createdMats.push(c);
        return c;
      };

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(swapMat);
      } else if (obj.material) {
        obj.material = swapMat(obj.material);
      }
    });

    const pivot = clone.getObjectByName('LidPivot') ?? null;
    return { clonedScene: clone, lidPivot: pivot, clonedMaterials: createdMats };
  }, [templateScene, spec.ribbonTheme, spec.kraftTint]);

  useEffect(() => {
    return () => {
      clonedMaterials.forEach((m) => m.dispose());
    };
  }, [clonedMaterials]);

  // Soft warm golden light glow rising out of the hollow interior cavity when opened
  const innerGlowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpen: { value: 0 },
          uTime: { value: 0 },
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
          uniform float uOpen;
          uniform float uTime;
          uniform float uDirectSrgb;
          varying vec2 vUv;
          void main() {
            if (uOpen < 0.01) discard;
            float u = (vUv.x - 0.5) * 2.0;
            float v = vUv.y;
            float beam = exp(-u * u * 3.2) * (1.0 - smoothstep(0.08, 1.0, v)) * smoothstep(0.0, 0.14, v);
            float breath = 0.88 + 0.12 * sin(uTime * 2.4 + u * 2.0);
            float alpha = clamp(beam * uOpen * 0.58 * breath, 0.0, 0.58);
            if (alpha < 0.004) discard;
            vec3 cCore = vec3(0.98, 0.84, 0.46);
            vec3 cTop = vec3(0.92, 0.62, 0.22);
            vec3 col = mix(cCore, cTop, v) * 0.88;
            if (uDirectSrgb > 0.5) {
              gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
            } else {
              gl_FragColor = vec4(col, alpha);
              #include <colorspace_fragment>
            }
          }
        `,
      }),
    [useBloomComposer]
  );

  useEffect(() => () => innerGlowMat.dispose(), [innerGlowMat]);

  const innerLightRef = useRef<THREE.PointLight | null>(null);
  const boxGroupRef = useRef<THREE.Group | null>(null);

  const toggleOpen = useCallback(() => {
    const next = !isOpenRef.current;
    isOpenRef.current = next;
    setIsOpen(next);
    pulseRef.current = 1.0;
    if (next) {
      burstNonceRef.current += 1;
    }
    telemetryRef.current.openGifts[spec.id] = next;
    telemetryRef.current.interactions.giftClicks += 1;

    const payload: OutdoorV3GiftOpenEvent = {
      giftId: spec.id,
      index,
      opened: next,
      ribbonTheme: spec.ribbonTheme,
      worldPosition: worldPos,
      variant,
    };
    telemetryRef.current.interactions.lastGiftEvent = payload;
    onGiftOpen?.(payload);
  }, [index, onGiftOpen, spec.id, spec.ribbonTheme, telemetryRef, variant, worldPos]);

  useEffect(() => {
    registerTrigger(index, spec.id, toggleOpen);
  }, [index, spec.id, registerTrigger, toggleOpen]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const target = isOpenRef.current ? 1 : 0;
    const speed = target > openProgRef.current ? 4.8 : 6.2;
    openProgRef.current += (target - openProgRef.current) * Math.min(1, dt * speed);
    if (Math.abs(target - openProgRef.current) < 0.002) openProgRef.current = target;

    const p = openProgRef.current;
    // Smooth cubic ease with tiny gentle settle on lid hinge (-64 deg backward!)
    const eased = p * p * (3.0 - 2.0 * p);
    if (lidPivot) {
      lidPivot.rotation.x = -1.12 * eased;
    }

    // Subtle tactile micro-settle on box click
    if (pulseRef.current > 0.001) {
      pulseRef.current *= Math.exp(-dt * 7.5);
      if (boxGroupRef.current) {
        const settle = Math.sin((1.0 - pulseRef.current) * Math.PI * 2.0) * pulseRef.current;
        boxGroupRef.current.scale.set(
          spec.scale[0] * (1.0 + 0.03 * settle),
          spec.scale[1] * (1.0 - 0.025 * settle),
          spec.scale[2] * (1.0 + 0.03 * settle)
        );
      }
    }

    // Update inner golden light & glow beam
    const galaxyReflect = bloomChoreoRef.current.snowStarlightReflect;
    innerGlowMat.uniforms.uOpen.value = eased;
    innerGlowMat.uniforms.uTime.value = t;
    innerGlowMat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    if (innerLightRef.current) {
      innerLightRef.current.intensity = eased * (2.6 + 0.35 * Math.sin(t * 2.8 + index));
    }

    // Gentle warm overhead reflection on kraft box during Bloom Stage 3/4
    for (const m of clonedMaterials) {
      if (m instanceof THREE.MeshStandardMaterial && m.name.includes('Mat_InnerLining')) {
        m.emissiveIntensity = 0.16 + eased * 1.15 + galaxyReflect * 0.10;
      }
    }
  });

  const handleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 7) return;
      e.stopPropagation();
      onPropInteract();
      toggleOpen();
    },
    [onPropInteract, toggleOpen]
  );

  return (
    <group name={`OutdoorV3TreeGift_${spec.id}`} position={worldPos} quaternion={slopeQuat}>
      {/* Dynamic snow contact shadow beneath each box */}
      <group rotation={[0, spec.yaw, 0]}>
        <DynamicContactShadow
          radiusX={spec.scale[0] * 0.84}
          radiusZ={spec.scale[2] * 0.84}
          opacity={0.50}
          yOffset={0.024}
        />

        <group ref={boxGroupRef} scale={spec.scale}>
          <primitive object={clonedScene} onClick={handleClick} />

          {/* Clean raycast hitbox wrapping the box */}
          <mesh
            name={`GiftHitTarget_${spec.id}`}
            position={[0, 0.45, 0]}
            visible={false}
            onClick={handleClick}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              document.body.style.cursor = 'auto';
            }}
          >
            <boxGeometry args={[1.22, 1.05, 1.22]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>

        {/* Soft Warm Golden Glow Cone rising from open box cavity */}
        <group position={[0, spec.scale[1] * 0.52, 0]}>
          <mesh
            position={[0, spec.scale[1] * 0.36, 0]}
            material={innerGlowMat}
            renderOrder={6}
            frustumCulled={false}
          >
            <planeGeometry args={[spec.scale[0] * 1.15, spec.scale[1] * 1.05]} />
          </mesh>
          <mesh
            position={[0, spec.scale[1] * 0.36, 0]}
            rotation={[0, Math.PI / 2, 0]}
            material={innerGlowMat}
            renderOrder={6}
            frustumCulled={false}
          >
            <planeGeometry args={[spec.scale[2] * 1.15, spec.scale[1] * 1.05]} />
          </mesh>
          <pointLight
            ref={innerLightRef}
            position={[0, 0.14, 0]}
            color="#ffcb72"
            intensity={0}
            distance={2.8}
            decay={2}
          />
        </group>

        {/* Rising Warm Gold Sparkle Particles when opened */}
        <InteractiveParticlePuff
          burstNonceRef={burstNonceRef}
          count={16}
          spreadXZ={spec.scale[0] * 0.34}
          originY={spec.scale[1] * 0.58}
          riseSpeed={0.52}
          warmRatio={0.92}
          continuousEmit={isOpen}
          useBloomComposer={useBloomComposer}
        />
      </group>
    </group>
  );
}

function TreeBaseGiftsProp({
  variant,
  calibration,
  bloomChoreoRef,
  useBloomComposer,
  onPropInteract,
  onGiftOpen,
  triggerMapRef,
  telemetryRef,
}: {
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  useBloomComposer: boolean;
  onPropInteract: () => void;
  onGiftOpen?: (ev: OutdoorV3GiftOpenEvent) => void;
  triggerMapRef: MutableRefObject<Map<string | number, () => void>>;
  telemetryRef: MutableRefObject<OutdoorV3PropTelemetry>;
}) {
  const { scene: templateScene, loadMs } = useLazyGlb('./models/outdoor_v3/gift_box.glb', true);
  const specs = useMemo(() => getTreeBaseGiftSpecs(variant), [variant]);

  useEffect(() => {
    if (!templateScene) return;
    telemetryRef.current.loaded.gifts = true;
    telemetryRef.current.loadMs.gifts = loadMs;
  }, [templateScene, loadMs, telemetryRef]);

  const registerTrigger = useCallback(
    (idx: number, id: string, fn: () => void) => {
      triggerMapRef.current.set(idx, fn);
      triggerMapRef.current.set(id, fn);
    },
    [triggerMapRef]
  );

  if (!templateScene) return null;

  return (
    <group name="OutdoorV3TreeBaseGifts">
      {specs.map((spec, index) => (
        <SingleTreeGiftBox
          key={`${variant}-${spec.id}`}
          spec={spec}
          index={index}
          templateScene={templateScene}
          variant={variant}
          calibration={calibration}
          bloomChoreoRef={bloomChoreoRef}
          useBloomComposer={useBloomComposer}
          onPropInteract={onPropInteract}
          onGiftOpen={onGiftOpen}
          registerTrigger={registerTrigger}
          telemetryRef={telemetryRef}
        />
      ))}
    </group>
  );
}

// ============================================================================
// Unified Outdoor V3 Phase 3 Interactive Props Assembly
// ============================================================================

export interface OutdoorV3InteractivePropsProps {
  variant: 'desktop' | 'mobile';
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  propFlags: OutdoorV3PropFlags;
  useBloomComposer: boolean;
  onPropInteract: () => void;
  onGiftOpen?: (ev: OutdoorV3GiftOpenEvent) => void;
  propBusRef?: MutableRefObject<OutdoorV3PropTriggerBus | null>;
}

export function OutdoorV3InteractiveProps({
  variant,
  calibration,
  bloomChoreoRef,
  propFlags,
  useBloomComposer,
  onPropInteract,
  onGiftOpen,
  propBusRef,
}: OutdoorV3InteractivePropsProps) {
  const snowmanTriggerRef = useRef<(() => void) | null>(null);
  const sledTriggerRef = useRef<(() => void) | null>(null);
  const giftTriggerMapRef = useRef<Map<string | number, () => void>>(new Map());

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

  useEffect(() => {
    if (!propBusRef) return;
    propBusRef.current = {
      triggerSnowman: () => snowmanTriggerRef.current?.(),
      triggerSled: () => sledTriggerRef.current?.(),
      triggerGift: (indexOrId) => giftTriggerMapRef.current.get(indexOrId)?.(),
      getTelemetry: () => ({
        loaded: { ...telemetryRef.current.loaded },
        loadMs: { ...telemetryRef.current.loadMs },
        snowmanState: telemetryRef.current.snowmanState,
        sledState: telemetryRef.current.sledState,
        openGifts: { ...telemetryRef.current.openGifts },
        interactions: { ...telemetryRef.current.interactions },
      }),
    };
    return () => {
      propBusRef.current = null;
    };
  }, [propBusRef]);

  // Cozy warm local fill light near Snowman & Sled matching cabin windows + right kerosene lantern
  const padAnchor = useMemo(
    () =>
      getReservedAnchorPos(
        variant,
        'prop-snowman-sled',
        variant === 'mobile' ? [3.88, -3.57, -16.05] : [5.04, -2.06, -12.39]
      ),
    [variant]
  );

  return (
    <group name="OutdoorV3InteractivePropsAssembly">
      {/* Subtle warm cabin/lantern bounce light so Snowman snow & Sled oak blend naturally into twilight clearing */}
      {(propFlags.snowman || propFlags.sled) && (
        <pointLight
          position={[padAnchor[0] - 1.55, padAnchor[1] + 1.55, padAnchor[2] + 2.05]}
          color="#ffd28c"
          intensity={6.6}
          distance={12.5}
          decay={2}
        />
      )}

      {propFlags.snowman && (
        <SnowmanProp
          variant={variant}
          calibration={calibration}
          useBloomComposer={useBloomComposer}
          onPropInteract={onPropInteract}
          triggerRef={snowmanTriggerRef}
          telemetryRef={telemetryRef}
        />
      )}

      {propFlags.sled && (
        <SledProp
          variant={variant}
          calibration={calibration}
          useBloomComposer={useBloomComposer}
          onPropInteract={onPropInteract}
          triggerRef={sledTriggerRef}
          telemetryRef={telemetryRef}
        />
      )}

      {propFlags.gifts && (
        <TreeBaseGiftsProp
          variant={variant}
          calibration={calibration}
          bloomChoreoRef={bloomChoreoRef}
          useBloomComposer={useBloomComposer}
          onPropInteract={onPropInteract}
          onGiftOpen={onGiftOpen}
          triggerMapRef={giftTriggerMapRef}
          telemetryRef={telemetryRef}
        />
      )}
    </group>
  );
}

export default OutdoorV3InteractiveProps;
