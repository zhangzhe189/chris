import { Suspense, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type {
  AppearanceConfig,
  AppearanceLightingConfig,
  AudioMetrics,
  GalleryPhoto,
  HandData,
  SceneConfig,
  SceneState,
  SnowBurstRequest,
} from '../../types';
import { StarlightTree } from './StarlightTree';
import { Ornaments } from './Ornaments';
import { LightGarland } from './LightGarland';
import { SnowBurstSystem } from './SnowBurstSystem';
import { PhotoGallery3D } from './PhotoGallery3D';
import { OutdoorSkyAndMountains } from './outdoor/OutdoorSkyAndMountains';
import { OutdoorSnowTerrain } from './outdoor/OutdoorSnowTerrain';
import { OutdoorWorldAssets } from './outdoor/OutdoorWorldAssets';
import { OutdoorSnowfall } from './outdoor/OutdoorSnowfall';
import { OutdoorCameraRig } from './outdoor/OutdoorCameraRig';

interface ChristmasSceneProps {
  sceneState: SceneState;
  appearance: AppearanceConfig;
  config: SceneConfig;
  photos: GalleryPhoto[];
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  handDataRef: MutableRefObject<HandData>;
  burstQueueRef: MutableRefObject<SnowBurstRequest[]>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  onTriggerSkyBurst: (nx: number, ny: number) => void;
  isLite: boolean;
}

function SceneLightingRig({
  bgColor,
  lighting,
}: {
  bgColor: string;
  lighting: AppearanceLightingConfig;
}) {
  const { scene, gl } = useThree();
  const ambientRef = useRef<THREE.AmbientLight | null>(null);
  const rimRef = useRef<THREE.DirectionalLight | null>(null);
  const keyRef = useRef<THREE.PointLight | null>(null);
  const fillRef = useRef<THREE.PointLight | null>(null);

  const curBg = useRef(new THREE.Color(bgColor));
  const tgtBg = useRef(new THREE.Color(bgColor));
  const curFog = useRef(new THREE.Color(lighting.fogColor));
  const tgtFog = useRef(new THREE.Color(lighting.fogColor));
  const tgtKey = useRef(new THREE.Color(lighting.keyColor));
  const tgtRim = useRef(new THREE.Color(lighting.rimColor));
  const tgtFill = useRef(new THREE.Color(lighting.fillColor));

  useEffect(() => {
    scene.background = curBg.current.clone();
    scene.fog = new THREE.Fog(curFog.current.clone(), lighting.fogNear, lighting.fogFar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  useEffect(() => {
    tgtBg.current.set(bgColor);
    tgtFog.current.set(lighting.fogColor);
    tgtKey.current.set(lighting.keyColor);
    tgtRim.current.set(lighting.rimColor);
    tgtFill.current.set(lighting.fillColor);
  }, [bgColor, lighting]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const rate = Math.min(1, delta * 3.4);

    curBg.current.lerp(tgtBg.current, rate);
    curFog.current.lerp(tgtFog.current, rate);

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(curBg.current);
    } else {
      scene.background = curBg.current.clone();
    }

    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(curFog.current);
      scene.fog.near += (lighting.fogNear - scene.fog.near) * rate;
      scene.fog.far += (lighting.fogFar - scene.fog.far) * rate;
    }

    gl.toneMappingExposure += (lighting.exposure - gl.toneMappingExposure) * rate;

    const flicker = lighting.candleFlicker
      ? 1 + 0.055 * Math.sin(t * 4.1) + 0.035 * Math.sin(t * 7.3) + 0.018 * Math.sin(t * 13.7)
      : 1;

    if (ambientRef.current) {
      ambientRef.current.intensity +=
        (lighting.ambientIntensity - ambientRef.current.intensity) * rate;
    }

    if (rimRef.current) {
      rimRef.current.color.lerp(tgtRim.current, rate);
      rimRef.current.intensity += (lighting.rimIntensity - rimRef.current.intensity) * rate;
    }

    if (keyRef.current) {
      keyRef.current.color.lerp(tgtKey.current, rate);
      const targetKey = lighting.keyIntensity * flicker;
      keyRef.current.intensity += (targetKey - keyRef.current.intensity) * rate;
    }

    if (fillRef.current) {
      fillRef.current.color.lerp(tgtFill.current, rate);
      const targetFill = lighting.fillIntensity * (lighting.candleFlicker ? flicker : 1);
      fillRef.current.intensity += (targetFill - fillRef.current.intensity) * rate;
    }
  });

  return (
    <>
      <ambientLight ref={ambientRef} intensity={lighting.ambientIntensity} />
      {/* Cool polar night sky-to-snow hemisphere fill so shadows read deep velvety indigo rather than flat black */}
      <hemisphereLight args={['#3b629c', '#121c2e', 0.78]} />
      {/* Crisp alpine moonlight directional rim across snowdrifts, frosted pines & cabin eaves */}
      <directionalLight
        ref={rimRef}
        position={[-26, 30, -18]}
        intensity={lighting.rimIntensity}
        color={lighting.rimColor}
      />
      {/* Warm champagne bounce light emanating from the central particle tree clearing */}
      <pointLight
        ref={keyRef}
        position={[0, 1.4, 3.6]}
        intensity={lighting.keyIntensity}
        distance={36}
        decay={1.85}
        color={lighting.keyColor}
      />
      {/* Cool subtle front-left moonlight fill keeping foreground snow & timber details sculpted */}
      <pointLight
        ref={fillRef}
        position={[-14, 4, 15]}
        intensity={lighting.fillIntensity}
        distance={42}
        decay={2}
        color={lighting.fillColor}
      />
    </>
  );
}

interface RotatingTreeAssemblyProps {
  sceneState: SceneState;
  bloomProgressRef: MutableRefObject<number>;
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
 * Coordinates continuous Quiet <-> Bloom orbital morph progress (0..1)
 * and smooth inertial hand-driven galaxy rotation with damping & pinch lock.
 */
function RotatingTreeAssembly({
  sceneState,
  bloomProgressRef,
  appearance,
  config,
  photos,
  audioMetricsRef,
  handDataRef,
  focusedPhotoId,
  onSelectPhoto,
  isLite,
}: RotatingTreeAssemblyProps) {
  const groupRef = useRef<THREE.Group | null>(null);

  // Inertial rotation & subtle pitch exploration state for moving-hand gesture
  const rotVelYRef = useRef(0);
  const pitchRef = useRef(0);
  const pinchLockUntilRef = useRef(0);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);

    // Smoothly advance Quiet (0) <-> Bloom (1) progress independent of Appearance
    const bloomTarget = sceneState === 'BLOOM' ? 1 : 0;
    const morphSpeed = bloomTarget > bloomProgressRef.current ? 1.45 : 1.7;
    const diff = bloomTarget - bloomProgressRef.current;
    if (Math.abs(diff) > 0.0005) {
      bloomProgressRef.current += Math.sign(diff) * Math.min(Math.abs(diff), delta * morphSpeed);
    } else {
      bloomProgressRef.current = bloomTarget;
    }

    const group = groupRef.current;
    if (!group) return;

    const hand = handDataRef.current;
    const nowMs = performance.now();

    // Lock rotational impulse during/right after PINCH so selecting photos never spins the galaxy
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
      // Inject smoothed horizontal momentum & gentle vertical tilt from palm motion
      if (Math.abs(hand.vx) > 0.0001) {
        const gain = sceneState === 'BLOOM' ? 3.8 : 2.9;
        rotVelYRef.current = THREE.MathUtils.clamp(
          rotVelYRef.current + hand.vx * gain,
          -2.4,
          2.4
        );
      }
      if (Math.abs(hand.vy) > 0.0001) {
        pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + hand.vy * 0.55, -0.22, 0.22);
      }
    }

    // Exponential physical damping so galaxy glides to a silky stop
    const damping = Math.exp(-delta * 3.4);
    rotVelYRef.current *= damping;
    if (Math.abs(rotVelYRef.current) < 0.0005) rotVelYRef.current = 0;

    // Gentle pitch relaxation back to horizon when hand is idle/away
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
    <group ref={groupRef}>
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
  );
}

