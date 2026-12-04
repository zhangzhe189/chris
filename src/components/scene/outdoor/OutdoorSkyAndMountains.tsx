import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface OutdoorSkyAndMountainsProps {
  isLite: boolean;
}

/**
 * Builds a true 360° 3D snow-capped alpine mountain range encircling the valley (r = 56..118),
 * with a signature dramatic snow-crested alpine peak rising cleanly behind the Vintage Noel cabin
 * on the right-midground (x > 0, z < 0) and gentle framing ridges all around.
 */
function createAlpineMountainsGeometry(radialSegs: number, ringSegs: number): THREE.BufferGeometry {
  const innerR = 48;
  const outerR = 118;
  const baseY = -10.5;

  const vertCount = (radialSegs + 1) * (ringSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  // Deterministic multi-harmonic sharp-crested alpine ridge function
  const ridgeHeight = (theta: number, uRad: number): number => {
    // Peak envelope peaks crisply near uRad = 0.54 and falls smoothly at valley floor & back rim
    const envelope = Math.sin(uRad * Math.PI);
    const sharpEnv = Math.pow(Math.max(0, envelope), 0.92);

    const dirX = Math.cos(theta);
    const dirZ = Math.sin(theta);

    // Sharp ridged FBM noise (1 - |sin|) for authentic jagged alpine mountain flanks!
    const r1 = 1.0 - Math.abs(Math.sin(theta * 9.0 + uRad * 3.8 + 0.4));
    const r2 = 1.0 - Math.abs(Math.cos(theta * 19.0 - uRad * 6.4));
    const r3 = 1.0 - Math.abs(Math.sin(theta * 33.0 + uRad * 9.5));
    const ridgedDetail = r1 * 0.55 + r2 * 0.30 + r3 * 0.15;

    // Hero jagged alpine peak perched gracefully behind the Vintage Noel cabin (visible crisp silhouette beneath Aurora!)
    const heroAlign = Math.max(0, dirX * 0.44 + dirZ * -0.90);
    const heroPeak = Math.pow(heroAlign, 17.0) * 24.2 * (0.76 + 0.34 * ridgedDetail);

    // Secondary serrated peak slightly farther right
    const rightPeakAlign = Math.max(0, dirX * 0.72 + dirZ * -0.69);
    const rightPeak = Math.pow(rightPeakAlign, 16.0) * 14.5 * (0.75 + 0.35 * ridgedDetail);

    // Distant jagged alpine silhouette on back-left framing the Milky Way valley
    const leftPeakAlign = Math.max(0, dirX * -0.56 + dirZ * -0.83);
    const leftPeak = Math.pow(leftPeakAlign, 13.0) * 12.8 * (0.74 + 0.36 * ridgedDetail);

    // Low undulating distant 360° mountain foothills
    const baseRange =
      4.2 +
      2.6 * Math.sin(theta * 3.0 + 0.5) +
      1.9 * Math.cos(theta * 5.0 - 1.2) +
      1.2 * Math.sin(theta * 8.0 + 0.9);

    const crag = ridgedDetail * 4.2 + Math.sin(theta * 41.0 + uRad * 12.0) * 0.55;

    // Open alpine valley directly behind the particle tree so tree topper, Milky Way & aurora breathe freely
    const centerValleyDip = Math.pow(Math.max(0, dirX * -0.05 + dirZ * -0.998), 12.0) * 6.5;

    const total = Math.max(1.5, baseRange + heroPeak + rightPeak + leftPeak + crag - centerValleyDip);
    return total * sharpEnv;
  };

  let vIdx = 0;
  for (let ir = 0; ir <= ringSegs; ir++) {
    const uRad = ir / ringSegs;
    const radius = THREE.MathUtils.lerp(innerR, outerR, uRad);

    for (let it = 0; it <= radialSegs; it++) {
      const uTheta = it / radialSegs;
      const theta = uTheta * Math.PI * 2;
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius;
      const h = ridgeHeight(theta, uRad);

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = baseY + h;
      positions[vIdx * 3 + 2] = z;

      uvs[vIdx * 2] = uTheta * 8.0;
      uvs[vIdx * 2 + 1] = uRad;
      vIdx++;
    }
  }

  const row = radialSegs + 1;
  for (let ir = 0; ir < ringSegs; ir++) {
    for (let it = 0; it < radialSegs; it++) {
      const a = ir * row + it;
      const b = a + 1;
      const c = (ir + 1) * row + it;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a gracefully curving sky ribbon for volumetric Aurora Borealis curtains
 * sweeping behind the right-side alpine mountain peak.
 */
function createAuroraRibbonGeometry(
  points: Array<[number, number, number]>,
  height: number,
  segsU: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const sampled = curve.getPoints(segsU);

  const positions = new Float32Array((segsU + 1) * 2 * 3);
  const uvs = new Float32Array((segsU + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segsU; i++) {
    const u = i / segsU;
    const p = sampled[i];
    // Bottom edge
    positions[i * 6] = p.x;
    positions[i * 6 + 1] = p.y;
    positions[i * 6 + 2] = p.z;
    uvs[i * 4] = u;
    uvs[i * 4 + 1] = 0;

    // Top edge tilted slightly outward into the upper polar sky for dramatic perspective depth
    positions[i * 6 + 3] = p.x * 1.03;
    positions[i * 6 + 4] = p.y + height * (0.78 + 0.32 * Math.sin(u * Math.PI));
    positions[i * 6 + 5] = p.z * 1.04;
    uvs[i * 4 + 2] = u;
    uvs[i * 4 + 3] = 1;

    if (i < segsU) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, d, a, d, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Hybrid Outdoor Far Background:
 * 1. Custom GLSL Polar Midnight Sky Dome with diagonal Milky Way nebulosity & crisp twinkling starfield.
 * 2. Live animated volumetric Aurora Borealis ribbons sweeping across the upper-right sky.
 * 3. True 3D 360° snow-capped alpine mountain range with granite/snow slope shading & valley aerial mist.
 */
export function OutdoorSkyAndMountains({ isLite }: OutdoorSkyAndMountainsProps) {
  const skyUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
    }),
    []
  );

  const auroraUniformsA = useMemo(
    () => ({
      uTime: { value: 0 },
      uPhase: { value: 0.0 },
      uIntensity: { value: 1.24 },
    }),
    []
  );

  const auroraUniformsB = useMemo(
    () => ({
      uTime: { value: 0 },
      uPhase: { value: 2.3 },
      uIntensity: { value: 0.78 },
    }),
    []
  );

  const mountainGeo = useMemo(
    () => createAlpineMountainsGeometry(isLite ? 112 : 176, isLite ? 14 : 22),
    [isLite]
  );

  const auroraGeoA = useMemo(
    () =>
      createAuroraRibbonGeometry(
        [
          [-10, 10, -112],
          [12, 14, -114],
          [38, 19, -104],
          [66, 25, -86],
          [88, 30, -64],
        ],
        25,
        isLite ? 40 : 68
      ),
    [isLite]
  );

  const auroraGeoB = useMemo(
    () =>
      createAuroraRibbonGeometry(
        [
          [4, 13, -120],
          [28, 18, -116],
          [56, 24, -98],
          [82, 29, -74],
        ],
        21,
        isLite ? 32 : 52
      ),
    [isLite]
  );

  const mountainUniforms = useMemo(
    () => ({
      uMoonDir: { value: new THREE.Vector3(-0.56, 0.58, -0.59).normalize() },
      uFogColor: { value: new THREE.Color('#071226') },
      uMistColor: { value: new THREE.Color('#0d1e3b') },
    }),
    []
  );

  useEffect(() => {
    return () => {
      mountainGeo.dispose();
      auroraGeoA.dispose();
      auroraGeoB.dispose();
    };
  }, [mountainGeo, auroraGeoA, auroraGeoB]);

  // Subtle background star points layer for razor-sharp twinkling pinpoint stars above horizon
  const starCount = isLite ? 900 : 2100;
  const starPoints = useMemo(() => {
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const tmp = new THREE.Color();

    let s = 918273;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < starCount; i++) {
      const r = 132 + rnd() * 20;
      const theta = rnd() * Math.PI * 2;
      // Concentrate above the horizon (-0.02 .. +1.0)
      const yNorm = -0.02 + Math.pow(rnd(), 0.72) * 1.02;
      const horizR = Math.sqrt(Math.max(0.001, 1 - yNorm * yNorm));
      positions[i * 3] = Math.cos(theta) * horizR * r;
      positions[i * 3 + 1] = yNorm * r;
      positions[i * 3 + 2] = Math.sin(theta) * horizR * r;

      const tempPick = rnd();
      const bright = (0.35 + Math.pow(rnd(), 2.2) * 0.65) * THREE.MathUtils.smoothstep(yNorm, 0.01, 0.24);
      if (tempPick < 0.22) {
        tmp.set('#ffe7c2'); // Warm champagne-gold star
      } else if (tempPick < 0.65) {
        tmp.set('#dceaff'); // Crisp cool starlight
      } else {
        tmp.set('#a9c6f0'); // Deep ice-blue distant star
      }
      tmp.multiplyScalar(bright);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    return { positions, colors };
  }, [starCount]);

  const starTex = useMemo(() => {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.22, 'rgba(235,244,255,0.82)');
      grad.addColorStop(0.55, 'rgba(170,200,245,0.16)');
      grad.addColorStop(1, 'rgba(170,200,245,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => starTex.dispose(), [starTex]);

  const starGroupRef = useRef<THREE.Points | null>(null);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    skyUniforms.uTime.value = t;
    auroraUniformsA.uTime.value = t;
    auroraUniformsB.uTime.value = t;
    if (starGroupRef.current) {
      starGroupRef.current.rotation.y += dt * 0.0025;
    }
  });

  const auroraVertexShader = /* glsl */ `
    uniform float uTime;
    uniform float uPhase;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec3 pos = position;
      // Gentle upper-atmosphere solar-wind sway
      float wave = sin(uv.x * 7.5 + uTime * 0.38 + uPhase) * 2.4 + cos(uv.x * 13.0 - uTime * 0.25 + uPhase) * 1.1;
      pos.z += wave * (0.4 + uv.y * 0.8);
      pos.x += cos(uv.x * 5.0 + uTime * 0.22 + uPhase) * 1.2 * uv.y;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  `;

  const auroraFragmentShader = /* glsl */ `
    uniform float uTime;
    uniform float uPhase;
    uniform float uIntensity;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    void main() {
      // Softly feather horizontal ends and vertical bottom/top of curtain
      float edgeX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
      float baseEdge = smoothstep(0.0, 0.18, vUv.y);
      float topFade = pow(1.0 - smoothstep(0.16, 1.0, vUv.y), 1.65);

      // Vertical striated aurora plasma rays drifting slowly
      float xShift = vUv.x * 9.0 + uTime * 0.08 + uPhase;
      float curtainWave = noise(vec2(xShift * 1.4, uTime * 0.10 + uPhase));
      float ray1 = noise(vec2(xShift * 4.2 + curtainWave * 1.8, vUv.y * 1.15 - uTime * 0.14));
      float ray2 = noise(vec2(xShift * 9.5 - uTime * 0.12, vUv.y * 1.6 + uPhase));
      float rays = smoothstep(0.28, 0.92, ray1 * 0.65 + ray2 * 0.35);

      // Lower glowing emerald-teal ribbon blending up into slate-cyan & subtle polar violet tips
      vec3 emerald = vec3(0.24, 0.78, 0.62);
      vec3 cyan = vec3(0.18, 0.48, 0.70);
      vec3 violet = vec3(0.36, 0.28, 0.56);
      vec3 col = mix(emerald, cyan, smoothstep(0.12, 0.55, vUv.y));
      col = mix(col, violet, smoothstep(0.58, 0.96, vUv.y));

      float shimmer = 0.78 + 0.22 * sin(uTime * 0.55 + vUv.x * 6.0 + uPhase);
      float alpha = edgeX * baseEdge * topFade * (0.35 + 0.65 * rays) * uIntensity * shimmer * 0.42;

      gl_FragColor = vec4(col * (0.95 + 0.35 * rays), alpha);
    }
  `;

  return (
    <group>
      {/* 1. Polar Midnight Sky Dome with Diagonal Milky Way Band */}
      <mesh renderOrder={-20} frustumCulled={false}>
        <sphereGeometry args={[165, 40, 28]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          uniforms={skyUniforms}
          vertexShader={/* glsl */ `
            varying vec3 vDir;
            void main() {
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vDir = normalize(wp.xyz);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `}
          fragmentShader={/* glsl */ `
            uniform float uTime;
            varying vec3 vDir;

            float hash(vec2 p) {
              return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
            }
            float noise(vec2 p) {
              vec2 i = floor(p);
              vec2 f = fract(p);
              vec2 u = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
                u.y
              );
            }
            float fbm(vec2 p) {
              float v = 0.0;
              float a = 0.5;
              for (int i = 0; i < 4; i++) {
                v += a * noise(p);
                p = p * 2.04 + vec2(17.1, 31.7);
                a *= 0.5;
              }
              return v;
            }

            void main() {
              vec3 d = normalize(vDir);
              float h = clamp(d.y, -0.25, 1.0);

              // Deep velvety polar midnight sky: rich dark navy zenith -> royal midnight -> misty horizon
              vec3 zenith = vec3(0.005, 0.012, 0.036);
              vec3 midSky = vec3(0.016, 0.042, 0.108);
              vec3 horizon = vec3(0.042, 0.088, 0.184);

              vec3 col = mix(horizon, midSky, smoothstep(-0.04, 0.26, h));
              col = mix(col, zenith, smoothstep(0.22, 0.72, h));

              // Diagonal Milky Way band arching gracefully up-left behind the Christmas tree
              vec3 mwAxis = normalize(vec3(0.56, 0.44, -0.70));
              float mwDist = abs(dot(d, mwAxis));
              float mwBand = exp(-pow(mwDist * 5.0, 2.0)) * smoothstep(0.04, 0.28, h);
              vec2 skyUv = vec2(atan(d.x, -d.z) * 2.2, d.y * 5.0);
              float cloud = fbm(skyUv * 2.1 + vec2(1.2, -0.8));
              float dustLane = smoothstep(0.40, 0.76, fbm(skyUv * 4.4 + vec2(4.2, 2.1)));
              float mwGlow = mwBand * (0.45 + 0.90 * cloud) * (1.0 - 0.56 * dustLane);

              // Subtle royal indigo & lavender-champagne galactic dust haze
              vec3 mwCool = vec3(0.20, 0.28, 0.56);
              vec3 mwWarm = vec3(0.46, 0.34, 0.56);
              col += mix(mwCool, mwWarm, cloud) * mwGlow * 0.48;

              // Subtle cool horizon scattering right behind the distant alpine ridge
              float ridgeScatter = exp(-pow((h - 0.025) * 9.5, 2.0)) * (0.65 + 0.35 * clamp(-d.z, 0.0, 1.0));
              col += vec3(0.06, 0.12, 0.24) * ridgeScatter * 0.42;

              gl_FragColor = vec4(col, 1.0);
            }
          `}
        />
      </mesh>

      {/* 2. Pinpoint Twinkling Distant Starfield */}
      <points ref={starGroupRef} renderOrder={-18} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[starPoints.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[starPoints.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={starTex}
          size={0.78}
          vertexColors
          transparent
          opacity={0.86}
          sizeAttenuation
          depthWrite={false}
          fog={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* 3. Animated Volumetric Aurora Borealis Ribbons (occluded naturally behind 3D mountain peaks!) */}
      <mesh geometry={auroraGeoA} renderOrder={-15} frustumCulled={false}>
        <shaderMaterial
          uniforms={auroraUniformsA}
          vertexShader={auroraVertexShader}
          fragmentShader={auroraFragmentShader}
          transparent
          depthWrite={false}
          depthTest
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          fog={false}
        />
      </mesh>
      <mesh geometry={auroraGeoB} renderOrder={-15} frustumCulled={false}>
        <shaderMaterial
          uniforms={auroraUniformsB}
          vertexShader={auroraVertexShader}
          fragmentShader={auroraFragmentShader}
          transparent
          depthWrite={false}
          depthTest
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          fog={false}
        />
      </mesh>

      {/* 4. True 3D 360° Snow-Capped Alpine Mountain Ring with Aerial Perspective Valley Mist */}
      <mesh geometry={mountainGeo} renderOrder={-10} frustumCulled={false}>
        <shaderMaterial
          uniforms={mountainUniforms}
          vertexShader={/* glsl */ `
            varying vec3 vWorldPos;
            varying vec3 vNormalW;
            void main() {
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorldPos = wp.xyz;
              vNormalW = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `}
          fragmentShader={/* glsl */ `
            uniform vec3 uMoonDir;
            uniform vec3 uFogColor;
            uniform vec3 uMistColor;
            varying vec3 vWorldPos;
            varying vec3 vNormalW;

            float hash(vec2 p) {
              return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
            }
            float noise(vec2 p) {
              vec2 i = floor(p);
              vec2 f = fract(p);
              vec2 u = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
                u.y
              );
            }

            void main() {
              // Blend smooth ridge normal with crisp faceted rock-face derivative normal for real alpine crag structure!
              vec3 flatN = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
              vec3 n = normalize(mix(normalize(vNormalW), flatN, 0.58));
              float h = vWorldPos.y;

              // Multi-scale alpine rock striations & couloir snow streaks
              float streak = noise(vec2(vWorldPos.x * 0.18 + vWorldPos.z * 0.18, h * 0.28));
              float cragNoise = noise(vWorldPos.xz * 0.22) * 0.6 + noise(vWorldPos.xz * 0.55 + h * 0.35) * 0.4;

              // Steep faces expose dark midnight granite; snow clings strictly to upper ridges, couloirs & gentler ledges!
              float slopeSnow = smoothstep(0.60, 0.86, n.y + (cragNoise - 0.48) * 0.30);
              float ridgeCap = smoothstep(3.5, 11.5, h + (streak - 0.5) * 4.5) * smoothstep(0.44, 0.78, n.y + streak * 0.24);
              float snowMask = clamp(max(slopeSnow * 0.86, ridgeCap * 0.94), 0.0, 1.0);

              // Authentic nocturnal Swiss Alps palette: deep slate-navy granite + restrained cool moonlit snow ridges
              vec3 rockShadow = vec3(0.028, 0.052, 0.105);
              vec3 rockLit = vec3(0.075, 0.125, 0.215);
              vec3 snowShadow = vec3(0.095, 0.160, 0.280);
              vec3 snowLit = vec3(0.36, 0.48, 0.68);

              float ndl = max(0.0, dot(n, uMoonDir));
              float rim = pow(1.0 - max(0.0, dot(n, normalize(cameraPosition - vWorldPos))), 2.6) * smoothstep(1.5, 11.0, h);

              vec3 shadedRock = mix(rockShadow, rockLit, smoothstep(0.05, 0.82, ndl));
              vec3 shadedSnow = mix(snowShadow, snowLit, smoothstep(0.04, 0.78, ndl + 0.08));
              vec3 col = mix(shadedRock, shadedSnow, snowMask);
              col += vec3(0.18, 0.28, 0.46) * rim * (0.22 + 0.32 * snowMask);

              // Deep midnight-blue valley base mist blending mountains smoothly behind the spruce forest!
              float dist = length(vWorldPos.xz);
              float distMist = smoothstep(54.0, 118.0, dist);
              float lowValleyMist = 1.0 - smoothstep(-6.5, 4.5, h);
              col = mix(col, uMistColor, lowValleyMist * 0.84);
              col = mix(col, uFogColor, distMist * 0.58);

              gl_FragColor = vec4(col, 1.0);
            }
          `}
        />
      </mesh>
    </group>
  );
}
