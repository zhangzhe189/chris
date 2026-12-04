import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';

export type OutdoorCameraPreset = 'hero' | 'left' | 'right' | 'cabin' | 'high';

interface CameraPresetPose {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

const DESKTOP_PRESETS: Record<OutdoorCameraPreset, CameraPresetPose> = {
  // Cinematic front clearing frame: left lantern+fence, central hero tree, winding path, right glowing cabin, alpine peak & aurora
  hero: {
    pos: [-0.4, -1.65, 24.4],
    target: [0.95, -0.55, -1.2],
    fov: 45,
  },
  // Left-side angle looking across the glowing foreground lantern toward the tree & cabin
  left: {
    pos: [-12.5, -1.2, 20.5],
    target: [2.2, -0.8, -2.5],
    fov: 46,
  },
  // Right-side elevated perspective showing the snow path, timber bridge & tree glow together
  right: {
    pos: [12.8, 0.2, 19.8],
    target: [1.2, -1.2, -3.5],
    fov: 46,
  },
  // Focused medium shot on the Vintage Noel Cabin, stone chimney smoke, timber bridge & path
  cabin: {
    pos: [6.4, -2.2, 8.6],
    target: [13.4, -2.3, -11.4],
    fov: 42,
  },
  // Elevated alpine clearing overview inspecting spatial depth, forest framing & snow topology
  high: {
    pos: [-1.5, 10.5, 28.5],
    target: [1.8, -2.4, -3.2],
    fov: 48,
  },
};

// Mobile Portrait composition: clean unobstructed sightline framing the towering particle tree,
// snow clearing, timber footbridge, warm glowing Vintage Noel cabin & sweeping upper Aurora sky!
const MOBILE_HERO_POSE: CameraPresetPose = {
  pos: [0.4, -0.5, 31.6],
  target: [1.65, -0.65, -1.6],
  fov: 57,
};

interface OutdoorDebugHandle {
  setPreset: (preset: OutdoorCameraPreset) => void;
  setCamera: (pos: [number, number, number], target: [number, number, number], fov?: number) => void;
  getStats: () => {
    sceneDrawCalls: number;
    sceneTriangles: number;
    scenePoints: number;
    geometries: number;
    textures: number;
    pixelRatio: number;
    viewport: [number, number];
    cameraPos: [number, number, number];
    targetPos: [number, number, number];
    fov: number;
  };
}

/**
 * Dual-Viewport Responsive Camera & Safe Ground-Clamped OrbitControls for Outdoor V1.
 * Automatically frames Desktop Landscape vs Mobile Portrait cleanly on mount & orientation change,
 * prevents clipping below snow level, and exposes a lightweight inspection handle for visual QA.
 */
export function OutdoorCameraRig() {
  const { camera, size, gl, scene } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const lastOrientationRef = useRef<'portrait' | 'landscape' | null>(null);
  const userInteractedRef = useRef(false);

  const applyPose = (pose: CameraPresetPose) => {
    camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(pose.target[0], pose.target[1], pose.target[2]);
      controlsRef.current.update();
    } else {
      camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    }
  };

  // Apply responsive Desktop vs Mobile hero framing on mount & orientation switch
  useEffect(() => {
    const orientation: 'portrait' | 'landscape' =
      size.width / Math.max(1, size.height) < 0.85 ? 'portrait' : 'landscape';

    if (lastOrientationRef.current !== orientation && !userInteractedRef.current) {
      lastOrientationRef.current = orientation;
      applyPose(orientation === 'portrait' ? MOBILE_HERO_POSE : DESKTOP_PRESETS.hero);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height, camera]);

  // Expose lightweight debug & telemetry hook for multi-angle visual QA & performance profiling
  useEffect(() => {
    const handle: OutdoorDebugHandle = {
      setPreset: (preset) => {
        const isPortrait = window.innerWidth / Math.max(1, window.innerHeight) < 0.85;
        if (preset === 'hero' && isPortrait) {
          applyPose(MOBILE_HERO_POSE);
        } else {
          applyPose(DESKTOP_PRESETS[preset] ?? DESKTOP_PRESETS.hero);
        }
      },
      setCamera: (pos, target, fov) => {
        applyPose({
          pos,
          target,
          fov: fov ?? (camera instanceof THREE.PerspectiveCamera ? camera.fov : 45),
        });
      },
      getStats: () => {
        const tgt = controlsRef.current?.target ?? new THREE.Vector3();
        let sceneDrawCalls = 0;
        let sceneTriangles = 0;
        let scenePoints = 0;
        scene.traverseVisible((obj) => {
          if (obj instanceof THREE.InstancedMesh) {
            sceneDrawCalls += 1;
            const geo = obj.geometry;
            const trisPer = geo.index
              ? geo.index.count / 3
              : (geo.attributes.position?.count ?? 0) / 3;
            sceneTriangles += Math.round(trisPer * obj.count);
          } else if (obj instanceof THREE.Mesh) {
            sceneDrawCalls += 1;
            const geo = obj.geometry;
            const tris = geo.index
              ? geo.index.count / 3
              : (geo.attributes.position?.count ?? 0) / 3;
            sceneTriangles += Math.round(tris);
          } else if (obj instanceof THREE.Points) {
            sceneDrawCalls += 1;
            scenePoints += obj.geometry.attributes.position?.count ?? 0;
          } else if (obj instanceof THREE.Sprite) {
            sceneDrawCalls += 1;
            sceneTriangles += 2;
          }
        });
        return {
          sceneDrawCalls,
          sceneTriangles,
          scenePoints,
          geometries: gl.info.memory.geometries,
          textures: gl.info.memory.textures,
          pixelRatio: gl.getPixelRatio(),
          viewport: [size.width, size.height],
          cameraPos: [
            Number(camera.position.x.toFixed(2)),
            Number(camera.position.y.toFixed(2)),
            Number(camera.position.z.toFixed(2)),
          ],
          targetPos: [
            Number(tgt.x.toFixed(2)),
            Number(tgt.y.toFixed(2)),
            Number(tgt.z.toFixed(2)),
          ],
          fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : 45,
        };
      },
    };
    (window as unknown as Record<string, unknown>).__outdoorDebug = handle;
    return () => {
      delete (window as unknown as Record<string, unknown>).__outdoorDebug;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl, size.width, size.height]);

  // Soft floor safety guard so dragging/zooming never clips beneath the snow surface
  useFrame(() => {
    if (camera.position.y < -4.8) {
      camera.position.y = -4.8;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableZoom
      enablePan={false}
      enableRotate
      minDistance={10.5}
      maxDistance={40}
      minPolarAngle={Math.PI * 0.22}
      maxPolarAngle={Math.PI * 0.525}
      enableDamping
      dampingFactor={0.055}
      onStart={() => {
        userInteractedRef.current = true;
      }}
    />
  );
}
