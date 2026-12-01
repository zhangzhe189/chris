import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import type { CabinAmbienceState, CabinViewPreset, GalleryPhoto } from '../../types';
import { useFireAmbienceAudio } from '../../hooks/useFireAmbienceAudio';

interface GaussianSceneMeta {
  model: string;
  inputSize: [number, number];
  focalLengthPx: number;
  fovYDeg: number;
  numGaussians: number;
  plySizeMB?: number;
  spzSizeMB?: number;
  assetPath: string;
  zQuantilesMeters: {
    p02: number;
    p10: number;
    p25: number;
    p50: number;
    p75: number;
    p90: number;
    p98: number;
  };
}

const DEFAULT_META: GaussianSceneMeta = {
  model: 'apple/ml-sharp',
  inputSize: [1376, 768],
  focalLengthPx: 1092.42,
  fovYDeg: 38.73,
  numGaussians: 0,
  assetPath: './scenes/vintage25d/gaussian/cabin_v4_sharp.spz',
  zQuantilesMeters: { p02: 1.5, p10: 2.0, p25: 2.6, p50: 3.4, p75: 4.5, p90: 6.0, p98: 9.0 },
};

const ART_ASPECT = 1376 / 768;

function easeInOutQuint(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

function computeCoverFovDeg(baseFovYDeg: number, viewAspect: number, overscan: number): number {
  const refTanV = Math.tan(THREE.MathUtils.degToRad(baseFovYDeg * 0.5));
  const refTanH = refTanV * ART_ASPECT;
  const camTanV =
    viewAspect >= ART_ASPECT ? refTanH / (overscan * viewAspect) : refTanV / overscan;
  return THREE.MathUtils.radToDeg(2 * Math.atan(camTanV));
}

interface GaussianPresetSpec {
  /** Normalized offsets multiplied by scene median depth Z0 for metric-invariant framing */
  posFrac: [number, number, number];
  targetFrac: [number, number, number];
  overscan: number;
  parallaxScale: number;
}

const GAUSSIAN_PRESETS: Record<CabinViewPreset, GaussianPresetSpec> = {
  overview: {
    posFrac: [0.0, 0.0, 0.0],
    targetFrac: [0.0, 0.0, -1.0],
    overscan: 1.05,
    parallaxScale: 1.0,
  },
  tree: {
    posFrac: [0.04, 0.01, -0.32],
    targetFrac: [0.04, 0.02, -0.95],
    overscan: 1.04,
    parallaxScale: 0.65,
  },
  fireplace: {
    posFrac: [-0.04, -0.02, -0.26],
    targetFrac: [-0.20, -0.05, -0.98],
    overscan: 1.08,
    parallaxScale: 0.55,
  },
  memories: {
    posFrac: [0.11, 0.01, -0.28],
    targetFrac: [0.22, 0.01, -0.98],
    overscan: 1.08,
    parallaxScale: 0.55,
  },
};

interface VintageCabinGaussianSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  onAmbiencePatch?: (patch: Partial<CabinAmbienceState>) => void;
  viewPreset: CabinViewPreset;
  onSelectViewPreset?: (view: CabinViewPreset) => void;
  resetViewNonce?: number;
  showHotspots?: boolean;
  isLite: boolean;
}

/**
 * Vintage Noel — Apple SHARP Single-Image 3D Gaussian Splatting MVE (`?cabinEngine=gaussian`)
 *
 * Renders the Apple SHARP (`apple/ml-sharp`) single-image 3DGS reconstruction via `@sparkjsdev/spark`
 * inside Three.js with:
 *  - Exact OpenCV -> Three.js alignment (`quaternion(1, 0, 0, 0)`) and matched 35mm-equiv FOV
 *  - Smooth clamped pointer parallax + free drag camera rotation/orbit + scroll dolly
 *  - Quintic-eased 3D Explore dolly presets (`overview`, `tree`, `fireplace`, `memories`)
 */