export function ChristmasScene({
  sceneState,
  appearance,
  config,
  photos,
  audioMetricsRef,
  handDataRef,
  burstQueueRef,
  focusedPhotoId,
  onSelectPhoto,
  onTriggerSkyBurst,
  isLite,
}: ChristmasSceneProps) {
  const { lighting, space } = appearance;
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const bloomProgressRef = useRef(sceneState === 'BLOOM' ? 1 : 0);
  const isCompactMobile = useMemo(
    () => typeof window !== 'undefined' && window.innerWidth < 768,
    []
  );

  return (
    <div
      className="w-full h-full relative transition-colors duration-700"
      style={{ background: config.bgColor }}
      onPointerDown={(e) => {
        if (e.button === 0) {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
        }
      }}
    >
      <Canvas
        camera={{ position: [-0.4, -1.65, 24.4], fov: 45, near: 0.25, far: 260 }}
        gl={{
          antialias: isLite || isCompactMobile,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: lighting.exposure,
          powerPreference: 'high-performance',
        }}
        dpr={isLite ? [1, 1.35] : isCompactMobile ? [1, 1.6] : [1, 2]}
        onPointerMissed={(e) => {
          const down = pointerDownPosRef.current;
          pointerDownPosRef.current = null;
          if (!down) return;
          const moveDist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
          // Ignore camera drags; treat crisp tap/click on empty sky as dismiss OR trailing snow burst
          if (moveDist > 6) return;
          if (focusedPhotoId) {
            onSelectPhoto(null);
            return;
          }
          const nx = e.clientX / Math.max(1, window.innerWidth);
          const ny = e.clientY / Math.max(1, window.innerHeight);
          onTriggerSkyBurst(nx, ny);
        }}
      >
        <SceneLightingRig bgColor={config.bgColor} lighting={lighting} />

        <Environment resolution={128}>
          <group>
            <Lightformer
              intensity={2.0}
              position={[0, 5, 10]}
              scale={[10, 6, 1]}
              color={lighting.envWarmColor}
            />
            <Lightformer
              intensity={1.3}
              position={[-10, 5, -8]}
              rotation-y={Math.PI / 3}
              scale={[8, 6, 1]}
              color={lighting.envCoolColor}
            />
            <Lightformer
              intensity={0.75}
              position={[0, 12, 0]}
              rotation-x={Math.PI / 2}
              scale={[10, 10, 1]}
              color="#cadcf7"
            />
            <Lightformer
              intensity={0.45}
              position={[0, -6, 0]}
              rotation-x={-Math.PI / 2}
              scale={[10, 10, 1]}
              color={space.skyHorizon}
            />
          </group>
        </Environment>

        {/* Layer 1: Polar Midnight Sky, Milky Way, Animated Aurora & 3D Snow-Capped Alpine Mountains */}
        <OutdoorSkyAndMountains isLite={isLite} />

        {/* Layer 2: Real 3D Undulating Snow Terrain, Footpath & Unified Contact Lighting + Midground/Foreground Hybrid World */}
        <Suspense fallback={null}>
          <OutdoorSnowTerrain
            bloomProgressRef={bloomProgressRef}
            groundCoreColor={config.ringColor}
            isLite={isLite}
          />
          <OutdoorWorldAssets isLite={isLite} />
        </Suspense>

        {/* Hero Centerpiece: Complete Real-Time Midnight Glow Particle Christmas Tree & Polaroid Galaxy */}
        <group rotation={[0, -Math.PI / 4, 0]}>
          <RotatingTreeAssembly
            sceneState={sceneState}
            bloomProgressRef={bloomProgressRef}
            appearance={appearance}
            config={config}
            photos={photos}
            audioMetricsRef={audioMetricsRef}
            handDataRef={handDataRef}
            focusedPhotoId={focusedPhotoId}
            onSelectPhoto={onSelectPhoto}
            isLite={isLite}
          />
        </group>

        {/* Layer 3: Multi-Depth Volumetric Snowfall & Interactive Sky Burst */}
        <OutdoorSnowfall space={space} isLite={isLite} />

        <SnowBurstSystem
          burstQueueRef={burstQueueRef}
          primaryColor={appearance.ui.ivory}
          accentColor={config.accentColor}
          isLite={isLite}
        />

        {!isLite && (
          <EffectComposer enableNormalPass={false} multisampling={0}>
            <Bloom
              luminanceThreshold={lighting.bloomThreshold}
              mipmapBlur
              intensity={lighting.bloomIntensity}
              radius={lighting.bloomRadius}
            />
            <Vignette eskil={false} offset={0.24} darkness={lighting.vignetteDarkness} />
          </EffectComposer>
        )}

        <OutdoorCameraRig />
      </Canvas>
    </div>
  );
}
