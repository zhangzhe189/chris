import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { AppearanceFeaturesConfig, GalleryPhoto, HandData } from '../../types';
import {
  projectCameraGalaxyToTreeLocal,
  type OutdoorBloomChoreographyState,
} from './outdoorV2/outdoorV2BloomChoreography';

interface PhotoGallery3DProps {
  photos: GalleryPhoto[];
  bloomProgressRef: MutableRefObject<number>;
  bloomChoreoRef?: MutableRefObject<OutdoorBloomChoreographyState>;
  galaxySpinRef?: MutableRefObject<number>;
  handDataRef: MutableRefObject<HandData>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  accentColor: string;
  polaroidStyle: Pick<
    AppearanceFeaturesConfig,
    'polaroidPaperTop' | 'polaroidPaperBottom' | 'polaroidBorderTint' | 'polaroidCaptionColor'
  >;
  floatAmp?: number;
  /** When true, Polaroids stay neatly tucked away in Quiet mode and blossom out in Bloom or when focused */
  revealInBloomOnly?: boolean;
  /** Optional scene-calibrated horizontal center for Bloom galaxy (defaults to V2 GALAXY_CENTER_X) */
  galaxyCenterX?: number;
  /** Optional scene-calibrated vertical offset for Bloom galaxy */
  galaxyCenterYOff?: number;
}

interface PolaroidPlacement {
  photo: GalleryPhoto;
  quietPos: THREE.Vector3;
  quietRot: THREE.Euler;
  /** Layered 3D orbital parameters when in Bloom Mode */
  bloomRadius: number;
  bloomAngle0: number;
  bloomOrbitSpeed: number;
  bloomY: number;
  bloomTilt: number;
  tiltZ: number;
  phase: number;
}

interface CardRuntimeHandles {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial | null;
  frontMat: THREE.MeshStandardMaterial | null;
  backMat: THREE.MeshStandardMaterial | null;
  clipMat: THREE.MeshStandardMaterial | null;
  glowMat: THREE.MeshBasicMaterial | null;
}