export function VintageCabinGaussianScene({
  ambience,
  viewPreset,
  resetViewNonce = 0,
  isLite,
}: VintageCabinGaussianSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const ambienceRef = useRef(ambience);
  ambienceRef.current = ambience;
  const viewPresetRef = useRef(viewPreset);
  viewPresetRef.current = viewPreset;
  const resetNonceRef = useRef(resetViewNonce);
  resetNonceRef.current = resetViewNonce;
  const isLiteRef = useRef(isLite);
  isLiteRef.current = isLite;

  useFireAmbienceAudio({
    enabled: ambience.fireAmbienceEnabled,
    volume: ambience.fireAmbienceVolume,
    fireIntensity: ambience.fireIntensity,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let paused = document.hidden;
    let prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Spark recommends antialias: false for optimal 3DGS performance & crisp splat alpha blending
    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x0b0806, 1);

    const getDpr = () =>
      Math.min(isLiteRef.current ? 1.25 : 1.75, Math.max(1, window.devicePixelRatio || 1));

    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      computeCoverFovDeg(DEFAULT_META.fovYDeg, initW / initH, GAUSSIAN_PRESETS.overview.overscan),
      initW / initH,
      0.05,
      100
    );
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -3.4);

    renderer.setPixelRatio(getDpr());
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const spark = new SparkRenderer({ renderer });
    scene.add(spark);

    let splatMesh: SplatMesh | null = null;
    let sceneMeta: GaussianSceneMeta = DEFAULT_META;
    let sceneDepthZ0 = DEFAULT_META.zQuantilesMeters.p50;
    let isLoaded = false;

    // Camera transition + free orbit/truck/dolly controls
    let activePreset: CabinViewPreset = viewPresetRef.current;
    let lastResetNonce = resetNonceRef.current;
    let transProgress = 1.0;
    const TRANS_DURATION = 1.25;

    const basePosStart = new THREE.Vector3(0, 0, 0);
    const basePosCur = new THREE.Vector3(0, 0, 0);
    const basePosEnd = new THREE.Vector3(0, 0, 0);
    const baseLookStart = new THREE.Vector3(0, 0, -sceneDepthZ0);
    const baseLookCur = new THREE.Vector3(0, 0, -sceneDepthZ0);
    const baseLookEnd = new THREE.Vector3(0, 0, -sceneDepthZ0);
    let overscanStart = GAUSSIAN_PRESETS[activePreset].overscan;
    let overscanCur = overscanStart;
    let overscanEnd = overscanStart;
    let parallaxScaleCur = GAUSSIAN_PRESETS[activePreset].parallaxScale;

    const applyPresetTargets = (presetId: CabinViewPreset, instant: boolean) => {
      const p = GAUSSIAN_PRESETS[presetId];
      const z0 = sceneDepthZ0;
      basePosStart.copy(basePosCur);
      baseLookStart.copy(baseLookCur);
      overscanStart = overscanCur;
      basePosEnd.set(p.posFrac[0] * z0, p.posFrac[1] * z0, p.posFrac[2] * z0);
      baseLookEnd.set(p.targetFrac[0] * z0, p.targetFrac[1] * z0, p.targetFrac[2] * z0);
      overscanEnd = p.overscan;
      if (instant) {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
        transProgress = 1.0;
      } else {
        transProgress = 0.0;
      }
    };

    const pointerTarget = { nx: 0, ny: 0 };
    const pointerCurrent = { nx: 0, ny: 0 };

    // Clamped free-look camera orbit & translation state (drag to rotate, shift-drag to pan, wheel to dolly)
    const freeTarget = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    const freeCurrent = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    let isDragging = false;
    let dragMode: 'orbit' | 'pan' = 'orbit';
    let lastDragX = 0;
    let lastDragY = 0;

    const resetFreeControls = () => {
      freeTarget.yaw = 0;
      freeTarget.pitch = 0;
      freeTarget.truckX = 0;
      freeTarget.truckY = 0;
      freeTarget.dolly = 0;
    };

    const loadGaussianScene = async () => {
      try {
        const meta: GaussianSceneMeta = await fetch(
          './scenes/vintage25d/gaussian/gaussian_meta.json'
        )
          .then((r) => (r.ok ? r.json() : DEFAULT_META))
          .catch(() => DEFAULT_META);

        if (disposed) return;
        sceneMeta = meta;
        // Anchor focal pivot squarely on Apple SHARP's metric scene median depth (clamped to sane room range)
        sceneDepthZ0 = Math.max(1.8, Math.min(8.5, meta.zQuantilesMeters?.p50 || 3.4));
        applyPresetTargets(activePreset, true);

        const assetUrl = meta.assetPath || './scenes/vintage25d/gaussian/cabin_v4_sharp.spz';
        const mesh = new SplatMesh({ url: assetUrl });
        // Rotate 180 deg around X-axis: converts Apple SHARP OpenCV (+X right, +Y down, +Z forward)
        // cleanly to Three.js (+X right, +Y up, -Z forward)!
        mesh.quaternion.set(1, 0, 0, 0);
        scene.add(mesh);
        splatMesh = mesh;

        await mesh.initialized;
        if (disposed) return;

        isLoaded = true;
        setReady(true);
      } catch (err) {
        if (!disposed) {
          console.error('[VintageCabinGaussianScene] Failed to load 3DGS asset:', err);
          setLoadError('无法加载 Apple SHARP 3DGS 资产');
        }
      }
    };

    loadGaussianScene();

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      renderer.setPixelRatio(getDpr());
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur);
      camera.updateProjectionMatrix();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      isDragging = true;
      dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      lastDragX = e.clientX;
      lastDragY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (isDragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        if (dragMode === 'orbit') {
          // Restrained free camera orbit around room focal depth (keeps edges mostly filled while showing true 3D volume!)
          freeTarget.yaw = THREE.MathUtils.clamp(freeTarget.yaw - dx * 0.0018, -0.30, 0.30);
          freeTarget.pitch = THREE.MathUtils.clamp(freeTarget.pitch - dy * 0.0014, -0.15, 0.15);
        } else {
          freeTarget.truckX = THREE.MathUtils.clamp(
            freeTarget.truckX - dx * 0.0014 * sceneDepthZ0,
            -0.16 * sceneDepthZ0,
            0.16 * sceneDepthZ0
          );
          freeTarget.truckY = THREE.MathUtils.clamp(
            freeTarget.truckY + dy * 0.0012 * sceneDepthZ0,
            -0.08 * sceneDepthZ0,
            0.08 * sceneDepthZ0
          );
        }
        return;
      }

      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTarget.nx = Math.max(-1, Math.min(1, nx));
      pointerTarget.ny = Math.max(-1, Math.min(1, ny));
    };

    const onPointerUp = () => {
      isDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = -Math.sign(e.deltaY) * 0.045 * sceneDepthZ0;
      freeTarget.dolly = THREE.MathUtils.clamp(
        freeTarget.dolly + step,
        -0.12 * sceneDepthZ0,
        0.38 * sceneDepthZ0
      );
    };

    const onDoubleClick = () => {
      resetFreeControls();
    };

    const onPointerLeave = () => {
      isDragging = false;
      pointerTarget.nx = 0;
      pointerTarget.ny = 0;
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onVisibility = () => {
      paused = document.hidden;
    };

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReducedMotion = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
    };
    mq?.addEventListener('change', onReducedMotion);

    const dom = renderer.domElement;
    window.addEventListener('resize', onResize, { passive: true });
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('dblclick', onDoubleClick);
    dom.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('visibilitychange', onVisibility);

    let lastTime = performance.now();
    let elapsed = 0;
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let currentFps = 60;
    let avgFrameMs = 16.6;

    const debugHandle = {
      version: 'gaussian-sharp',
      getReady: () => !disposed && isLoaded,
      getFps: () => currentFps,
      getFrameTimeMs: () => Number(avgFrameMs.toFixed(2)),
      getMeta: () => sceneMeta,
      getCamera: () => ({
        x: Number(camera.position.x.toFixed(3)),
        y: Number(camera.position.y.toFixed(3)),
        z: Number(camera.position.z.toFixed(3)),
        fov: Number(camera.fov.toFixed(2)),
      }),
      setPointerNormalized: (nx: number, ny: number) => {
        pointerTarget.nx = Math.max(-1, Math.min(1, nx));
        pointerTarget.ny = Math.max(-1, Math.min(1, ny));
      },
      setOrbit: (yawDeg: number, pitchDeg = 0, truckX = 0, truckY = 0, dolly = 0) => {
        freeTarget.yaw = THREE.MathUtils.degToRad(yawDeg);
        freeTarget.pitch = THREE.MathUtils.degToRad(pitchDeg);
        freeTarget.truckX = truckX;
        freeTarget.truckY = truckY;
        freeTarget.dolly = dolly;
      },
      resetView: () => {
        resetFreeControls();
        pointerTarget.nx = 0;
        pointerTarget.ny = 0;
      },
    };
    (window as unknown as Record<string, unknown>).__vintageGaussianDebug = debugHandle;
    (window as unknown as Record<string, unknown>).__vintageSpatialDebug = debugHandle;

    const tmpOffset = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();
    const tmpLook = new THREE.Vector3();

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused || disposed) {
        lastTime = now;
        return;
      }

      const rawDtMs = now - lastTime;
      const dt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));
      lastTime = now;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      fpsFrames++;
      if (now - fpsLast >= 600) {
        const span = now - fpsLast;
        currentFps = Math.round((fpsFrames * 1000) / span);
        avgFrameMs = span / Math.max(1, fpsFrames);
        fpsFrames = 0;
        fpsLast = now;
      }

      const amb = ambienceRef.current;
      const nextPreset = viewPresetRef.current;
      if (nextPreset !== activePreset || resetNonceRef.current !== lastResetNonce) {
        activePreset = nextPreset;
        lastResetNonce = resetNonceRef.current;
        resetFreeControls();
        applyPresetTargets(activePreset, prefersReducedMotion);
      }

      if (transProgress < 1.0) {
        transProgress = Math.min(1.0, transProgress + dt / TRANS_DURATION);
        const e = easeInOutQuint(transProgress);
        basePosCur.lerpVectors(basePosStart, basePosEnd, e);
        baseLookCur.lerpVectors(baseLookStart, baseLookEnd, e);
        overscanCur = THREE.MathUtils.lerp(overscanStart, overscanEnd, e);
      } else {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
      }

      const targetPScale = GAUSSIAN_PRESETS[activePreset].parallaxScale;
      parallaxScaleCur += (targetPScale - parallaxScaleCur) * Math.min(1, dt * 4.5);

      const allowMotion = amb.parallaxEnabled && !prefersReducedMotion;
      const ptrDamp = 1 - Math.exp(-dt * 4.6);
      pointerCurrent.nx += ((allowMotion ? pointerTarget.nx : 0) - pointerCurrent.nx) * ptrDamp;
      pointerCurrent.ny += ((allowMotion ? pointerTarget.ny : 0) - pointerCurrent.ny) * ptrDamp;

      const freeDamp = 1 - Math.exp(-dt * 6.0);
      freeCurrent.yaw += (freeTarget.yaw - freeCurrent.yaw) * freeDamp;
      freeCurrent.pitch += (freeTarget.pitch - freeCurrent.pitch) * freeDamp;
      freeCurrent.truckX += (freeTarget.truckX - freeCurrent.truckX) * freeDamp;
      freeCurrent.truckY += (freeTarget.truckY - freeCurrent.truckY) * freeDamp;
      freeCurrent.dolly += (freeTarget.dolly - freeCurrent.dolly) * freeDamp;

      // Combine gentle pointer parallax + user free orbit around focal lookAt target!
      const z0 = sceneDepthZ0;
      const breathX = allowMotion ? Math.sin(elapsed * 0.42) * 0.004 * z0 : 0;
      const breathY = allowMotion ? Math.cos(elapsed * 0.31) * 0.002 * z0 : 0;

      // Lateral camera arc matches Spatial V2's ~0.245m/4.75m (~5.2% of scene depth) for apples-to-apples parallax!
      const ptrYaw = -(pointerCurrent.nx * 0.056 + breathX / z0) * parallaxScaleCur;
      const ptrPitch = -(pointerCurrent.ny * 0.022 + breathY / z0) * parallaxScaleCur;

      const totalYaw = ptrYaw + freeCurrent.yaw;
      const totalPitch = ptrPitch + freeCurrent.pitch;

      tmpLook.set(
        baseLookCur.x + freeCurrent.truckX,
        baseLookCur.y + freeCurrent.truckY,
        baseLookCur.z
      );

      // Orbit camera position around tmpLook by (totalYaw, totalPitch) and apply forward dolly
      tmpOffset.subVectors(basePosCur, baseLookCur);
      const radius = Math.max(0.35 * z0, tmpOffset.length() - freeCurrent.dolly);
      tmpOffset.normalize().multiplyScalar(radius);

      // Apply yaw around Y then pitch around local X
      const cosY = Math.cos(totalYaw);
      const sinY = Math.sin(totalYaw);
      const rx = tmpOffset.x * cosY + tmpOffset.z * sinY;
      const rz = -tmpOffset.x * sinY + tmpOffset.z * cosY;
      const cosP = Math.cos(totalPitch);
      const sinP = Math.sin(totalPitch);
      const ry = tmpOffset.y * cosP - rz * sinP;
      const rz2 = tmpOffset.y * sinP + rz * cosP;

      tmpPos.set(tmpLook.x + rx, tmpLook.y + ry, tmpLook.z + rz2);
      camera.position.copy(tmpPos);
      camera.lookAt(tmpLook);

      const nextFov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('dblclick', onDoubleClick);
      dom.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener('change', onReducedMotion);
      delete (window as unknown as Record<string, unknown>).__vintageGaussianDebug;
      delete (window as unknown as Record<string, unknown>).__vintageSpatialDebug;
      if (splatMesh) {
        scene.remove(splatMesh);
        splatMesh.dispose();
      }
      scene.remove(spark);
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="relative w-full h-full overflow-hidden bg-[#0b0806] select-none cursor-grab active:cursor-grabbing"
      data-cabin-engine="gaussian"
      data-gaussian-ready={ready ? 'true' : 'false'}
    >
      {!ready && !loadError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-editorial italic text-base tracking-[0.18em] text-[#f4ebdc]/75 animate-pulse">
          Loading Apple SHARP 3D Gaussian Splat...
        </div>
      )}
      {loadError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm tracking-wider text-amber-200/80">
          {loadError}
        </div>
      )}
    </div>
  );
}
