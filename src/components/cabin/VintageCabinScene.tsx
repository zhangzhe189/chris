import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { CabinAmbienceState, CabinViewPreset, GalleryPhoto } from '../../types';
import { createCabinTextureBundle } from './cabinTextures';
import { CabinInterior } from './CabinInterior';
import { RealisticChristmasTree } from './RealisticChristmasTree';
import { Fireplace } from './Fireplace';
import { Bookshelf } from './Bookshelf';
import { SnowyWindow } from './SnowyWindow';
import { WritingDesk } from './WritingDesk';
import { CabinLighting } from './CabinLighting';

type CabinDebugMode = 'none' | 'tree';

function detectCabinDebugMode(): CabinDebugMode {
  if (typeof window === 'undefined') return 'none';
  const v = new URLSearchParams(window.location.search).get('cabinDebug');
  if (v === 'tree') return v;
  return 'none';
}

interface VintageCabinSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  viewPreset: CabinViewPreset;
  resetViewNonce: number;
  isLite: boolean;
}

interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  minAzimuth: number;
  maxAzimuth: number;
  minDistance: number;
  maxDistance: number;
}

/**
 * Computes cinematic framing for both:
 * - Desktop Panorama (`overview`): pulls back cleanly to frame Fireplace + Armchair + Tree + Bookshelf + Snowy Window + Writing Desk!
 * - Mobile / Narrative 3-View Explore (`tree`, `fireplace`, `memories`) so mobile never crudely crops the desktop scene!
 */
function computeResponsivePreset(
  width: number,
  height: number,
  viewPreset: CabinViewPreset,
  debugMode: CabinDebugMode
): CameraPreset {
  const aspect = width / Math.max(1, height);
  const isPortrait = aspect < 0.85;
  const isTablet = aspect >= 0.85 && aspect < 1.32;

  if (debugMode === 'tree') {
    return {
      position: new THREE.Vector3(0.0, 1.62, 4.95),
      target: new THREE.Vector3(-0.04, 1.66, -0.78),
      fov: isPortrait ? 54 : 42,
      minAzimuth: -Math.PI,
      maxAzimuth: Math.PI,
      minDistance: 1.8,
      maxDistance: 6.5,
    };
  }

  // Narrative View 2: Cozy Stone Fireplace, 4 Stockings, Baroque Painting & Cognac Armchair Nook
  if (viewPreset === 'fireplace') {
    return {
      position: new THREE.Vector3(isPortrait ? 0.96 : 0.84, 1.44, isPortrait ? 3.92 : 3.46),
      target: new THREE.Vector3(-2.05, 1.24, 0.56),
      fov: isPortrait ? 58 : 44,
      minAzimuth: 0.25,
      maxAzimuth: 1.38,
      minDistance: 2.2,
      maxDistance: 5.4,
    };
  }

  // Narrative View 3: Vintage Bookshelf, Snowy Moonlit Window, Velvet Curtain & Writing Desk
  if (viewPreset === 'memories') {
    return {
      position: new THREE.Vector3(isPortrait ? -0.34 : -0.64, 1.54, isPortrait ? 3.75 : 3.42),
      target: new THREE.Vector3(1.96, 1.50, -0.02),
      fov: isPortrait ? 56 : 44,
      minAzimuth: -1.38,
      maxAzimuth: -0.22,
      minDistance: 2.2,
      maxDistance: 5.2,
    };
  }

  // Narrative View 1: Hero Christmas Tree & Vintage Gifts (default on portrait mobile!)
  if (viewPreset === 'tree') {
    return {
      position: new THREE.Vector3(-0.04, 1.54, isPortrait ? 5.65 : 4.45),
      target: new THREE.Vector3(-0.04, 1.50, -0.72),
      fov: isPortrait ? 56 : 42,
      minAzimuth: isPortrait ? -0.52 : -0.42,
      maxAzimuth: isPortrait ? 0.52 : 0.42,
      minDistance: 2.6,
      maxDistance: 6.6,
    };
  }

  // Desktop Default Panorama (`overview`): balanced wider framing showcasing ALL 6 cabin zones harmoniously!
  return {
    position: new THREE.Vector3(0.0, 1.56, isTablet ? 5.95 : 5.75),
    target: new THREE.Vector3(0.0, 1.48, -0.62),
    fov: isPortrait ? 58 : isTablet ? 48 : 44,
    minAzimuth: -0.38,
    maxAzimuth: 0.38,
    minDistance: 3.1,
    maxDistance: 6.8,
  };
}

/**
 * Responsive cinematic camera controller with bounded OrbitControls (never clips walls/void)
 * and smooth animated gliding between Overview / Christmas Tree / Fireplace / Memories viewpoints!
 */
