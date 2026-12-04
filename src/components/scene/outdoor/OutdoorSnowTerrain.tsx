import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BRIDGE_ANCHOR,
  CABIN_ANCHOR,
  GROUND_GIFTS,
  OUTDOOR_FENCES,
  OUTDOOR_LANTERNS,
  getPathProximity,
  getSnowTerrainHeight,
} from './outdoorTerrain';

interface OutdoorSnowTerrainProps {
  bloomProgressRef: MutableRefObject<number>;
  groundCoreColor: string;
  isLite: boolean;
}

/**
 * Real 3D undulating snow terrain with:
 * - Poly Haven CC0 `snow_02` albedo/normal/roughness PBR maps
 * - Physically grounded warm champagne tree-base contact illumination (reacts smoothly to Quiet <-> Bloom)
 * - Warm amber light pools beneath every antique lantern and spilling from Vintage Noel cabin windows
 * - Subtle recessed snowy footpath guiding from the clearing across the timber bridge to the cabin porch
 * - Delicate view-dependent crystalline snow micro-sparkles inside warm light pools & moonlit crests
 * - Soft baked contact AO beneath tree gifts, fence posts, bridge abutments & cabin foundation
 */
export function OutdoorSnowTerrain({
  bloomProgressRef,
  groundCoreColor,
  isLite,
}: OutdoorSnowTerrainProps) {
  const [snowDiff, snowNor, snowRough] = useLoader(THREE.TextureLoader, [
    './scenes/outdoor/textures/snow_diff.webp',
    './scenes/outdoor/textures/snow_nor.webp',
    './scenes/outdoor/textures/snow_rough.webp',
  ]);

  useEffect(() => {
    snowDiff.colorSpace = THREE.SRGBColorSpace;
    snowNor.colorSpace = THREE.NoColorSpace;
    snowRough.colorSpace = THREE.NoColorSpace;
    [snowDiff, snowNor, snowRough].forEach((t) => {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(22, 22);
      t.anisotropy = isLite ? 2 : 6;
      t.needsUpdate = true;
    });
  }, [snowDiff, snowNor, snowRough, isLite]);

  // Build displaced 3D snow terrain mesh with vertex attributes encoding (pathMask, contactAO, edgeFade)
  const terrainGeo = useMemo(() => {
    const segs = isLite ? 76 : 128;
    const size = 128;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    const meta = new Float32Array(count * 3); // x: pathMask, y: contactAO (0..1), z: slopeCrest

    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const y = getSnowTerrainHeight(x, z);
      posAttr.setY(i, y);

      // 1. Footpath trodden snow mask
      const path = getPathProximity(x, z);
      const pathMask = 1.0 - THREE.MathUtils.smoothstep(path.dist, path.halfWidth * 0.28, path.halfWidth * 1.18);

      // 2. Soft baked contact AO right beneath grounded objects so nothing ever looks "pasted on"
      let ao = 1.0;

      // Grounded gifts around tree base
      for (let g = 0; g < GROUND_GIFTS.length; g++) {
        const gf = GROUND_GIFTS[g];
        const d = Math.hypot(x - gf.x, z - gf.z);
        if (d < 1.35) {
          ao *= 0.62 + 0.38 * THREE.MathUtils.smoothstep(d, 0.35, 1.35);
        }
      }

      // Cabin stone foundation shadow skirt
      const dcCabin = Math.hypot((x - CABIN_ANCHOR.x) * 0.85, (z - CABIN_ANCHOR.z) * 1.0);
      if (dcCabin < 6.4) {
        ao *= 0.56 + 0.44 * THREE.MathUtils.smoothstep(dcCabin, 3.8, 6.4);
      }

      // Bridge shadow hollow underneath deck
      const dcBridge = Math.hypot(x - BRIDGE_ANCHOR.x, z - BRIDGE_ANCHOR.z);
      if (dcBridge < 2.9) {
        ao *= 0.58 + 0.42 * THREE.MathUtils.smoothstep(dcBridge, 1.0, 2.9);
      }

      // Fence post contact shadows
      for (let f = 0; f < OUTDOOR_FENCES.length; f++) {
        const fn = OUTDOOR_FENCES[f];
        const df = Math.hypot(x - fn.x, z - fn.z);
        if (df < 3.2) {
          ao *= 0.82 + 0.18 * THREE.MathUtils.smoothstep(df, 0.5, 3.2);
        }
      }

      meta[i * 3] = pathMask;
      meta[i * 3 + 1] = THREE.MathUtils.clamp(ao, 0.42, 1.0);
      meta[i * 3 + 2] = THREE.MathUtils.smoothstep(Math.hypot(x, z), 38, 63);
    }

    geo.setAttribute('aTerrainMeta', new THREE.BufferAttribute(meta, 3));
    geo.computeVertexNormals();
    return geo;
  }, [isLite]);

  useEffect(() => () => terrainGeo.dispose(), [terrainGeo]);

  // Dynamic shader uniforms updated cleanly at 0 allocations per frame
  const customUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uTreeGlowColor: { value: new THREE.Color(groundCoreColor) },
      uTreeGlowStrength: { value: 1.0 },
      uLantern0: {
        value: new THREE.Vector4(
          OUTDOOR_LANTERNS[0].x,
          OUTDOOR_LANTERNS[0].z,
          OUTDOOR_LANTERNS[0].lightRadius,
          OUTDOOR_LANTERNS[0].lightStrength
        ),
      },
      uLantern1: {
        value: new THREE.Vector4(
          OUTDOOR_LANTERNS[1].x,
          OUTDOOR_LANTERNS[1].z,
          OUTDOOR_LANTERNS[1].lightRadius,
          OUTDOOR_LANTERNS[1].lightStrength
        ),
      },
      uLantern2: {
        value: new THREE.Vector4(
          OUTDOOR_LANTERNS[2].x,
          OUTDOOR_LANTERNS[2].z,
          OUTDOOR_LANTERNS[2].lightRadius,
          OUTDOOR_LANTERNS[2].lightStrength
        ),
      },
      uCabinSpill: {
        value: new THREE.Vector4(CABIN_ANCHOR.x - 1.6, CABIN_ANCHOR.z + 3.2, 11.5, 0.72),
      },
    }),
    []
  );

  useEffect(() => {
    customUniforms.uTreeGlowColor.value.set(groundCoreColor);
  }, [groundCoreColor, customUniforms]);

  const snowMat = useMemo(() => {
    // Cool moonlit base snow albedo intentionally calibrated below bloom threshold (0.58)
    // so moonlit snow stays crisp velvet blue-white while warm tree/lantern pools glow softly!
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7a94b8'),
      map: snowDiff,
      normalMap: snowNor,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: snowRough,
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.55,
    });

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, customUniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          attribute vec3 aTerrainMeta;
          varying vec3 vOutdoorWorldPos;
          varying vec3 vTerrainMeta;
        `
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          vec4 outdoorWp = modelMatrix * vec4(transformed, 1.0);
          vOutdoorWorldPos = outdoorWp.xyz;
          vTerrainMeta = aTerrainMeta;
        `
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uTime;
          uniform vec3 uTreeGlowColor;
          uniform float uTreeGlowStrength;
          uniform vec4 uLantern0;
          uniform vec4 uLantern1;
          uniform vec4 uLantern2;
          uniform vec4 uCabinSpill;
          varying vec3 vOutdoorWorldPos;
          varying vec3 vTerrainMeta;

          float snowSparkleHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float radialPool(vec2 wp, vec4 spec) {
            float d = length(wp - spec.xy) / spec.z;
            return exp(-d * d * 2.4) * spec.w;
          }
        `
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          // Subtle cool shadow-blue trough along trodden footpath & contact AO beneath objects
          float pathMask = vTerrainMeta.x;
          float contactAO = vTerrainMeta.y;
          vec3 packedTint = mix(vec3(1.0), vec3(0.76, 0.84, 0.96), pathMask * 0.52);
          diffuseColor.rgb *= packedTint * contactAO;
        `
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          #include <emissivemap_fragment>
          vec2 wpXZ = vOutdoorWorldPos.xz;
          float rTree = length(wpXZ);

          // 1. Unified Warm Champagne Tree-Base Contact Illumination on the 3D Snow
          float treeCore = exp(-(rTree * rTree) / 30.0);
          float treeWide = exp(-(rTree * rTree) / 132.0);
          float treePool = (treeCore * 0.52 + treeWide * 0.19) * uTreeGlowStrength;
          vec3 warmTreeColor = mix(uTreeGlowColor, vec3(1.0, 0.80, 0.46), 0.48);

          // 2. Warm Honey-Amber Lantern & Cabin Window Snow Spill Pools
          float lPool =
            radialPool(wpXZ, uLantern0) * 0.46 +
            radialPool(wpXZ, uLantern1) * 0.32 +
            radialPool(wpXZ, uLantern2) * 0.34;
          float cPool = radialPool(wpXZ, uCabinSpill) * 0.44;
          vec3 lanternAmber = vec3(1.0, 0.66, 0.28);
          vec3 cabinHoney = vec3(1.0, 0.72, 0.34);

          vec3 warmContactLight =
            (warmTreeColor * treePool + lanternAmber * lPool + cabinHoney * cPool) *
            (0.45 + 0.55 * vTerrainMeta.y);

          // 3. True Microscopic Pinpoint Crystalline Snow Glints (sub-cell circle distance -> zero square pixels!)
          vec3 viewDirW = normalize(cameraPosition - vOutdoorWorldPos);
          vec2 sparkGrid = wpXZ * 9.5;
          vec2 cellId = floor(sparkGrid);
          vec2 cellUv = fract(sparkGrid);
          float h1 = snowSparkleHash(cellId);
          float h2 = snowSparkleHash(cellId + 19.37);
          float h3 = snowSparkleHash(cellId + 47.11);
          vec2 grainPos = vec2(0.2 + 0.6 * h2, 0.2 + 0.6 * h3);
          float grainDist = length(cellUv - grainPos);
          float pinpoint = 1.0 - smoothstep(0.015, 0.055, grainDist);
          float viewFlash = smoothstep(0.76, 0.99, sin(dot(viewDirW.xz, vec2(h1, h2) * 26.0) + uTime * 1.15 + h3 * 12.0));
          float glint = smoothstep(0.92, 0.995, h1) * pinpoint * viewFlash;
          float sparkleMask = clamp(treeWide * 1.5 + lPool * 1.7 + 0.18, 0.0, 1.4) * (1.0 - vTerrainMeta.z);
          vec3 sparkleCol = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.90, 0.72), clamp(treeCore + lPool, 0.0, 1.0));

          totalEmissiveRadiance += warmContactLight + sparkleCol * glint * sparkleMask * 0.85;
        `
        );
    };
    mat.customProgramCacheKey = () => 'outdoor-snow-terrain-v1';
    return mat;
  }, [snowDiff, snowNor, snowRough, customUniforms]);

  useEffect(() => () => snowMat.dispose(), [snowMat]);

  // Subtle scattered golden shimmer motes hovering softly just above the snow clearing under the tree
  const emberCount = isLite ? 48 : 110;
  const emberData = useMemo(() => {
    const positions = new Float32Array(emberCount * 3);
    const colors = new Float32Array(emberCount * 3);
    const baseColors = new Float32Array(emberCount * 3);
    const phases = new Float32Array(emberCount);
    const c1 = new THREE.Color(groundCoreColor);
    const c2 = new THREE.Color('#fff2d6');
    const tmp = new THREE.Color();

    let s = 445566;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < emberCount; i++) {
      const r = 1.6 + Math.pow(rnd(), 0.78) * 7.8;
      const theta = rnd() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      positions[i * 3] = x;
      positions[i * 3 + 1] = getSnowTerrainHeight(x, z) + 0.08 + rnd() * 0.22;
      positions[i * 3 + 2] = z;

      const falloff = Math.max(0.22, 1 - r / 9.2);
      tmp.copy(c1).lerp(c2, rnd() * 0.6).multiplyScalar(falloff);
      baseColors[i * 3] = tmp.r;
      baseColors[i * 3 + 1] = tmp.g;
      baseColors[i * 3 + 2] = tmp.b;
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
      phases[i] = rnd() * Math.PI * 2;
    }
    return { positions, colors, baseColors, phases };
  }, [emberCount, groundCoreColor]);

  const emberTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,250,236,1)');
      g.addColorStop(0.35, 'rgba(245,212,150,0.72)');
      g.addColorStop(1, 'rgba(245,212,150,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => emberTex.dispose(), [emberTex]);

  const embersRef = useRef<THREE.Points | null>(null);
  const treeBaseLightRef = useRef<THREE.PointLight | null>(null);
  const trunkRef = useRef<THREE.Mesh | null>(null);
  const trunkY = useMemo(() => getSnowTerrainHeight(0, 0), []);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const bloom = bloomProgressRef.current;
    const breath = 0.92 + 0.08 * Math.sin(t * 1.15);
    const treePresence = THREE.MathUtils.lerp(1.0, 0.42, bloom);

    customUniforms.uTime.value = t;
    customUniforms.uTreeGlowStrength.value = breath * treePresence;

    if (treeBaseLightRef.current) {
      treeBaseLightRef.current.intensity = 17.5 * breath * treePresence;
    }

    // Smoothly retract & fade the slender trunk when morphing into Bloom Galaxy so no bare stump lingers!
    if (trunkRef.current) {
      const trunkScale = Math.max(0.001, 1.0 - THREE.MathUtils.smoothstep(bloom, 0.05, 0.55));
      trunkRef.current.scale.set(trunkScale, trunkScale, trunkScale);
      trunkRef.current.visible = trunkScale > 0.01;
    }

    if (embersRef.current) {
      const attr = embersRef.current.geometry.attributes.color as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { baseColors, phases } = emberData;
      for (let i = 0; i < emberCount; i++) {
        const idx = i * 3;
        const sh = (0.42 + 0.58 * (0.5 + 0.5 * Math.sin(t * 1.55 + phases[i]))) * treePresence;
        arr[idx] = baseColors[idx] * sh;
        arr[idx + 1] = baseColors[idx + 1] * sh;
        arr[idx + 2] = baseColors[idx + 2] * sh;
      }
      attr.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Main 3D Displaced Snow Terrain */}
      <mesh geometry={terrainGeo} material={snowMat} receiveShadow={false} />

      {/* Subtle Slender Tree Trunk Grounded Inside the Golden Particle Base (retracts cleanly in Bloom mode) */}
      <mesh ref={trunkRef} position={[0, trunkY + 0.65, 0]}>
        <cylinderGeometry args={[0.18, 0.34, 1.65, 12]} />
        <meshStandardMaterial color="#3c281a" roughness={0.9} metalness={0.04} />
      </mesh>

      {/* Real Warm Champagne Under-Tree Contact Light (illuminates surrounding gifts, snow ridges & lower framing boughs!) */}
      <pointLight
        ref={treeBaseLightRef}
        position={[0, trunkY + 2.35, 0]}
        color="#f8ce88"
        intensity={17.5}
        distance={28}
        decay={1.85}
      />

      {/* Soft Snow-Hugging Champagne Shimmer Motes around Tree Base */}
      <points ref={embersRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[emberData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[emberData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={emberTex}
          size={0.19}
          vertexColors
          transparent
          opacity={0.76}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
