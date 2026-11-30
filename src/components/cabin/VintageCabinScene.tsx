import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { CabinAmbienceState, GalleryPhoto } from '../../types';
import { createCabinTextureBundle } from './cabinTextures';
import { CabinInterior } from './CabinInterior';
import { RealisticChristmasTree } from './RealisticChristmasTree';
import { Fireplace } from './Fireplace';
import { Bookshelf } from './Bookshelf';
import { SnowyWindow } from './SnowyWindow';
import { WritingDesk } from './WritingDesk';
import { CabinLighting } from './CabinLighting';

interface VintageCabinSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  resetViewNonce: number;
  isLite: boolean;
}

function detectTreeSoloDebug(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('cabinDebug') === 'tree';
}

interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  maxAzimuth: number;
}

function computeResponsivePreset(width: number, height: number, soloTree: boolean): CameraPreset {
  const aspect = width / Math.max(1, height);

  if (soloTree) {
    return {
      position: new THREE.Vector3(0.0, 1.62, 4.95),
      target: new THREE.Vector3(-0.04, 1.66, -0.78),
      fov: aspect < 0.85 ? 54 : 42,
      maxAzimuth: Math.PI,
    };
  }

  // Desktop widescreen (matches reference 16:9 composition closely)
  if (aspect >= 1.35) {
    return {
      position: new THREE.Vector3(0.0, 1.52, 5.15),
      target: new THREE.Vector3(0.0, 1.52, -0.58),
      fov: 41,
      maxAzimuth: 0.36,
    };
  }

  // Tablet / square viewport
  if (aspect >= 0.85) {
    return {
      position: new THREE.Vector3(0.0, 1.54, 5.45),
      target: new THREE.Vector3(0.0, 1.48, -0.58),
      fov: 48,
      maxAzimuth: 0.44,
    };
  }

  // Portrait mobile: pull back slightly & widen FOV so tree, gifts, rug & warm hearth glow frame gracefully
  return {
    position: new THREE.Vector3(0.0, 1.52, 5.85),
    target: new THREE.Vector3(0.0, 1.46, -0.58),
    fov: 58,
    maxAzimuth: 0.52,
  };
}

/**
 * Responsive cinematic camera controller with bounded OrbitControls (never clips walls/void)
 * and smooth animated Reset View support.
 */
function CabinCameraRig({
  resetViewNonce,
  soloTree,
}: {
  resetViewNonce: number;
  soloTree: boolean;
}) {
  const { camera, size, scene } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const resettingRef = useRef(false);
  const initializedRef = useRef(false);

  const preset = useMemo(
    () => computeResponsivePreset(size.width, size.height, soloTree),
    [size.width, size.height, soloTree]
  );

  useEffect(() => {
    scene.background = new THREE.Color('#120b08');
    scene.fog = new THREE.Fog('#120b08', 9.5, 20.0);
  }, [scene]);

  // Apply initial camera preset & update FOV cleanly on viewport resize
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = preset.fov;
    cam.updateProjectionMatrix();

    if (!initializedRef.current) {
      initializedRef.current = true;
      cam.position.copy(preset.position);
      if (controlsRef.current) {
        controlsRef.current.target.copy(preset.target);
        controlsRef.current.update();
      } else {
        cam.lookAt(preset.target);
      }
    }
  }, [camera, preset]);

  // Trigger smooth camera glide back to default framing when resetViewNonce increments
  useEffect(() => {
    if (resetViewNonce > 0) {
      resettingRef.current = true;
    }
  }, [resetViewNonce]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (resettingRef.current) {
      const rate = Math.min(1, Math.min(rawDelta, 0.05) * 6.5);
      camera.position.lerp(preset.position, rate);
      controls.target.lerp(preset.target, rate);
      controls.update();

      if (
        camera.position.distanceTo(preset.position) < 0.015 &&
        controls.target.distanceTo(preset.target) < 0.015
      ) {
        camera.position.copy(preset.position);
        controls.target.copy(preset.target);
        controls.update();
        resettingRef.current = false;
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
      minDistance={soloTree ? 1.8 : 3.2}
      maxDistance={soloTree ? 6.5 : 6.4}
      minAzimuthAngle={-preset.maxAzimuth}
      maxAzimuthAngle={preset.maxAzimuth}
      minPolarAngle={soloTree ? Math.PI * 0.28 : Math.PI * 0.4}
      maxPolarAngle={soloTree ? Math.PI * 0.62 : Math.PI * 0.56}
      onStart={() => {
        resettingRef.current = false;
      }}
    />
  );
}

/**
 * Independent 3D world for the Vintage Noel Appearance:
 * An intimate, richly textured European wooden Christmas cabin with a realistic evergreen tree,
 * stone fireplace & stockings, walnut bookshelf, moonlit snowy window, and antique writing desk.
 * Zero particle tree, zero Bloom morph, zero outdoor starfield backdrop.
 */
export function VintageCabinScene({
  photos,
  ambience,
  resetViewNonce,
  isLite,
}: VintageCabinSceneProps) {
  const soloTree = useMemo(() => detectTreeSoloDebug(), []);
  const textures = useMemo(() => createCabinTextureBundle(isLite), [isLite]);

  // Dispose all procedural GPU textures cleanly when leaving Vintage Noel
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
        camera={{ position: [0, 1.52, 5.15], fov: 41, near: 0.1, far: 40 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.06,
          powerPreference: 'high-performance',
        }}
        dpr={isLite ? [1, 1.35] : [1, 1.85]}
      >
        <CabinCameraRig resetViewNonce={resetViewNonce} soloTree={soloTree} />

        <CabinLighting
          isLite={isLite}
          fireplaceLevel={ambience.fireplaceLevel}
          deskLampOn={ambience.deskLampOn}
        />

        {soloTree ? (
          /* Dedicated solo visual inspection stage for Step 3: RealisticChristmasTree + vintage gifts + Persian rug */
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
            <RealisticChristmasTree
              textures={textures}
              isLite={isLite}
              treeLightsMode={ambience.treeLightsMode}
            />
          </group>
        ) : (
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
        )}
      </Canvas>
    </div>
  );
}
