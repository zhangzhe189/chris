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

/** Tailored curved Christmas stocking silhouette mesh cleanly mapped to knit/plaid textures. */
function createStockingGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.095, 0.24);
  shape.lineTo(0.095, 0.24);
  shape.lineTo(0.09, -0.05);
  shape.quadraticCurveTo(0.095, -0.14, 0.145, -0.185);
  shape.quadraticCurveTo(0.185, -0.225, 0.135, -0.275);
  shape.quadraticCurveTo(0.065, -0.31, -0.035, -0.265);
  shape.quadraticCurveTo(-0.11, -0.23, -0.105, -0.13);
  shape.lineTo(-0.095, 0.24);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  geo.center();

  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const dx = Math.max(0.001, bb.max.x - bb.min.x);
  const dy = Math.max(0.001, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - bb.min.x) / dx;
    const v = 1 - (pos.getY(i) - bb.min.y) / dy;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/** Soft circular floor contact-shadow AO decal for grounding armchair & side table onto floor. */
function createRoundContactAoTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, size * 0.08, c, c, c);
  g.addColorStop(0, 'rgba(6, 3, 1, 0.72)');
  g.addColorStop(0.55, 'rgba(8, 4, 2, 0.34)');
  g.addColorStop(1, 'rgba(8, 4, 2, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tall ivory taper candle in an antique brass holder with flickering flame & warm halo. */
function TaperCandle({
  position,
  height = 0.24,
  phase = 0,
  glowMap,
}: {
  position: [number, number, number];
  height?: number;
  phase?: number;
  glowMap: THREE.Texture;
}) {
  const flameRef = useRef<THREE.Mesh | null>(null);
  useFrame((state) => {
    if (!flameRef.current) return;
    const t = state.clock.getElapsedTime();
    flameRef.current.rotation.z =
      Math.sin(t * 5.2 + phase) * 0.08 + Math.sin(t * 9.7 + phase) * 0.04;
    const sc = 0.94 + 0.12 * Math.sin(t * 7.4 + phase);
    flameRef.current.scale.set(sc * 0.85, sc * 1.15, sc * 0.85);
  });

  const flameY = 0.125 + height + 0.024;

  return (
    <group position={position}>
      <mesh position={[0, 0.014, 0]}>
        <cylinderGeometry args={[0.036, 0.048, 0.028, 12]} />
        <meshStandardMaterial color="#c49e5a" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.065, 0]}>
        <cylinderGeometry args={[0.011, 0.016, 0.09, 10]} />
        <meshStandardMaterial color="#c49e5a" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.112, 0]}>
        <cylinderGeometry args={[0.026, 0.016, 0.022, 12]} />
        <meshStandardMaterial color="#cfa862" metalness={0.85} roughness={0.24} />
      </mesh>
      <mesh position={[0, 0.115 + height * 0.5, 0]}>
        <cylinderGeometry args={[0.012, 0.014, height, 10]} />
        <meshStandardMaterial color="#f2e6cc" roughness={0.6} />
      </mesh>
      <mesh ref={flameRef} position={[0, flameY, 0]}>
        <coneGeometry args={[0.012, 0.048, 8]} />
        <meshBasicMaterial color="#ffe8a8" toneMapped={false} />
      </mesh>
      <sprite position={[0, flameY, 0]} scale={[0.26, 0.26, 1]}>
        <spriteMaterial
          map={glowMap}
          color="#ffc974"
          transparent
          opacity={0.5}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

/** Glowing frosted glass votive candle cup with warm radial halo. */
function VotiveCandle({
  position,
  scale = 1,
  phase = 0,
  glowMap,
}: {
  position: [number, number, number];
  scale?: number;
  phase?: number;
  glowMap: THREE.Texture;
}) {
  const coreRef = useRef<THREE.Mesh | null>(null);
  useFrame((state) => {
    if (!coreRef.current) return;
    const t = state.clock.getElapsedTime();
    const mat = coreRef.current.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.min(1, 0.88 + 0.14 * Math.sin(t * 6.3 + phase));
  });

  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.045, 0]}>
        <cylinderGeometry args={[0.044, 0.036, 0.092, 14]} />
        <meshStandardMaterial
          color="#f8cd84"
          emissive="#f4a448"
          emissiveIntensity={0.9}
          roughness={0.28}
          transparent
          opacity={0.82}
        />
      </mesh>
      <mesh ref={coreRef} position={[0, 0.056, 0]}>
        <sphereGeometry args={[0.022, 8, 8]} />
        <meshBasicMaterial color="#fff3cc" transparent opacity={0.95} toneMapped={false} />
      </mesh>
      <sprite position={[0, 0.06, 0]} scale={[0.26, 0.26, 1]}>
        <spriteMaterial
          map={glowMap}
          color="#ffbc5e"
          transparent
          opacity={0.48}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

