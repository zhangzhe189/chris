import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import {
  BRIDGE_ANCHOR,
  CABIN_ANCHOR,
  GROUND_GIFTS,
  OUTDOOR_FENCES,
  OUTDOOR_LANTERNS,
  SPRUCE_FOREST_LAYOUT,
  VINTAGE_SLED_ANCHOR,
  getSnowTerrainHeight,
} from './outdoorTerrain';

const SPRUCES_URL = './scenes/outdoor/models/outdoor_spruces.glb';
const CABIN_URL = './scenes/outdoor/models/vintage_cabin_exterior.glb';
const PROPS_URL = './scenes/outdoor/models/outdoor_props.glb';

interface OutdoorWorldAssetsProps {
  isLite: boolean;
}

interface SprucePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

function createWarmHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255, 240, 200, 0.96)');
    grad.addColorStop(0.24, 'rgba(255, 198, 112, 0.56)');
    grad.addColorStop(0.58, 'rgba(240, 146, 56, 0.16)');
    grad.addColorStop(1, 'rgba(240, 146, 56, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(205, 222, 245, 0.44)');
    grad.addColorStop(0.45, 'rgba(176, 198, 228, 0.20)');
    grad.addColorStop(0.8, 'rgba(148, 174, 210, 0.05)');
    grad.addColorStop(1, 'rgba(148, 174, 210, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Instanced snow-laden alpine spruce forest (renders 35–58 organic needle+snow trees in only 9 draw calls!).
 */
function InstancedSpruceForest({ isLite }: { isLite: boolean }) {
  const gltf = useGLTF(SPRUCES_URL);

  const archetypes = useMemo(() => {
    const names = ['SpruceA', 'SpruceB', 'SpruceC'] as const;
    return names.map((baseName) => {
      const parts: SprucePart[] = [];
      for (const suffix of ['_Bark', '_Foliage', '_Snow']) {
        const node = gltf.scene.getObjectByName(`${baseName}${suffix}`) as THREE.Mesh | null;
        if (!node || !node.geometry) continue;
        const rawMat = Array.isArray(node.material) ? node.material[0] : node.material;
        const mat = rawMat.clone() as THREE.MeshStandardMaterial;

        if (suffix === '_Foliage') {
          mat.alphaTest = 0.42;
          mat.transparent = false;
          mat.side = THREE.DoubleSide;
          mat.depthWrite = true;
          mat.roughness = 0.88;
          mat.envMapIntensity = 0.55;
        } else if (suffix === '_Snow') {
          mat.roughness = 0.80;
          mat.metalness = 0.02;
          mat.color = new THREE.Color('#b6cce8'); // Crisp moonlit branch snow reading clearly against dark pine needles
          mat.envMapIntensity = 0.72;
        } else {
          mat.roughness = 0.94;
          mat.envMapIntensity = 0.4;
        }

        parts.push({ geometry: node.geometry, material: mat });
      }
      return parts;
    });
  }, [gltf]);

  useEffect(() => {
    return () => {
      archetypes.forEach((parts) => parts.forEach((p) => p.material.dispose()));
    };
  }, [archetypes]);

  const groupedMatrices = useMemo(() => {
    const buckets: THREE.Matrix4[][] = [[], [], []];
    const dummy = new THREE.Object3D();

    for (const tree of SPRUCE_FOREST_LAYOUT) {
      if (isLite && !tree.essential) continue;
      const y = getSnowTerrainHeight(tree.x, tree.z) - 0.16;
      dummy.position.set(tree.x, y, tree.z);
      dummy.rotation.set(tree.tiltX, tree.rotY, tree.tiltZ);
      dummy.scale.setScalar(tree.scale);
      dummy.updateMatrix();
      buckets[tree.archetype].push(dummy.matrix.clone());
    }
    return buckets;
  }, [isLite]);

  const meshRefs = useRef<Array<THREE.InstancedMesh | null>>([]);

  useEffect(() => {
    let refCursor = 0;
    archetypes.forEach((parts, archIdx) => {
      const mats = groupedMatrices[archIdx];
      parts.forEach(() => {
        const inst = meshRefs.current[refCursor++];
        if (!inst) return;
        for (let i = 0; i < mats.length; i++) {
          inst.setMatrixAt(i, mats[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
      });
    });
  }, [archetypes, groupedMatrices]);

  let keyIdx = 0;
  return (
    <group name="OutdoorInstancedSpruceForest">
      {archetypes.map((parts, archIdx) => {
        const count = groupedMatrices[archIdx].length;
        if (count === 0) return null;
        return parts.map((part, pIdx) => {
          const slot = keyIdx++;
          return (
            <instancedMesh
              key={`spruce-${archIdx}-${pIdx}-${count}`}
              ref={(el) => {
                meshRefs.current[slot] = el;
              }}
              args={[part.geometry, part.material, count]}
              frustumCulled={false}
            />
          );
        });
      })}
    </group>
  );
}

/**
 * Gentle animated 3D chimney smoke plume curling upward from the Vintage Noel stone chimney.
 */
function ChimneySmoke({ origin, isLite }: { origin: [number, number, number]; isLite: boolean }) {
  const puffCount = isLite ? 10 : 18;
  const smokeTex = useMemo(() => createSmokePuffTexture(), []);
  useEffect(() => () => smokeTex.dispose(), [smokeTex]);

  const spriteRefs = useRef<Array<THREE.Sprite | null>>([]);
  const seeds = useMemo(
    () =>
      Array.from({ length: puffCount }, (_, i) => ({
        offset: i / puffCount,
        driftX: 0.42 + (i % 3) * 0.14,
        driftZ: -0.22 - (i % 4) * 0.08,
        wobblePhase: i * 1.37,
        baseScale: 0.65 + (i % 3) * 0.12,
      })),
    [puffCount]
  );

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    for (let i = 0; i < puffCount; i++) {
      const sp = spriteRefs.current[i];
      if (!sp) continue;
      const sd = seeds[i];
      const u = (t * 0.11 + sd.offset) % 1.0; // 0 = chimney flue, 1 = dispersed into night sky
      const rise = u * 6.8;
      const windX = u * u * 2.9 * sd.driftX + Math.sin(t * 0.6 + sd.wobblePhase) * 0.24 * u;
      const windZ = u * u * 1.8 * sd.driftZ + Math.cos(t * 0.5 + sd.wobblePhase) * 0.18 * u;

      sp.position.set(origin[0] + windX, origin[1] + rise, origin[2] + windZ);
      const scale = sd.baseScale + u * 2.85;
      sp.scale.set(scale, scale, 1);

      const mat = sp.material as THREE.SpriteMaterial;
      const fadeIn = THREE.MathUtils.smoothstep(u, 0.0, 0.14);
      const fadeOut = 1.0 - THREE.MathUtils.smoothstep(u, 0.42, 1.0);
      mat.opacity = fadeIn * fadeOut * 0.34;
    }
  });

  return (
    <group>
      {seeds.map((_, idx) => (
        <sprite
          key={idx}
          ref={(el) => {
            spriteRefs.current[idx] = el;
          }}
        >
          <spriteMaterial
            map={smokeTex}
            transparent
            opacity={0.2}
            depthWrite={false}
          />
        </sprite>
      ))}
    </group>
  );
}

/**
 * Hero Vintage Noel Exterior Cabin perched on the right-midground snowy knoll.
 * Architecturally aligned with Vintage Noel V4 interior (left stone chimney, warm multi-pane windows,
 * covered timber porch, snow-laden roof & attic dormer foreshadowing the future Secret Attic).
 */
function VintageCabinExterior({ isLite }: { isLite: boolean }) {
  const gltf = useGLTF(CABIN_URL);
  const cabinScene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const rawMat = Array.isArray(child.material) ? child.material[0] : child.material;
      const mat = rawMat.clone() as THREE.MeshStandardMaterial;
      if (child.name === 'Cabin_Snow') {
        mat.color = new THREE.Color('#b4cae6');
        mat.roughness = 0.78;
        mat.envMapIntensity = 0.70;
      } else if (child.name === 'Cabin_Windows') {
        mat.side = THREE.DoubleSide;
        mat.emissiveIntensity = 2.35;
        mat.toneMapped = false;
      } else if (child.name === 'Cabin_AtticWindows') {
        mat.side = THREE.DoubleSide;
        mat.emissiveIntensity = 1.65;
        mat.toneMapped = false;
      } else if (child.name === 'Cabin_PorchFlame') {
        mat.emissiveIntensity = 2.8;
        mat.toneMapped = false;
      } else if (child.name === 'Cabin_Wall' || child.name === 'Cabin_Trim') {
        mat.envMapIntensity = 0.68;
      } else if (child.name === 'Cabin_Stone') {
        mat.envMapIntensity = 0.58;
      }
      child.material = mat;
    });
    return clone;
  }, [gltf]);

  useEffect(() => {
    return () => {
      cabinScene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    };
  }, [cabinScene]);

  const groundY = useMemo(
    () => getSnowTerrainHeight(CABIN_ANCHOR.x, CABIN_ANCHOR.z) - 0.12,
    []
  );

  // Chimney flue sits at Blender (-4.22, 0.25, 8.55) -> Three.js local (-4.22, 8.55, -0.25)
  return (
    <group
      position={[CABIN_ANCHOR.x, groundY, CABIN_ANCHOR.z]}
      rotation={[0, CABIN_ANCHOR.rotY, 0]}
      scale={CABIN_ANCHOR.scale}
      name="VintageCabinExteriorGroup"
    >
      <primitive object={cabinScene} />

      {/* Warm local porch & front parlor spill light kissing nearby snowdrifts & porch posts */}
      <pointLight
        position={[0.6, 2.75, 4.9]}
        color="#ffbe68"
        intensity={18.0}
        distance={22}
        decay={1.9}
      />

      {/* Live gentle rising chimney smoke plume */}
      <ChimneySmoke origin={[-4.22, 8.55, -0.25]} isLite={isLite} />
    </group>
  );
}

