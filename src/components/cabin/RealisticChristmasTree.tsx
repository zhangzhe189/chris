import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { CabinTextureBundle } from './cabinTextures';
import { resolveVintageModelUrl, resolveVintageTextureUrl } from './vintageAssets';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TREE_BASE_Y = 0.56;
const TREE_TOP_Y = 3.12;
const TREE_HEIGHT = TREE_TOP_Y - TREE_BASE_Y;

function outerRadiusAtY(y: number): number {
  const h = THREE.MathUtils.clamp((y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
  return 1.14 * Math.pow(1 - h * 0.92, 0.86) + 0.055;
}

/**
 * Generates a soft baked contact-shadow AO decal beneath the gift pile & tree skirt
 * so gifts and tree anchor solidly onto the Persian rug with rich ambient occlusion.
 */
function createGiftContactAoTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft under-canopy shadow core
  const baseGrad = ctx.createRadialGradient(cx, cy * 0.94, size * 0.08, cx, cy * 0.98, size * 0.48);
  baseGrad.addColorStop(0, 'rgba(8, 4, 2, 0.78)');
  baseGrad.addColorStop(0.58, 'rgba(10, 5, 3, 0.44)');
  baseGrad.addColorStop(0.84, 'rgba(12, 6, 3, 0.14)');
  baseGrad.addColorStop(1, 'rgba(12, 6, 3, 0.0)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Darkened contact footprints directly beneath key front gifts (world spans [-1.5..+1.5])
  const footprints: [number, number, number, number][] = [
    [-0.66, 0.62, 0.34, 0.28],
    [-0.34, 0.96, 0.38, 0.26],
    [0.22, 0.98, 0.28, 0.28],
    [0.54, 0.88, 0.24, 0.22],
    [0.88, 0.68, 0.30, 0.25],
    [0.44, 0.48, 0.30, 0.26],
    [-0.04, 0.56, 0.34, 0.28],
    [-1.04, 0.66, 0.22, 0.20],
  ];
  for (const [wx, wz, rw, rd] of footprints) {
    const px = cx + (wx / 3.0) * size;
    const py = cy + (wz / 3.0) * size;
    const rad = Math.max(rw, rd) * (size / 3.0);
    const g = ctx.createRadialGradient(px, py, rad * 0.2, px, py, rad * 1.15);
    g.addColorStop(0, 'rgba(5, 2, 1, 0.68)');
    g.addColorStop(0.65, 'rgba(7, 3, 2, 0.26)');
    g.addColorStop(1, 'rgba(7, 3, 2, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface RealisticChristmasTreeProps {
  textures: CabinTextureBundle;
  isLite: boolean;
  treeLightsMode?: 'twinkle' | 'steady';
}

/**
 * Phase 1 Blender-Hybrid Realistic Norway Spruce Christmas Tree:
 * - Curved 3-fin 3D spruce plumes (`tree_spruce_plume.glb`) instanced along 15 organic branch tiers,
 *   shaded with Blender Cycles-baked 3D spruce needle Albedo + Tangent Normal + Roughness WebP maps
 *   and deep interior canopy AO tinting.
 * - Sculpted gnarled trunk, drooping branch skeleton & cast-iron stand (`tree_trunk_boughs.glb`).
 * - Sculpted thick pleated burgundy velvet ribbon swags & multi-fold bows (`tree_velvet_ribbons.glb`).
 * - Sculpted heirloom ornaments (`tree_heirloom_ornaments.glb`): fluted antique gold, frosted champagne,
 *   blown burgundy glass, Subsurf rocking horse, Victorian nutcracker, alpine cottages, filigree snowflakes,
 *   turned brass bells, scaled pinecones & non-overexposed beveled antique-gold star topper.
 * - 13 Blender-sculpted slightly creased vintage gifts (`tree_vintage_gifts.glb`) with independent
 *   body/lid/bow hierarchy ready for Phase 3 opening animations + grounded contact-shadow AO decal.
 * - Live Three.js animated warm golden fairy lights & radial bokeh glow halos along real branch tips.
 */
export function RealisticChristmasTree({
  textures,
  isLite,
  treeLightsMode = 'twinkle',
}: RealisticChristmasTreeProps) {
  const frondsRef = useRef<THREE.InstancedMesh | null>(null);
  const lightsRef = useRef<THREE.InstancedMesh | null>(null);

  // Load modular Blender-crafted GLB kits
  const plumeGltf = useGLTF(resolveVintageModelUrl('tree_spruce_plume.glb'));
  const trunkGltf = useGLTF(resolveVintageModelUrl('tree_trunk_boughs.glb'));
  const ribbonsGltf = useGLTF(resolveVintageModelUrl('tree_velvet_ribbons.glb'));
  const ornamentsGltf = useGLTF(resolveVintageModelUrl('tree_heirloom_ornaments.glb'));
  const giftsGltf = useGLTF(resolveVintageModelUrl('tree_vintage_gifts.glb'));

  // Load Blender Cycles-baked 3D Norway Spruce PBR texture atlas (Albedo + Normal + Roughness)
  const [spruceAlbedo, spruceNormal, spruceRoughness] = useTexture([
    resolveVintageTextureUrl('spruce_bough_albedo.webp'),
    resolveVintageTextureUrl('spruce_bough_normal.webp'),
    resolveVintageTextureUrl('spruce_bough_roughness.webp'),
  ]);

  useEffect(() => {
    spruceAlbedo.colorSpace = THREE.SRGBColorSpace;
    spruceNormal.colorSpace = THREE.NoColorSpace;
    spruceRoughness.colorSpace = THREE.NoColorSpace;
    spruceAlbedo.anisotropy = isLite ? 1 : 4;
    spruceNormal.anisotropy = isLite ? 1 : 4;
    spruceAlbedo.needsUpdate = true;
    spruceNormal.needsUpdate = true;
    spruceRoughness.needsUpdate = true;
  }, [spruceAlbedo, spruceNormal, spruceRoughness, isLite]);

  // Extract Blender-sculpted 3-fin curved spruce plume BufferGeometry for GPU instancing
  const plumeGeometry = useMemo(() => {
    let found: THREE.BufferGeometry | null = null;
    plumeGltf.scene.traverse((obj) => {
      if (!found && obj instanceof THREE.Mesh) {
        found = obj.geometry;
      }
    });
    return found ?? new THREE.PlaneGeometry(0.3, 0.38);
  }, [plumeGltf]);

  // Clone GLB sub-scenes cleanly & configure realistic shadows + subtle velvety/metallic material tuning
  const trunkScene = useMemo(() => {
    const clone = trunkGltf.scene.clone(true);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = !isLite;
        o.receiveShadow = true;
      }
    });
    return clone;
  }, [trunkGltf, isLite]);

  const ribbonsScene = useMemo(() => {
    const clone = ribbonsGltf.scene.clone(true);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = !isLite;
        o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.side = THREE.DoubleSide;
            if (m.name.includes('BurgundyVelvet')) {
              m.bumpMap = textures.velvetBump;
              m.bumpScale = 0.008;
            }
          }
        });
      }
    });
    return clone;
  }, [ribbonsGltf, textures.velvetBump, isLite]);

  const ornamentsScene = useMemo(() => {
    const clone = ornamentsGltf.scene.clone(true);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    return clone;
  }, [ornamentsGltf]);

  const giftsScene = useMemo(() => {
    const clone = giftsGltf.scene.clone(true);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = !isLite;
        o.receiveShadow = true;
      }
    });
    return clone;
  }, [giftsGltf, isLite]);

  const giftContactAoMap = useMemo(() => createGiftContactAoTexture(), []);
  useEffect(() => {
    return () => {
      giftContactAoMap.dispose();
    };
  }, [giftContactAoMap]);

  // Compute organic multi-tier spruce foliage plume instances + branch-tip warm fairy lights
  const foliageData = useMemo(() => {
    const rand = mulberry32(20251229);

    interface FrondInstance {
      pos: THREE.Vector3;
      quat: THREE.Quaternion;
      scale: THREE.Vector3;
      color: THREE.Color;
    }

    const fronds: FrondInstance[] = [];
    const lightPositions: THREE.Vector3[] = [];
    const lightPhases: number[] = [];
    const lightBaseColors: THREE.Color[] = [];

    const tiers = 15;
    const up = new THREE.Vector3(0, 1, 0);
    const tmpDir = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const rollQuat = new THREE.Quaternion();
    const densityFactor = isLite ? 0.45 : 1.0;

    for (let tier = 0; tier < tiers; tier++) {
      const hFrac = tier / (tiers - 1);
      const yBase = TREE_BASE_Y + hFrac * TREE_HEIGHT * 0.96;
      const targetOuter = outerRadiusAtY(yBase);
      const tierBoughLen = Math.max(0.08, targetOuter - 0.16);
      const boughCount = Math.max(5, Math.round(14 - hFrac * 8.0));
      const angleOffset = tier * 0.63 + rand() * 0.28;

      for (let b = 0; b < boughCount; b++) {
        const theta = angleOffset + (b / boughCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
        const bLen = tierBoughLen * (0.86 + rand() * 0.22);
        const droop = (0.12 + (1 - hFrac) * 0.18) * bLen;
        const dirX = Math.sin(theta);
        const dirZ = Math.cos(theta);

        const stations = Math.max(4, Math.round((5 + (1 - hFrac) * 7.5) * densityFactor));
        for (let s = 0; s < stations; s++) {
          const frac = 0.14 + (s / Math.max(1, stations - 1)) * 0.86;
          // Follows exact curved drooping bough arc with natural outer tip sweep
          const curveDrop = droop * Math.sin(frac * Math.PI * 0.72) - 0.045 * Math.pow(frac, 3) * bLen;
          const bx = dirX * (0.03 + bLen * frac);
          const by = yBase - curveDrop + (rand() - 0.5) * 0.035;
          const bz = dirZ * (0.03 + bLen * frac);

          const subCount = s === stations - 1 ? 3 : 2;
          for (let sub = 0; sub < subCount; sub++) {
            const sideAngle =
              sub === 0
                ? -0.52 - rand() * 0.24
                : sub === 1
                  ? 0.52 + rand() * 0.24
                  : (rand() - 0.5) * 0.22;
            const shootYaw = theta + sideAngle;
            // Realistic drooping conifer bough shelf pitch (66°..88° from vertical, curling slightly upward at tips!)
            const pitch = 1.06 + (1 - hFrac) * 0.34 - frac * 0.14 + (rand() - 0.5) * 0.22;
            tmpDir
              .set(
                Math.sin(shootYaw) * Math.sin(pitch),
                Math.cos(pitch),
                Math.cos(shootYaw) * Math.sin(pitch)
              )
              .normalize();
            tmpQuat.setFromUnitVectors(up, tmpDir);
            rollQuat.setFromAxisAngle(tmpDir, (rand() - 0.5) * 0.65);
            tmpQuat.premultiply(rollQuat);

            const fScale =
              (0.68 + (1 - hFrac) * 0.44) * (0.76 + frac * 0.36) * (0.88 + rand() * 0.24);

            // Deep interior canopy AO darkening toward trunk -> lush forest mid -> subtle warm olive outer tips!
            const radialAo = 0.36 + 0.64 * Math.pow(frac, 0.82);
            const heightLift = 0.88 + 0.18 * hFrac;
            const c = new THREE.Color();
            c.setRGB(
              Math.min(1.25, (0.68 + frac * 0.38 + rand() * 0.12) * radialAo * heightLift),
              Math.min(1.28, (0.78 + frac * 0.34 + rand() * 0.1) * radialAo * heightLift),
              Math.min(1.15, (0.64 + frac * 0.24 + rand() * 0.08) * radialAo * heightLift)
            );

            fronds.push({
              pos: new THREE.Vector3(
                bx + (rand() - 0.5) * 0.05,
                by + (rand() - 0.5) * 0.035,
                bz + (rand() - 0.5) * 0.05
              ),
              quat: tmpQuat.clone(),
              scale: new THREE.Vector3(fScale, fScale * (0.92 + rand() * 0.18), fScale),
              color: c,
            });
          }
        }
      }
    }

    // Tapered crown spire spruce plumes cradling the beveled gold star topper
    for (let i = 0; i < (isLite ? 12 : 22); i++) {
      const ang = (i / 22) * Math.PI * 2 + rand() * 0.3;
      const pitch = 0.26 + rand() * 0.38;
      tmpDir
        .set(Math.sin(ang) * Math.sin(pitch), Math.cos(pitch), Math.cos(ang) * Math.sin(pitch))
        .normalize();
      tmpQuat.setFromUnitVectors(up, tmpDir);
      const y = TREE_TOP_Y - 0.32 + rand() * 0.22;
      const r = 0.015 + (TREE_TOP_Y - y) * 0.24;
      fronds.push({
        pos: new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r),
        quat: tmpQuat.clone(),
        scale: new THREE.Vector3(0.36, 0.4, 0.36),
        color: new THREE.Color(0.84, 0.94, 0.72),
      });
    }

    // Organic branch-draped warm champagne & amber fairy lights nestled along outer boughs
    const totalLights = isLite ? 165 : 370;
    const haloPositions = new Float32Array(totalLights * 3);
    for (let i = 0; i < totalLights; i++) {
      const frontBiased = i < totalLights * 0.68;
      const hFrac = 1 - Math.sqrt(rand() * 0.96 + 0.02);
      const y = TREE_BASE_Y + 0.04 + hFrac * (TREE_HEIGHT - 0.08);
      const ang = frontBiased
        ? (rand() - 0.5) * Math.PI * 1.25
        : Math.PI + (rand() - 0.5) * Math.PI * 0.95;
      const r = outerRadiusAtY(y) + (rand() * 0.072 + 0.024);
      const lx = Math.sin(ang) * r;
      const lz = Math.cos(ang) * r;
      lightPositions.push(new THREE.Vector3(lx, y, lz));
      haloPositions[i * 3] = lx;
      haloPositions[i * 3 + 1] = y;
      haloPositions[i * 3 + 2] = lz;
      lightPhases.push(rand() * Math.PI * 2);

      const roll = rand();
      const col =
        roll < 0.42
          ? new THREE.Color('#fff3d1')
          : roll < 0.78
            ? new THREE.Color('#ffd37a')
            : new THREE.Color('#ffae48');
      lightBaseColors.push(col);
    }

    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));

    return { fronds, lightPositions, lightPhases, lightBaseColors, haloGeo };
  }, [isLite]);

  useEffect(() => {
    return () => {
      foliageData.haloGeo.dispose();
    };
  }, [foliageData]);

  const frondMeshArgs = useMemo<[THREE.BufferGeometry, THREE.Material | undefined, number]>(
    () => [plumeGeometry, undefined, foliageData.fronds.length],
    [plumeGeometry, foliageData.fronds.length]
  );
  const lightMeshArgs = useMemo<[THREE.BufferGeometry | undefined, THREE.Material | undefined, number]>(
    () => [undefined, undefined, foliageData.lightPositions.length],
    [foliageData.lightPositions.length]
  );

  // Populate instanced foliage plumes & fairy-light bulbs synchronously before first paint
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();

    if (frondsRef.current) {
      foliageData.fronds.forEach((f, i) => {
        dummy.position.copy(f.pos);
        dummy.quaternion.copy(f.quat);
        dummy.scale.copy(f.scale);
        dummy.updateMatrix();
        frondsRef.current!.setMatrixAt(i, dummy.matrix);
        frondsRef.current!.setColorAt(i, f.color);
      });
      frondsRef.current.instanceMatrix.needsUpdate = true;
      if (frondsRef.current.instanceColor) frondsRef.current.instanceColor.needsUpdate = true;
    }

    if (lightsRef.current) {
      foliageData.lightPositions.forEach((pos, i) => {
        dummy.position.copy(pos);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lightsRef.current!.setMatrixAt(i, dummy.matrix);
        lightsRef.current!.setColorAt(i, foliageData.lightBaseColors[i]);
      });
      lightsRef.current.instanceMatrix.needsUpdate = true;
      if (lightsRef.current.instanceColor) lightsRef.current.instanceColor.needsUpdate = true;
    }
  }, [foliageData, frondMeshArgs, lightMeshArgs]);

  const tmpColor = useMemo(() => new THREE.Color(), []);
  const normalScale = useMemo(() => new THREE.Vector2(1.18, 1.18), []);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (lightsRef.current) {
      const count = foliageData.lightPositions.length;
      for (let i = 0; i < count; i++) {
        const phase = foliageData.lightPhases[i];
        const shimmer =
          treeLightsMode === 'steady'
            ? 1.75
            : 1.38 + 0.58 * Math.sin(t * (1.4 + (i % 5) * 0.25) + phase);
        tmpColor.copy(foliageData.lightBaseColors[i]).multiplyScalar(shimmer);
        lightsRef.current.setColorAt(i, tmpColor);
      }
      if (lightsRef.current.instanceColor) lightsRef.current.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group position={[-0.04, 0, -0.78]} name="realistic-christmas-tree">
      {/* Blender-sculpted gnarled trunk, drooping woody boughs & scrolled cast-iron stand */}
      <primitive object={trunkScene} />

      {/* Instanced Blender 3-fin curved spruce plumes with real Cycles-baked 3D needle PBR maps! */}
      <instancedMesh
        ref={frondsRef}
        args={frondMeshArgs}
        frustumCulled={false}
        castShadow={!isLite}
        receiveShadow
      >
        <meshStandardMaterial
          map={spruceAlbedo}
          normalMap={spruceNormal}
          normalScale={normalScale}
          roughnessMap={spruceRoughness}
          color="#ffffff"
          alphaTest={0.34}
          side={THREE.DoubleSide}
          roughness={0.82}
          metalness={0.02}
        />
      </instancedMesh>

      {/* Blender-sculpted plush burgundy velvet ribbon swags & multi-pleat folded bows */}
      <primitive object={ribbonsScene} />

      {/* Blender-sculpted heirloom ornaments (fluted gold, frosted champagne, blown burgundy glass,
          Subsurf rocking horse, Victorian nutcracker, alpine cottages, filigree snowflakes, brass bells,
          scaled pinecones & refined non-overexposed beveled antique gold star topper) */}
      <primitive object={ornamentsScene} />

      {/* Restrained soft radial warm starlight aura behind topper star (zero harsh glare) */}
      <sprite position={[0, 3.32, -0.04]} scale={[0.78, 0.78, 1]}>
        <spriteMaterial
          map={textures.softGlowMap}
          color="#ffd482"
          transparent
          opacity={0.42}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>

      {/* Live Three.js animated warm golden fairy micro-lights + creamy bokeh glow halos */}
      <instancedMesh
        ref={lightsRef}
        args={lightMeshArgs}
        frustumCulled={false}
        name="tree-lights"
      >
        <sphereGeometry args={[0.011, 7, 7]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>
      <points geometry={foliageData.haloGeo}>
        <pointsMaterial
          map={textures.softGlowMap}
          color="#ffd280"
          size={isLite ? 0.125 : 0.148}
          sizeAttenuation
          transparent
          opacity={0.68}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </points>

      {/* Grounded Ambient Occlusion contact-shadow decal beneath tree skirt & gift boxes */}
      <mesh position={[0, 0.014, 0.35]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[3.0, 3.0]} />
        <meshBasicMaterial
          map={giftContactAoMap}
          transparent
          opacity={0.86}
          depthWrite={false}
        />
      </mesh>

      {/* 13 Blender-sculpted hand-wrapped vintage gifts (preserving body/lid/bow nodes for Phase 3!) */}
      <group name="under-tree-gifts">
        <primitive object={giftsScene} />
      </group>
    </group>
  );
}

useGLTF.preload(resolveVintageModelUrl('tree_spruce_plume.glb'));
useGLTF.preload(resolveVintageModelUrl('tree_trunk_boughs.glb'));
useGLTF.preload(resolveVintageModelUrl('tree_velvet_ribbons.glb'));
useGLTF.preload(resolveVintageModelUrl('tree_heirloom_ornaments.glb'));
useGLTF.preload(resolveVintageModelUrl('tree_vintage_gifts.glb'));