function CabinCameraRig({
  viewPreset,
  resetViewNonce,
  debugMode,
}: {
  viewPreset: CabinViewPreset;
  resetViewNonce: number;
  debugMode: CabinDebugMode;
}) {
  const { camera, size, scene } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const transitioningRef = useRef(false);
  const initializedRef = useRef(false);
  const isDebug = debugMode !== 'none';

  const preset = useMemo(
    () => computeResponsivePreset(size.width, size.height, viewPreset, debugMode),
    [size.width, size.height, viewPreset, debugMode]
  );

  useEffect(() => {
    scene.background = new THREE.Color('#120b08');
    scene.fog = new THREE.Fog('#120b08', 10.5, 22.0);
  }, [scene]);

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!initializedRef.current) {
      initializedRef.current = true;
      cam.fov = preset.fov;
      cam.updateProjectionMatrix();
      cam.position.copy(preset.position);
      if (controlsRef.current) {
        controlsRef.current.target.copy(preset.target);
        controlsRef.current.update();
      } else {
        cam.lookAt(preset.target);
      }
    } else {
      transitioningRef.current = true;
    }
  }, [camera, preset, resetViewNonce]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (transitioningRef.current) {
      const cam = camera as THREE.PerspectiveCamera;
      const rate = Math.min(1, Math.min(rawDelta, 0.05) * 5.8);
      cam.position.lerp(preset.position, rate);
      controls.target.lerp(preset.target, rate);

      if (Math.abs(cam.fov - preset.fov) > 0.08) {
        cam.fov += (preset.fov - cam.fov) * rate;
        cam.updateProjectionMatrix();
      }

      controls.update();

      if (
        cam.position.distanceTo(preset.position) < 0.02 &&
        controls.target.distanceTo(preset.target) < 0.02 &&
        Math.abs(cam.fov - preset.fov) < 0.15
      ) {
        cam.position.copy(preset.position);
        controls.target.copy(preset.target);
        cam.fov = preset.fov;
        cam.updateProjectionMatrix();
        controls.update();
        transitioningRef.current = false;
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableZoom
      enablePan={false}
      enableRotate
      enableDamping
      dampingFactor={0.055}
      rotateSpeed={0.55}
      zoomSpeed={0.65}
      minDistance={preset.minDistance}
      maxDistance={preset.maxDistance}
      minAzimuthAngle={preset.minAzimuth}
      maxAzimuthAngle={preset.maxAzimuth}
      minPolarAngle={isDebug ? Math.PI * 0.28 : Math.PI * 0.39}
      maxPolarAngle={isDebug ? Math.PI * 0.62 : Math.PI * 0.56}
      onStart={() => {
        transitioningRef.current = false;
      }}
    />
  );
}

/**
 * Independent 3D world for the Vintage Noel Appearance (Blender + Three.js Hybrid):
 * Combines Blender-baked 3D Norway spruce foliage, cloth-simulated drapery & blankets,
 * Poly Haven CC0 photographic PBR textures & antique furniture, and live Three.js dynamic fire,
 * snowfall, twinkling lights, and smooth multi-viewpoint camera exploration.
 */
export function VintageCabinScene({
  photos,
  ambience,
  viewPreset,
  resetViewNonce,
  isLite,
}: VintageCabinSceneProps) {
  const debugMode = useMemo(() => detectCabinDebugMode(), []);
  const textures = useMemo(() => createCabinTextureBundle(isLite), [isLite]);

  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  return (
    <div
      className="w-full h-full relative transition-colors duration-700"
      style={{ background: '#120b08' }}
    >
      <Canvas
        shadows={!isLite}
        camera={{ position: [0, 1.56, 5.75], fov: 44, near: 0.1, far: 42 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.04,
          powerPreference: 'high-performance',
        }}
        dpr={isLite ? [1, 1.35] : [1, 1.85]}
      >
        <CabinCameraRig
          viewPreset={viewPreset}
          resetViewNonce={resetViewNonce}
          debugMode={debugMode}
        />

        <CabinLighting
          isLite={isLite}
          fireplaceLevel={ambience.fireplaceLevel}
          deskLampOn={ambience.deskLampOn}
        />

        {debugMode === 'tree' ? (
          <group name="solo-tree-inspection-stage">
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.04, 0, -0.78]} receiveShadow>
              <planeGeometry args={[5.5, 5.5]} />
              <meshStandardMaterial
                map={textures.hardwoodFloor.map}
                roughness={0.62}
                color="#5c3d28"
              />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.04, 0.008, -0.25]} receiveShadow>
              <planeGeometry args={[3.6, 2.8]} />
              <meshStandardMaterial
                map={textures.persianRugMap}
                bumpMap={textures.persianRugBump}
                bumpScale={0.012}
                roughness={0.94}
              />
            </mesh>
            <Suspense fallback={null}>
              <RealisticChristmasTree
                textures={textures}
                isLite={isLite}
                treeLightsMode={ambience.treeLightsMode}
              />
            </Suspense>
          </group>
        ) : (
          <Suspense fallback={null}>
            <group name="vintage-christmas-cabin">
              <CabinInterior textures={textures} isLite={isLite} />
              <RealisticChristmasTree
                textures={textures}
                isLite={isLite}
                treeLightsMode={ambience.treeLightsMode}
              />
              <Fireplace
                textures={textures}
                isLite={isLite}
                fireplaceLevel={ambience.fireplaceLevel}
              />
              <Bookshelf textures={textures} photos={photos} />
              <SnowyWindow
                textures={textures}
                isLite={isLite}
                windowSnowLevel={ambience.windowSnowLevel}
              />
              <WritingDesk textures={textures} deskLampOn={ambience.deskLampOn} />
            </group>
          </Suspense>
        )}
      </Canvas>
    </div>
  );
}
