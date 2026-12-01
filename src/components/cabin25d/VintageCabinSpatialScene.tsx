import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CabinAmbienceState, CabinViewPreset, GalleryPhoto } from '../../types';
import { useFireAmbienceAudio } from '../../hooks/useFireAmbienceAudio';
import {
  V4_CANDLES_DESKTOP,
  V4_COCOA_STEAM_ORIGIN_DESKTOP,
  V4_TREE_BULBS_DESKTOP,
} from './v4SceneFeatures';

interface SpatialManifest {
  nativeSize: [number, number];
  aspect: number;
  layerRects: {
    chair: [number, number, number, number];
    tree: [number, number, number, number];
    deskChair: [number, number, number, number];
  };
}

const DEFAULT_MANIFEST: SpatialManifest = {
  nativeSize: [2064, 1152],
  aspect: 1376 / 768,
  layerRects: {
    chair: [0.0, 0.43099, 0.30015, 1.0],
    tree: [0.34593, 0.03646, 0.6875, 0.8763],
    deskChair: [0.6686, 0.52865, 0.86628, 0.95443],
  },
};

const ART_ASPECT = 1376 / 768;
const PROJ_FOV_DEG = 40;
const TAN_HALF_PROJ_FOV = Math.tan(THREE.MathUtils.degToRad(PROJ_FOV_DEG * 0.5));

// Physical room depths (meters from home camera at origin looking down -Z)
const DEPTH_OUTDOOR = 10.4;
const DEPTH_ROOM_FAR = 6.5;
const DEPTH_ROOM_NEAR = 2.35;
const DEPTH_FIREBOX = 4.86;
const DEPTH_TREE_FAR = 4.65;
const DEPTH_TREE_NEAR = 3.38;
const DEPTH_DESKCHAIR_FAR = 3.22;
const DEPTH_DESKCHAIR_NEAR = 2.84;
const DEPTH_CHAIR_FAR = 3.12;
const DEPTH_CHAIR_NEAR = 1.98;

interface SpatialCameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
  overscan: number;
  parallaxScale: number;
}

// True 3D optical camera dolly presets (NOT flat 2D CSS zoom!)
// Strictly clamped inside room frustum so zero canvas edges show while maximizing genuine foreground/midground parallax
const SPATIAL_PRESETS: Record<CabinViewPreset, SpatialCameraPreset> = {
  overview: {
    pos: [0.0, 0.0, 0.0],
    target: [0.0, 0.0, -4.75],
    overscan: 1.075,
    parallaxScale: 1.0,
  },
  tree: {
    pos: [0.18, 0.06, -1.42],
    target: [0.24, 0.14, -4.15],
    overscan: 1.06,
    parallaxScale: 0.62,
  },
  fireplace: {
    // Dolly warmly toward hearth arch while keeping foreground leather armchair anchored naturally at lower-left!
    pos: [-0.18, -0.05, -1.16],
    target: [-0.74, -0.17, -4.85],
    overscan: 1.14,
    parallaxScale: 0.44,
  },
  memories: {
    // Dolly warmly toward study desk & moonlit snowy window while keeping right window frame tightly inside viewport!
    pos: [0.44, 0.04, -1.38],
    target: [0.84, 0.05, -4.65],
    overscan: 1.14,
    parallaxScale: 0.48,
  },
};

interface DepthSampler {
  sample: (u: number, v: number) => number;
}

function projectImagePointTo3D(
  imgX: number,
  imgY: number,
  depthMeters: number
): [number, number, number] {
  const ndcX = imgX * 2 - 1;
  const ndcY = 1 - imgY * 2;
  const halfH = TAN_HALF_PROJ_FOV * depthMeters;
  const halfW = halfH * ART_ASPECT;
  return [ndcX * halfW, ndcY * halfH, -depthMeters];
}

function computeCoverFovDeg(viewAspect: number, overscan: number): number {
  const refTanV = TAN_HALF_PROJ_FOV;
  const refTanH = TAN_HALF_PROJ_FOV * ART_ASPECT;
  const camTanV =
    viewAspect >= ART_ASPECT ? refTanH / (overscan * viewAspect) : refTanV / overscan;
  return THREE.MathUtils.radToDeg(2 * Math.atan(camTanV));
}

function loadDepthSampler(url: string): Promise<DepthSampler> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ sample: () => 0.5 });
        return;
      }
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      resolve({
        sample: (u: number, v: number) => {
          const cu = Math.max(0, Math.min(1, u));
          const cv = Math.max(0, Math.min(1, v));
          const fx = cu * (w - 1);
          const fy = cv * (h - 1);
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          const x1 = Math.min(w - 1, x0 + 1);
          const y1 = Math.min(h - 1, y0 + 1);
          const tx = fx - x0;
          const ty = fy - y0;
          const v00 = data[(y0 * w + x0) * 4] / 255;
          const v10 = data[(y0 * w + x1) * 4] / 255;
          const v01 = data[(y1 * w + x0) * 4] / 255;
          const v11 = data[(y1 * w + x1) * 4] / 255;
          const top = v00 + (v10 - v00) * tx;
          const bot = v01 + (v11 - v01) * tx;
          return top + (bot - top) * ty;
        },
      });
    };
    img.onerror = () => resolve({ sample: () => 0.5 });
    img.src = url;
  });
}

interface ProjectedMeshOptions {
  rect: [number, number, number, number];
  segX: number;
  segY: number;
  farZ: number;
  nearZ: number;
  sampleDepth: (u: number, v: number) => number;
  bleed?: { left?: number; right?: number; top?: number; bottom?: number };
}

/**
 * Builds a camera-projected depth-displaced mesh whose vertices lie strictly along the
 * reference perspective rays so home pose (0,0,0) matches V4 pixel-for-pixel while any
 * 3D camera shift yields real perspective parallax and continuous 3D volume.
 */
