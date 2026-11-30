import { useEffect, useMemo } from 'react';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { CabinTextureBundle } from './cabinTextures';

/**
 * Smoothly draped tartan wool throw blanket wrapping organically over the chair crest rail
 * with natural cloth ripples & gentle taper (NO flat stiff rectangular slab!).
 */
function createChairThrowGeometry(): THREE.BufferGeometry {
  const segU = 16;
  const segV = 26;
  const geo = new THREE.PlaneGeometry(1, 1, segU, segV);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5; // 0 .. 1 across width
    const v = pos.getY(i) + 0.5; // 0 (back bottom) .. 0.55 (over crest rail) .. 1 (front inner drape)

    const width = 0.28 + Math.sin(v * Math.PI) * 0.04;
    const x = (u - 0.5) * width;
    const foldZ = Math.sin(u * Math.PI * 5.0) * 0.018;

    let y: number;
    let z: number;
    if (v < 0.55) {
      // Long sweeping rear side cascading gracefully down back of chair toward floor
      const t = v / 0.55; // 0 bottom .. 1 crest top
      y = 0.36 + t * 0.84;
      z = -0.34 + t * 0.055 + Math.sin(t * Math.PI) * 0.025 + foldZ;
    } else if (v < 0.66) {
      // Smooth rounded arch wrapping over top wooden crest rail
      const t = (v - 0.55) / 0.11; // 0 .. 1 over arc
      const ang = Math.PI - t * Math.PI;
      y = 1.2 + Math.sin(ang) * 0.048;
      z = -0.25 + Math.cos(ang) * 0.042;
    } else {
      // Shorter front tail draping down inner spindle backrest
      const t = (v - 0.66) / 0.34; // 0 top .. 1 inner hem
      y = 1.2 - t * 0.54;
      z = -0.21 + t * 0.045 + foldZ * 0.7;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

interface WritingDeskProps {
  textures: CabinTextureBundle;
  deskLampOn?: boolean;
}

/**
 * Right-foreground Antique Carved Honey-Walnut Writing Desk & Turned Spindle-Back Chair:
 * - Glowing vintage brass & floral parchment table lamp with soft warm halo
 * - Open vintage parchment letter with embossed crimson wax seal
 * - Brass inkwell & delicately curved ivory feather quill
 * - Small brass armillary sphere, stacked leather books, frosted mini pine, brass crimson berry pitcher
 * - Turned spindle chair with plush RoundedBox forest-green leather seat & draped wavy tartan throw
 */
export function WritingDesk({ textures, deskLampOn = true }: WritingDeskProps) {
  const chairThrowGeo = useMemo(() => createChairThrowGeometry(), []);

  useEffect(() => {
    return () => {
      chairThrowGeo.dispose();
    };
  }, [chairThrowGeo]);

  const deskWoodProps = {
    map: textures.furnitureWood.map,
    bumpMap: textures.furnitureWood.bumpMap,
    bumpScale: 0.012,
    color: '#8a5a3a',
    roughness: 0.34,
    metalness: 0.08,
  };

  return (
    <group name="writing-desk-zone">
      {/* CARVED HONEY-WALNUT WRITING DESK */}
      <group position={[2.16, 0, 1.44]} name="writing-desk">
        <RoundedBox args={[1.04, 0.062, 2.26]} radius={0.014} smoothness={3} position={[0, 0.84, 0]} castShadow receiveShadow>
          <meshStandardMaterial {...deskWoodProps} />
        </RoundedBox>

        <mesh position={[0, 0.71, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.92, 0.21, 2.1]} />
          <meshStandardMaterial {...deskWoodProps} color="#74492e" roughness={0.44} />
        </mesh>

        {/* Twin desk drawers with antique brass drop bail handles */}
        {[-0.5, 0.5].map((dz, idx) => (
          <group key={idx} position={[-0.47, 0.71, dz]}>
            <mesh>
              <boxGeometry args={[0.024, 0.15, 0.84]} />
              <meshStandardMaterial color="#623c24" roughness={0.46} />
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

        {/* Four turned fluted dark-walnut desk legs */}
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

        {/* ANTIQUE BRASS & FLORAL PARCHMENT TABLE LAMP */}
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
              color="#fff6de"
              emissive="#ffca74"
              emissiveIntensity={deskLampOn ? 1.05 : 0.0}
              roughness={0.58}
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
                <sphereGeometry args={[0.036, 10, 10]} />
                <meshBasicMaterial color="#fff5d2" toneMapped={false} />
              </mesh>
              <sprite position={[0, 0.4, 0]} scale={[0.92, 0.64, 1]}>
                <spriteMaterial
                  map={textures.softGlowMap}
                  color="#ffd280"
                  transparent
                  opacity={0.34}
                  blending={THREE.AdditiveBlending}
                  depthWrite={false}
                  toneMapped={false}
                />
              </sprite>
            </>
          )}
        </group>

        {/* Stacked antique books + frosted mini bottle-brush tree */}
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
            {/* Delicate layered curved feather vane */}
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

        {/* Antique Brass Pitcher with Lush Red Winter Berry Stems (positioned cleanly inside desktop right frame!) */}
        <group position={[0.16, 0.87, 0.29]}>
          <mesh position={[0, 0.11, 0]}>
            <cylinderGeometry args={[0.062, 0.09, 0.22, 16]} />
            <meshStandardMaterial color="#bd9652" metalness={0.86} roughness={0.26} />
          </mesh>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.074, 0.056, 0.06, 16]} />
            <meshStandardMaterial color="#c9a25c" metalness={0.86} roughness={0.24} />
          </mesh>
          <mesh position={[0, 0.13, 0.075]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.055, 0.01, 6, 14, Math.PI * 1.15]} />
            <meshStandardMaterial color="#c49e58" metalness={0.85} roughness={0.25} />
          </mesh>
          {[
            [-0.1, 0.34, -0.06, 0.28, -0.34],
            [0.04, 0.37, -0.07, -0.18, 0.22],
            [-0.06, 0.4, 0.06, 0.35, 0.26],
            [0.09, 0.34, 0.06, -0.25, -0.22],
            [0.0, 0.43, 0.01, 0.08, 0.12],
            [-0.14, 0.31, 0.02, 0.14, -0.45],
          ].map(([bx, by, bz, rx, rz], idx) => (
            <group key={idx} position={[bx, by, bz]} rotation={[rx, idx * 0.6, rz]}>
              <mesh position={[0, -0.07, 0]}>
                <cylinderGeometry args={[0.005, 0.007, 0.24, 5]} />
                <meshStandardMaterial color="#422a1b" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.045, 0]}>
                <sphereGeometry args={[0.023, 7, 7]} />
                <meshStandardMaterial color="#9e1e2b" roughness={0.26} />
              </mesh>
              <mesh position={[0.026, 0.018, 0.016]}>
                <sphereGeometry args={[0.02, 7, 7]} />
                <meshStandardMaterial color="#871824" roughness={0.28} />
              </mesh>
              <mesh position={[-0.025, 0.022, -0.015]}>
                <sphereGeometry args={[0.019, 7, 7]} />
                <meshStandardMaterial color="#ab2230" roughness={0.26} />
              </mesh>
            </group>
          ))}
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

      {/* TURNED-WOOD SPINDLE-BACK DESK CHAIR + PLUSH LEATHER SEAT + DRAPED WAVY TARTAN THROW */}
      <group position={[1.26, 0, 1.46]} rotation={[0, -1.16, 0]} name="desk-chair">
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

        {/* Molded walnut seat frame + plush RoundedBox forest-green leather seat */}
        <RoundedBox args={[0.53, 0.054, 0.51]} radius={0.016} smoothness={3} position={[0, 0.48, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#5c3722" roughness={0.42} />
        </RoundedBox>
        <RoundedBox args={[0.47, 0.056, 0.45]} radius={0.022} smoothness={4} position={[0, 0.528, 0]} receiveShadow>
          <meshStandardMaterial
            color="#1c402f"
            bumpMap={textures.leatherBump}
            bumpScale={0.008}
            roughness={0.38}
          />
        </RoundedBox>

        {/* Curved spindle backrest */}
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

        {/* Smoothly draped curved tartan plaid wool throw wrapping over chair back */}
        <mesh geometry={chairThrowGeo} position={[-0.14, 0, 0]} castShadow receiveShadow>
          <meshStandardMaterial
            map={textures.tartanMap}
            bumpMap={textures.tartanBump}
            bumpScale={0.014}
            roughness={0.94}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    </group>
  );
}