interface FireplaceProps {
  textures: CabinTextureBundle;
  isLite: boolean;
  fireplaceLevel?: 'normal' | 'bright';
}

/**
 * Left-zone Vintage Stone Fireplace & Cozy Reading Nook (Upgraded with Blender + Poly Haven CC0):
 * - Real photographic European fieldstone masonry PBR (`castle_brick_01` CC0)
 * - Poly Haven CC0 Ornate Carved Baroque Gilded Frame (`cabin_baroque_frame.glb`) around Winter Oil Painting
 * - Blender-baked 3D Norway Spruce mantel pine garland + crimson berries + warm fairy lights
 * - Poly Haven CC0 Carved Armchair + Blender Cloth-Simulated Ivory Knit Throw & Tartan Pillow (`cabin_armchair.glb`)
 * - Grounded floor AO contact shadows + organic flickering multi-layered wood fire & rising sparks
 */
export function Fireplace({
  textures,
  isLite,
  fireplaceLevel = 'normal',
}: FireplaceProps) {
  const stockingGeo = useMemo(() => createStockingGeometry(), []);
  const contactAoMap = useMemo(() => createRoundContactAoTexture(), []);
  const garlandSprigsRef = useRef<THREE.InstancedMesh | null>(null);
  const flameGroupRef = useRef<THREE.Group | null>(null);
  const fireGlowRef = useRef<THREE.Sprite | null>(null);
  const embersRef = useRef<THREE.Points | null>(null);

  // Load Poly Haven CC0 photographic stone, wood, Blender-baked 3D spruce & alpine oil-painting canvas
  const [stoneDiff, stoneNor, stoneRough, woodDiff, woodNor, spruceAlbedo, spruceNormal, vistaCanvas] = useTexture([
    resolveVintageTextureUrl('stone_hearth_diff.webp'),
    resolveVintageTextureUrl('stone_hearth_nor.webp'),
    resolveVintageTextureUrl('stone_hearth_rough.webp'),
    resolveVintageTextureUrl('wall_wood_diff.webp'),
    resolveVintageTextureUrl('wall_wood_nor.webp'),
    resolveVintageTextureUrl('spruce_bough_albedo.webp'),
    resolveVintageTextureUrl('spruce_bough_normal.webp'),
    resolveVintageTextureUrl('winter_window_vista.webp'),
  ]);

  // Load Blender-processed Poly Haven CC0 Armchair + Cloth Blanket & Baroque Gilded Frame
  const armchairGltf = useGLTF(resolveVintageModelUrl('cabin_armchair.glb'));
  const frameGltf = useGLTF(resolveVintageModelUrl('cabin_baroque_frame.glb'));

  useEffect(() => {
    const aniso = isLite ? 1 : 4;
    for (const t of [stoneDiff, stoneNor, stoneRough]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1.6, 1.5);
      t.anisotropy = aniso;
      t.colorSpace = t === stoneDiff ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
    }
    woodDiff.colorSpace = THREE.SRGBColorSpace;
    woodNor.colorSpace = THREE.NoColorSpace;
    spruceAlbedo.colorSpace = THREE.SRGBColorSpace;
    spruceNormal.colorSpace = THREE.NoColorSpace;
    vistaCanvas.colorSpace = THREE.SRGBColorSpace;
  }, [stoneDiff, stoneNor, stoneRough, woodDiff, woodNor, spruceAlbedo, spruceNormal, vistaCanvas, isLite]);

  const armchairScene = useMemo(() => {
    const c = armchairGltf.scene.clone(true);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = !isLite;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [armchairGltf, isLite]);

  const baroqueFrameScene = useMemo(() => {
    const c = frameGltf.scene.clone(true);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = !isLite;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [frameGltf, isLite]);

  const stoneNormalScale = useMemo(() => new THREE.Vector2(1.45, 1.45), []);
  const spruceNormalScale = useMemo(() => new THREE.Vector2(1.15, 1.15), []);

  // Feathery cascading 3D-baked Norway spruce mantel garland draping richly over the mantel lip!
  const mantelGarlandData = useMemo(() => {
    const rand = mulberry32(6401);
    const sprigs: { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number; color: THREE.Color }[] = [];
    const lightPositions: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const roll = new THREE.Quaternion();

    const count = isLite ? 56 : 112;
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      const z = -1.28 + f * 2.56;
      const endDrop = Math.pow(Math.max(0, Math.abs(f - 0.5) * 2 - 0.78), 1.55) * 1.15;
      const y = 1.915 - Math.sin(f * Math.PI) * 0.03 - endDrop * 0.42 + (rand() - 0.5) * 0.04;
      const x = 0.48 + (rand() - 0.5) * 0.09;

      // Orient feathery spruce shoots outward (+X), cascading gracefully along the mantel edge & hanging down at ends!
      const alongZ = f < 0.14 ? -0.55 : f > 0.86 ? 0.55 : (rand() - 0.5) * 1.15;
      const droopY = endDrop > 0.04 ? -0.78 - rand() * 0.25 : -0.32 + (rand() - 0.5) * 0.36;
      dir.set(0.68 + rand() * 0.32, droopY, alongZ).normalize();
      q.setFromUnitVectors(up, dir);
      roll.setFromAxisAngle(dir, (rand() - 0.5) * 1.2);
      q.premultiply(roll);

      sprigs.push({
        pos: new THREE.Vector3(x, y, z),
        quat: q.clone(),
        scale: 0.24 + rand() * 0.14,
        color: new THREE.Color().setRGB(
          0.56 + rand() * 0.28,
          0.68 + rand() * 0.24,
          0.48 + rand() * 0.16
        ),
      });

      if (i % 4 === 0) {
        lightPositions.push(x + 0.07, y - 0.01, z);
      }
    }

    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lightPositions, 3));
    return { sprigs, lightGeo };
  }, [isLite]);

  const garlandMeshArgs = useMemo<[THREE.BufferGeometry | undefined, THREE.Material | undefined, number]>(
    () => [undefined, undefined, mantelGarlandData.sprigs.length],
    [mantelGarlandData.sprigs.length]
  );

  const emberGeo = useMemo(() => {
    const count = isLite ? 18 : 38;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 0.24;
      arr[i * 3 + 1] = Math.random() * 0.68;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 0.62;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return g;
  }, [isLite]);

  useLayoutEffect(() => {
    if (garlandSprigsRef.current) {
      const dummy = new THREE.Object3D();
      mantelGarlandData.sprigs.forEach((s, i) => {
        dummy.position.copy(s.pos);
        dummy.quaternion.copy(s.quat);
        dummy.scale.set(s.scale, s.scale * 1.25, s.scale);
        dummy.updateMatrix();
        garlandSprigsRef.current!.setMatrixAt(i, dummy.matrix);
        garlandSprigsRef.current!.setColorAt(i, s.color);
      });
      garlandSprigsRef.current.instanceMatrix.needsUpdate = true;
      if (garlandSprigsRef.current.instanceColor) {
        garlandSprigsRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [mantelGarlandData, garlandMeshArgs]);

  useEffect(() => {
    return () => {
      stockingGeo.dispose();
      contactAoMap.dispose();
      mantelGarlandData.lightGeo.dispose();
      emberGeo.dispose();
    };
  }, [mantelGarlandData, stockingGeo, contactAoMap, emberGeo]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const boost = fireplaceLevel === 'bright' ? 1.24 : 1.0;

    if (flameGroupRef.current) {
      flameGroupRef.current.children.forEach((child, idx) => {
        const sY =
          (0.88 +
            0.22 * Math.sin(t * (7.2 + idx * 1.9) + idx * 2.1) +
            0.09 * Math.sin(t * 14.3 + idx)) *
          boost;
        const sXZ = 0.92 + 0.1 * Math.cos(t * (5.8 + idx * 1.4) + idx);
        child.scale.set(sXZ, sY, sXZ);
        child.rotation.z = Math.sin(t * (4.5 + idx) + idx) * 0.09;
      });
    }

    if (fireGlowRef.current) {
      const mat = fireGlowRef.current.material as THREE.SpriteMaterial;
      mat.opacity =
        (0.68 + 0.14 * Math.sin(t * 8.4) + 0.06 * Math.cos(t * 15.2)) * Math.min(1.15, boost);
    }

    if (embersRef.current) {
      const pos = embersRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * (0.3 + (i % 4) * 0.08) * boost;
        let z = pos.getZ(i) + Math.sin(t * 3.1 + i) * dt * 0.08;
        if (y > 0.85) {
          y = 0.04;
          z = ((i % 7) - 3) * 0.09;
        }
        pos.setY(i, y);
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }
  });

  // Authentic photographic CC0 European fieldstone PBR masonry!
  const stoneMatProps = {
    map: stoneDiff,
    normalMap: stoneNor,
    normalScale: stoneNormalScale,
    roughnessMap: stoneRough,
    color: '#9c8772',
    roughness: 0.94,
    metalness: 0.02,
  };

  const stockingPositionsZ = [-1.02, -0.52, -0.02, 0.48];

  return (
    <group name="fireplace-and-reading-nook">
      {/* =====================================================================
          STONE FIREPLACE & CARVED WALNUT MANTELPIECE (Left Wall x = -2.80)
         ===================================================================== */}
      <group position={[-2.42, 0, -0.35]} name="fireplace">
        {/* Stepped rustic fieldstone hearth slab grounded cleanly into floor with zero gap */}
        <mesh position={[0.14, 0.075, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.16, 0.17, 2.58]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>

        {/* Left & Right stone piers flanking generous firebox */}
        <mesh position={[0, 0.96, -0.94]} castShadow receiveShadow>
          <boxGeometry args={[0.76, 1.66, 0.52]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>
        <mesh position={[0, 0.96, 0.94]} castShadow receiveShadow>
          <boxGeometry args={[0.76, 1.66, 0.52]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>

        {/* Stone header lintel spanning firebox */}
        <mesh position={[0, 1.56, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.78, 0.46, 1.38]} />
          <meshStandardMaterial {...stoneMatProps} />
        </mesh>

        {/* Soot-darkened firebox interior chamber */}
        <mesh position={[-0.24, 0.78, 0]}>
          <boxGeometry args={[0.12, 1.24, 1.38]} />
          <meshStandardMaterial
            color="#1c120d"
            emissive="#6e2809"
            emissiveIntensity={0.22}
            roughness={0.96}
          />
        </mesh>
        <mesh position={[0.02, 0.78, -0.66]}>
          <boxGeometry args={[0.64, 1.24, 0.06]} />
          <meshStandardMaterial color="#1a120e" roughness={0.96} />
        </mesh>
        <mesh position={[0.02, 0.78, 0.66]}>
          <boxGeometry args={[0.64, 1.24, 0.06]} />
          <meshStandardMaterial color="#1a120e" roughness={0.96} />
        </mesh>

        {/* Wrought-iron grate, charred oak firewood & organic flickering flames */}
        <group position={[0.12, 0.2, 0.06]}>
          {[-0.36, -0.18, 0, 0.18, 0.36].map((gz, idx) => (
            <mesh key={idx} position={[0, 0.05, gz]}>
              <boxGeometry args={[0.42, 0.022, 0.022]} />
              <meshStandardMaterial color="#1c1816" roughness={0.55} metalness={0.8} />
            </mesh>
          ))}
          <mesh position={[0.22, 0.14, -0.38]}>
            <cylinderGeometry args={[0.015, 0.018, 0.28, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.48} metalness={0.82} />
          </mesh>
          <mesh position={[0.22, 0.14, 0.38]}>
            <cylinderGeometry args={[0.015, 0.018, 0.28, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.48} metalness={0.82} />
          </mesh>
          <mesh position={[0.22, 0.28, -0.38]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.44} metalness={0.85} />
          </mesh>
          <mesh position={[0.22, 0.28, 0.38]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#231e1c" roughness={0.44} metalness={0.85} />
          </mesh>

          {/* Stacked charred oak logs glowing along ember cracks */}
          <mesh position={[-0.02, 0.12, -0.09]} rotation={[Math.PI / 2, 0.12, 0.24]}>
            <cylinderGeometry args={[0.072, 0.08, 0.72, 10]} />
            <meshStandardMaterial
              map={woodDiff}
              normalMap={woodNor}
              color="#321e14"
              emissive="#e45814"
              emissiveIntensity={0.58}
              roughness={0.94}
            />
          </mesh>
          <mesh position={[0.08, 0.11, 0.11]} rotation={[Math.PI / 2, -0.18, -0.16]}>
            <cylinderGeometry args={[0.064, 0.072, 0.66, 10]} />
            <meshStandardMaterial
              map={woodDiff}
              normalMap={woodNor}
              color="#2d1a11"
              emissive="#f26b1b"
              emissiveIntensity={0.65}
              roughness={0.94}
            />
          </mesh>
          <mesh position={[0.03, 0.2, 0.02]} rotation={[Math.PI / 2 - 0.16, 0.28, 0.48]}>
            <cylinderGeometry args={[0.056, 0.062, 0.6, 10]} />
            <meshStandardMaterial
              map={woodDiff}
              normalMap={woodNor}
              color="#382216"
              emissive="#f67a22"
              emissiveIntensity={0.62}
              roughness={0.92}
            />
          </mesh>

          <mesh position={[0.02, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.42, 16]} />
            <meshBasicMaterial color="#ff7e26" toneMapped={false} />
          </mesh>

          <sprite ref={fireGlowRef} position={[0.08, 0.38, 0.02]} scale={[1.25, 1.15, 1]}>
            <spriteMaterial
              map={textures.softGlowMap}
              color="#ff9938"
              transparent
              opacity={0.7}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>

          {/* Painterly multi-layered organic flickering wood fire */}
          <group ref={flameGroupRef} position={[0.04, 0.24, 0.02]}>
            <mesh position={[0, 0.28, 0]} rotation={[0, Math.PI / 2 - 0.12, 0]}>
              <planeGeometry args={[0.68, 0.84]} />
              <meshBasicMaterial
                map={textures.flameSpriteMap}
                transparent
                opacity={0.94}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[-0.03, 0.24, -0.14]} rotation={[0, Math.PI / 2 + 0.34, 0.08]}>
              <planeGeometry args={[0.52, 0.66]} />
              <meshBasicMaterial
                map={textures.flameSpriteMap}
                color="#ffa54a"
                transparent
                opacity={0.82}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0.03, 0.22, 0.14]} rotation={[0, Math.PI / 2 - 0.38, -0.06]}>
              <planeGeometry args={[0.5, 0.62]} />
              <meshBasicMaterial
                map={textures.flameSpriteMap}
                color="#ffc26a"
                transparent
                opacity={0.82}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
          </group>

          <points ref={embersRef} geometry={emberGeo} position={[0.06, 0.18, 0]}>
            <pointsMaterial
              map={textures.softGlowMap}
              color="#ffc366"
              size={0.055}
              sizeAttenuation
              transparent
              opacity={0.9}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </points>
        </group>

        {/* Carved walnut mantelpiece with photographic wood PBR */}
        <mesh position={[0.1, 1.85, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.94, 0.14, 2.62]} />
          <meshStandardMaterial map={woodDiff} normalMap={woodNor} color="#7c5034" roughness={0.58} />
        </mesh>
        <mesh position={[0.06, 1.76, 0]}>
          <boxGeometry args={[0.84, 0.06, 2.46]} />
          <meshStandardMaterial color="#553420" roughness={0.64} />
        </mesh>
        {[-0.98, 0.98].map((cz, idx) => (
          <mesh key={idx} position={[0.4, 1.68, cz]}>
            <boxGeometry args={[0.16, 0.22, 0.14]} />
            <meshStandardMaterial color="#583723" roughness={0.64} />
          </mesh>
        ))}

        {/* Feathery Blender-Baked 3D Norway Spruce Mantel Garland + Red Berries + Warm Fairy Lights */}
        <instancedMesh
          ref={garlandSprigsRef}
          args={garlandMeshArgs}
          frustumCulled={false}
        >
          <planeGeometry args={[1, 1]} />
          <meshStandardMaterial
            map={spruceAlbedo}
            normalMap={spruceNormal}
            normalScale={spruceNormalScale}
            color="#ffffff"
            alphaTest={0.34}
            side={THREE.DoubleSide}
            roughness={0.82}
          />
        </instancedMesh>
        {[-0.96, -0.62, -0.26, 0.12, 0.48, 0.84, 1.12].map((bz, idx) => (
          <group key={idx} position={[0.5, 1.94 - Math.abs(bz) * 0.04, bz]}>
            <mesh>
              <sphereGeometry args={[0.022, 7, 7]} />
              <meshStandardMaterial color="#961c28" roughness={0.28} />
            </mesh>
            <mesh position={[0.012, 0.018, 0.024]}>
              <sphereGeometry args={[0.018, 7, 7]} />
              <meshStandardMaterial color="#7d1621" roughness={0.3} />
            </mesh>
            <mesh position={[-0.01, -0.014, -0.022]}>
              <sphereGeometry args={[0.018, 7, 7]} />
              <meshStandardMaterial color="#a4202d" roughness={0.28} />
            </mesh>
          </group>
        ))}
        <points geometry={mantelGarlandData.lightGeo}>
          <pointsMaterial
            map={textures.softGlowMap}
            color="#ffda8e"
            size={0.14}
            sizeAttenuation
            transparent
            opacity={0.84}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </points>

        {/* Mantelpiece candles & votives */}
        <TaperCandle position={[0.2, 1.92, -0.82]} height={0.22} phase={0.3} glowMap={textures.softGlowMap} />
        <TaperCandle position={[0.24, 1.92, -0.66]} height={0.28} phase={1.4} glowMap={textures.softGlowMap} />
        <VotiveCandle position={[0.32, 1.92, -0.44]} scale={0.95} phase={2.1} glowMap={textures.softGlowMap} />
        <VotiveCandle position={[0.32, 1.92, 0.56]} scale={0.92} phase={0.8} glowMap={textures.softGlowMap} />
        <TaperCandle position={[0.22, 1.92, 0.76]} height={0.24} phase={2.7} glowMap={textures.softGlowMap} />
        <TaperCandle position={[0.18, 1.92, 0.92]} height={0.19} phase={3.6} glowMap={textures.softGlowMap} />

        {/* Small row of vintage books on far-front mantel end */}
        <group position={[0.18, 2.04, 1.1]}>
          {[0, 0.05, 0.1].map((dz, i) => (
            <mesh key={i} position={[0, 0, dz]}>
              <boxGeometry args={[0.16, 0.23 - i * 0.015, 0.042]} />
              <meshStandardMaterial
                color={i === 0 ? '#68202a' : i === 1 ? '#4a3122' : '#243e2f'}
                roughness={0.76}
              />
            </mesh>
          ))}
        </group>

        {/* 4 Distinct Hanging Vintage Christmas Stockings */}
        {stockingPositionsZ.map((sz, idx) => (
          <group
            key={idx}
            position={[0.5, 1.48, sz]}
            rotation={[0, Math.PI / 2 - 0.16, 0.04 * (idx % 2 === 0 ? 1 : -1)]}
            name={`stocking-${idx + 1}`}
          >
            <mesh position={[0, 0.31, 0]}>
              <torusGeometry args={[0.022, 0.005, 6, 12]} />
              <meshStandardMaterial color="#cfa862" metalness={0.85} roughness={0.25} />
            </mesh>
            <mesh geometry={stockingGeo} castShadow>
              <meshStandardMaterial map={textures.stockingMaps[idx]} roughness={0.94} metalness={0.0} />
            </mesh>
          </group>
        ))}

        {/* Poly Haven CC0 Ornate Carved Baroque Gilded Frame + Warm Varnished Snowy Alpine Cabin Oil Painting! */}
        <group position={[-0.28, 2.74, 0.04]} rotation={[0, Math.PI / 2, 0]}>
          <primitive object={baroqueFrameScene} />
          <mesh position={[0, 0, 0.018]}>
            <planeGeometry args={[1.02, 0.72]} />
            <meshStandardMaterial
              map={vistaCanvas}
              color="#c9a578"
              roughness={0.56}
              metalness={0.05}
            />
          </mesh>
        </group>
      </group>

      {/* =====================================================================
          FOREGROUND-LEFT CARVED EUROPEAN ARMCHAIR (Poly Haven CC0 ArmChair_01)
          + BLENDER CLOTH-SIMULATED CREAM CABLE-KNIT THROW + TARTAN PILLOW
         ===================================================================== */}
      <group position={[-2.04, 0, 2.08]} rotation={[0, 0.76, 0]} scale={1.12} name="leather-armchair">
        <primitive object={armchairScene} />
        {/* Grounded Ambient Occlusion contact shadow directly beneath armchair legs */}
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.22, 1.16]} />
          <meshBasicMaterial map={contactAoMap} transparent opacity={0.82} depthWrite={false} />
        </mesh>
      </group>

      {/* FOREGROUND-LEFT ROUND WALNUT SIDE TABLE WITH BOOKS, VOTIVE & TEACUP */}
      <group position={[-1.82, 0, 2.94]} name="side-table">
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.78, 0.78]} />
          <meshBasicMaterial map={contactAoMap} transparent opacity={0.75} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.36, 0.34, 0.04, 24]} />
          <meshStandardMaterial map={woodDiff} normalMap={woodNor} color="#764b30" roughness={0.42} metalness={0.06} />
        </mesh>
        <mesh position={[0, 0.28, 0]} castShadow>
          <cylinderGeometry args={[0.042, 0.055, 0.52, 12]} />
          <meshStandardMaterial color="#4a2c1c" roughness={0.48} />
        </mesh>
        {[0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((ang, i) => (
          <mesh
            key={i}
            position={[Math.cos(ang) * 0.14, 0.07, Math.sin(ang) * 0.14]}
            rotation={[0, -ang, 0.35]}
          >
            <boxGeometry args={[0.28, 0.036, 0.042]} />
            <meshStandardMaterial color="#422719" roughness={0.52} />
          </mesh>
        ))}

        {/* Stack of 3 vintage books */}
        <group position={[-0.14, 0.58, 0.04]} rotation={[0, 0.32, 0]}>
          <mesh position={[0, 0.022, 0]}>
            <boxGeometry args={[0.24, 0.044, 0.17]} />
            <meshStandardMaterial color="#4f2d1e" roughness={0.78} />
          </mesh>
          <mesh position={[0.01, 0.062, -0.01]} rotation={[0, -0.08, 0]}>
            <boxGeometry args={[0.22, 0.038, 0.16]} />
            <meshStandardMaterial color="#66202c" roughness={0.76} />
          </mesh>
          <mesh position={[-0.01, 0.098, 0.005]} rotation={[0, 0.1, 0]}>
            <boxGeometry args={[0.2, 0.034, 0.15]} />
            <meshStandardMaterial color="#253f2f" roughness={0.78} />
          </mesh>
        </group>

        <VotiveCandle position={[0.02, 0.58, 0.14]} scale={0.95} phase={1.7} glowMap={textures.softGlowMap} />

        {/* Porcelain winter teacup & saucer with hot cocoa */}
        <group position={[0.14, 0.58, -0.04]}>
          <mesh position={[0, 0.008, 0]}>
            <cylinderGeometry args={[0.084, 0.056, 0.015, 16]} />
            <meshStandardMaterial color="#efe4cf" roughness={0.22} metalness={0.05} />
          </mesh>
          <mesh position={[0, 0.056, 0]}>
            <cylinderGeometry args={[0.055, 0.042, 0.088, 16]} />
            <meshStandardMaterial color="#f2e8d4" roughness={0.2} metalness={0.04} />
          </mesh>
          <mesh position={[0, 0.098, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.054, 0.003, 6, 18]} />
            <meshStandardMaterial color="#cfa862" metalness={0.85} roughness={0.22} />
          </mesh>
          <mesh position={[0, 0.088, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.048, 14]} />
            <meshStandardMaterial color="#4c2918" roughness={0.24} />
          </mesh>
          <mesh position={[0.058, 0.056, 0]}>
            <torusGeometry args={[0.024, 0.006, 6, 12, Math.PI * 1.4]} />
            <meshStandardMaterial color="#efe4cf" roughness={0.22} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

useGLTF.preload(resolveVintageModelUrl('cabin_armchair.glb'));
useGLTF.preload(resolveVintageModelUrl('cabin_baroque_frame.glb'));
