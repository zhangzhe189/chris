import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { GalleryPhoto } from '../../types';
import type { CabinTextureBundle } from './cabinTextures';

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

interface BookshelfProps {
  textures: CabinTextureBundle;
  photos: GalleryPhoto[];
}

/**
 * Mid-background Dark Walnut Vintage Bookshelf:
 * - Instanced rows of varied-height, varied-thickness vintage leather books with gold accents
 * - Eye-level framed photo displaying the user's active album image (photos[0])
 * - Glass snow globe containing a warm tiny glowing snowy cabin
 * - Sculpted antique-brass reindeer figurine & warm ivory pillar candles
 * - Natural trailing emerald ivy draping down the top-right cornice
 */
export function Bookshelf({ textures, photos }: BookshelfProps) {
  const booksRef = useRef<THREE.InstancedMesh | null>(null);
  const ivyRef = useRef<THREE.InstancedMesh | null>(null);
  const [photoTexture, setPhotoTexture] = useState<THREE.Texture | null>(null);

  // Prefer user's custom uploaded photo in the gilded bookshelf frame; fall back to warm vintage sepia portrait
  const customPhoto = photos.find((p) => !p.isDefault) ?? null;
  const primaryPhotoUrl = customPhoto?.url ?? null;

  // Load user's first album photo cleanly onto the bookshelf portrait frame
  useEffect(() => {
    if (!primaryPhotoUrl) {
      setPhotoTexture(null);
      return;
    }
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    let loadedTex: THREE.Texture | null = null;
    loader.load(
      primaryPhotoUrl,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        loadedTex = tex;
        setPhotoTexture(tex);
      },
      undefined,
      () => {
        if (!cancelled) setPhotoTexture(null);
      }
    );
    return () => {
      cancelled = true;
      if (loadedTex) loadedTex.dispose();
    };
  }, [primaryPhotoUrl]);

  // Procedural book rows across 4 shelf tiers (leaving curated breathing space for frame, globe & stag)
  const bookInstances = useMemo(() => {
    const rand = mulberry32(8421);
    const palette = [
      '#582026', // burgundy leather
      '#3e291d', // dark chestnut
      '#24382c', // vintage olive-emerald
      '#1f2d3e', // antique navy
      '#6b472b', // saddle tan
      '#4d3221', // walnut brown
      '#6d2633', // claret
      '#473d29', // antique ochre-umber
    ];

    const list: {
      pos: [number, number, number];
      scale: [number, number, number];
      rotZ: number;
      color: THREE.Color;
    }[] = [];

    // Shelf Y baselines & horizontal ranges [xStart, xEnd]
    const segments: { y: number; xMin: number; xMax: number }[] = [
      // Top shelf (y = 3.16): left group + right gap for trailing ivy
      { y: 3.16, xMin: -0.82, xMax: -0.18 },
      { y: 3.16, xMin: 0.14, xMax: 0.62 },
      // Second shelf (y = 2.54): dense heritage volumes on left + center
      { y: 2.54, xMin: -0.82, xMax: 0.34 },
      // Third shelf (y = 1.90): left books (leaving right for stag + framed photo!)
      { y: 1.9, xMin: -0.82, xMax: -0.44 },
      // Fourth shelf (y = 1.24): right books (leaving left-center for snow globe!)
      { y: 1.24, xMin: -0.82, xMax: -0.52 },
      { y: 1.24, xMin: 0.24, xMax: 0.82 },
    ];

    for (const seg of segments) {
      let x = seg.xMin;
      while (x < seg.xMax - 0.04) {
        const w = 0.036 + rand() * 0.034;
        const h = 0.24 + rand() * 0.14;
        const d = 0.18 + rand() * 0.06;
        const tilt = rand() > 0.86 ? (rand() - 0.5) * 0.14 : 0;
        list.push({
          pos: [x + w * 0.5, seg.y + h * 0.5, 0.03 + (rand() - 0.5) * 0.04],
          scale: [w * 0.92, h, d],
          rotZ: tilt,
          color: new THREE.Color(palette[Math.floor(rand() * palette.length)]),
        });
        x += w + 0.004;
      }
    }
    return list;
  }, []);

  // Trailing ivy leaf instances cascading from top-right shelf corner (matching reference!)
  const ivyInstances = useMemo(() => {
    const rand = mulberry32(3197);
    const leaves: {
      pos: [number, number, number];
      rot: [number, number, number];
      scale: number;
      color: THREE.Color;
    }[] = [];

    const strands = 9;
    for (let s = 0; s < strands; s++) {
      const startX = 0.22 + (s / strands) * 0.68;
      const len = 0.42 + rand() * 0.92;
      const steps = 11;
      for (let k = 0; k < steps; k++) {
        const f = k / steps;
        const lx = startX + Math.sin(f * 5 + s) * 0.09 + (rand() - 0.5) * 0.05;
        const ly = 3.55 - f * len;
        const lz = 0.24 + Math.cos(f * 3 + s) * 0.05;
        leaves.push({
          pos: [lx, ly, lz],
          rot: [0.35 + rand() * 0.5, (rand() - 0.5) * 1.4, (rand() - 0.5) * 0.8],
          scale: 0.042 + rand() * 0.032,
          color: new THREE.Color(rand() > 0.45 ? '#2d5232' : '#3d683b'),
        });
      }
    }
    return leaves;
  }, []);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (booksRef.current) {
      bookInstances.forEach((b, i) => {
        dummy.position.set(...b.pos);
        dummy.rotation.set(0, 0, b.rotZ);
        dummy.scale.set(...b.scale);
        dummy.updateMatrix();
        booksRef.current!.setMatrixAt(i, dummy.matrix);
        booksRef.current!.setColorAt(i, b.color);
      });
      booksRef.current.instanceMatrix.needsUpdate = true;
      if (booksRef.current.instanceColor) booksRef.current.instanceColor.needsUpdate = true;
    }

    if (ivyRef.current) {
      ivyInstances.forEach((lf, i) => {
        dummy.position.set(...lf.pos);
        dummy.rotation.set(...lf.rot);
        dummy.scale.set(lf.scale * 1.25, lf.scale, lf.scale * 0.35);
        dummy.updateMatrix();
        ivyRef.current!.setMatrixAt(i, dummy.matrix);
        ivyRef.current!.setColorAt(i, lf.color);
      });
      ivyRef.current.instanceMatrix.needsUpdate = true;
      if (ivyRef.current.instanceColor) ivyRef.current.instanceColor.needsUpdate = true;
    }
  }, [bookInstances, ivyInstances]);

  const woodProps = {
    map: textures.furnitureWood.map,
    bumpMap: textures.furnitureWood.bumpMap,
    bumpScale: 0.012,
    color: '#482d1e',
    roughness: 0.64,
    metalness: 0.04,
  };

  return (
    <group position={[1.6, 0, -2.46]} name="vintage-bookshelf">
      {/* Recessed dark backboard */}
      <mesh position={[0, 1.96, -0.21]} receiveShadow>
        <boxGeometry args={[1.86, 3.92, 0.04]} />
        <meshStandardMaterial color="#27170f" roughness={0.86} />
      </mesh>

      {/* Left & Right solid walnut upright frames */}
      <mesh position={[-0.91, 1.96, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.09, 3.94, 0.46]} />
        <meshStandardMaterial {...woodProps} />
      </mesh>
      <mesh position={[0.91, 1.96, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.09, 3.94, 0.46]} />
        <meshStandardMaterial {...woodProps} />
      </mesh>

      {/* Crown cornice molding & horizontal shelf planks */}
      <mesh position={[0, 3.92, 0.04]}>
        <boxGeometry args={[2.02, 0.14, 0.54]} />
        <meshStandardMaterial {...woodProps} />
      </mesh>
      {[1.22, 1.88, 2.52, 3.14, 3.74].map((sy, idx) => (
        <mesh key={idx} position={[0, sy, 0.01]} receiveShadow>
          <boxGeometry args={[1.82, 0.046, 0.44]} />
          <meshStandardMaterial {...woodProps} />
        </mesh>
      ))}

      {/* Lower closed paneled walnut cabinet doors */}
      <mesh position={[0, 0.61, 0.18]} receiveShadow>
        <boxGeometry args={[1.76, 1.18, 0.05]} />
        <meshStandardMaterial {...woodProps} />
      </mesh>
      {/* Inset molding rectangles & brass knobs on doors */}
      {[-0.44, 0.44].map((dx, i) => (
        <group key={i} position={[dx, 0.62, 0.21]}>
          <mesh>
            <boxGeometry args={[0.68, 0.88, 0.02]} />
            <meshStandardMaterial color="#382216" roughness={0.68} />
          </mesh>
          <mesh position={[i === 0 ? 0.28 : -0.28, 0.06, 0.025]}>
            <sphereGeometry args={[0.024, 10, 10]} />
            <meshStandardMaterial color="#b9975b" metalness={0.85} roughness={0.26} />
          </mesh>
        </group>
      ))}

      {/* Instanced heritage leather-bound vintage books */}
      <instancedMesh ref={booksRef} args={[undefined, undefined, bookInstances.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.78} metalness={0.06} />
      </instancedMesh>

      {/* Top shelf glowing glass votive jar with soft warm halo */}
      <group position={[-0.02, 3.24, 0.06]}>
        <mesh>
          <cylinderGeometry args={[0.062, 0.054, 0.14, 12]} />
          <meshStandardMaterial
            color="#f5c678"
            emissive="#f4a242"
            emissiveIntensity={0.9}
            transparent
            opacity={0.78}
          />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.032, 8, 8]} />
          <meshBasicMaterial color="#ffefc2" toneMapped={false} />
        </mesh>
        <sprite position={[0, 0.02, 0.02]} scale={[0.32, 0.32, 1]}>
          <spriteMaterial
            map={textures.softGlowMap}
            color="#ffbe60"
            transparent
            opacity={0.55}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      </group>

      {/* Second shelf pair of warm ivory pillar candles with halos */}
      {[
        [0.48, 2.65, 0.08, 0.18],
        [0.62, 2.69, 0.06, 0.25],
      ].map(([cx, cy, cz, ch], idx) => (
        <group key={idx} position={[cx, cy, cz]}>
          <mesh>
            <cylinderGeometry args={[0.04, 0.042, ch, 12]} />
            <meshStandardMaterial color="#efe3c9" roughness={0.65} />
          </mesh>
          <mesh position={[0, ch * 0.5 + 0.028, 0]}>
            <coneGeometry args={[0.014, 0.048, 7]} />
            <meshBasicMaterial color="#ffe8a6" toneMapped={false} />
          </mesh>
          <sprite position={[0, ch * 0.5 + 0.03, 0.01]} scale={[0.24, 0.24, 1]}>
            <spriteMaterial
              map={textures.softGlowMap}
              color="#ffc66c"
              transparent
              opacity={0.52}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>
        </group>
      ))}

      {/* Third shelf: Sculpted Antique Brass Reindeer Figurine */}
      <group position={[-0.14, 1.91, 0.08]} rotation={[0, 0.25, 0]}>
        {/* Pedestal */}
        <mesh position={[0, 0.012, 0]}>
          <boxGeometry args={[0.18, 0.024, 0.07]} />
          <meshStandardMaterial color="#9c7940" metalness={0.84} roughness={0.28} />
        </mesh>
        {/* Stag body & slender legs */}
        <mesh position={[0, 0.14, 0]} rotation={[0, 0, Math.PI / 2]}>
          <capsuleGeometry args={[0.032, 0.12, 6, 10]} />
          <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.24} />
        </mesh>
        {[-0.05, 0.05].map((lx, i) => (
          <mesh key={i} position={[lx, 0.072, 0]}>
            <cylinderGeometry args={[0.008, 0.007, 0.12, 6]} />
            <meshStandardMaterial color="#b9934f" metalness={0.86} roughness={0.24} />
          </mesh>
        ))}
        {/* Graceful neck, head & antlers */}
        <mesh position={[-0.068, 0.21, 0]} rotation={[0, 0, 0.22]}>
          <cylinderGeometry args={[0.015, 0.022, 0.12, 8]} />
          <meshStandardMaterial color="#c6a05a" metalness={0.86} roughness={0.24} />
        </mesh>
        <mesh position={[-0.088, 0.268, 0]} rotation={[0, 0, 0.35]}>
          <capsuleGeometry args={[0.014, 0.035, 6, 8]} />
          <meshStandardMaterial color="#c8a25d" metalness={0.86} roughness={0.24} />
        </mesh>
        {/* Antlers */}
        <mesh position={[-0.075, 0.32, -0.02]} rotation={[-0.3, 0, -0.25]}>
          <cylinderGeometry args={[0.004, 0.006, 0.09, 5]} />
          <meshStandardMaterial color="#d2ad68" metalness={0.88} roughness={0.22} />
        </mesh>
        <mesh position={[-0.075, 0.32, 0.02]} rotation={[0.3, 0, -0.25]}>
          <cylinderGeometry args={[0.004, 0.006, 0.09, 5]} />
          <meshStandardMaterial color="#d2ad68" metalness={0.88} roughness={0.22} />
        </mesh>
      </group>

      {/* Third shelf: Framed Vintage Portrait / User Album Photo (reuses galleryPhotos!) */}
      <group position={[0.42, 2.13, 0.08]} rotation={[0, -0.1, 0]} name="bookshelf-photo">
        <mesh castShadow>
          <boxGeometry args={[0.56, 0.42, 0.036]} />
          <meshStandardMaterial color="#aa8448" metalness={0.76} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0, 0.02]}>
          <planeGeometry args={[0.47, 0.33]} />
          <meshStandardMaterial
            map={photoTexture ?? textures.vintageFamilyPhotoMap}
            roughness={0.42}
            metalness={0.04}
          />
        </mesh>
      </group>

      {/* Fourth shelf: Illuminated Glass Snow Globe with Tiny Snowy Cabin */}
      <group position={[-0.14, 1.25, 0.08]}>
        {/* Turned wooden base */}
        <mesh position={[0, 0.042, 0]}>
          <cylinderGeometry args={[0.115, 0.135, 0.084, 18]} />
          <meshStandardMaterial color="#3c2316" roughness={0.46} />
        </mesh>
        {/* Snowy floor disk inside globe */}
        <mesh position={[0, 0.09, 0]}>
          <cylinderGeometry args={[0.11, 0.11, 0.02, 16]} />
          <meshStandardMaterial color="#e5dfd3" roughness={0.85} />
        </mesh>
        {/* Tiny glowing cottage inside globe */}
        <mesh position={[0, 0.135, 0]}>
          <boxGeometry args={[0.07, 0.065, 0.06]} />
          <meshStandardMaterial color="#6e4b34" roughness={0.75} />
        </mesh>
        <mesh position={[0, 0.185, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[0.062, 0.052, 4]} />
          <meshStandardMaterial color="#eee7d9" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.135, 0.032]}>
          <planeGeometry args={[0.034, 0.024]} />
          <meshBasicMaterial color="#ffe29c" toneMapped={false} />
        </mesh>
        {/* Clear reflective glass sphere */}
        <mesh position={[0, 0.195, 0]}>
          <sphereGeometry args={[0.145, 22, 18]} />
          <meshPhysicalMaterial
            color="#e8eff8"
            roughness={0.08}
            metalness={0.05}
            transparent
            opacity={0.28}
            reflectivity={0.85}
          />
        </mesh>
      </group>

      {/* Trailing green ivy draping naturally down top-right bookshelf edge */}
      <instancedMesh ref={ivyRef} args={[undefined, undefined, ivyInstances.length]}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.78} metalness={0.04} />
      </instancedMesh>
    </group>
  );
}
