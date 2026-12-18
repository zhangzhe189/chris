import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getOutdoorLivingProfile,
  type OutdoorLanternRuntimeState,
  type OutdoorLivingTargetId,
  type OutdoorVariant,
} from './outdoorV5Living';
import type { OutdoorMasterRevision } from './outdoorV2Shared';

// ============================================================================
// 1. Sign Top-Cap Snow Shake-Off Particle Burst (Pre-allocated, Zero GC!)
// ============================================================================

function SignSnowShakeOff({
  capPos,
  capWidth,
  burstNonceRef,
  useBloomComposer,
}: {
  capPos: [number, number, number];
  capWidth: number;
  burstNonceRef: MutableRefObject<number>;
  useBloomComposer: boolean;
}) {
  const count = 24;
  const ptsRef = useRef<THREE.Points | null>(null);
  const stRef = useRef({
    active: false,
    lastNonce: 0,
    elapsed: 0,
    duration: 1.85,
    initPos: new Float32Array(count * 3),
    vel: new Float32Array(count * 3),
    delays: new Float32Array(count),
  });

  const buffers = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      sizes[i] = 0.036 + (i % 4) * 0.012;
      alphas[i] = 0;
    }
    return { positions, sizes, alphas };
  }, []);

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
            gl_PointSize = clamp((aSize * uPointScale) / max(1.0, -mv.z), 1.6, 12.0);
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
            float soft = exp(-r2 * 4.5) * (1.0 - smoothstep(0.54, 1.0, sqrt(r2)));
            float a = clamp(soft * vAlpha, 0.0, 0.85);
            if (a < 0.005) discard;
            vec3 col = vec3(0.86, 0.90, 0.95);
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
    const st = stRef.current;
    const pts = ptsRef.current;
    if (!pts) return;

    if (burstNonceRef.current !== st.lastNonce) {
      st.lastNonce = burstNonceRef.current;
      st.active = true;
      st.elapsed = 0;
      let seed = (st.lastNonce * 2654435761 + 4099) >>> 0;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < count; i++) {
        // Most flakes shake off the top snow cap; a few tumble gently off the green wreath below!
        const fromWreath = i >= 16;
        st.initPos[i * 3] = (rnd() - 0.5) * (fromWreath ? capWidth * 0.72 : capWidth * 1.05);
        st.initPos[i * 3 + 1] = fromWreath ? -0.44 + (rnd() - 0.5) * 0.22 : (rnd() - 0.35) * 0.06;
        st.initPos[i * 3 + 2] = 0.08 + rnd() * 0.14;
        st.vel[i * 3] = (rnd() - 0.5) * 0.20 + 0.04;
        st.vel[i * 3 + 1] = 0.02 + rnd() * 0.08;
        st.vel[i * 3 + 2] = 0.03 + rnd() * 0.08;
        st.delays[i] = rnd() * 0.32;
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

    for (let i = 0; i < count; i++) {
      const localT = st.elapsed - st.delays[i];
      const life = st.duration - st.delays[i];
      if (localT <= 0 || localT >= life) {
        aArr[i] = 0;
        continue;
      }
      anyAlive = true;
      const u = localT / Math.max(0.2, life);
      const flutter = Math.sin(localT * 5.8 + i * 2.1) * 0.04 * u;
      pArr[i * 3] = st.initPos[i * 3] + st.vel[i * 3] * localT + flutter;
      pArr[i * 3 + 1] = st.initPos[i * 3 + 1] + st.vel[i * 3 + 1] * localT - 0.36 * localT * localT;
      pArr[i * 3 + 2] = st.initPos[i * 3 + 2] + st.vel[i * 3 + 2] * localT;

      const fadeIn = Math.min(1, u / 0.12);
      const fadeOut = Math.pow(Math.max(0, 1 - u), 1.4);
      aArr[i] = fadeIn * fadeOut * 0.82;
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
      position={capPos}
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

// ============================================================================
// 2. 2.5D Fallback Localized Lantern Extinguish/Dimming Overlay
//    - Only active in 2.5D mode (Gaussian mode natively dims 3DGS splats via dyno!)
// ============================================================================

function Fallback25DLanternDimmer({
  variant,
  masterRev,
  lanternStateRef,
  groundNormal,
  useBloomComposer,
}: {
  variant: OutdoorVariant;
  masterRev: OutdoorMasterRevision;
  lanternStateRef: MutableRefObject<OutdoorLanternRuntimeState>;
  groundNormal: [number, number, number];
  useBloomComposer: boolean;
}) {
  const profile = getOutdoorLivingProfile(variant, masterRev);
  const groundQuat = useMemo(() => {
    const n = new THREE.Vector3(...groundNormal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  }, [groundNormal]);

  const makeMat = (isSnow: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uDim: { value: 0 },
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
        uniform float uDim;
        uniform float uDirectSrgb;
        varying vec2 vUv;
        void main() {
          if (uDim <= 0.005) discard;
          vec2 p = (vUv - 0.5) * 2.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float w = exp(-r2 * ${isSnow ? '2.4' : '2.8'}) * (1.0 - r2);
          float alpha = w * uDim * ${isSnow ? '0.46' : '0.76'};
          if (alpha < 0.004) discard;
          vec3 col = ${isSnow ? 'vec3(0.11, 0.17, 0.30)' : 'vec3(0.024, 0.032, 0.056)'};
          if (uDirectSrgb > 0.5) {
            gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), alpha);
          } else {
            gl_FragColor = vec4(col, alpha);
          }
        }
      `,
    });

  const leftCageMat = useMemo(() => makeMat(false), [useBloomComposer]);
  const rightCageMat = useMemo(() => makeMat(false), [useBloomComposer]);
  const leftSnowMat = useMemo(() => makeMat(true), [useBloomComposer]);
  const rightSnowMat = useMemo(() => makeMat(true), [useBloomComposer]);
  const leftMeshRef = useRef<THREE.Mesh | null>(null);
  const rightMeshRef = useRef<THREE.Mesh | null>(null);

  useEffect(
    () => () => {
      leftCageMat.dispose();
      rightCageMat.dispose();
      leftSnowMat.dispose();
      rightSnowMat.dispose();
    },
    [leftCageMat, rightCageMat, leftSnowMat, rightSnowMat]
  );

  useFrame((state) => {
    const ls = lanternStateRef.current;
    const ld = 1.0 - ls.leftLevel;
    const rd = 1.0 - ls.rightLevel;
    const direct = useBloomComposer ? 0.0 : 1.0;

    leftCageMat.uniforms.uDim.value = ld;
    leftCageMat.uniforms.uDirectSrgb.value = direct;
    leftSnowMat.uniforms.uDim.value = ld;
    leftSnowMat.uniforms.uDirectSrgb.value = direct;

    rightCageMat.uniforms.uDim.value = rd;
    rightCageMat.uniforms.uDirectSrgb.value = direct;
    rightSnowMat.uniforms.uDim.value = rd;
    rightSnowMat.uniforms.uDirectSrgb.value = direct;

    if (leftMeshRef.current) leftMeshRef.current.quaternion.copy(state.camera.quaternion);
    if (rightMeshRef.current) rightMeshRef.current.quaternion.copy(state.camera.quaternion);
  });

  const ll = profile.lanternLeft;
  const lr = profile.lanternRight;

  return (
    <group name="Outdoor25DLanternDimmers">
      <mesh ref={leftMeshRef} position={ll.cageCenter} material={leftCageMat} renderOrder={5}>
        <planeGeometry args={[ll.cageRadii[0] * 1.9, ll.cageRadii[1] * 1.9]} />
      </mesh>
      <mesh ref={rightMeshRef} position={lr.cageCenter} material={rightCageMat} renderOrder={5}>
        <planeGeometry args={[lr.cageRadii[0] * 1.9, lr.cageRadii[1] * 1.9]} />
      </mesh>
      <group position={[ll.snowCenter[0], ll.snowCenter[1] + 0.04, ll.snowCenter[2]]} quaternion={groundQuat}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={leftSnowMat} renderOrder={4}>
          <planeGeometry args={[ll.snowRadii[0] * 1.9, ll.snowRadii[2] * 1.65]} />
        </mesh>
      </group>
      <group position={[lr.snowCenter[0], lr.snowCenter[1] + 0.04, lr.snowCenter[2]]} quaternion={groundQuat}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={rightSnowMat} renderOrder={4}>
          <planeGeometry args={[lr.snowRadii[0] * 1.9, lr.snowRadii[2] * 1.65]} />
        </mesh>
      </group>
    </group>
  );
}

// ============================================================================
// 3. Subtle Desktop Hover Aura (Visible ONLY While Pointer Hovers Target!)
// ============================================================================

function HoverCatchlightAura({
  activePosRef,
  activeSizeRef,
  useBloomComposer,
}: {
  activePosRef: MutableRefObject<THREE.Vector3 | null>;
  activeSizeRef: MutableRefObject<number>;
  useBloomComposer: boolean;
}) {
  const meshRef = useRef<THREE.Mesh | null>(null);
  const alphaRef = useRef(0);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uAlpha: { value: 0 },
          uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uAlpha;
          uniform float uDirectSrgb;
          varying vec2 vUv;
          void main() {
            if (uAlpha < 0.004) discard;
            vec2 p = (vUv - 0.5) * 2.0;
            float r2 = dot(p, p);
            if (r2 > 1.0) discard;
            float glow = exp(-r2 * 4.0) * (1.0 - smoothstep(0.45, 1.0, sqrt(r2)));
            float a = clamp(glow * uAlpha, 0.0, 0.22);
            if (a < 0.003) discard;
            vec3 col = vec3(1.0, 0.84, 0.50);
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
    const mesh = meshRef.current;
    if (!mesh) return;
    const pos = activePosRef.current;
    const target = pos ? 0.18 : 0.0;
    alphaRef.current += (target - alphaRef.current) * Math.min(1, dt * 11);
    mat.uniforms.uAlpha.value = alphaRef.current;
    mat.uniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;

    if (alphaRef.current > 0.004 && pos) {
      mesh.visible = true;
      mesh.position.copy(pos);
      mesh.scale.setScalar(activeSizeRef.current);
      mesh.quaternion.copy(state.camera.quaternion);
    } else {
      mesh.visible = false;
    }
  });

  return (
    <mesh ref={meshRef} visible={false} material={mat} renderOrder={7} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}

// ============================================================================
// 4. Unified 3D Living Hotspots & Feedback Assembly
//    - Houses Lanterns (L/R), Merry Christmas Sign & Bench 3D hitboxes
//    - Drives Sign snow shake-off burst, hover whisper screen projection & 2.5D lantern dimmers
// ============================================================================

export interface OutdoorV5LivingEffectsProps {
  variant: OutdoorVariant;
  masterRev?: OutdoorMasterRevision;
  groundNormal: [number, number, number];
  is25D?: boolean;
  useBloomComposer: boolean;
  lanternStateRef: MutableRefObject<OutdoorLanternRuntimeState>;
  signSnowBurstNonceRef: MutableRefObject<number>;
  hoveredLabelWorldPosRef: MutableRefObject<THREE.Vector3 | null>;
  hoverOverlayRef: MutableRefObject<HTMLDivElement | null>;
  onInteractHit: (target: 'lantern-left' | 'lantern-right' | 'sign' | 'bench') => void;
  onHoverTargetChange: (
    target: OutdoorLivingTargetId | null,
    labelPos?: [number, number, number]
  ) => void;
}

export function OutdoorV5LivingEffects({
  variant,
  masterRev = 'v5_1',
  groundNormal,
  is25D = false,
  useBloomComposer,
  lanternStateRef,
  signSnowBurstNonceRef,
  hoveredLabelWorldPosRef,
  hoverOverlayRef,
  onInteractHit,
  onHoverTargetChange,
}: OutdoorV5LivingEffectsProps) {
  const { camera, size } = useThree();
  const profile = getOutdoorLivingProfile(variant, masterRev);
  const downPtRef = useRef<{ x: number; y: number } | null>(null);
  const hoverAuraPosRef = useRef<THREE.Vector3 | null>(null);
  const hoverAuraSizeRef = useRef(0.9);
  const projVec = useMemo(() => new THREE.Vector3(), []);

  // Project active hover label 3D anchor smoothly to screen CSS coords (zero React per-frame state!)
  useFrame(() => {
    const el = hoverOverlayRef.current;
    if (!el) return;
    const wp = hoveredLabelWorldPosRef.current;
    if (!wp) {
      el.style.opacity = '0';
      return;
    }
    projVec.copy(wp).project(camera);
    if (projVec.z < -1 || projVec.z > 1) {
      el.style.opacity = '0';
      return;
    }
    const sx = (projVec.x * 0.5 + 0.5) * size.width;
    const sy = (-projVec.y * 0.5 + 0.5) * size.height;
    const clampedX = THREE.MathUtils.clamp(sx, 78, Math.max(80, size.width - 78));
    const clampedY = THREE.MathUtils.clamp(sy, 54, Math.max(60, size.height - 96));
    el.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -100%)`;
    el.style.opacity = '1';
  });

  const bindHitHandlers = (
    id: 'lantern-left' | 'lantern-right' | 'sign' | 'bench',
    hitCenter: [number, number, number],
    auraSize: number,
    labelPos: [number, number, number]
  ) => ({
    onPointerOver: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      hoverAuraPosRef.current = new THREE.Vector3(...hitCenter);
      hoverAuraSizeRef.current = auraSize;
      onHoverTargetChange(id, labelPos);
    },
    onPointerOut: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      hoverAuraPosRef.current = null;
      onHoverTargetChange(null);
    },
    onPointerDown: (e: { clientX: number; clientY: number }) => {
      downPtRef.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: { clientX: number; clientY: number; stopPropagation: () => void }) => {
      const down = downPtRef.current;
      downPtRef.current = null;
      if (!down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) return;
      e.stopPropagation();
      onInteractHit(id);
    },
  });

  const ll = profile.lanternLeft;
  const lr = profile.lanternRight;
  const sg = profile.sign;
  const bn = profile.bench;

  return (
    <group name="OutdoorV5LivingEffects">
      {/* 1. Invisible 3D Raycast Hitboxes (zero permanent icons, crisp desktop hover & generous mobile tap!) */}
      <mesh
        name="HitboxLanternLeft"
        position={ll.hitCenter}
        {...bindHitHandlers('lantern-left', ll.cageCenter, 0.72, ll.labelPos)}
      >
        <boxGeometry args={ll.hitSize} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <mesh
        name="HitboxLanternRight"
        position={lr.hitCenter}
        {...bindHitHandlers('lantern-right', lr.cageCenter, 0.72, lr.labelPos)}
      >
        <boxGeometry args={lr.hitSize} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <mesh
        name="HitboxChristmasSign"
        position={sg.hitCenter}
        {...bindHitHandlers('sign', sg.hitCenter, 0.96, sg.labelPos)}
      >
        <boxGeometry args={sg.hitSize} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <mesh
        name="HitboxQuietBench"
        position={bn.hitCenter}
        {...bindHitHandlers('bench', bn.hitCenter, 1.55, bn.labelPos)}
      >
        <boxGeometry args={bn.hitSize} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* 2. Subtle Desktop Hover Catchlight Aura (invisible at rest!) */}
      <HoverCatchlightAura
        activePosRef={hoverAuraPosRef}
        activeSizeRef={hoverAuraSizeRef}
        useBloomComposer={useBloomComposer}
      />

      {/* 3. Merry Christmas Sign Top-Cap Snow Shake-Off Burst */}
      <SignSnowShakeOff
        capPos={sg.snowCapPos}
        capWidth={sg.snowCapWidth}
        burstNonceRef={signSnowBurstNonceRef}
        useBloomComposer={useBloomComposer}
      />

      {/* 4. 2.5D Fallback Localized Lantern Extinguish/Dimming Overlay */}
      {is25D && (
        <Fallback25DLanternDimmer
          variant={variant}
          masterRev={masterRev}
          lanternStateRef={lanternStateRef}
          groundNormal={groundNormal}
          useBloomComposer={useBloomComposer}
        />
      )}
    </group>
  );
}

export default OutdoorV5LivingEffects;