function createPolaroidFrontTexture(
  img: HTMLImageElement | null,
  caption: string,
  style: Pick<
    AppearanceFeaturesConfig,
    'polaroidPaperTop' | 'polaroidPaperBottom' | 'polaroidBorderTint' | 'polaroidCaptionColor'
  >
): THREE.CanvasTexture {
  const width = 512;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const paperGrad = ctx.createLinearGradient(0, 0, width, height);
    paperGrad.addColorStop(0, style.polaroidPaperTop);
    paperGrad.addColorStop(1, style.polaroidPaperBottom);
    ctx.fillStyle = paperGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = style.polaroidBorderTint;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, width - 4, height - 4);

    const padX = 34;
    const padTop = 36;
    const boxSize = width - padX * 2;

    ctx.fillStyle = '#14192b';
    ctx.fillRect(padX, padTop, boxSize, boxSize);

    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const scale = Math.max(boxSize / iw, boxSize / ih);
      const sw = boxSize / scale;
      const sh = boxSize / scale;
      const sx = (iw - sw) / 2;
      const sy = (ih - sh) / 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(padX, padTop, boxSize, boxSize);
      ctx.clip();
      ctx.drawImage(img, sx, sy, sw, sh, padX, padTop, boxSize, boxSize);
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(30, 24, 18, 0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(padX, padTop, boxSize, boxSize);

    ctx.fillStyle = style.polaroidCaptionColor;
    ctx.font = 'italic 600 32px "Caveat", "Noto Serif SC", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption || 'Winter Memory', width / 2, padTop + boxSize + 72, boxSize);

    ctx.fillStyle = style.polaroidBorderTint;
    ctx.beginPath();
    ctx.arc(width / 2, padTop + boxSize + 112, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createPolaroidBackTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 315;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#f2ead9';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(202, 156, 78, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, width - 24, height - 24);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.strokeStyle = 'rgba(186, 140, 68, 0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -34);
      ctx.moveTo(0, -22);
      ctx.lineTo(-8, -28);
      ctx.moveTo(0, -22);
      ctx.lineTo(8, -28);
      ctx.stroke();
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Restrained warm champagne-gold paper-edge halo behind each Polaroid so prints softly catch
 * galaxy starlight along their archival edges and blend organically into the stardust river.
 */
function createPolaroidEdgeGlowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 310;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    // Polaroid card footprint occupies inner ~76% of the halo plane
    const halfCardX = 0.74;
    const halfCardY = 0.76;
    for (let y = 0; y < h; y++) {
      const ny = (y / (h - 1)) * 2 - 1;
      for (let x = 0; x < w; x++) {
        const nx = (x / (w - 1)) * 2 - 1;
        const dx = Math.max(0, Math.abs(nx) - halfCardX);
        const dy = Math.max(0, Math.abs(ny) - halfCardY);
        const outDist = Math.hypot(dx, dy);
        // Smooth radial falloff outside the card edge, fading cleanly to 0 before plane boundary
        const edgeFade = Math.max(0, 1 - Math.max(Math.abs(nx), Math.abs(ny)));
        const windowFade = Math.min(1, edgeFade * 5.2);
        const rimGlow = Math.exp(-outDist * outDist * 58.0) * windowFade;
        const softAura = Math.exp(-outDist * outDist * 18.0) * 0.36 * windowFade;
        const alpha = Math.min(1, (rimGlow + softAura) * 0.92);

        const idx = (y * w + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 220;
        data[idx + 2] = 152;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface PolaroidCardProps {
  placement: PolaroidPlacement;
  backTexture: THREE.CanvasTexture;
  edgeGlowTexture: THREE.CanvasTexture;
  accentColor: string;
  polaroidStyle: Pick<
    AppearanceFeaturesConfig,
    'polaroidPaperTop' | 'polaroidPaperBottom' | 'polaroidBorderTint' | 'polaroidCaptionColor'
  >;
  isFocused: boolean;
  initialHidden?: boolean;
  onToggleFocus: (id: string) => void;
  registerHandles: (id: string, handles: CardRuntimeHandles | null) => void;
}

function PolaroidCard({
  placement,
  backTexture,
  edgeGlowTexture,
  accentColor,
  polaroidStyle,
  isFocused,
  initialHidden = false,
  onToggleFocus,
  registerHandles,
}: PolaroidCardProps) {
  const groupRef = useRef<THREE.Group | null>(null);
  const bodyMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const frontMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const backMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const clipMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const glowMatRef = useRef<THREE.MeshBasicMaterial | null>(null);

  const [frontTexture, setFrontTexture] = useState<THREE.CanvasTexture>(() =>
    createPolaroidFrontTexture(null, placement.photo.caption, polaroidStyle)
  );
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (groupRef.current) {
      registerHandles(placement.photo.id, {
        group: groupRef.current,
        bodyMat: bodyMatRef.current,
        frontMat: frontMatRef.current,
        backMat: backMatRef.current,
        clipMat: clipMatRef.current,
        glowMat: glowMatRef.current,
      });
    }
    return () => registerHandles(placement.photo.id, null);
  }, [placement.photo.id, registerHandles]);

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const nextTex = createPolaroidFrontTexture(img, placement.photo.caption, polaroidStyle);
      setFrontTexture((prev) => {
        prev.dispose();
        return nextTex;
      });
    };
    img.src = placement.photo.url;
    return () => {
      active = false;
    };
  }, [
    placement.photo.url,
    placement.photo.caption,
    polaroidStyle.polaroidPaperTop,
    polaroidStyle.polaroidPaperBottom,
    polaroidStyle.polaroidBorderTint,
    polaroidStyle.polaroidCaptionColor,
  ]);

  useEffect(() => {
    return () => {
      frontTexture.dispose();
    };
  }, [frontTexture]);

  useEffect(() => {
    if (hovered) {
      document.body.style.cursor = 'pointer';
    }
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hovered]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return;
    onToggleFocus(placement.photo.id);
  };

  return (
    <group
      ref={groupRef}
      position={placement.quietPos}
      rotation={placement.quietRot}
      visible={!initialHidden}
      scale={initialHidden ? 0.04 : 1}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      {/* Restrained warm archival paper-edge glow integrating Polaroid softly into the golden stardust river */}
      <mesh position={[0, 0, -0.028]}>
        <planeGeometry args={[1.76, 2.08]} />
        <meshBasicMaterial
          ref={glowMatRef}
          map={edgeGlowTexture}
          color="#ffd892"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh>
        <boxGeometry args={[1.38, 1.7, 0.036]} />
        <meshStandardMaterial
          ref={bodyMatRef}
          color="#f2e6cf"
          roughness={0.78}
          metalness={0.04}
          transparent
          opacity={initialHidden ? 0 : 1}
          emissive={isFocused || hovered ? accentColor : '#f2d399'}
          emissiveIntensity={isFocused ? 0.26 : hovered ? 0.20 : 0.14}
        />
      </mesh>

      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[1.36, 1.68]} />
        <meshStandardMaterial
          ref={frontMatRef}
          color="#f4ebd8"
          map={frontTexture}
          emissive="#ffebd0"
          emissiveMap={frontTexture}
          emissiveIntensity={isFocused ? 0.80 : hovered ? 0.68 : 0.54}
          roughness={0.66}
          metalness={0.02}
          transparent
          opacity={initialHidden ? 0 : 1}
        />
      </mesh>

      <mesh position={[0, 0, -0.02]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[1.36, 1.68]} />
        <meshStandardMaterial
          ref={backMatRef}
          map={backTexture}
          roughness={0.82}
          metalness={0.04}
          transparent
          opacity={initialHidden ? 0 : 1}
        />
      </mesh>

      <mesh position={[0, 0.87, 0]}>
        <boxGeometry args={[0.24, 0.09, 0.07]} />
        <meshStandardMaterial
          ref={clipMatRef}
          color={accentColor}
          metalness={0.92}
          roughness={0.18}
          envMapIntensity={1.8}
          transparent
          opacity={initialHidden ? 0 : 1}
        />
      </mesh>
    </group>
  );
}

