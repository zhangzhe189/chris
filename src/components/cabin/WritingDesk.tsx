import { useEffect, useMemo } from 'react';
import { RoundedBox, useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { CabinTextureBundle } from './cabinTextures';
import { resolveVintageModelUrl, resolveVintageTextureUrl } from './vintageAssets';

function createSoftContactShadow(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, size * 0.08, c, c, c);
  g.addColorStop(0, 'rgba(7, 3, 1, 0.7)');
  g.addColorStop(0.58, 'rgba(8, 4, 2, 0.3)');
  g.addColorStop(1, 'rgba(8, 4, 2, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface WritingDeskProps {
  textures: CabinTextureBundle;
  deskLampOn?: boolean;
}

/**
 * Right-foreground Antique Honey-Walnut Writing Desk & Turned Spindle-Back Chair (Upgraded with Blender + CC0):
 * - Authentic photographic hardwood PBR (`floor_wood` CC0) on carved desk & turned legs
 * - Poly Haven CC0 Antique Brass Pitcher + Sculpted Crimson Winter Berries (`cabin_brass_berries.glb`)
 * - Blender Cloth-Simulated Burgundy/Forest Tartan Wool Throw draped naturally over spindle chair (`cabin_chair_throw.glb`)
 * - Restrained warm glowing floral parchment table lamp (zero overexposure!), wax-sealed letter, feather quill & armillary sphere
 * - Grounded Ambient Occlusion floor contact shadows under desk & chair
 */
export function WritingDesk({ textures, deskLampOn = true }: WritingDeskProps) {
  const chairThrowGltf = useGLTF(resolveVintageModelUrl('cabin_chair_throw.glb'));
  const brassBerriesGltf = useGLTF(resolveVintageModelUrl('cabin_brass_berries.glb'));
  const [woodDiff, woodNor, woodRough] = useTexture([
    resolveVintageTextureUrl('floor_wood_diff.webp'),
    resolveVintageTextureUrl('floor_wood_nor.webp'),
    resolveVintageTextureUrl('floor_wood_rough.webp'),
  ]);

  useEffect(() => {
    woodDiff.colorSpace = THREE.SRGBColorSpace;
    woodNor.colorSpace = THREE.NoColorSpace;
    woodRough.colorSpace = THREE.NoColorSpace;
  }, [woodDiff, woodNor, woodRough]);

  const chairThrowScene = useMemo(() => {
    const c = chairThrowGltf.scene.clone(true);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [chairThrowGltf]);

  const brassBerriesScene = useMemo(() => {
    const c = brassBerriesGltf.scene.clone(true);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [brassBerriesGltf]);

  const contactAoMap = useMemo(() => createSoftContactShadow(), []);
  useEffect(() => {
    return () => {
      contactAoMap.dispose();
    };
  }, [contactAoMap]);

  const deskWoodProps = {
    map: woodDiff,
    normalMap: woodNor,
    roughnessMap: woodRough,
    color: '#9c6c4a',
    roughness: 0.42,
    metalness: 0.06,
  };

  return (
    <group name="writing-desk-zone">
      {/* CARVED HONEY-WALNUT WRITING DESK */}
      <group position={[2.16, 0, 1.44]} name="writing-desk">
        {/* Grounded AO contact shadow beneath desk */}
        <mesh position={[-0.08, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.45, 2.55]} />
          <meshBasicMaterial map={contactAoMap} transparent opacity={0.78} depthWrite={false} />
        </mesh>

        <RoundedBox
          args={[1.04, 0.062, 2.26]}
          radius={0.014}
          smoothness={3}
          position={[0, 0.84, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial {...deskWoodProps} />
        </RoundedBox>

        <mesh position={[0, 0.71, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.92, 0.21, 2.1]} />
          <meshStandardMaterial {...deskWoodProps} color="#7c5236" roughness={0.5} />
        </mesh>

        {/* Twin desk drawers with antique brass drop bail pulls */}
        {[-0.5, 0.5].map((dz, idx) => (
          <group key={idx} position={[-0.47, 0.71, dz]}>
            <mesh>
              <boxGeometry args={[0.024, 0.15, 0.84]} />
              <meshStandardMaterial color="#623c24" roughness={0.48} />
            </mesh>
            <mesh position={[-0.016, 0, 0]}>
              <boxGeometry args={[0.01, 0.045, 0.085]} />
              <meshStandardMaterial color="#cfa862" metalness={0.86} roughness={0.25} />
            </mesh>
            <mesh position={[-0.028, -0.012, 0]} rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.025, 0.005, 6, 12, Math.PI]} />
              <meshStandardMaterial color="#d6b16a" metalness={0.86} roughness={0.22} />
            </mesh>
          </group>
        ))}

        {/* Four turned fluted walnut desk legs */}
        {[
          [-0.42, 0.34, -0.96],
          [0.42, 0.34, -0.96],
          [-0.42, 0.34, 0.96],
          [0.42, 0.34, 0.96],
        ].map(([lx, ly, lz], i) => (
          <group key={i} position={[lx, ly, lz]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.042, 0.026, 0.68, 12]} />
              <meshStandardMaterial color="#583622" roughness={0.46} />
            </mesh>
            <mesh position={[0, 0.22, 0]}>
              <sphereGeometry args={[0.05, 10, 8]} />
              <meshStandardMaterial color="#684028" roughness={0.44} />
            </mesh>
          </group>
        ))}

        {/* ANTIQUE BRASS & FLORAL PARCHMENT TABLE LAMP (Balanced restrained warmth — zero blowout!) */}
        <group position={[0.06, 0.87, -0.78]} name="desk-lamp">
          <mesh position={[0, 0.022, 0]}>
            <cylinderGeometry args={[0.088, 0.11, 0.044, 18]} />
            <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.24} />
          </mesh>
          <mesh position={[0, 0.21, 0]}>
            <cylinderGeometry args={[0.018, 0.032, 0.34, 12]} />
            <meshStandardMaterial color="#cfa862" metalness={0.86} roughness={0.22} />
          </mesh>
          <mesh position={[0, 0.15, 0]}>
            <sphereGeometry args={[0.038, 12, 10]} />
            <meshStandardMaterial color="#d4ae66" metalness={0.86} roughness={0.22} />
          </mesh>

          <mesh position={[0, 0.43, 0]}>
            <cylinderGeometry args={[0.095, 0.23, 0.17, 24, 1, true]} />
            <meshStandardMaterial
              map={textures.lampShadeMap}
              color="#fff2d2"
              emissive="#f5ba5e"
              emissiveIntensity={deskLampOn ? 0.68 : 0.0}
              roughness={0.62}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, 0.525, 0]}>
            <cylinderGeometry args={[0.04, 0.098, 0.028, 16]} />
            <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.24} />
          </mesh>
          <mesh position={[0, 0.56, 0]}>
            <sphereGeometry args={[0.022, 10, 10]} />
            <meshStandardMaterial color="#d6b16a" metalness={0.86} roughness={0.22} />
          </mesh>
          {deskLampOn && (
            <>
              <mesh position={[0, 0.38, 0]}>
                <sphereGeometry args={[0.032, 10, 10]} />
                <meshBasicMaterial color="#ffeec2" toneMapped={false} />
              </mesh>
              <sprite position={[0, 0.4, 0]} scale={[0.78, 0.54, 1]}>
                <spriteMaterial
                  map={textures.softGlowMap}
                  color="#ffcb72"
                  transparent
                  opacity={0.26}
                  blending={THREE.AdditiveBlending}
                  depthWrite={false}
                  toneMapped={false}
                />
              </sprite>
            </>
          )}
        </group>

        {/* Stacked antique books + miniature frosted bottle-brush tree */}
        <group position={[-0.14, 0.87, -0.96]} rotation={[0, 0.22, 0]}>
          <mesh position={[0, 0.022, 0]}>
            <boxGeometry args={[0.25, 0.044, 0.18]} />
            <meshStandardMaterial color="#583222" roughness={0.76} />
          </mesh>
          <mesh position={[0.01, 0.062, 0.01]} rotation={[0, -0.06, 0]}>
            <boxGeometry args={[0.22, 0.036, 0.16]} />
            <meshStandardMaterial color="#274331" roughness={0.76} />
          </mesh>
          <mesh position={[-0.08, 0.14, -0.02]}>
            <coneGeometry args={[0.055, 0.18, 9]} />
            <meshStandardMaterial color="#466950" roughness={0.9} />
          </mesh>
        </group>

        {/* OPEN VINTAGE PARCHMENT LETTER WITH CRIMSON WAX SEAL */}
        <group position={[-0.14, 0.876, -0.26]} rotation={[0, -0.24, 0]} name="desk-letter">
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[0.4, 0.3]} />
            <meshStandardMaterial map={textures.vintageLetterMap} roughness={0.8} />
          </mesh>
          <mesh position={[0.01, 0.008, 0.062]}>
            <cylinderGeometry args={[0.028, 0.03, 0.012, 14]} />
            <meshStandardMaterial color="#8f1c28" roughness={0.32} metalness={0.08} />
          </mesh>
        </group>

        {/* Brass Inkwell & Curved Cream Feather Quill */}
        <group position={[0.06, 0.87, -0.05]}>
          <mesh position={[0, 0.032, 0]}>
            <cylinderGeometry args={[0.034, 0.042, 0.064, 12]} />
            <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.25} />
          </mesh>
          <group position={[0, 0.06, 0]} rotation={[0.22, 0.38, -0.34]}>
            <mesh position={[0, 0.14, 0]}>
              <cylinderGeometry args={[0.0035, 0.0065, 0.28, 6]} />
              <meshStandardMaterial color="#f2e8d4" roughness={0.55} />
            </mesh>
            <mesh position={[0, 0.23, 0]} scale={[1.15, 1.35, 0.18]}>
              <sphereGeometry args={[0.042, 12, 10]} />
              <meshStandardMaterial color="#f5eedf" roughness={0.86} />
            </mesh>
          </group>
        </group>

        {/* Antique Brass Armillary Sphere */}
        <group position={[0.02, 0.87, 0.13]}>
          <mesh position={[0, 0.018, 0]}>
            <cylinderGeometry args={[0.05, 0.064, 0.036, 14]} />
            <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.24} />
          </mesh>
          <mesh position={[0, 0.08, 0]}>
            <cylinderGeometry args={[0.01, 0.014, 0.09, 8]} />
            <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.24} />
          </mesh>
          <group position={[0, 0.19, 0]} rotation={[0.35, 0.4, 0.22]}>
            <mesh>
              <torusGeometry args={[0.092, 0.006, 8, 22]} />
              <meshStandardMaterial color="#d4ae66" metalness={0.88} roughness={0.2} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0.35, 0]}>
              <torusGeometry args={[0.084, 0.0055, 8, 22]} />
              <meshStandardMaterial color="#d4ae66" metalness={0.88} roughness={0.2} />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0.45]}>
              <torusGeometry args={[0.075, 0.005, 8, 20]} />
              <meshStandardMaterial color="#c49e58" metalness={0.86} roughness={0.22} />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.018, 10, 10]} />
              <meshStandardMaterial color="#dbb76e" metalness={0.88} roughness={0.18} />
            </mesh>
          </group>
        </group>

        {/* Poly Haven CC0 Antique Brass Pitcher + Sculpted Crimson Winter Berries! */}
        <group position={[0.16, 0.87, 0.29]}>
          <primitive object={brassBerriesScene} />
        </group>

        {/* Small wooden desk-front stacked books */}
        <group position={[0.02, 0.87, 0.72]}>
          <mesh position={[0, 0.02, 0]}>
            <boxGeometry args={[0.24, 0.04, 0.17]} />
            <meshStandardMaterial color="#64232d" roughness={0.76} />
          </mesh>
          <mesh position={[0, 0.055, 0.01]}>
            <boxGeometry args={[0.22, 0.032, 0.15]} />
            <meshStandardMaterial color="#4e3222" roughness={0.76} />
          </mesh>
        </group>
      </group>

      {/* TURNED-WOOD SPINDLE-BACK DESK CHAIR + BLENDER CLOTH-SIMULATED TARTAN WOOL THROW */}
      <group position={[1.26, 0, 1.46]} rotation={[0, -1.16, 0]} name="desk-chair">
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.88, 0.88]} />
          <meshBasicMaterial map={contactAoMap} transparent opacity={0.78} depthWrite={false} />
        </mesh>

        {[
          [-0.22, 0.24, -0.22],
          [0.22, 0.24, -0.22],
          [-0.22, 0.24, 0.22],
          [0.22, 0.24, 0.22],
        ].map(([lx, ly, lz], i) => (
          <mesh key={i} position={[lx, ly, lz]} castShadow>
            <cylinderGeometry args={[0.022, 0.017, 0.48, 10]} />
            <meshStandardMaterial color="#583521" roughness={0.44} />
          </mesh>
        ))}
        <mesh position={[-0.22, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.01, 0.01, 0.44, 6]} />
          <meshStandardMaterial color="#4e2f1d" roughness={0.48} />
        </mesh>
        <mesh position={[0.22, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.01, 0.01, 0.44, 6]} />
          <meshStandardMaterial color="#4e2f1d" roughness={0.48} />
        </mesh>
        <mesh position={[0, 0.16, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.01, 0.01, 0.44, 6]} />
          <meshStandardMaterial color="#4e2f1d" roughness={0.48} />
        </mesh>

        <RoundedBox
          args={[0.53, 0.054, 0.51]}
          radius={0.016}
          smoothness={3}
          position={[0, 0.48, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial color="#5c3722" roughness={0.42} />
        </RoundedBox>
        <RoundedBox
          args={[0.47, 0.056, 0.45]}
          radius={0.022}
          smoothness={4}
          position={[0, 0.528, 0]}
          receiveShadow
        >
          <meshStandardMaterial
            color="#1c402f"
            bumpMap={textures.leatherBump}
            bumpScale={0.008}
            roughness={0.38}
          />
        </RoundedBox>

        {[-0.23, 0.23].map((bx, i) => (
          <mesh key={i} position={[bx, 0.84, -0.24]} rotation={[-0.1, 0, 0]} castShadow>
            <cylinderGeometry args={[0.02, 0.022, 0.72, 10]} />
            <meshStandardMaterial color="#5c3722" roughness={0.44} />
          </mesh>
        ))}
        {[-0.15, -0.075, 0, 0.075, 0.15].map((sx, i) => (
          <mesh key={i} position={[sx, 0.82, -0.24]} rotation={[-0.1, 0, 0]}>
            <cylinderGeometry args={[0.009, 0.009, 0.64, 7]} />
            <meshStandardMaterial color="#663d26" roughness={0.44} />
          </mesh>
        ))}
        <mesh position={[0, 1.18, -0.28]} rotation={[0.1, 0, Math.PI / 2]} castShadow>
          <capsuleGeometry args={[0.028, 0.44, 6, 12]} />
          <meshStandardMaterial color="#5e3823" roughness={0.42} />
        </mesh>

        {/* Real Blender Cloth-Simulated Tartan Plaid Wool Blanket Draped Over Chair Backrest! */}
        <primitive object={chairThrowScene} />
      </group>
    </group>
  );
}

useGLTF.preload(resolveVintageModelUrl('cabin_chair_throw.glb'));
useGLTF.preload(resolveVintageModelUrl('cabin_brass_berries.glb'));