function buildProjectedDepthGeometry(opts: ProjectedMeshOptions): THREE.BufferGeometry {
  const { rect, segX, segY, farZ, nearZ, sampleDepth, bleed } = opts;
  const [rx0, ry0, rx1, ry1] = rect;
  const bx0 = rx0 - (bleed?.left ?? 0);
  const by0 = ry0 - (bleed?.top ?? 0);
  const bx1 = rx1 + (bleed?.right ?? 0);
  const by1 = ry1 + (bleed?.bottom ?? 0);
  const rw = Math.max(1e-5, rx1 - rx0);
  const rh = Math.max(1e-5, ry1 - ry0);

  const vertCount = (segX + 1) * (segY + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const imgCoords = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  let ptr = 0;
  let uvPtr = 0;
  for (let iy = 0; iy <= segY; iy++) {
    const ty = iy / segY;
    const imgY = by0 + (by1 - by0) * ty;
    const vRect = Math.max(0, Math.min(1, (imgY - ry0) / rh));
    for (let ix = 0; ix <= segX; ix++) {
      const tx = ix / segX;
      const imgX = bx0 + (bx1 - bx0) * tx;
      const uRect = Math.max(0, Math.min(1, (imgX - rx0) / rw));

      const dNorm = sampleDepth(uRect, vRect);
      const depthMeters = THREE.MathUtils.lerp(farZ, nearZ, dNorm);
      const [wx, wy, wz] = projectImagePointTo3D(imgX, imgY, depthMeters);

      positions[ptr] = wx;
      positions[ptr + 1] = wy;
      positions[ptr + 2] = wz;
      ptr += 3;

      // Clamp UVs strictly inside [0.001..0.999] on bleed skirts to avoid edge wrap seams
      uvs[uvPtr] = Math.max(0.001, Math.min(0.999, uRect));
      uvs[uvPtr + 1] = 1 - Math.max(0.001, Math.min(0.999, vRect));
      imgCoords[uvPtr] = imgX;
      imgCoords[uvPtr + 1] = imgY;
      uvPtr += 2;
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = (iy + 1) * stride + ix;
      const c = (iy + 1) * stride + (ix + 1);
      const d = iy * stride + (ix + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aImgCoord', new THREE.BufferAttribute(imgCoords, 2));
  geo.setIndex(indices);
  return geo;
}

function configureColorTexture(tex: THREE.Texture, maxAniso: number): THREE.Texture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

const COMMON_PROJ_VERT = /* glsl */ `
  attribute vec2 aImgCoord;
  varying vec2 vUv;
  varying vec2 vImgCoord;
  void main() {
    vUv = uv;
    vImgCoord = aImgCoord;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Layer 0: Deep outdoor winter vista (Classic Moonlit <-> Aurora Night crossfade + gentle northern lights curtain)
const OUTDOOR_FRAG = /* glsl */ `
  uniform sampler2D uMoonTex;
  uniform sampler2D uAuroraTex;
  uniform float uAuroraMix;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec3 moonCol = texture2D(uMoonTex, vUv).rgb;
    vec3 auroraCol = texture2D(uAuroraTex, vUv).rgb;
    vec3 col = mix(moonCol, auroraCol, uAuroraMix);
    if (uAuroraMix > 0.01) {
      float wave = sin(vUv.x * 8.5 + uTime * 0.28 + sin(vUv.y * 5.0 - uTime * 0.18)) * 0.5 + 0.5;
      float ribbon = smoothstep(0.22, 0.92, wave) * smoothstep(0.32, 0.88, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
      vec3 veil = mix(vec3(0.06, 0.34, 0.28), vec3(0.10, 0.24, 0.42), vUv.x);
      col += veil * ribbon * uAuroraMix * 0.16;
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// Layer 1: Continuous 3D room shell + coupled warm hearth firelight bounce & desk lamp state
const ROOM_SHELL_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uFireGlow;
  uniform float uDeskLamp;
  varying vec2 vUv;
  varying vec2 vImgCoord;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.01) discard;
    vec3 col = tex.rgb;

    // Subtle localized warm firelight bounce onto fireplace stone pilasters, hearth step & nearby rug
    vec2 hearthDelta = (vImgCoord - vec2(0.275, 0.655)) / vec2(0.185, 0.24);
    float hearthFalloff = exp(-dot(hearthDelta, hearthDelta) * 1.45);
    col *= 1.0 + vec3(0.22, 0.10, 0.03) * hearthFalloff * uFireGlow;

    // Subtle localized warm lamp attenuation when desk lamp is toggled off
    vec2 lampDelta = (vImgCoord - vec2(0.84, 0.52)) / vec2(0.19, 0.24);
    float lampZone = exp(-dot(lampDelta, lampDelta) * 1.6);
    col *= mix(1.0 - 0.34 * lampZone, 1.0, uDeskLamp);

    gl_FragColor = vec4(col, tex.a);
    #include <colorspace_fragment>
  }
`;

// Layer 2 / Layer 3 / Layer 3b: Separated foreground/midground depth layers with subtle localized hearth graze
const LAYER_FG_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uFireGlow;
  uniform vec2 uGrazeCenter;
  uniform vec2 uGrazeRadius;
  uniform float uGrazeStrength;
  varying vec2 vUv;
  varying vec2 vImgCoord;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.015) discard;
    vec3 col = tex.rgb;
    if (uGrazeStrength > 0.001) {
      vec2 d = (vImgCoord - uGrazeCenter) / uGrazeRadius;
      float w = exp(-dot(d, d) * 1.55);
      col *= 1.0 + vec3(0.20, 0.09, 0.025) * w * uFireGlow * uGrazeStrength;
    }
    gl_FragColor = vec4(col, tex.a);
    #include <colorspace_fragment>
  }
`;

// Layer 1b: Lightweight real-time GLSL turbulent wood-hearth fire (MVE placeholder until optional offline fire video)
const HEARTH_FIRE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 4; i++) {
      v += amp * vnoise(p);
      p = p * 2.04 + vec2(1.7, 9.2);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    if (uIntensity <= 0.01) discard;
    // vUv.y = 0 at firebox floor, 1 at arch top
    vec2 uv = vUv;
    float archX = (uv.x - 0.5) * 2.0;
    float archTop = 0.96 - 0.34 * archX * archX;
    float archMask = smoothstep(archTop, archTop - 0.14, uv.y)
      * smoothstep(0.02, 0.14, uv.x)
      * smoothstep(0.98, 0.86, uv.x)
      * smoothstep(0.02, 0.12, uv.y);

    float t = uTime * 1.65;
    // Domain-warped curling flame turbulence (sharper licking organic tongues, never round candle blobs!)
    vec2 warp1 = vec2(
      fbm(vec2(uv.x * 4.5 + 0.7, uv.y * 3.8 - t * 1.05)) - 0.5,
      fbm(vec2(uv.x * 5.2 + 4.3, uv.y * 4.2 - t * 1.45)) - 0.5
    );
    vec2 q = uv + warp1 * vec2(0.24, 0.16) * smoothstep(0.06, 0.68, uv.y);

    // Tapered asymmetric wood-log tongues narrowing naturally toward curling flame tips
    float flameH = 0.42 + 0.40 * uIntensity;
    float taper = mix(1.0, 0.34, clamp(q.y / max(0.2, flameH), 0.0, 1.0));
    float l1 = exp(-pow((q.x - 0.36) / (0.115 * taper), 2.0)) * smoothstep(flameH * 0.80, 0.14, q.y);
    float l2 = exp(-pow((q.x - 0.53) / (0.145 * taper), 2.0)) * smoothstep(flameH * 1.06, 0.12, q.y);
    float l3 = exp(-pow((q.x - 0.69) / (0.105 * taper), 2.0)) * smoothstep(flameH * 0.76, 0.14, q.y);
    float l4 = exp(-pow((q.x - 0.45) / (0.095 * taper), 2.0)) * smoothstep(flameH * 0.92, 0.16, q.y);
    float baseShape = max(max(l1, l2), max(l3, l4));

    float wisps = fbm(vec2(q.x * 8.0, q.y * 7.2 - t * 2.1));
    float flame = smoothstep(0.28, 0.92, baseShape * (0.58 + 0.95 * wisps));
    // Sculpt flame cleanly above the hearth log line (uv.y > 0.14)
    flame *= smoothstep(0.08, 0.24, uv.y);

    // Warm crimson-amber ember bed glowing beneath crossed oak logs
    float ember = exp(-pow((uv.y - 0.16) / 0.075, 2.0)) * smoothstep(0.86, 0.22, abs(archX));
    float emberPulse = 0.78 + 0.22 * sin(uTime * 2.4 + uv.x * 8.5);

    vec3 deepRed = vec3(0.48, 0.04, 0.002);
    vec3 vividOrange = vec3(0.98, 0.23, 0.01);
    vec3 goldenBody = vec3(1.0, 0.58, 0.08);
    vec3 hotCore = vec3(1.0, 0.86, 0.42);

    vec3 fireCol = mix(deepRed, vividOrange, smoothstep(0.04, 0.36, flame));
    fireCol = mix(fireCol, goldenBody, smoothstep(0.36, 0.74, flame));
    fireCol = mix(fireCol, hotCore, smoothstep(0.74, 0.98, flame));

    vec3 col = fireCol * flame * (0.62 + 0.48 * uIntensity);
    col += vec3(0.68, 0.10, 0.008) * ember * emberPulse * (0.32 + 0.42 * uIntensity);
    col *= archMask;

    float alpha = clamp(max(flame * 0.92, ember * 0.52) * archMask, 0.0, 1.0);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// 3D Tree Fairy Lights & Candles soft warm incandescent point shader
const FAIRY_LIGHTS_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aWeight;
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uBrightness;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vWarmth;
  void main() {
    float slowWave = sin(uTime * (0.95 + aWeight * 0.75) + aPhase) * 0.5 + 0.5;
    float microWave = sin(uTime * 2.1 + aPhase * 2.3) * 0.5 + 0.5;
    float twinkleMod = mix(1.0, 0.42 + 0.58 * (slowWave * 0.72 + microWave * 0.28), uTwinkle);
    vAlpha = clamp(twinkleMod * uBrightness * (0.45 + 0.55 * aWeight), 0.0, 1.25);
    vWarmth = aWeight;

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float distScale = 4.2 / max(0.8, -mvPos.z);
    gl_PointSize = clamp(aSize * distScale * uPixelRatio * (0.85 + 0.28 * twinkleMod), 2.0, 26.0);
  }
`;

const FAIRY_LIGHTS_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vWarmth;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float core = exp(-r * r * 11.5);
    float halo = exp(-r * r * 3.1) * 0.42;
    vec3 warmGold = mix(vec3(1.0, 0.76, 0.36), vec3(1.0, 0.88, 0.58), vWarmth);
    vec3 col = mix(warmGold, vec3(1.0, 0.98, 0.88), core) * (core + halo) * vAlpha;
    gl_FragColor = vec4(col, (core + halo) * vAlpha);
    #include <colorspace_fragment>
  }
`;

// 3D Outdoor Falling Snow & Rising Hearth Sparks soft particle shader
const SOFT_PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  uniform float uScaleRef;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * (uScaleRef / max(0.8, -mvPos.z)) * uPixelRatio, 1.5, 18.0);
  }
`;

const SOFT_PARTICLE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float falloff = smoothstep(1.0, 0.08, r);
    float a = falloff * falloff * vAlpha * uOpacity;
    if (a < 0.005) discard;
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

// Subtle foreground hot-cocoa steam ribbon shader
const STEAM_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float sway = sin(vUv.y * 5.2 - uTime * 1.15) * 0.16 * vUv.y;
    float dx = abs((vUv.x - 0.5) - sway);
    float wisp1 = exp(-pow(dx / (0.14 + 0.18 * vUv.y), 2.0));
    float wisp2 = exp(-pow((dx - 0.09 * sin(vUv.y * 3.8 - uTime * 0.85)) / (0.12 + 0.16 * vUv.y), 2.0));
    float verticalEnv = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.28, vUv.y);
    float pulse = 0.65 + 0.35 * sin(vUv.y * 7.0 - uTime * 1.65);
    float alpha = (wisp1 * 0.55 + wisp2 * 0.45) * verticalEnv * pulse * 0.13;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(0.95, 0.88, 0.78), alpha);
    #include <colorspace_fragment>
  }
`;

interface VintageCabinSpatialSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  onAmbiencePatch?: (patch: Partial<CabinAmbienceState>) => void;
  viewPreset: CabinViewPreset;
  onSelectViewPreset?: (view: CabinViewPreset) => void;
  showHotspots?: boolean;
  isLite: boolean;
}

/**
 * Vintage Noel — Experimental Desktop Spatial 2.5D Engine (`?cabinEngine=spatial`)
 *
 * Uses a real Three.js PerspectiveCamera + Camera-Projected Depth-Displaced Meshes
 * across 6 physical room depths:
 *   Layer 0  (-10.4m): Outdoor snowy pines / aurora vista + 3D Z-occluded snowfall
 *   Layer 1  (-6.5m .. -2.35m): Continuous depth-displaced room architecture shell (inpainted behind FG/tree)
 *   Layer 1b (-4.86m): Recessed hearth fire & 3D rising sparks
 *   Layer 2  (-4.65m .. -3.38m): Separated 3D conical-relief Christmas tree + teddy + gifts + 118 3D fairy lights
 *   Layer 3b (-3.22m .. -2.84m): Separated right wooden desk chair & plaid throw
 *   Layer 3  (-3.12m .. -1.98m): Separated foreground armchair, knit blanket, side table, cocoa steam & candle
 */
export function VintageCabinSpatialScene({
  ambience,
  viewPreset,
  isLite,
}: VintageCabinSpatialSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  const ambienceRef = useRef(ambience);
  ambienceRef.current = ambience;
  const viewPresetRef = useRef(viewPreset);
  viewPresetRef.current = viewPreset;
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

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x0b0806, 1);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const getDpr = () =>
      Math.min(isLiteRef.current ? 1.25 : 2, Math.max(1, window.devicePixelRatio || 1));

    const scene = new THREE.Scene();
    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    const camera = new THREE.PerspectiveCamera(
      computeCoverFovDeg(initW / initH, SPATIAL_PRESETS[viewPresetRef.current].overscan),
      initW / initH,
      0.2,
      40
    );
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -4.75);

    renderer.setPixelRatio(getDpr());
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        texLoader.load(
          url,
          (t) => resolve(track(configureColorTexture(t, maxAniso))),
          undefined,
          reject
        );
      });

    // Runtime state refs for 60fps smooth camera damping & shader uniforms
    const pointerTarget = { nx: 0, ny: 0 };
    const pointerCurrent = { nx: 0, ny: 0 };
    const camPosCur = new THREE.Vector3(...SPATIAL_PRESETS[viewPresetRef.current].pos);
    const camLookCur = new THREE.Vector3(...SPATIAL_PRESETS[viewPresetRef.current].target);
    let overscanCur = SPATIAL_PRESETS[viewPresetRef.current].overscan;
    let auroraMixCur = ambienceRef.current.windowBackdrop === 'aurora-night' ? 1 : 0;
    let deskLampCur = ambienceRef.current.deskLampOn ? 1 : 0;

    let outdoorMat: THREE.ShaderMaterial | null = null;
    let roomMat: THREE.ShaderMaterial | null = null;
    let fireMat: THREE.ShaderMaterial | null = null;
    let treeMat: THREE.ShaderMaterial | null = null;
    let chairMat: THREE.ShaderMaterial | null = null;
    let fairyMat: THREE.ShaderMaterial | null = null;
    let candleMat: THREE.ShaderMaterial | null = null;
    let steamMat: THREE.ShaderMaterial | null = null;
    let snowMat: THREE.ShaderMaterial | null = null;
    let sparkMat: THREE.ShaderMaterial | null = null;

    // 3D Snow particle simulation buffers (strictly behind Layer 1 window mullions in Z!)
    const SNOW_COUNT = isLiteRef.current ? 90 : 180;
    const snowPositions = new Float32Array(SNOW_COUNT * 3);
    const snowSizes = new Float32Array(SNOW_COUNT);
    const snowAlphas = new Float32Array(SNOW_COUNT);
    const snowVel = new Float32Array(SNOW_COUNT * 3);
    const snowPhase = new Float32Array(SNOW_COUNT);
    let snowPosAttr: THREE.BufferAttribute | null = null;

    // 3D Hearth Spark particle buffers (inside recessed stone firebox at z ~ -4.80m)
    const SPARK_COUNT = isLiteRef.current ? 10 : 22;
    const sparkPositions = new Float32Array(SPARK_COUNT * 3);
    const sparkSizes = new Float32Array(SPARK_COUNT);
    const sparkAlphas = new Float32Array(SPARK_COUNT);
    const sparkMeta = new Float32Array(SPARK_COUNT * 4); // [age, life, baseX, drift]
    let sparkPosAttr: THREE.BufferAttribute | null = null;
    let sparkAlphaAttr: THREE.BufferAttribute | null = null;

    const resetSnowFlake = (i: number, randomY: boolean) => {
      const zDepth = 7.6 + Math.random() * 2.55; // Behind window (-5.5m) & in front of sky (-10.4m)
      const imgX = 0.785 + Math.random() * 0.235;
      const imgY = randomY ? -0.02 + Math.random() * 0.62 : -0.04 - Math.random() * 0.08;
      const [wx, wy, wz] = projectImagePointTo3D(imgX, imgY, zDepth);
      snowPositions[i * 3] = wx;
      snowPositions[i * 3 + 1] = wy;
      snowPositions[i * 3 + 2] = wz;
      const nearFactor = (10.2 - zDepth) / 2.6; // 0 far -> 1 near window
      snowSizes[i] = 2.6 + nearFactor * 4.4 + Math.random() * 1.4;
      snowAlphas[i] = 0.32 + nearFactor * 0.48;
      snowVel[i * 3] = -0.14 - Math.random() * 0.14; // Gentle winter breeze
      snowVel[i * 3 + 1] = -(0.46 + nearFactor * 0.44 + Math.random() * 0.22);
      snowVel[i * 3 + 2] = 0;
      snowPhase[i] = Math.random() * Math.PI * 2;
    };

    const resetSpark = (i: number, randomAge: boolean) => {
      const imgX = 0.244 + Math.random() * 0.062;
      const imgY = 0.675 + Math.random() * 0.032;
      const [wx, wy, wz] = projectImagePointTo3D(imgX, imgY, DEPTH_FIREBOX - 0.04);
      sparkPositions[i * 3] = wx;
      sparkPositions[i * 3 + 1] = wy;
      sparkPositions[i * 3 + 2] = wz;
      sparkSizes[i] = 2.4 + Math.random() * 2.8;
      const life = 1.1 + Math.random() * 1.3;
      sparkMeta[i * 4] = randomAge ? Math.random() * life : 0;
      sparkMeta[i * 4 + 1] = life;
      sparkMeta[i * 4 + 2] = wx;
      sparkMeta[i * 4 + 3] = (Math.random() - 0.5) * 0.16;
      sparkAlphas[i] = 0;
    };

    const buildScene = async () => {
      const manifest: SpatialManifest = await fetch('./scenes/vintage25d/spatial/spatial_manifest.json')
        .then((r) => (r.ok ? r.json() : DEFAULT_MANIFEST))
        .catch(() => DEFAULT_MANIFEST);

      const [
        moonTex,
        auroraTex,
        roomTex,
        treeTex,
        chairTex,
        deskChairTex,
        roomDepth,
        treeDepth,
        chairDepth,
      ] = await Promise.all([
        loadTex('./scenes/vintage25d/outdoor_moonlit_vista.webp'),
        loadTex('./scenes/vintage25d/outdoor_aurora_vista.webp'),
        loadTex('./scenes/vintage25d/spatial/spatial_room_bg.webp'),
        loadTex('./scenes/vintage25d/spatial/spatial_tree_fg.webp'),
        loadTex('./scenes/vintage25d/spatial/spatial_chair_fg.webp'),
        loadTex('./scenes/vintage25d/spatial/spatial_deskchair_fg.webp'),
        loadDepthSampler('./scenes/vintage25d/spatial/spatial_room_depth.png'),
        loadDepthSampler('./scenes/vintage25d/spatial/spatial_tree_depth.png'),
        loadDepthSampler('./scenes/vintage25d/spatial/spatial_chair_depth.png'),
      ]);

      if (disposed) return;

      // -----------------------------------------------------------------------
      // Layer 0 (-10.4m): Deep Outdoor Winter Vista (parallaxed behind mullions!)
      // -----------------------------------------------------------------------
      const outdoorGeo = track(
        buildProjectedDepthGeometry({
          rect: [0.74, -0.05, 1.07, 0.62],
          segX: 8,
          segY: 8,
          farZ: DEPTH_OUTDOOR,
          nearZ: DEPTH_OUTDOOR,
          sampleDepth: () => 0.5,
        })
      );
      outdoorMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: OUTDOOR_FRAG,
          uniforms: {
            uMoonTex: { value: moonTex },
            uAuroraTex: { value: auroraTex },
            uAuroraMix: { value: auroraMixCur },
            uTime: { value: 0 },
          },
          depthWrite: false,
        })
      );
      const outdoorMesh = new THREE.Mesh(outdoorGeo, outdoorMat);
      outdoorMesh.renderOrder = 0;
      scene.add(outdoorMesh);

      // Layer 0b (-7.6m .. -10.1m): True 3D Falling Winter Snow behind window mullions
      for (let i = 0; i < SNOW_COUNT; i++) resetSnowFlake(i, true);
      const snowGeo = track(new THREE.BufferGeometry());
      snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
      snowGeo.setAttribute('position', snowPosAttr);
      snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
      snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(snowAlphas, 1));
      snowMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SOFT_PARTICLE_VERT,
          fragmentShader: SOFT_PARTICLE_FRAG,
          uniforms: {
            uPixelRatio: { value: getDpr() },
            uScaleRef: { value: 8.6 },
            uColor: { value: new THREE.Color(0.84, 0.91, 1.0) },
            uOpacity: { value: ambienceRef.current.snowIntensity / 100 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const snowPoints = new THREE.Points(snowGeo, snowMat);
      snowPoints.renderOrder = 1;
      scene.add(snowPoints);

      // -----------------------------------------------------------------------
      // Layer 1 (-6.5m .. -2.35m): Continuous Depth-Displaced 3D Room Shell
      // -----------------------------------------------------------------------
      const roomGeo = track(
        buildProjectedDepthGeometry({
          rect: [0, 0, 1, 1],
          segX: isLiteRef.current ? 72 : 128,
          segY: isLiteRef.current ? 42 : 72,
          farZ: DEPTH_ROOM_FAR,
          nearZ: DEPTH_ROOM_NEAR,
          sampleDepth: roomDepth.sample,
          bleed: { left: 0.05, right: 0.05, top: 0.04, bottom: 0.05 },
        })
      );
      roomMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: ROOM_SHELL_FRAG,
          uniforms: {
            uMap: { value: roomTex },
            uFireGlow: { value: 0.6 },
            uDeskLamp: { value: deskLampCur },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const roomMesh = new THREE.Mesh(roomGeo, roomMat);
      roomMesh.renderOrder = 2;
      scene.add(roomMesh);

      // -----------------------------------------------------------------------
      // Layer 1b (-4.86m): Recessed Fireplace Volumetric GLSL Fire + 3D Sparks
      // -----------------------------------------------------------------------
      const fireGeo = track(
        buildProjectedDepthGeometry({
          rect: [0.214, 0.514, 0.326, 0.734],
          segX: 12,
          segY: 16,
          farZ: DEPTH_FIREBOX,
          nearZ: DEPTH_FIREBOX,
          sampleDepth: () => 0.5,
        })
      );
      fireMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: HEARTH_FIRE_FRAG,
          uniforms: {
            uTime: { value: 0 },
            uIntensity: { value: ambienceRef.current.fireIntensity / 100 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const fireMesh = new THREE.Mesh(fireGeo, fireMat);
      fireMesh.renderOrder = 3;
      scene.add(fireMesh);

      for (let i = 0; i < SPARK_COUNT; i++) resetSpark(i, true);
      const sparkGeo = track(new THREE.BufferGeometry());
      sparkPosAttr = new THREE.BufferAttribute(sparkPositions, 3);
      sparkAlphaAttr = new THREE.BufferAttribute(sparkAlphas, 1);
      sparkGeo.setAttribute('position', sparkPosAttr);
      sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sparkSizes, 1));
      sparkGeo.setAttribute('aAlpha', sparkAlphaAttr);
      sparkMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SOFT_PARTICLE_VERT,
          fragmentShader: SOFT_PARTICLE_FRAG,
          uniforms: {
            uPixelRatio: { value: getDpr() },
            uScaleRef: { value: 4.8 },
            uColor: { value: new THREE.Color(1.0, 0.62, 0.18) },
            uOpacity: { value: ambienceRef.current.fireIntensity / 100 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
      sparkPoints.renderOrder = 3;
      scene.add(sparkPoints);

      // -----------------------------------------------------------------------
      // Layer 2 (-4.65m .. -3.38m): Separated 3D Conical Christmas Tree + Gifts
      // -----------------------------------------------------------------------
      const treeRect = manifest.layerRects.tree;
      const treeGeo = track(
        buildProjectedDepthGeometry({
          rect: treeRect,
          segX: isLiteRef.current ? 44 : 72,
          segY: isLiteRef.current ? 56 : 96,
          farZ: DEPTH_TREE_FAR,
          nearZ: DEPTH_TREE_NEAR,
          sampleDepth: treeDepth.sample,
        })
      );
      treeMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: LAYER_FG_FRAG,
          uniforms: {
            uMap: { value: treeTex },
            uFireGlow: { value: 0.6 },
            uGrazeCenter: { value: new THREE.Vector2(0.37, 0.72) },
            uGrazeRadius: { value: new THREE.Vector2(0.16, 0.24) },
            uGrazeStrength: { value: 0.55 },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const treeMesh = new THREE.Mesh(treeGeo, treeMat);
      treeMesh.renderOrder = 4;
      scene.add(treeMesh);

      // 118 Authentic V4 Tree Fairy Lights locked onto exact 3D conical tree surface!
      const [tx0, ty0, tx1, ty1] = treeRect;
      const tw = Math.max(1e-5, tx1 - tx0);
      const th = Math.max(1e-5, ty1 - ty0);
      const bulbCount = V4_TREE_BULBS_DESKTOP.length;
      const bulbPos = new Float32Array(bulbCount * 3);
      const bulbSize = new Float32Array(bulbCount);
      const bulbPhase = new Float32Array(bulbCount);
      const bulbWeight = new Float32Array(bulbCount);
      for (let i = 0; i < bulbCount; i++) {
        const b = V4_TREE_BULBS_DESKTOP[i];
        const u = Math.max(0, Math.min(1, (b.x - tx0) / tw));
        const v = Math.max(0, Math.min(1, (b.y - ty0) / th));
        const dNorm = treeDepth.sample(u, v);
        // Sit 0.025m in front of the spruce needle mesh so every bulb stays crisp and never Z-fights
        const depthMeters = THREE.MathUtils.lerp(DEPTH_TREE_FAR, DEPTH_TREE_NEAR, dNorm) - 0.025;
        const [wx, wy, wz] = projectImagePointTo3D(b.x, b.y, depthMeters);
        bulbPos[i * 3] = wx;
        bulbPos[i * 3 + 1] = wy;
        bulbPos[i * 3 + 2] = wz;
        bulbSize[i] = 8.5 + b.r * 1650;
        bulbPhase[i] = i * 2.39996 + b.x * 13.7;
        bulbWeight[i] = b.w;
      }
      const fairyGeo = track(new THREE.BufferGeometry());
      fairyGeo.setAttribute('position', new THREE.BufferAttribute(bulbPos, 3));
      fairyGeo.setAttribute('aSize', new THREE.BufferAttribute(bulbSize, 1));
      fairyGeo.setAttribute('aPhase', new THREE.BufferAttribute(bulbPhase, 1));
      fairyGeo.setAttribute('aWeight', new THREE.BufferAttribute(bulbWeight, 1));
      fairyMat = track(
        new THREE.ShaderMaterial({
          vertexShader: FAIRY_LIGHTS_VERT,
          fragmentShader: FAIRY_LIGHTS_FRAG,
          uniforms: {
            uTime: { value: 0 },
            uTwinkle: { value: ambienceRef.current.treeLightsMode === 'twinkle' ? 1 : 0 },
            uBrightness: { value: (ambienceRef.current.treeLightBrightness / 100) * 0.78 },
            uPixelRatio: { value: getDpr() },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const fairyPoints = new THREE.Points(fairyGeo, fairyMat);
      fairyPoints.renderOrder = 5;
      scene.add(fairyPoints);

      // -----------------------------------------------------------------------
      // Layer 3b (-3.22m .. -2.84m): Separated Right Wooden Desk Chair + Throw
      // -----------------------------------------------------------------------
      const deskChairGeo = track(
        buildProjectedDepthGeometry({
          rect: manifest.layerRects.deskChair,
          segX: 20,
          segY: 28,
          farZ: DEPTH_DESKCHAIR_FAR,
          nearZ: DEPTH_DESKCHAIR_NEAR,
          sampleDepth: (_u, v) => Math.max(0, Math.min(1, v * 0.78 + 0.14)),
        })
      );
      const deskChairMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: LAYER_FG_FRAG,
          uniforms: {
            uMap: { value: deskChairTex },
            uFireGlow: { value: 0 },
            uGrazeCenter: { value: new THREE.Vector2(0.75, 0.75) },
            uGrazeRadius: { value: new THREE.Vector2(0.2, 0.2) },
            uGrazeStrength: { value: 0 },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const deskChairMesh = new THREE.Mesh(deskChairGeo, deskChairMat);
      deskChairMesh.renderOrder = 6;
      scene.add(deskChairMesh);

      // -----------------------------------------------------------------------
      // Layer 3 (-3.12m .. -1.98m): Separated Foreground Left Armchair & Cocoa
      // -----------------------------------------------------------------------
      const chairRect = manifest.layerRects.chair;
      const chairGeo = track(
        buildProjectedDepthGeometry({
          rect: chairRect,
          segX: isLiteRef.current ? 36 : 64,
          segY: isLiteRef.current ? 36 : 64,
          farZ: DEPTH_CHAIR_FAR,
          nearZ: DEPTH_CHAIR_NEAR,
          sampleDepth: chairDepth.sample,
          bleed: { left: 0.06, bottom: 0.06 },
        })
      );
      chairMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: LAYER_FG_FRAG,
          uniforms: {
            uMap: { value: chairTex },
            uFireGlow: { value: 0.6 },
            uGrazeCenter: { value: new THREE.Vector2(0.25, 0.68) },
            uGrazeRadius: { value: new THREE.Vector2(0.11, 0.21) },
            uGrazeStrength: { value: 0.78 },
          },
          transparent: true,
          depthWrite: true,
        })
      );
      const chairMesh = new THREE.Mesh(chairGeo, chairMat);
      chairMesh.renderOrder = 7;
      scene.add(chairMesh);

      // 4 Depth-Anchored V4 Candles (foreground side-table votive @ -2.01m, 3 bookcase candles @ -6.12m)
      const cCount = V4_CANDLES_DESKTOP.length;
      const cPos = new Float32Array(cCount * 3);
      const cSize = new Float32Array(cCount);
      const cPhase = new Float32Array(cCount);
      const cWeight = new Float32Array(cCount);
      for (let i = 0; i < cCount; i++) {
        const c = V4_CANDLES_DESKTOP[i];
        const isVotive = c.id === 'side-table-votive';
        const zDepth = isVotive ? DEPTH_CHAIR_NEAR + 0.03 : DEPTH_ROOM_FAR - 0.35;
        const [wx, wy, wz] = projectImagePointTo3D(c.x, c.y, zDepth);
        cPos[i * 3] = wx;
        cPos[i * 3 + 1] = wy;
        cPos[i * 3 + 2] = wz;
        cSize[i] = isVotive ? 18 : 14;
        cPhase[i] = i * 3.1 + 0.4;
        cWeight[i] = 0.85;
      }
      const candleGeo = track(new THREE.BufferGeometry());
      candleGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      candleGeo.setAttribute('aSize', new THREE.BufferAttribute(cSize, 1));
      candleGeo.setAttribute('aPhase', new THREE.BufferAttribute(cPhase, 1));
      candleGeo.setAttribute('aWeight', new THREE.BufferAttribute(cWeight, 1));
      candleMat = track(
        new THREE.ShaderMaterial({
          vertexShader: FAIRY_LIGHTS_VERT,
          fragmentShader: FAIRY_LIGHTS_FRAG,
          uniforms: {
            uTime: { value: 0 },
            uTwinkle: { value: 0.42 },
            uBrightness: { value: 0.75 },
            uPixelRatio: { value: getDpr() },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const candlePoints = new THREE.Points(candleGeo, candleMat);
      candlePoints.renderOrder = 8;
      scene.add(candlePoints);

      // Subtle rising hot-cocoa steam ribbon locked to foreground mug at z = -1.99m
      const steamGeo = track(
        buildProjectedDepthGeometry({
          rect: [
            V4_COCOA_STEAM_ORIGIN_DESKTOP.x - 0.022,
            V4_COCOA_STEAM_ORIGIN_DESKTOP.y - 0.095,
            V4_COCOA_STEAM_ORIGIN_DESKTOP.x + 0.022,
            V4_COCOA_STEAM_ORIGIN_DESKTOP.y + 0.005,
          ],
          segX: 4,
          segY: 8,
          farZ: DEPTH_CHAIR_NEAR + 0.01,
          nearZ: DEPTH_CHAIR_NEAR + 0.01,
          sampleDepth: () => 0.5,
        })
      );
      steamMat = track(
        new THREE.ShaderMaterial({
          vertexShader: COMMON_PROJ_VERT,
          fragmentShader: STEAM_FRAG,
          uniforms: {
            uTime: { value: 0 },
          },
          transparent: true,
          depthWrite: false,
        })
      );
      const steamMesh = new THREE.Mesh(steamGeo, steamMat);
      steamMesh.renderOrder = 8;
      scene.add(steamMesh);

      setReady(true);
    };

    buildScene().catch((err) => {
      console.error('[VintageCabinSpatialScene] Failed to build spatial scene:', err);
    });

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = computeCoverFovDeg(camera.aspect, overscanCur);
      camera.updateProjectionMatrix();
      if (fairyMat) fairyMat.uniforms.uPixelRatio.value = dpr;
      if (candleMat) candleMat.uniforms.uPixelRatio.value = dpr;
      if (snowMat) snowMat.uniforms.uPixelRatio.value = dpr;
      if (sparkMat) sparkMat.uniforms.uPixelRatio.value = dpr;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTarget.nx = Math.max(-1, Math.min(1, nx));
      pointerTarget.ny = Math.max(-1, Math.min(1, ny));
    };

    const onPointerLeave = () => {
      pointerTarget.nx = 0;
      pointerTarget.ny = 0;
    };

    const onVisibility = () => {
      paused = document.hidden;
    };

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReducedMotion = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
    };
    mq?.addEventListener('change', onReducedMotion);

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    let lastTime = performance.now();
    let elapsed = 0;
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let currentFps = 60;

    // Lightweight diagnostic handle for automated spatial comparison verification
    const debugHandle = {
      getReady: () => !disposed && roomMat !== null,
      getFps: () => currentFps,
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
    };
    (window as unknown as Record<string, unknown>).__vintageSpatialDebug = debugHandle;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused || disposed) {
        lastTime = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      fpsFrames++;
      if (now - fpsLast >= 600) {
        currentFps = Math.round((fpsFrames * 1000) / (now - fpsLast));
        fpsFrames = 0;
        fpsLast = now;
      }

      const amb = ambienceRef.current;
      const preset = SPATIAL_PRESETS[viewPresetRef.current];
      const allowMotion = amb.parallaxEnabled && !prefersReducedMotion;

      // Smoothly damp pointer orbit
      const ptrDamp = 1 - Math.exp(-dt * 4.8);
      const tgtNx = allowMotion ? pointerTarget.nx : 0;
      const tgtNy = allowMotion ? pointerTarget.ny : 0;
      pointerCurrent.nx += (tgtNx - pointerCurrent.nx) * ptrDamp;
      pointerCurrent.ny += (tgtNy - pointerCurrent.ny) * ptrDamp;

      // Subtle organic handheld breath when parallax is active (makes room feel alive even before moving mouse)
      const breathX = allowMotion ? Math.sin(elapsed * 0.42) * 0.022 : 0;
      const breathY = allowMotion ? Math.cos(elapsed * 0.31) * 0.011 : 0;

      // Real clamped 3D perspective camera translation (produces physical relative depth shift!)
      const orbitX = (pointerCurrent.nx * 0.27 + breathX) * preset.parallaxScale;
      const orbitY = (-pointerCurrent.ny * 0.11 + breathY) * preset.parallaxScale;

      const camDamp = 1 - Math.exp(-dt * 3.6);
      const desiredPosX = preset.pos[0] + orbitX;
      const desiredPosY = preset.pos[1] + orbitY;
      const desiredPosZ = preset.pos[2];

      camPosCur.x += (desiredPosX - camPosCur.x) * camDamp;
      camPosCur.y += (desiredPosY - camPosCur.y) * camDamp;
      camPosCur.z += (desiredPosZ - camPosCur.z) * camDamp;

      // Aim camera gently toward room focal plane (pivot orbit maximizes parallax while keeping edges locked!)
      const desiredLookX = preset.target[0] + orbitX * 0.14;
      const desiredLookY = preset.target[1] + orbitY * 0.14;
      const desiredLookZ = preset.target[2];

      camLookCur.x += (desiredLookX - camLookCur.x) * camDamp;
      camLookCur.y += (desiredLookY - camLookCur.y) * camDamp;
      camLookCur.z += (desiredLookZ - camLookCur.z) * camDamp;

      overscanCur += (preset.overscan - overscanCur) * camDamp;
      const nextFov = computeCoverFovDeg(camera.aspect, overscanCur);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      camera.position.copy(camPosCur);
      camera.lookAt(camLookCur);

      // Smooth ambience shader updates
      const targetAurora = amb.windowBackdrop === 'aurora-night' ? 1 : 0;
      auroraMixCur += (targetAurora - auroraMixCur) * Math.min(1, dt * 2.5);
      const targetLamp = amb.deskLampOn ? 1 : 0;
      deskLampCur += (targetLamp - deskLampCur) * Math.min(1, dt * 4.5);

      const fireNorm = amb.fireIntensity / 100;
      const fireFlicker =
        fireNorm *
        (0.76 +
          0.14 * Math.sin(elapsed * 4.7) +
          0.07 * Math.sin(elapsed * 8.3 + 1.4) +
          0.04 * Math.cos(elapsed * 13.1));

      if (outdoorMat) {
        outdoorMat.uniforms.uAuroraMix.value = auroraMixCur;
        outdoorMat.uniforms.uTime.value = elapsed;
      }
      if (roomMat) {
        roomMat.uniforms.uFireGlow.value = fireFlicker;
        roomMat.uniforms.uDeskLamp.value = deskLampCur;
      }
      if (fireMat) {
        fireMat.uniforms.uTime.value = elapsed;
        fireMat.uniforms.uIntensity.value = fireNorm;
      }
      if (treeMat) {
        treeMat.uniforms.uFireGlow.value = fireFlicker;
      }
      if (chairMat) {
        chairMat.uniforms.uFireGlow.value = fireFlicker;
      }
      if (fairyMat) {
        fairyMat.uniforms.uTime.value = elapsed;
        fairyMat.uniforms.uTwinkle.value =
          amb.treeLightsMode === 'twinkle' && !prefersReducedMotion ? 1 : 0;
        fairyMat.uniforms.uBrightness.value = (amb.treeLightBrightness / 100) * 0.78;
      }
      if (candleMat) {
        candleMat.uniforms.uTime.value = elapsed;
        candleMat.uniforms.uTwinkle.value = prefersReducedMotion ? 0 : 0.42;
      }
      if (steamMat) {
        steamMat.uniforms.uTime.value = elapsed;
      }

      // Advance 3D outdoor falling snow
      const snowNorm = amb.snowIntensity / 100;
      if (snowMat && snowPosAttr) {
        snowMat.uniforms.uOpacity.value = snowNorm * 0.92;
        if (snowNorm > 0.01 && !prefersReducedMotion) {
          const speedScale = 0.55 + snowNorm * 0.95;
          for (let i = 0; i < SNOW_COUNT; i++) {
            const idx = i * 3;
            snowPositions[idx] +=
              (snowVel[idx] + Math.sin(elapsed * 1.15 + snowPhase[i]) * 0.12) * dt * speedScale;
            snowPositions[idx + 1] += snowVel[idx + 1] * dt * speedScale;
            // Respawn above window sill when snowflake drops below lower window sill
            if (snowPositions[idx + 1] < -0.95) {
              resetSnowFlake(i, false);
            }
          }
          snowPosAttr.needsUpdate = true;
        }
      }

      // Advance 3D rising hearth sparks
      if (sparkMat && sparkPosAttr && sparkAlphaAttr) {
        sparkMat.uniforms.uOpacity.value = fireNorm;
        if (fireNorm > 0.02 && !prefersReducedMotion) {
          for (let i = 0; i < SPARK_COUNT; i++) {
            const m = i * 4;
            sparkMeta[m] += dt;
            const age = sparkMeta[m];
            const life = sparkMeta[m + 1];
            if (age >= life) {
              resetSpark(i, false);
              continue;
            }
            const t = age / life;
            const idx = i * 3;
            sparkPositions[idx] =
              sparkMeta[m + 2] + Math.sin(age * 4.5 + i) * 0.03 + sparkMeta[m + 3] * t;
            sparkPositions[idx + 1] += (0.28 + 0.24 * fireNorm) * dt;
            sparkAlphas[i] = Math.sin(t * Math.PI) * (0.45 + 0.55 * fireNorm);
          }
          sparkPosAttr.needsUpdate = true;
          sparkAlphaAttr.needsUpdate = true;
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener('change', onReducedMotion);
      delete (window as unknown as Record<string, unknown>).__vintageSpatialDebug;
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="relative w-full h-full overflow-hidden bg-[#0b0806] select-none"
      data-cabin-engine="spatial"
      data-spatial-ready={ready ? 'true' : 'false'}
    >
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-editorial italic text-base tracking-[0.18em] text-[#f4ebdc]/70 animate-pulse">
          Calibrating Spatial 2.5D Room...
        </div>
      )}
    </div>
  );
}