/**
 * 3D Polaroid gallery that nests gracefully around the tree in Quiet Mode,
 * expands onto multi-layered tilted 3D orbits with perspective depth-opacity & scale
 * in Bloom Mode, and supports both click/tap zoom and gesture pinch cycling.
 */
export function PhotoGallery3D({
  photos,
  bloomProgressRef,
  bloomChoreoRef,
  galaxySpinRef,
  handDataRef,
  focusedPhotoId,
  onSelectPhoto,
  accentColor,
  polaroidStyle,
  floatAmp = 0.24,
  revealInBloomOnly = false,
  galaxyCenterX,
  galaxyCenterYOff,
}: PhotoGallery3DProps) {
  const { camera, size: viewportSize } = useThree();
  const containerRef = useRef<THREE.Group | null>(null);
  const handlesMapRef = useRef<Map<string, CardRuntimeHandles>>(new Map());
  const placementCacheRef = useRef<Map<string, { y: number; tiltZ: number; phase: number }>>(
    new Map()
  );

  const pinchLatchedRef = useRef(false);
  const lastPinchAtRef = useRef(0);
  const cycleIndexRef = useRef(0);

  const tmpForward = useMemo(() => new THREE.Vector3(), []);
  const tmpTargetWorld = useMemo(() => new THREE.Vector3(), []);
  const tmpTargetLocal = useMemo(() => new THREE.Vector3(), []);
  const tmpLookObj = useMemo(() => new THREE.Object3D(), []);
  const tmpContainerQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpLocalQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpTargetQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpWorldPos = useMemo(() => new THREE.Vector3(), []);
  const tmpEuler = useMemo(() => new THREE.Euler(), []);

  const backTexture = useMemo(() => createPolaroidBackTexture(), []);
  const edgeGlowTexture = useMemo(() => createPolaroidEdgeGlowTexture(), []);

  useEffect(() => {
    return () => {
      backTexture.dispose();
      edgeGlowTexture.dispose();
    };
  }, [backTexture, edgeGlowTexture]);

  const placements = useMemo<PolaroidPlacement[]>(() => {
    const count = Math.max(photos.length, 1);
    const quietOrbitRadius = 7.4;
    const bloomTierRadii = [7.4, 9.8, 12.0];
    const bloomTierSpeeds = [0.15, -0.1, 0.075];
    const bloomTierTilts = [0.22, -0.17, 0.12];

    return photos.map((photo, index) => {
      let cached = placementCacheRef.current.get(photo.id);
      if (!cached) {
        cached = {
          y: ((index % 3) - 1) * 2.1 + (Math.random() - 0.5) * 0.9,
          tiltZ: (Math.random() - 0.5) * 0.14,
          phase: Math.random() * Math.PI * 2,
        };
        placementCacheRef.current.set(photo.id, cached);
      }

      const angle = (index / count) * Math.PI * 2;
      const tier = index % 3;

      const quietPos = new THREE.Vector3(
        Math.sin(angle) * quietOrbitRadius,
        cached.y,
        Math.cos(angle) * quietOrbitRadius
      );
      const quietRot = new THREE.Euler(0, angle, cached.tiltZ);

      return {
        photo,
        quietPos,
        quietRot,
        bloomRadius: bloomTierRadii[tier],
        bloomAngle0: angle + tier * 0.55,
        bloomOrbitSpeed: bloomTierSpeeds[tier],
        bloomY: (tier - 1) * 2.35 + (cached.y * 0.35),
        bloomTilt: bloomTierTilts[tier],
        tiltZ: cached.tiltZ,
        phase: cached.phase,
      };
    });
  }, [photos]);

  const registerHandles = useMemo(
    () => (id: string, handles: CardRuntimeHandles | null) => {
      if (handles) handlesMapRef.current.set(id, handles);
      else handlesMapRef.current.delete(id);
    },
    []
  );

  const handleToggleFocus = (id: string) => {
    onSelectPhoto(focusedPhotoId === id ? null : id);
  };

  useFrame((state, rawDelta) => {
    const container = containerRef.current;
    if (!container) return;

    const delta = Math.min(rawDelta, 0.05);
    const time = state.clock.getElapsedTime();
    const hand = handDataRef.current;

    const choreo = bloomChoreoRef?.current ?? null;
    const p = bloomProgressRef.current;
    const ease = choreo ? choreo.wGalaxy : p * p * (3 - 2 * p);
    const isPortrait = viewportSize.width / Math.max(1, viewportSize.height) < 0.85;
    const snapInstant = choreo !== null && choreo.stageOverride !== null;
    const galaxySpin = galaxySpinRef?.current ?? 0;

    // Camera gesture PINCH -> cycle/select next Polaroid with anti-double-trigger cooldown
    if (hand.source === 'camera') {
      const nowMs = performance.now();
      if (hand.gesture === 'PINCH') {
        if (
          !pinchLatchedRef.current &&
          placements.length > 0 &&
          nowMs - lastPinchAtRef.current > 550
        ) {
          pinchLatchedRef.current = true;
          lastPinchAtRef.current = nowMs;
          const nextIdx = cycleIndexRef.current % placements.length;
          cycleIndexRef.current = (nextIdx + 1) % placements.length;
          onSelectPhoto(placements[nextIdx].photo.id);
        }
      } else {
        pinchLatchedRef.current = false;
        // Making a fist smoothly dismisses zoomed card while regathering the tree
        if (hand.gesture === 'FIST' && focusedPhotoId !== null && nowMs - lastPinchAtRef.current > 650) {
          onSelectPhoto(null);
        }
      }
    }

    container.getWorldQuaternion(tmpContainerQuat);
    const invContainerQuat = tmpContainerQuat.clone().invert();
    const lerpSpeed = snapInstant ? 1 : Math.min(1, delta * 6.2);

    const cardCount = Math.max(1, placements.length);
    for (let i = 0; i < placements.length; i++) {
      const pl = placements[i];
      const handles = handlesMapRef.current.get(pl.photo.id);
      if (!handles) continue;

      const { group, bodyMat, frontMat, backMat, clipMat, glowMat } = handles;
      const isFocused = focusedPhotoId === pl.photo.id;

      let targetScale = 1;
      let targetOpacity = 1;
      let targetGlowOpacity = 0;

      if (isFocused) {
        group.visible = true;
        const focusDist = isPortrait ? -6.5 : -5.8;
        tmpForward.set(0, 0, focusDist).applyQuaternion(camera.quaternion);
        tmpTargetWorld.copy(camera.position).add(tmpForward);
        tmpTargetLocal.copy(tmpTargetWorld);
        container.worldToLocal(tmpTargetLocal);

        tmpLookObj.position.copy(tmpTargetWorld);
        tmpLookObj.lookAt(camera.position);
        tmpLocalQuat.copy(invContainerQuat).multiply(tmpLookObj.quaternion);

        group.position.lerp(tmpTargetLocal, lerpSpeed);
        group.quaternion.slerp(tmpLocalQuat, lerpSpeed);
        targetScale = isPortrait ? 1.62 : 2.15;
        targetOpacity = 1;
        targetGlowOpacity = 0.28;
      } else {
        let bloomReveal = 1;
        if (choreo && revealInBloomOnly) {
          // Stage 4 staggered emergence (0 during Stages 1-3, fades out FIRST on Stage 5 return!)
          const staggerSlot = i % 6;
          const s0 = staggerSlot * 0.08;
          const s1 = Math.min(1.0, s0 + 0.48);
          bloomReveal = THREE.MathUtils.smoothstep(choreo.wMemories, s0, s1);
        } else if (revealInBloomOnly) {
          bloomReveal = THREE.MathUtils.smoothstep(ease, 0.08, 0.65);
        }

        const bob = Math.sin(time * 0.82 + pl.phase) * (floatAmp * 1.25);

        if (choreo) {
          // Outdoor V2 Phase 2.3.4: Desktop keeps validated 2.3.3 size & layout;
          // Mobile portrait uses independent vertical composition & generous card spacing for tall 9:16 immersion!
          const slot4 = i % 4;
          const galaxyScaleXZ = isPortrait ? 0.78 : 1.0;
          const galaxyRollBoost = isPortrait ? 0.22 : 0.0;
          const resolvedGalaxyCenterYOff =
            typeof galaxyCenterYOff === 'number' ? galaxyCenterYOff : isPortrait ? 0.45 : 0.0;
          const desktopRadii = [4.95, 5.65, 5.95, 6.25];
          const mobileRadii = [3.25, 3.55, 3.65, 3.70];
          const desktopYs = [-0.82, 0.36, 1.32, 0.12];
          const mobileYs = [-2.25, 0.42, 2.85, 1.52];

          const orbR = isPortrait ? mobileRadii[slot4] : desktopRadii[slot4];
          const orbY = (isPortrait ? mobileYs[slot4] : desktopYs[slot4]) + bob;
          // Harmonized slow orbital drift keeps all 4 quadrants permanently spacious & non-overlapping
          const baseAng = (i / cardCount) * Math.PI * 2 + 0.78;
          const ang =
            baseAng +
            (snapInstant ? 0.25 : time * 0.085 + Math.sin(time * 0.38 + i * 1.7) * 0.045) +
            galaxySpin;

          const gx = Math.cos(ang) * orbR * (isPortrait ? 0.96 : 1.16);
          const gz = Math.sin(ang) * orbR * (isPortrait ? 0.84 : 0.84);
          const gy = orbY + Math.sin(ang * 2.0) * (isPortrait ? 0.32 : 0.34);

          projectCameraGalaxyToTreeLocal(
            gx,
            gy,
            gz,
            tmpTargetLocal,
            galaxyScaleXZ,
            galaxyRollBoost,
            resolvedGalaxyCenterYOff,
            galaxyCenterX
          );

          // Gently emerge from slightly deeper inside the spiral stream as each print fades in
          const riseScale = THREE.MathUtils.lerp(0.86, 1.0, bloomReveal);
          tmpTargetLocal.multiplyScalar(riseScale);
          tmpTargetLocal.y -= (1.0 - bloomReveal) * 0.38;

          // Natural organic 3D tilt (roll + subtle yaw & pitch following the galaxy flow — never flat UI billboards!)
          tmpWorldPos.copy(tmpTargetLocal);
          container.localToWorld(tmpWorldPos);
          tmpLookObj.position.copy(tmpWorldPos);
          tmpLookObj.lookAt(camera.position);
          tmpLocalQuat.copy(invContainerQuat).multiply(tmpLookObj.quaternion);

          const slotRolls = [-0.145, 0.115, -0.095, 0.15];
          const slotYaws = [-0.18, 0.16, 0.13, -0.17];
          const slotPitches = [0.07, -0.06, 0.075, -0.055];
          const swayRoll = snapInstant ? 0 : Math.sin(time * 0.56 + pl.phase) * 0.045;
          const swayPitch = snapInstant ? 0 : Math.cos(time * 0.44 + pl.phase) * 0.038;
          const swayYaw = snapInstant ? 0 : Math.sin(time * 0.38 + pl.phase * 1.3) * 0.042;
          tmpEuler.set(
            slotPitches[slot4] + swayPitch,
            slotYaws[slot4] + swayYaw,
            slotRolls[slot4] + swayRoll
          );
          tmpTargetQuat.setFromEuler(tmpEuler);
          tmpLocalQuat.multiply(tmpTargetQuat);
          tmpTargetQuat.copy(tmpLocalQuat);
        } else {
          const qx = revealInBloomOnly ? pl.quietPos.x * 0.28 : pl.quietPos.x;
          const qy = pl.quietPos.y * (revealInBloomOnly ? 0.45 : 1) + bob;
          const qz = revealInBloomOnly ? pl.quietPos.z * 0.28 : pl.quietPos.z;

          if (ease > 0.001) {
            const ang = pl.bloomAngle0 + time * pl.bloomOrbitSpeed;
            const rx = Math.sin(ang) * pl.bloomRadius;
            const rz = Math.cos(ang) * pl.bloomRadius;
            const ry = pl.bloomY + bob * 1.35;

            const sinT = Math.sin(pl.bloomTilt);
            const cosT = Math.cos(pl.bloomTilt);
            const ox = rx;
            const oy = ry * cosT - rz * sinT;
            const oz = ry * sinT + rz * cosT;

            tmpTargetLocal.set(
              qx + (ox - qx) * ease,
              qy + (oy - qy) * ease,
              qz + (oz - qz) * ease
            );
            const blendedAngle = Math.atan2(tmpTargetLocal.x, tmpTargetLocal.z);
            tmpEuler.set(0, blendedAngle, pl.tiltZ);
            tmpTargetQuat.setFromEuler(tmpEuler);
          } else {
            tmpTargetLocal.set(qx, qy, qz);
            tmpTargetQuat.setFromEuler(pl.quietRot);
          }
        }

        group.position.lerp(tmpTargetLocal, lerpSpeed);
        group.quaternion.slerp(tmpTargetQuat, lerpSpeed);

        // Atmospheric depth perception: foreground prints feel larger & warmer; deeper prints recede softly
        group.getWorldPosition(tmpWorldPos);
        const dist = tmpWorldPos.distanceTo(camera.position);
        const depthT = THREE.MathUtils.clamp((dist - 10) / 14, 0, 1);
        const baseCardScale = choreo ? (isPortrait ? 1.18 : 1.54) : 1.0;
        const depthScale = THREE.MathUtils.lerp(1.14, 0.78, depthT) * baseCardScale;
        const depthOpacity = THREE.MathUtils.lerp(1.0, 0.76, depthT);

        // Soft bloom emergence scale (0.76 -> 1.0 when choreo active; never tiny pinprick pop)
        targetScale = choreo
          ? depthScale * THREE.MathUtils.lerp(0.76, 1.0, bloomReveal)
          : THREE.MathUtils.lerp(1, depthScale, ease * 0.85) * (0.04 + 0.96 * bloomReveal);
        targetOpacity =
          THREE.MathUtils.lerp(THREE.MathUtils.lerp(1, 0.78, depthT), depthOpacity, ease) *
          bloomReveal;
        targetGlowOpacity = choreo ? targetOpacity * 0.24 : 0;

        // Dim non-focused cards slightly when another photo is zoomed in
        if (focusedPhotoId !== null) {
          targetOpacity *= 0.42;
          targetGlowOpacity *= 0.35;
        }
      }

      const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, lerpSpeed);
      group.scale.setScalar(nextScale);

      const applyOpacity = (mat: THREE.MeshStandardMaterial | null) => {
        if (!mat) return;
        mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetOpacity, lerpSpeed);
      };
      applyOpacity(bodyMat);
      applyOpacity(frontMat);
      applyOpacity(backMat);
      applyOpacity(clipMat);
      if (glowMat) {
        glowMat.opacity = THREE.MathUtils.lerp(glowMat.opacity, targetGlowOpacity, lerpSpeed);
      }

      if (revealInBloomOnly && !isFocused) {
        const curOp = bodyMat ? bodyMat.opacity : targetOpacity;
        group.visible = curOp > 0.015 || targetOpacity > 0.015;
      } else {
        group.visible = true;
      }
    }
  });

  return (
    <group ref={containerRef}>
      {placements.map((placement) => (
        <PolaroidCard
          key={placement.photo.id}
          placement={placement}
          backTexture={backTexture}
          edgeGlowTexture={edgeGlowTexture}
          accentColor={accentColor}
          polaroidStyle={polaroidStyle}
          isFocused={focusedPhotoId === placement.photo.id}
          initialHidden={revealInBloomOnly}
          onToggleFocus={handleToggleFocus}
          registerHandles={registerHandles}
        />
      ))}
    </group>
  );
}