/**
 * Curated, restrained foreground & footpath props:
 * - Left foreground snow-capped weathered fence & hero antique lantern
 * - Arched wooden footbridge + 2 delicate path lanterns guiding toward the cabin
 * - Curated luxury velvet/champagne/midnight gift boxes nestled around the particle tree base
 * - 1 restrained heirloom wooden sled on the right snow bank (zero cartoon clutter!)
 */
function OutdoorCuratedProps({ isLite }: { isLite: boolean }) {
  const gltf = useGLTF(PROPS_URL);
  const haloTex = useMemo(() => createWarmHaloTexture(), []);
  useEffect(() => () => haloTex.dispose(), [haloTex]);

  const cloneTemplate = useMemo(() => {
    return (name: string) => {
      const src = gltf.scene.getObjectByName(name);
      if (!src) return null;
      const clone = src.clone(true);
      clone.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const rawMat = Array.isArray(child.material) ? child.material[0] : child.material;
        const mat = rawMat.clone() as THREE.MeshStandardMaterial;
        if (child.name.endsWith('_Snow')) {
          mat.color = new THREE.Color('#9ab2d2');
          mat.roughness = 0.80;
          mat.envMapIntensity = 0.65;
        } else if (child.name.endsWith('_Flame')) {
          mat.emissiveIntensity = 3.1;
          mat.toneMapped = false;
        } else if (child.name.endsWith('_Wood')) {
          mat.envMapIntensity = 0.72;
        } else if (child.name.endsWith('_Box')) {
          mat.envMapIntensity = 1.05;
        } else if (child.name.endsWith('_Ribbon')) {
          mat.envMapIntensity = 1.45;
        }
        child.material = mat;
      });
      return clone;
    };
  }, [gltf]);

  const lanternNodes = useMemo(
    () =>
      OUTDOOR_LANTERNS.map((spec) => ({
        spec,
        y: getSnowTerrainHeight(spec.x, spec.z) - 0.06,
        obj: cloneTemplate(spec.kind),
      })),
    [cloneTemplate]
  );

  const fenceNodes = useMemo(
    () =>
      OUTDOOR_FENCES.map((spec) => ({
        spec,
        y: getSnowTerrainHeight(spec.x, spec.z) - 0.08,
        obj: cloneTemplate('SnowFence'),
      })),
    [cloneTemplate]
  );

  const bridgeObj = useMemo(() => cloneTemplate('TimberBridge'), [cloneTemplate]);
  const bridgeY = useMemo(
    () => getSnowTerrainHeight(BRIDGE_ANCHOR.x, BRIDGE_ANCHOR.z) + 0.16,
    []
  );

  const giftNodes = useMemo(
    () =>
      GROUND_GIFTS.map((spec) => ({
        spec,
        y: getSnowTerrainHeight(spec.x, spec.z) - 0.05,
        obj: cloneTemplate(spec.kind),
      })),
    [cloneTemplate]
  );

  const sledObj = useMemo(() => cloneTemplate('VintageSled'), [cloneTemplate]);
  const sledGiftObj = useMemo(() => cloneTemplate('GiftVelvet'), [cloneTemplate]);
  const sledY = useMemo(
    () => getSnowTerrainHeight(VINTAGE_SLED_ANCHOR.x, VINTAGE_SLED_ANCHOR.z) - 0.02,
    []
  );

  useEffect(() => {
    const allObjs = [
      ...lanternNodes.map((n) => n.obj),
      ...fenceNodes.map((n) => n.obj),
      bridgeObj,
      ...giftNodes.map((n) => n.obj),
      sledObj,
      sledGiftObj,
    ];
    return () => {
      allObjs.forEach((o) => {
        o?.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
            else c.material.dispose();
          }
        });
      });
    };
  }, [lanternNodes, fenceNodes, bridgeObj, giftNodes, sledObj, sledGiftObj]);

  const heroLightRef = useRef<THREE.PointLight | null>(null);
  const haloRefs = useRef<Array<THREE.Sprite | null>>([]);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const flicker = 1.0 + 0.055 * Math.sin(t * 4.3) + 0.03 * Math.sin(t * 8.1);
    if (heroLightRef.current) {
      heroLightRef.current.intensity = 10.5 * flicker;
    }
    for (let i = 0; i < haloRefs.current.length; i++) {
      const sp = haloRefs.current[i];
      if (!sp) continue;
      const baseScale = i === 0 ? 2.55 : 1.72;
      const f = 1.0 + 0.045 * Math.sin(t * 3.8 + i * 1.9);
      sp.scale.setScalar(baseScale * f);
    }
  });

  return (
    <group name="OutdoorCuratedProps">
      {/* Antique Lantern Posts with Warm Atmospheric Halo & Hero Point Light */}
      {lanternNodes.map(({ spec, y, obj }, idx) =>
        obj ? (
          <group
            key={spec.id}
            position={[spec.x, y, spec.z]}
            rotation={[0, spec.rotY, 0]}
            scale={spec.scale}
          >
            <primitive object={obj} />
            <sprite
              ref={(el) => {
                haloRefs.current[idx] = el;
              }}
              position={[0, spec.flameOffsetY, 0]}
              scale={idx === 0 ? 2.55 : 1.72}
            >
              <spriteMaterial
                map={haloTex}
                transparent
                opacity={idx === 0 ? 0.68 : 0.56}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            {idx === 0 && (
              <pointLight
                ref={heroLightRef}
                position={[0, spec.flameOffsetY, 0]}
                color="#ffba62"
                intensity={10.5}
                distance={15}
                decay={2}
              />
            )}
            {idx === 1 && !isLite && (
              <pointLight
                position={[0, spec.flameOffsetY, 0]}
                color="#ffba62"
                intensity={5.2}
                distance={10}
                decay={2}
              />
            )}
          </group>
        ) : null
      )}

      {/* Snow-Capped Rustic Timber Fence Segments */}
      {fenceNodes.map(({ spec, y, obj }, idx) =>
        obj ? (
          <primitive
            key={`fence-${idx}`}
            object={obj}
            position={[spec.x, y, spec.z]}
            rotation={[0, spec.rotY, 0]}
            scale={spec.scale}
          />
        ) : null
      )}

      {/* Low Arched Snow-Dusted Wooden Footbridge along Path to Cabin */}
      {bridgeObj && (
        <primitive
          object={bridgeObj}
          position={[BRIDGE_ANCHOR.x, bridgeY, BRIDGE_ANCHOR.z]}
          rotation={[0, BRIDGE_ANCHOR.rotY, 0]}
          scale={BRIDGE_ANCHOR.scale}
        />
      )}

      {/* Curated Grounded Gifts Nestled Inside the Particle Tree's Golden Base Glow */}
      {giftNodes.map(({ spec, y, obj }, idx) =>
        obj ? (
          <primitive
            key={`gift-${idx}`}
            object={obj}
            position={[spec.x, y, spec.z]}
            rotation={[0, spec.rotY, 0]}
            scale={spec.scale}
          />
        ) : null
      )}

      {/* Quiet Right-Foreground Heirloom Wooden Sled with Single Velvet Gift */}
      {sledObj && (
        <group
          position={[VINTAGE_SLED_ANCHOR.x, sledY, VINTAGE_SLED_ANCHOR.z]}
          rotation={[0, VINTAGE_SLED_ANCHOR.rotY, 0]}
          scale={VINTAGE_SLED_ANCHOR.scale}
        >
          <primitive object={sledObj} />
          {sledGiftObj && (
            <primitive
              object={sledGiftObj}
              position={[-0.1, 0.36, 0]}
              rotation={[0, 0.25, 0]}
              scale={0.56}
            />
          )}
        </group>
      )}
    </group>
  );
}

export function OutdoorWorldAssets({ isLite }: OutdoorWorldAssetsProps) {
  return (
    <group name="OutdoorHybridWorld">
      <InstancedSpruceForest isLite={isLite} />
      <VintageCabinExterior isLite={isLite} />
      <OutdoorCuratedProps isLite={isLite} />
    </group>
  );
}

useGLTF.preload(SPRUCES_URL);
useGLTF.preload(CABIN_URL);
useGLTF.preload(PROPS_URL);
