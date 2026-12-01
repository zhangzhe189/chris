import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import type {
  CabinAmbienceState,
  CabinInteractiveTarget,
  CabinViewPreset,
  GalleryPhoto,
} from '../../types';
import { useFireAmbienceAudio } from '../../hooks/useFireAmbienceAudio';
import { createProceduralFireEngine } from './proceduralFireEngine';
import {
  CABIN_ARMCHAIR_OCCLUDER,
  CABIN_INTERACTIVE_ANCHORS,
  getAnchorById,
} from './cabinInteractiveData';

interface AnchorBulb3D {
  pos: [number, number, number];
  r: number;
  w: number;
}

interface AnchorCandle3D {
  id: string;
  pos: [number, number, number];
  scale: number;
  haloR: number;
}

interface GaussianAnchors {
  firebox: {
    planeDepthMeters: number;
    sootBackDepthMeters: number;
    cropRect: [number, number, number, number];
    boundsRect: [number, number, number, number];
  };
  window: {
    mullionDepthMeters: number;
    outdoorDepthMeters: number;
    snowDepthRange: [number, number];
    outdoorRect: [number, number, number, number];
  };
  treeBulbs3D: AnchorBulb3D[];
  candles3D: AnchorCandle3D[];
  cocoaSteam3D: { pos: [number, number, number]; depthMeters: number };
  deskLamp3D: { pos: [number, number, number]; depthMeters: number };
  hearthBounce3D: {
    stoneLeft: [number, number, number];
    stoneRight: [number, number, number];
    hearthRug: [number, number, number];
    chairRim: [number, number, number];
  };
}

interface GaussianSceneMeta {
  model: string;
  inputSize: [number, number];
  focalLengthPx: number;
  fovYDeg: number;
  numGaussians: number;
  plySizeMB?: number;
  spzSizeMB?: number;
  assetPath: string;
  zQuantilesMeters: {
    p02: number;
    p10: number;
    p25: number;
    p50: number;
    p75: number;
    p90: number;
    p98: number;
  };
  anchors?: GaussianAnchors;
}

const DEFAULT_META: GaussianSceneMeta = {
  model: 'apple/ml-sharp',
  inputSize: [1376, 768],
  focalLengthPx: 1092.633,
  fovYDeg: 38.728,
  numGaussians: 1120397,
  assetPath: './scenes/vintage25d/gaussian/cabin_v4_sharp.spz',
  zQuantilesMeters: { p02: 1.997, p10: 2.596, p25: 3.145, p50: 3.835, p75: 4.861, p90: 5.618, p98: 8.32 },
};

const ART_ASPECT = 1376 / 768;

function easeInOutQuint(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

function computeCoverFovDeg(baseFovYDeg: number, viewAspect: number, overscan: number): number {
  const refTanV = Math.tan(THREE.MathUtils.degToRad(baseFovYDeg * 0.5));
  const refTanH = refTanV * ART_ASPECT;
  const camTanV =
    viewAspect >= ART_ASPECT ? refTanH / (overscan * viewAspect) : refTanV / overscan;
  return THREE.MathUtils.radToDeg(2 * Math.atan(camTanV));
}

function projectSharpRayToThreeJS(
  imgX: number,
  imgY: number,
  depthMeters: number,
  fPx: number,
  wPx: number,
  hPx: number
): [number, number, number] {
  const cx = ((imgX * wPx - wPx * 0.5) / fPx) * depthMeters;
  const cy = ((imgY * hPx - hPx * 0.5) / fPx) * depthMeters;
  return [cx, -cy, -depthMeters];
}

function buildSharpRectPlaneGeometry(
  rect: [number, number, number, number],
  depthMeters: number,
  fPx: number,
  wPx: number,
  hPx: number
): THREE.BufferGeometry {
  const [x0, y0, x1, y1] = rect;
  const tl = projectSharpRayToThreeJS(x0, y0, depthMeters, fPx, wPx, hPx);
  const tr = projectSharpRayToThreeJS(x1, y0, depthMeters, fPx, wPx, hPx);
  const bl = projectSharpRayToThreeJS(x0, y1, depthMeters, fPx, wPx, hPx);
  const br = projectSharpRayToThreeJS(x1, y1, depthMeters, fPx, wPx, hPx);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([...tl, ...bl, ...br, ...tr]), 3)
  );
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

const SIMPLE_UV_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Layer 0 (Behind carved 3DGS window glass): Soft painterly filmic 3D Outdoor Winter Vista
// Matches original V4 master's warm nostalgic out-of-focus bokeh snow style (Classic Moonlit <-> Aurora Night)
const OUTDOOR_VISTA_FRAG = /* glsl */ `
  uniform sampler2D uAuroraTex;
  uniform float uAuroraMix;
  uniform float uTime;
  varying vec2 vUv;

  // 9-tap circular optical bokeh blur matching V4 indoor camera shallow depth-of-field
  vec3 sampleSoftVista(vec2 uv) {
    vec2 r = vec2(0.0058, 0.0044);
    vec3 acc = texture2D(uAuroraTex, uv).rgb * 0.24;
    acc += texture2D(uAuroraTex, uv + vec2( r.x,  0.0)).rgb * 0.11;
    acc += texture2D(uAuroraTex, uv + vec2(-r.x,  0.0)).rgb * 0.11;
    acc += texture2D(uAuroraTex, uv + vec2( 0.0,  r.y)).rgb * 0.11;
    acc += texture2D(uAuroraTex, uv + vec2( 0.0, -r.y)).rgb * 0.11;
    acc += texture2D(uAuroraTex, uv + vec2( r.x * 0.72,  r.y * 0.72)).rgb * 0.08;
    acc += texture2D(uAuroraTex, uv + vec2(-r.x * 0.72,  r.y * 0.72)).rgb * 0.08;
    acc += texture2D(uAuroraTex, uv + vec2( r.x * 0.72, -r.y * 0.72)).rgb * 0.08;
    acc += texture2D(uAuroraTex, uv + vec2(-r.x * 0.72, -r.y * 0.72)).rgb * 0.08;
    return acc;
  }

  void main() {
    vec3 softTex = sampleSoftVista(vUv);

    // Derive a 100% mullion-free Classic Moonlit winter vista in linear space by pulling emerald-teal
    // aurora bands smoothly back into painterly midnight-indigo while keeping moon, stars, pines & chalet soft.
    float skyMask = smoothstep(0.32, 0.56, vUv.y);
    float moonStarKeep = smoothstep(0.36, 0.68, min(softTex.r, min(softTex.g, softTex.b)));
    float tealLinear = max(0.0, softTex.g - max(softTex.r * 1.05, softTex.b * 0.56));
    float auroraBand = smoothstep(0.0008, 0.015, tealLinear) * skyMask;
    float skyLum = dot(softTex, vec3(0.28, 0.22, 0.50));
    vec3 cleanIndigo = vec3(skyLum * 0.28, skyLum * 0.44, skyLum * 1.00);
    vec3 moonCol = mix(softTex, cleanIndigo, auroraBand * (1.0 - moonStarKeep) * 0.98);
    float upperSky = smoothstep(0.42, 0.68, vUv.y) * (1.0 - moonStarKeep);
    moonCol.g = mix(moonCol.g, min(moonCol.g, moonCol.b * 0.54 + moonCol.r * 0.14), upperSky * 0.96);

    vec3 col = mix(moonCol, softTex, uAuroraMix);

    if (uAuroraMix > 0.01) {
      float wave = sin(vUv.x * 8.5 + uTime * 0.28 + sin(vUv.y * 5.0 - uTime * 0.18)) * 0.5 + 0.5;
      float ribbon = smoothstep(0.22, 0.92, wave) * smoothstep(0.32, 0.88, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
      vec3 veil = mix(vec3(0.05, 0.28, 0.24), vec3(0.08, 0.20, 0.36), vUv.x);
      col += veil * ribbon * uAuroraMix * 0.14;
    }

    // Painterly V4 vintage filmic toning: gently lift deep navy blacks, soften crisp HDR snow peaks,
    // slightly mute saturation, and kiss lower-left glass pane with subtle warm brass-lamp reflection!
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(lum), col, 0.84);
    col = col / (1.0 + col * 0.38);
    col = mix(col, vec3(0.014, 0.024, 0.044), 0.12);
    float lampVeil = smoothstep(0.68, 0.0, length(vUv - vec2(0.16, 0.18)));
    col += vec3(0.028, 0.017, 0.008) * lampVeil;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// Layer 0b (Behind carved 3DGS firebox cavity): Velvety soot-charred antique hearth masonry (linear color space!)
const SOOT_FIREBRICK_FRAG = /* glsl */ `
  uniform float uFireGlow;
  varying vec2 vUv;
  void main() {
    // Subtle weathered antique firebrick courses, heavily veiled by chimney soot
    vec2 brick = vec2(vUv.x * 5.8, vUv.y * 11.2);
    float row = floor(brick.y);
    brick.x += mod(row, 2.0) * 0.5;
    vec2 f = abs(fract(brick) - 0.5);
    float mortar = smoothstep(0.41, 0.48, max(f.x, f.y));
    float bVar = fract(sin(dot(vec2(floor(brick.x), row), vec2(12.9898, 78.233))) * 43758.5453);

    // Organic soot darkening toward the upper flue arch and side jamb edges (seamless blend with 3DGS stone!)
    float archShadow = smoothstep(0.96, 0.28, vUv.y) * smoothstep(0.02, 0.24, vUv.x) * smoothstep(0.98, 0.76, vUv.x);
    float sootNoise = 0.72 + 0.28 * sin(vUv.x * 13.0 + vUv.y * 7.0) * cos(vUv.y * 11.0 - vUv.x * 5.0);

    // Warm fire-lit hearth glow concentrated low and central right behind the oak flames
    float bottomWarm = exp(-pow(max(0.0, vUv.y - 0.14) / 0.36, 1.75));
    float centerGlow = exp(-pow((vUv.x - 0.50) / 0.34, 2.0));
    float emberAmb = bottomWarm * (0.30 + 0.70 * centerGlow) * archShadow * (0.28 + 0.92 * uFireGlow);

    // True linear values (before sRGB colorspace_fragment): deep charred charcoal + warm amber bounce
    vec3 sootBase = vec3(0.0038, 0.0020, 0.0013) * (0.65 + 0.35 * sootNoise);
    vec3 warmBrick = vec3(0.088, 0.024, 0.0048) * emberAmb * (0.86 + 0.24 * bVar);
    vec3 col = sootBase + warmBrick;
    // Mortar lines appear softly ONLY where firelight illuminates the backwall
    col *= (1.0 - mortar * (0.14 + 0.24 * emberAmb));
    gl_FragColor = vec4(clamp(col, 0.0015, 0.16), 1.0);
    #include <colorspace_fragment>
  }
`;

// 3D Tree Fairy Lights & Depth-Anchored Candles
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
    float distScale = 3.8 / max(0.7, -mvPos.z);
    gl_PointSize = clamp(aSize * distScale * uPixelRatio * (0.86 + 0.26 * twinkleMod), 2.0, 26.0);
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
    float halo = exp(-r * r * 3.0) * 0.44;
    vec3 warmGold = mix(vec3(1.0, 0.75, 0.34), vec3(1.0, 0.88, 0.58), vWarmth);
    vec3 col = mix(warmGold, vec3(1.0, 0.98, 0.88), core) * (core + halo) * vAlpha;
    gl_FragColor = vec4(col, (core + halo) * vAlpha);
    #include <colorspace_fragment>
  }
`;

// Soft additive glow sprites (coupled warm firelight bounce onto stone/rug/armchair + warm desk lamp pool)
const RADIAL_GLOW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float w = exp(-r2 * 3.2) * (1.0 - r2);
    float a = w * uOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

// Localized desk lamp dimming vignette (only visible when user toggles desk lamp OFF)
const LAMP_DIM_FRAG = /* glsl */ `
  uniform float uDimStrength;
  varying vec2 vUv;
  void main() {
    if (uDimStrength <= 0.005) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float w = exp(-r2 * 2.4) * (1.0 - r2);
    gl_FragColor = vec4(0.02, 0.015, 0.012, w * uDimStrength * 0.58);
  }
`;

// 3D Outdoor Falling Snow & Warm Dust Motes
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

// Foreground Hot Cocoa Curling Steam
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
    float alpha = (wisp1 * 0.55 + wisp2 * 0.45) * verticalEnv * pulse * 0.14;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(0.96, 0.89, 0.79), alpha);
    #include <colorspace_fragment>
  }
`;

interface GaussianPresetSpec {
  posFrac: [number, number, number];
  targetFrac: [number, number, number];
  overscan: number;
  parallaxScale: number;
}

const GAUSSIAN_PRESETS: Record<CabinViewPreset, GaussianPresetSpec> = {
  overview: {
    posFrac: [0.0, 0.0, 0.0],
    targetFrac: [0.0, 0.0, -1.0],
    overscan: 1.05,
    parallaxScale: 1.0,
  },
  tree: {
    posFrac: [0.04, 0.01, -0.32],
    targetFrac: [0.04, 0.02, -0.95],
    overscan: 1.04,
    parallaxScale: 0.65,
  },
  fireplace: {
    posFrac: [-0.04, -0.02, -0.26],
    targetFrac: [-0.20, -0.05, -0.98],
    overscan: 1.08,
    parallaxScale: 0.55,
  },
  memories: {
    posFrac: [0.11, 0.01, -0.28],
    targetFrac: [0.22, 0.01, -0.98],
    overscan: 1.08,
    parallaxScale: 0.55,
  },
};

interface VintageCabinGaussianSceneProps {
  photos: GalleryPhoto[];
  ambience: CabinAmbienceState;
  onAmbiencePatch?: (patch: Partial<CabinAmbienceState>) => void;
  viewPreset: CabinViewPreset;
  onSelectViewPreset?: (view: CabinViewPreset) => void;
  resetViewNonce?: number;
  showHotspots?: boolean;
  onTriggerInteractiveTarget?: (target: CabinInteractiveTarget) => void;
  activeInteractionTarget?: CabinInteractiveTarget | null;
  interactionLocked?: boolean;
  isLite: boolean;
}

/**
 * Vintage Noel — Integrated Apple SHARP 3D Gaussian Splatting Cabin (Desktop Default)
 *
 * Combines Apple SHARP's continuous metric 3DGS room reconstruction (`@sparkjsdev/spark`) with
 * ALL Phase 1/2 dynamic atmosphere & immersive 3D object interaction modules:
 *  - renderOrder 0: Painterly Outdoor Winter Vista (`Classic Moonlit` <-> `Aurora Night` + bokeh)
 *                   & recessed dark soot firebrick hearth backing behind carved 3DGS openings
 *  - renderOrder 1: 3D Multi-Depth Falling Snow behind 3DGS window mullions & curtain +
 *                   Original Procedural 3-Octave FBM Wood Fire + Embers + Sparks
 *                   naturally occluded by 3DGS stone arch, charred oak logs & leather armchair!
 *  - renderOrder 2: SparkRenderer (1.11M Apple SHARP 3D Gaussians with carved window & firebox)
 *  - renderOrder 3: 118 3D-anchored V4 fairy lights, 4 swaying candle flames, foreground hot cocoa
 *                   steam, live fire-coupled warm stone/rug/armchair light bounce, desk lamp
 *                   pool/dimming toggle, warm dust motes, and subtle 3D object hover auras
 *  - 3D Proxy Colliders + Armchair Occluder: exact Apple SHARP metric Raycaster for Gifts,
 *                   Stockings, Desk Letter, Memory Frame, and Tree Topper Star!
 */
export function VintageCabinGaussianScene({
  ambience,
  viewPreset,
  resetViewNonce = 0,
  showHotspots = false,
  onTriggerInteractiveTarget,
  activeInteractionTarget = null,
  interactionLocked = false,
  isLite,
}: VintageCabinGaussianSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pinRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<CabinInteractiveTarget | null>(null);

  const ambienceRef = useRef(ambience);
  ambienceRef.current = ambience;
  const viewPresetRef = useRef(viewPreset);
  viewPresetRef.current = viewPreset;
  const resetNonceRef = useRef(resetViewNonce);
  resetNonceRef.current = resetViewNonce;
  const showHotspotsRef = useRef(showHotspots);
  showHotspotsRef.current = showHotspots;
  const onTriggerRef = useRef(onTriggerInteractiveTarget);
  onTriggerRef.current = onTriggerInteractiveTarget;
  const activeTargetRef = useRef<CabinInteractiveTarget | null>(activeInteractionTarget);
  activeTargetRef.current = activeInteractionTarget;
  const interactionLockedRef = useRef(interactionLocked);
  interactionLockedRef.current = interactionLocked;
  const isLiteRef = useRef(isLite);
  isLiteRef.current = isLite;

  // Independent wood-burning crackling audio synced to Ambience controls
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
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x0b0806, 1);

    const getDpr = () =>
      Math.min(isLiteRef.current ? 1.2 : 1.5, Math.max(1, window.devicePixelRatio || 1));

    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      computeCoverFovDeg(DEFAULT_META.fovYDeg, initW / initH, GAUSSIAN_PRESETS.overview.overscan),
      initW / initH,
      0.05,
      100
    );
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -3.835);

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

    const spark = new SparkRenderer({ renderer });
    spark.renderOrder = 2;
    scene.add(spark);

    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture>((resolve, reject) => {
        texLoader.load(
          url,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.minFilter = THREE.LinearFilter;
            t.magFilter = THREE.LinearFilter;
            t.wrapS = THREE.ClampToEdgeWrapping;
            t.wrapT = THREE.ClampToEdgeWrapping;
            resolve(track(t));
          },
          undefined,
          reject
        );
      });

    // Original Phase 2 procedural wood-burning fireplace engine (replaces video fire!)
    const procFire = createProceduralFireEngine(isLiteRef.current);
    const fireCanvasTex = track(new THREE.CanvasTexture(procFire.canvas));
    fireCanvasTex.colorSpace = THREE.SRGBColorSpace;
    fireCanvasTex.minFilter = THREE.LinearFilter;
    fireCanvasTex.magFilter = THREE.LinearFilter;
    fireCanvasTex.generateMipmaps = false;

    let splatMesh: SplatMesh | null = null;
    let sceneMeta: GaussianSceneMeta = DEFAULT_META;
    let sceneDepthZ0 = DEFAULT_META.zQuantilesMeters.p50;
    let isLoaded = false;

    // Dynamic shader material refs updated per frame
    let outdoorMat: THREE.ShaderMaterial | null = null;
    let sootMat: THREE.ShaderMaterial | null = null;
    let fairyMat: THREE.ShaderMaterial | null = null;
    let candleMat: THREE.ShaderMaterial | null = null;
    let steamMat: THREE.ShaderMaterial | null = null;
    let snowMat: THREE.ShaderMaterial | null = null;
    let dustMat: THREE.ShaderMaterial | null = null;
    let lampGlowMat: THREE.ShaderMaterial | null = null;
    let lampDimMat: THREE.ShaderMaterial | null = null;
    const bounceMats: Array<{ mat: THREE.ShaderMaterial; baseOpacity: number }> = [];

    // 3D Snow particle buffers (strictly behind 3DGS wooden window mullions!)
    const SNOW_COUNT = isLiteRef.current ? 90 : 210;
    const snowPos = new Float32Array(SNOW_COUNT * 3);
    const snowSizes = new Float32Array(SNOW_COUNT);
    const snowAlphas = new Float32Array(SNOW_COUNT);
    const snowVel = new Float32Array(SNOW_COUNT * 3);
    const snowPhase = new Float32Array(SNOW_COUNT);
    let snowPosAttr: THREE.BufferAttribute | null = null;
    let snowDepthMin = 5.4;
    let snowDepthMax = 8.4;

    // Ultra-sparse 3D Warm Dust Motes drifting softly in hearth & desk lamp shafts
    const DUST_COUNT = isLiteRef.current ? 12 : 24;
    const dustPos = new Float32Array(DUST_COUNT * 3);
    const dustSizes = new Float32Array(DUST_COUNT);
    const dustAlphas = new Float32Array(DUST_COUNT);
    const dustMeta = new Float32Array(DUST_COUNT * 4); // [baseX, baseY, baseZ, phase]
    let dustPosAttr: THREE.BufferAttribute | null = null;

    const resetSnowFlake = (i: number, randomY: boolean, fPx: number, wPx: number, hPx: number) => {
      const zDepth = snowDepthMin + Math.random() * Math.max(0.5, snowDepthMax - snowDepthMin);
      const imgX = 0.785 + Math.random() * 0.285;
      const imgY = randomY ? -0.02 + Math.random() * 0.62 : -0.04 - Math.random() * 0.08;
      const [wx, wy, wz] = projectSharpRayToThreeJS(imgX, imgY, zDepth, fPx, wPx, hPx);
      snowPos[i * 3] = wx;
      snowPos[i * 3 + 1] = wy;
      snowPos[i * 3 + 2] = wz;
      const nearFactor = 1 - (zDepth - snowDepthMin) / Math.max(0.5, snowDepthMax - snowDepthMin);
      snowSizes[i] = 3.2 + nearFactor * 5.0 + Math.random() * 1.6;
      snowAlphas[i] = 0.42 + nearFactor * 0.52;
      snowVel[i * 3] = -0.11 - Math.random() * 0.12;
      snowVel[i * 3 + 1] = -(0.36 + nearFactor * 0.38 + Math.random() * 0.18);
      snowVel[i * 3 + 2] = 0;
      snowPhase[i] = Math.random() * Math.PI * 2;
    };

    // Camera transition + free orbit/truck/dolly state
    let activePreset: CabinViewPreset = viewPresetRef.current;
    let lastResetNonce = resetNonceRef.current;
    let transProgress = 1.0;
    const TRANS_DURATION = 1.25;

    const basePosStart = new THREE.Vector3(0, 0, 0);
    const basePosCur = new THREE.Vector3(0, 0, 0);
    const basePosEnd = new THREE.Vector3(0, 0, 0);
    const baseLookStart = new THREE.Vector3(0, 0, -sceneDepthZ0);
    const baseLookCur = new THREE.Vector3(0, 0, -sceneDepthZ0);
    const baseLookEnd = new THREE.Vector3(0, 0, -sceneDepthZ0);
    let overscanStart = GAUSSIAN_PRESETS[activePreset].overscan;
    let overscanCur = overscanStart;
    let overscanEnd = overscanStart;
    let parallaxScaleCur = GAUSSIAN_PRESETS[activePreset].parallaxScale;

    const applyPresetTargets = (presetId: CabinViewPreset, instant: boolean) => {
      const p = GAUSSIAN_PRESETS[presetId];
      const z0 = sceneDepthZ0;
      basePosStart.copy(basePosCur);
      baseLookStart.copy(baseLookCur);
      overscanStart = overscanCur;
      basePosEnd.set(p.posFrac[0] * z0, p.posFrac[1] * z0, p.posFrac[2] * z0);
      baseLookEnd.set(p.targetFrac[0] * z0, p.targetFrac[1] * z0, p.targetFrac[2] * z0);
      overscanEnd = p.overscan;
      if (instant) {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
        transProgress = 1.0;
      } else {
        transProgress = 0.0;
      }
    };

    const pointerTarget = { nx: 0, ny: 0 };
    const pointerCurrent = { nx: 0, ny: 0 };
    const freeTarget = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    const freeCurrent = { yaw: 0, pitch: 0, truckX: 0, truckY: 0, dolly: 0 };
    let isDragging = false;
    let dragMode: 'orbit' | 'pan' = 'orbit';
    let lastDragX = 0;
    let lastDragY = 0;
    let auroraMixCur = ambienceRef.current.windowBackdrop === 'aurora-night' ? 1 : 0;
    let deskLampCur = ambienceRef.current.deskLampOn ? 1 : 0;

    const resetFreeControls = () => {
      freeTarget.yaw = 0;
      freeTarget.pitch = 0;
      freeTarget.truckX = 0;
      freeTarget.truckY = 0;
      freeTarget.dolly = 0;
    };

    const loadGaussianScene = async () => {
      try {
        const [meta, auroraTex] = await Promise.all([
          fetch('./scenes/vintage25d/gaussian/gaussian_meta.json')
            .then((r) => (r.ok ? r.json() : DEFAULT_META))
            .catch(() => DEFAULT_META) as Promise<GaussianSceneMeta>,
          loadTex('./scenes/vintage25d/outdoor_aurora_vista.webp'),
        ]);

        if (disposed) return;
        sceneMeta = meta;
        sceneDepthZ0 = Math.max(1.8, Math.min(8.5, meta.zQuantilesMeters?.p50 || 3.835));
        applyPresetTargets(activePreset, true);

        const fPx = meta.focalLengthPx || 1092.633;
        const [wPx, hPx] = meta.inputSize || [1376, 768];
        const anchors = meta.anchors;

        // ---------------------------------------------------------------------
        // PASS 0 (renderOrder 0): Outdoor Winter Vista & Recessed Firebox Soot
        // ---------------------------------------------------------------------
        const outDepth = anchors?.window.outdoorDepthMeters ?? 9.2;
        const rawOutRect = anchors?.window.outdoorRect ?? [0.74, -0.05, 1.07, 0.62];
        const outRect: [number, number, number, number] = [
          rawOutRect[0],
          rawOutRect[1] - 0.01,
          Math.max(rawOutRect[2], 1.15),
          rawOutRect[3],
        ];
        const outdoorGeo = track(buildSharpRectPlaneGeometry(outRect, outDepth, fPx, wPx, hPx));
        outdoorMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SIMPLE_UV_VERT,
            fragmentShader: OUTDOOR_VISTA_FRAG,
            uniforms: {
              uAuroraTex: { value: auroraTex },
              uAuroraMix: { value: auroraMixCur },
              uTime: { value: 0 },
            },
            depthTest: false,
            depthWrite: false,
          })
        );
        const outdoorMesh = new THREE.Mesh(outdoorGeo, outdoorMat);
        outdoorMesh.renderOrder = 0;
        scene.add(outdoorMesh);

        // Dark soot firebrick cavity behind the procedural fire (widened slightly so no straight plane edge ever shows!)
        const sootDepth = anchors?.firebox.sootBackDepthMeters ?? 5.15;
        const fireCropRect = anchors?.firebox.cropRect ?? [0.205, 0.495, 0.34, 0.745];
        const sootRect: [number, number, number, number] = [
          fireCropRect[0] - 0.025,
          fireCropRect[1] - 0.015,
          fireCropRect[2] + 0.025,
          fireCropRect[3] + 0.015,
        ];
        const sootGeo = track(buildSharpRectPlaneGeometry(sootRect, sootDepth, fPx, wPx, hPx));
        sootMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SIMPLE_UV_VERT,
            fragmentShader: SOOT_FIREBRICK_FRAG,
            uniforms: { uFireGlow: { value: 0.62 } },
            depthTest: false,
            depthWrite: false,
          })
        );
        const sootMesh = new THREE.Mesh(sootGeo, sootMat);
        sootMesh.renderOrder = 0;
        scene.add(sootMesh);

        // ---------------------------------------------------------------------
        // PASS 1 (renderOrder 1): 3D Outdoor Falling Snow + Original Procedural Fire
        // Both render strictly BEHIND SparkRenderer (renderOrder 2) so 3DGS mullions,
        // curtain, stone fireplace arch, charred oak logs & leather armchair naturally occlude them!
        // ---------------------------------------------------------------------
        snowDepthMin = anchors?.window.snowDepthRange[0] ?? 5.4;
        snowDepthMax = anchors?.window.snowDepthRange[1] ?? 8.4;
        for (let i = 0; i < SNOW_COUNT; i++) {
          resetSnowFlake(i, true, fPx, wPx, hPx);
        }
        const snowGeo = track(new THREE.BufferGeometry());
        snowPosAttr = new THREE.BufferAttribute(snowPos, 3);
        snowGeo.setAttribute('position', snowPosAttr);
        snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
        snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(snowAlphas, 1));
        snowMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SOFT_PARTICLE_VERT,
            fragmentShader: SOFT_PARTICLE_FRAG,
            uniforms: {
              uPixelRatio: { value: getDpr() },
              uScaleRef: { value: 6.8 },
              uColor: { value: new THREE.Color(0.84, 0.91, 1.0) },
              uOpacity: { value: ambienceRef.current.snowIntensity / 100 },
            },
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const snowPoints = new THREE.Points(snowGeo, snowMat);
        snowPoints.renderOrder = 1;
        scene.add(snowPoints);

        // Original Phase 2 Procedural Wood-Fire CanvasTexture recessed cleanly inside firebox cavity!
        const firePlaneDepth = anchors?.firebox.planeDepthMeters ?? 4.78;
        const fireGeo = track(buildSharpRectPlaneGeometry(fireCropRect, firePlaneDepth, fPx, wPx, hPx));
        const fireMat = track(
          new THREE.MeshBasicMaterial({
            map: fireCanvasTex,
            transparent: true,
            depthTest: false,
            depthWrite: false,
          })
        );
        const fireMesh = new THREE.Mesh(fireGeo, fireMat);
        fireMesh.renderOrder = 1;
        scene.add(fireMesh);

        // ---------------------------------------------------------------------
        // PASS 2 (renderOrder 2): Apple SHARP 3DGS SplatMesh (with carved window & firebox)
        // ---------------------------------------------------------------------
        const assetUrl = meta.assetPath || './scenes/vintage25d/gaussian/cabin_v4_sharp.spz';
        const mesh = new SplatMesh({ url: assetUrl });
        mesh.quaternion.set(1, 0, 0, 0);
        scene.add(mesh);
        splatMesh = mesh;
        await mesh.initialized;
        if (disposed) return;

        // ---------------------------------------------------------------------
        // PASS 3 (renderOrder 3): Exact 3D-Anchored Living Atmosphere Details
        // ---------------------------------------------------------------------
        // 3A. 118 Authentic V4 Tree Fairy Lights locked onto exact Apple SHARP 3D spruce branches!
        if (anchors?.treeBulbs3D && anchors.treeBulbs3D.length > 0) {
          const nB = anchors.treeBulbs3D.length;
          const bPos = new Float32Array(nB * 3);
          const bSize = new Float32Array(nB);
          const bPhase = new Float32Array(nB);
          const bWeight = new Float32Array(nB);
          for (let i = 0; i < nB; i++) {
            const b = anchors.treeBulbs3D[i];
            bPos[i * 3] = b.pos[0];
            bPos[i * 3 + 1] = b.pos[1];
            bPos[i * 3 + 2] = b.pos[2];
            bSize[i] = 8.4 + b.r * 1600;
            bPhase[i] = i * 2.39996 + b.pos[0] * 11.3;
            bWeight[i] = b.w;
          }
          const fairyGeo = track(new THREE.BufferGeometry());
          fairyGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
          fairyGeo.setAttribute('aSize', new THREE.BufferAttribute(bSize, 1));
          fairyGeo.setAttribute('aPhase', new THREE.BufferAttribute(bPhase, 1));
          fairyGeo.setAttribute('aWeight', new THREE.BufferAttribute(bWeight, 1));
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
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const fairyPoints = new THREE.Points(fairyGeo, fairyMat);
          fairyPoints.renderOrder = 3;
          scene.add(fairyPoints);
        }

        // 3B. 4 Depth-Anchored Swaying Candle Flames (foreground votive + 3 bookcase candles)
        if (anchors?.candles3D && anchors.candles3D.length > 0) {
          const nC = anchors.candles3D.length;
          const cPos = new Float32Array(nC * 3);
          const cSize = new Float32Array(nC);
          const cPhase = new Float32Array(nC);
          const cWeight = new Float32Array(nC);
          for (let i = 0; i < nC; i++) {
            const c = anchors.candles3D[i];
            cPos[i * 3] = c.pos[0];
            cPos[i * 3 + 1] = c.pos[1];
            cPos[i * 3 + 2] = c.pos[2];
            cSize[i] = c.id === 'side-table-votive' ? 17 : 14;
            cPhase[i] = i * 3.1 + 0.4;
            cWeight[i] = 0.86;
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
                uTwinkle: { value: 0.44 },
                uBrightness: { value: 0.74 },
                uPixelRatio: { value: getDpr() },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const candlePoints = new THREE.Points(candleGeo, candleMat);
          candlePoints.renderOrder = 3;
          scene.add(candlePoints);
        }

        // 3C. Foreground Hot Cocoa Rising Steam Ribbon locked to exact 3D mug rim!
        const cocoaZ = anchors?.cocoaSteam3D.depthMeters ?? 2.07;
        const steamGeo = track(
          buildSharpRectPlaneGeometry([0.108, 0.688, 0.155, 0.788], Math.max(1.2, cocoaZ - 0.03), fPx, wPx, hPx)
        );
        steamMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SIMPLE_UV_VERT,
            fragmentShader: STEAM_FRAG,
            uniforms: { uTime: { value: 0 } },
            transparent: true,
            depthTest: false,
            depthWrite: false,
          })
        );
        const steamMesh = new THREE.Mesh(steamGeo, steamMat);
        steamMesh.renderOrder = 3;
        scene.add(steamMesh);

        // 3D. Live Fire-Coupled Warm Light Bounce Sprites (fireplace stone, hearth rug, armchair leather)
        if (anchors?.hearthBounce3D) {
          const addBounceQuad = (
            pos: [number, number, number],
            w: number,
            h: number,
            col: THREE.Color,
            baseOpacity: number
          ) => {
            const g = track(new THREE.PlaneGeometry(w, h));
            const m = track(
              new THREE.ShaderMaterial({
                vertexShader: SIMPLE_UV_VERT,
                fragmentShader: RADIAL_GLOW_FRAG,
                uniforms: {
                  uColor: { value: col },
                  uOpacity: { value: baseOpacity },
                },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              })
            );
            const q = new THREE.Mesh(g, m);
            q.position.set(...pos);
            q.renderOrder = 3;
            scene.add(q);
            bounceMats.push({ mat: m, baseOpacity });
          };
          const hb = anchors.hearthBounce3D;
          addBounceQuad(hb.stoneLeft, 0.85, 1.15, new THREE.Color(1.0, 0.44, 0.12), 0.11);
          addBounceQuad(hb.stoneRight, 0.95, 1.25, new THREE.Color(1.0, 0.46, 0.13), 0.12);
          addBounceQuad(hb.hearthRug, 1.45, 0.78, new THREE.Color(1.0, 0.42, 0.11), 0.11);
          addBounceQuad(hb.chairRim, 0.72, 0.95, new THREE.Color(1.0, 0.48, 0.15), 0.09);
        }

        // 3E. Study Desk Brass Lamp Warm Pool & Off-State Localized Dimming
        if (anchors?.deskLamp3D) {
          const lp = anchors.deskLamp3D.pos;
          const lampGlowGeo = track(new THREE.PlaneGeometry(1.15, 1.15));
          lampGlowMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: RADIAL_GLOW_FRAG,
              uniforms: {
                uColor: { value: new THREE.Color(1.0, 0.72, 0.32) },
                uOpacity: { value: 0.14 },
              },
              transparent: true,
              depthTest: false,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          );
          const lampGlowMesh = new THREE.Mesh(lampGlowGeo, lampGlowMat);
          lampGlowMesh.position.set(lp[0], lp[1], lp[2] + 0.05);
          lampGlowMesh.renderOrder = 3;
          scene.add(lampGlowMesh);

          const lampDimGeo = track(new THREE.PlaneGeometry(1.75, 1.65));
          lampDimMat = track(
            new THREE.ShaderMaterial({
              vertexShader: SIMPLE_UV_VERT,
              fragmentShader: LAMP_DIM_FRAG,
              uniforms: { uDimStrength: { value: 1 - deskLampCur } },
              transparent: true,
              depthTest: false,
              depthWrite: false,
            })
          );
          const lampDimMesh = new THREE.Mesh(lampDimGeo, lampDimMat);
          lampDimMesh.position.set(lp[0] + 0.08, lp[1] - 0.06, lp[2] + 0.04);
          lampDimMesh.renderOrder = 3;
          scene.add(lampDimMesh);
        }

        // 3F. Ultra-Sparse Floating Warm Dust Motes in Hearth & Lamp Light Shafts
        for (let i = 0; i < DUST_COUNT; i++) {
          const inLamp = i % 3 === 0;
          const imgX = inLamp ? 0.72 + Math.random() * 0.18 : 0.18 + Math.random() * 0.24;
          const imgY = inLamp ? 0.36 + Math.random() * 0.24 : 0.44 + Math.random() * 0.32;
          const zD = inLamp ? 3.1 + Math.random() * 0.9 : 2.6 + Math.random() * 1.4;
          const [wx, wy, wz] = projectSharpRayToThreeJS(imgX, imgY, zD, fPx, wPx, hPx);
          dustMeta[i * 4] = wx;
          dustMeta[i * 4 + 1] = wy;
          dustMeta[i * 4 + 2] = wz;
          dustMeta[i * 4 + 3] = Math.random() * Math.PI * 2;
          dustPos[i * 3] = wx;
          dustPos[i * 3 + 1] = wy;
          dustPos[i * 3 + 2] = wz;
          dustSizes[i] = 2.0 + Math.random() * 2.2;
          dustAlphas[i] = 0.2 + Math.random() * 0.28;
        }
        const dustGeo = track(new THREE.BufferGeometry());
        dustPosAttr = new THREE.BufferAttribute(dustPos, 3);
        dustGeo.setAttribute('position', dustPosAttr);
        dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
        dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dustAlphas, 1));
        dustMat = track(
          new THREE.ShaderMaterial({
            vertexShader: SOFT_PARTICLE_VERT,
            fragmentShader: SOFT_PARTICLE_FRAG,
            uniforms: {
              uPixelRatio: { value: getDpr() },
              uScaleRef: { value: 3.5 },
              uColor: { value: new THREE.Color(1.0, 0.85, 0.56) },
              uOpacity: { value: 0.48 },
            },
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        const dustPoints = new THREE.Points(dustGeo, dustMat);
        dustPoints.renderOrder = 3;
        scene.add(dustPoints);

        // Prime initial procedural fire frame immediately
        procFire.update(0.016, ambienceRef.current.fireIntensity, prefersReducedMotion);
        fireCanvasTex.needsUpdate = true;

        isLoaded = true;
        setReady(true);
      } catch (err) {
        if (!disposed) {
          console.error('[VintageCabinGaussianScene] Failed to load integrated 3DGS scene:', err);
          setLoadError('无法加载 Apple SHARP 3DGS 场景');
        }
      }
    };

    loadGaussianScene();

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur);
      camera.updateProjectionMatrix();
      if (fairyMat) fairyMat.uniforms.uPixelRatio.value = dpr;
      if (candleMat) candleMat.uniforms.uPixelRatio.value = dpr;
      if (snowMat) snowMat.uniforms.uPixelRatio.value = dpr;
      if (dustMat) dustMat.uniforms.uPixelRatio.value = dpr;
    };

    // ---------------------------------------------------------------------
    // PHASE 2: Invisible 3D Proxy Colliders + Armchair Occluder + Subtle Warm Hover Auras
    // Anchored directly into Apple SHARP's metric 3D space so clicks & pins track every orbit/dolly!
    // ---------------------------------------------------------------------
    const proxyMat = track(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      })
    );
    const armchairOccGeo = track(new THREE.BoxGeometry(...CABIN_ARMCHAIR_OCCLUDER.size3));
    const armchairOccMesh = new THREE.Mesh(armchairOccGeo, proxyMat);
    armchairOccMesh.position.set(...CABIN_ARMCHAIR_OCCLUDER.pos3);
    armchairOccMesh.userData = { occluder: true };
    scene.add(armchairOccMesh);

    const colliderMeshes: THREE.Mesh[] = [];
    const hoverAuraMap = new Map<
      CabinInteractiveTarget,
      { mat: THREE.ShaderMaterial; mesh: THREE.Mesh; currentOpacity: number }
    >();

    for (const anchor of CABIN_INTERACTIVE_ANCHORS) {
      const boxGeo = track(new THREE.BoxGeometry(...anchor.size3));
      const boxMesh = new THREE.Mesh(boxGeo, proxyMat);
      boxMesh.position.set(...anchor.pos3);
      boxMesh.userData = { targetId: anchor.id };
      scene.add(boxMesh);
      colliderMeshes.push(boxMesh);

      const auraW = Math.max(anchor.size3[0] * 1.9, 0.36);
      const auraH = Math.max(anchor.size3[1] * 1.9, 0.36);
      const auraGeo = track(new THREE.PlaneGeometry(auraW, auraH));
      const auraMat = track(
        new THREE.ShaderMaterial({
          vertexShader: SIMPLE_UV_VERT,
          fragmentShader: RADIAL_GLOW_FRAG,
          uniforms: {
            uColor: {
              value:
                anchor.kind === 'gift'
                  ? new THREE.Color(1.0, 0.78, 0.36)
                  : anchor.kind === 'stocking'
                    ? new THREE.Color(1.0, 0.66, 0.34)
                    : new THREE.Color(1.0, 0.84, 0.48),
            },
            uOpacity: { value: 0.0 },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      const auraMesh = new THREE.Mesh(auraGeo, auraMat);
      auraMesh.position.set(anchor.pos3[0], anchor.pos3[1], anchor.pos3[2] + 0.14);
      auraMesh.renderOrder = 3;
      scene.add(auraMesh);
      hoverAuraMap.set(anchor.id, { mat: auraMat, mesh: auraMesh, currentOpacity: 0 });
    }

    const raycastTargets: THREE.Object3D[] = [armchairOccMesh, ...colliderMeshes];
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const occRayDir = new THREE.Vector3();
    const projVec = new THREE.Vector3();
    let hoveredTargetCur: CabinInteractiveTarget | null = null;
    const screenPositionsCache: Record<
      string,
      { x: number; y: number; visible: boolean; occluded: boolean }
    > = {};

    const pickInteractiveTarget = (clientX: number, clientY: number): CabinInteractiveTarget | null => {
      if (!isLoaded || interactionLockedRef.current) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(raycastTargets, false);
      if (hits.length === 0) return null;
      const nearest = hits[0].object;
      if (nearest.userData?.occluder) return null;
      return (nearest.userData?.targetId as CabinInteractiveTarget | undefined) ?? null;
    };

    const setHoveredTargetState = (next: CabinInteractiveTarget | null) => {
      if (hoveredTargetCur !== next) {
        hoveredTargetCur = next;
        setHoveredTarget(next);
      }
    };

    let downX = 0;
    let downY = 0;
    let pointerDragged = false;
    let isPointerDown = false;

    const onPointerDown = (e: PointerEvent) => {
      if (interactionLockedRef.current) return;
      isPointerDown = true;
      pointerDragged = false;
      downX = e.clientX;
      downY = e.clientY;
      if (e.pointerType === 'touch') return;
      isDragging = true;
      dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      lastDragX = e.clientX;
      lastDragY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (interactionLockedRef.current) {
        isDragging = false;
        isPointerDown = false;
        setHoveredTargetState(null);
        return;
      }
      if (isPointerDown && Math.hypot(e.clientX - downX, e.clientY - downY) > 6) {
        pointerDragged = true;
      }
      if (e.pointerType === 'touch') return;
      if (isDragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        if (dragMode === 'orbit') {
          freeTarget.yaw = THREE.MathUtils.clamp(freeTarget.yaw - dx * 0.0018, -0.28, 0.28);
          freeTarget.pitch = THREE.MathUtils.clamp(freeTarget.pitch - dy * 0.0014, -0.14, 0.14);
        } else {
          freeTarget.truckX = THREE.MathUtils.clamp(
            freeTarget.truckX - dx * 0.0014 * sceneDepthZ0,
            -0.14 * sceneDepthZ0,
            0.14 * sceneDepthZ0
          );
          freeTarget.truckY = THREE.MathUtils.clamp(
            freeTarget.truckY + dy * 0.0012 * sceneDepthZ0,
            -0.07 * sceneDepthZ0,
            0.07 * sceneDepthZ0
          );
        }
        return;
      }

      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTarget.nx = Math.max(-1, Math.min(1, nx));
      pointerTarget.ny = Math.max(-1, Math.min(1, ny));

      const hitId = pickInteractiveTarget(e.clientX, e.clientY);
      setHoveredTargetState(hitId);
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = isPointerDown && !pointerDragged && !interactionLockedRef.current;
      isDragging = false;
      isPointerDown = false;
      if (wasClick) {
        const hitId = pickInteractiveTarget(e.clientX, e.clientY);
        if (hitId) {
          onTriggerRef.current?.(hitId);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (interactionLockedRef.current) return;
      e.preventDefault();
      const step = -Math.sign(e.deltaY) * 0.045 * sceneDepthZ0;
      freeTarget.dolly = THREE.MathUtils.clamp(
        freeTarget.dolly + step,
        -0.1 * sceneDepthZ0,
        0.36 * sceneDepthZ0
      );
    };

    const onDoubleClick = () => {
      if (interactionLockedRef.current) return;
      resetFreeControls();
    };
    const onPointerLeave = () => {
      isDragging = false;
      isPointerDown = false;
      pointerTarget.nx = 0;
      pointerTarget.ny = 0;
      setHoveredTargetState(null);
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onVisibility = () => {
      paused = document.hidden;
    };

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReducedMotion = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
    };
    mq?.addEventListener('change', onReducedMotion);

    const dom = renderer.domElement;
    window.addEventListener('resize', onResize, { passive: true });
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('dblclick', onDoubleClick);
    dom.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('visibilitychange', onVisibility);

    let lastTime = performance.now();
    let elapsed = 0;
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let currentFps = 60;
    let avgFrameMs = 16.6;
    let fireTickAccum = 0;

    const debugHandle = {
      version: 'gaussian-sharp-integrated',
      getReady: () => !disposed && isLoaded,
      getFps: () => currentFps,
      getFrameTimeMs: () => Number(avgFrameMs.toFixed(2)),
      getMeta: () => sceneMeta,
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
      setOrbit: (yawDeg: number, pitchDeg = 0, truckX = 0, truckY = 0, dolly = 0) => {
        freeTarget.yaw = THREE.MathUtils.degToRad(yawDeg);
        freeTarget.pitch = THREE.MathUtils.degToRad(pitchDeg);
        freeTarget.truckX = truckX;
        freeTarget.truckY = truckY;
        freeTarget.dolly = dolly;
      },
      resetView: () => {
        resetFreeControls();
        pointerTarget.nx = 0;
        pointerTarget.ny = 0;
      },
      getInteractiveScreenPositions: () => ({ ...screenPositionsCache }),
      triggerObject: (id: CabinInteractiveTarget) => {
        onTriggerRef.current?.(id);
      },
    };
    (window as unknown as Record<string, unknown>).__vintageGaussianDebug = debugHandle;
    (window as unknown as Record<string, unknown>).__vintageSpatialDebug = debugHandle;

    const tmpOffset = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();
    const tmpLook = new THREE.Vector3();
    const focusOffsetCur = new THREE.Vector3();
    const focusOffsetTarget = new THREE.Vector3();
    let focusDollyCur = 0;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused || disposed) {
        lastTime = now;
        return;
      }

      const rawDtMs = now - lastTime;
      const dt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));
      lastTime = now;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      fpsFrames++;
      if (now - fpsLast >= 600) {
        const span = now - fpsLast;
        currentFps = Math.round((fpsFrames * 1000) / span);
        avgFrameMs = span / Math.max(1, fpsFrames);
        fpsFrames = 0;
        fpsLast = now;
      }

      const amb = ambienceRef.current;
      const locked = interactionLockedRef.current;
      const activeObjId = activeTargetRef.current;
      const nextPreset = viewPresetRef.current;
      if (nextPreset !== activePreset || resetNonceRef.current !== lastResetNonce) {
        activePreset = nextPreset;
        lastResetNonce = resetNonceRef.current;
        resetFreeControls();
        applyPresetTargets(activePreset, prefersReducedMotion);
      }

      if (transProgress < 1.0) {
        transProgress = Math.min(1.0, transProgress + dt / TRANS_DURATION);
        const e = easeInOutQuint(transProgress);
        basePosCur.lerpVectors(basePosStart, basePosEnd, e);
        baseLookCur.lerpVectors(baseLookStart, baseLookEnd, e);
        overscanCur = THREE.MathUtils.lerp(overscanStart, overscanEnd, e);
      } else {
        basePosCur.copy(basePosEnd);
        baseLookCur.copy(baseLookEnd);
        overscanCur = overscanEnd;
      }

      const targetPScale = GAUSSIAN_PRESETS[activePreset].parallaxScale;
      parallaxScaleCur += (targetPScale - parallaxScaleCur) * Math.min(1, dt * 4.5);

      const allowMotion = amb.parallaxEnabled && !prefersReducedMotion && !locked;
      const ptrDamp = 1 - Math.exp(-dt * 4.6);
      if (!locked) {
        pointerCurrent.nx += ((allowMotion ? pointerTarget.nx : 0) - pointerCurrent.nx) * ptrDamp;
        pointerCurrent.ny += ((allowMotion ? pointerTarget.ny : 0) - pointerCurrent.ny) * ptrDamp;
      }

      const freeDamp = 1 - Math.exp(-dt * 6.0);
      freeCurrent.yaw += (freeTarget.yaw - freeCurrent.yaw) * freeDamp;
      freeCurrent.pitch += (freeTarget.pitch - freeCurrent.pitch) * freeDamp;
      freeCurrent.truckX += (freeTarget.truckX - freeCurrent.truckX) * freeDamp;
      freeCurrent.truckY += (freeTarget.truckY - freeCurrent.truckY) * freeDamp;
      freeCurrent.dolly += (freeTarget.dolly - freeCurrent.dolly) * freeDamp;

      const z0 = sceneDepthZ0;
      // Subtle intimate camera focus nudge toward opened 3D object; restores cleanly to exact prior state on close!
      const activeAnchor = activeObjId ? getAnchorById(activeObjId) : undefined;
      if (activeAnchor && locked) {
        focusOffsetTarget.set(
          activeAnchor.focusLookOffset[0] * z0 * 0.55,
          activeAnchor.focusLookOffset[1] * z0 * 0.55,
          0
        );
      } else {
        focusOffsetTarget.set(0, 0, 0);
      }
      const focusDamp = 1 - Math.exp(-dt * 4.2);
      focusOffsetCur.lerp(focusOffsetTarget, focusDamp);
      const focusDollyTarget = activeAnchor && locked ? Math.abs(activeAnchor.focusLookOffset[2]) * z0 * 0.55 : 0;
      focusDollyCur += (focusDollyTarget - focusDollyCur) * focusDamp;

      const breathX = allowMotion ? Math.sin(elapsed * 0.42) * 0.004 * z0 : 0;
      const breathY = allowMotion ? Math.cos(elapsed * 0.31) * 0.002 * z0 : 0;

      const ptrYaw = -(pointerCurrent.nx * 0.054 + breathX / z0) * parallaxScaleCur;
      const ptrPitch = -(pointerCurrent.ny * 0.022 + breathY / z0) * parallaxScaleCur;

      const totalYaw = ptrYaw + freeCurrent.yaw;
      const totalPitch = ptrPitch + freeCurrent.pitch;

      tmpLook.set(
        baseLookCur.x + freeCurrent.truckX + focusOffsetCur.x,
        baseLookCur.y + freeCurrent.truckY + focusOffsetCur.y,
        baseLookCur.z
      );

      tmpOffset.subVectors(basePosCur, baseLookCur);
      const radius = Math.max(0.35 * z0, tmpOffset.length() - freeCurrent.dolly - focusDollyCur);
      tmpOffset.normalize().multiplyScalar(radius);

      const cosY = Math.cos(totalYaw);
      const sinY = Math.sin(totalYaw);
      const rx = tmpOffset.x * cosY + tmpOffset.z * sinY;
      const rz = -tmpOffset.x * sinY + tmpOffset.z * cosY;
      const cosP = Math.cos(totalPitch);
      const sinP = Math.sin(totalPitch);
      const ry = tmpOffset.y * cosP - rz * sinP;
      const rz2 = tmpOffset.y * sinP + rz * cosP;

      tmpPos.set(tmpLook.x + rx, tmpLook.y + ry, tmpLook.z + rz2);
      camera.position.copy(tmpPos);
      camera.lookAt(tmpLook);
      camera.updateMatrixWorld();

      const nextFov = computeCoverFovDeg(sceneMeta.fovYDeg, camera.aspect, overscanCur);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      // Project 3D object anchors to live screen coordinates (zero React re-renders per frame!)
      if (isLoaded) {
        const vw = Math.max(1, container.clientWidth || window.innerWidth);
        const vh = Math.max(1, container.clientHeight || window.innerHeight);
        const showAllPins = showHotspotsRef.current && !locked;

        for (let i = 0; i < CABIN_INTERACTIVE_ANCHORS.length; i++) {
          const anchor = CABIN_INTERACTIVE_ANCHORS[i];
          const [ax, ay, az] = anchor.pos3;
          projVec.set(ax, ay, az);
          const distToCam = projVec.distanceTo(camera.position);
          occRayDir.copy(projVec).sub(camera.position).normalize();
          raycaster.set(camera.position, occRayDir);
          raycaster.far = Math.max(0.1, distToCam - 0.16);
          const occHit = raycaster.intersectObject(armchairOccMesh, false);
          raycaster.far = Infinity;
          const occluded = occHit.length > 0;

          projVec.project(camera);
          const inFrustum =
            projVec.z >= -1 &&
            projVec.z <= 1 &&
            Math.abs(projVec.x) <= 0.96 &&
            Math.abs(projVec.y) <= 0.94;
          const visible = inFrustum && !occluded;
          const sx = (projVec.x * 0.5 + 0.5) * vw;
          const sy = (-projVec.y * 0.5 + 0.5) * vh;

          screenPositionsCache[anchor.id] = {
            x: Math.round(sx),
            y: Math.round(sy),
            visible,
            occluded,
          };

          const isHovered = !locked && hoveredTargetCur === anchor.id;
          const isActive = activeObjId === anchor.id;
          const auraEntry = hoverAuraMap.get(anchor.id);
          if (auraEntry) {
            const targetAuraOp = !visible
              ? 0
              : isActive
                ? 0.42 + 0.06 * Math.sin(elapsed * 3.8)
                : isHovered
                  ? 0.28 + 0.06 * Math.sin(elapsed * 3.2)
                  : showAllPins
                    ? 0.08 + 0.025 * Math.sin(elapsed * 2.2 + i)
                    : 0;
            auraEntry.currentOpacity += (targetAuraOp - auraEntry.currentOpacity) * Math.min(1, dt * 8.5);
            auraEntry.mat.uniforms.uOpacity.value = auraEntry.currentOpacity;
            auraEntry.mesh.lookAt(camera.position);
          }

          const pinEl = pinRefs.current[i];
          if (pinEl) {
            const pinVisible = visible && !locked && (isHovered || showAllPins);
            pinEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
            pinEl.style.opacity = pinVisible ? '1' : '0';
            pinEl.style.pointerEvents = pinVisible && showAllPins ? 'auto' : 'none';
            pinEl.dataset.hovered = isHovered ? 'true' : 'false';
          }
        }
      }

      // Advance Original Phase 2 Procedural Wood Fire (~24-30Hz update keeps CPU overhead negligible!)
      fireTickAccum += dt;
      let fireEnergy = 0.62;
      if (isLoaded && fireTickAccum >= 0.032) {
        fireEnergy = procFire.update(fireTickAccum, amb.fireIntensity, prefersReducedMotion);
        fireCanvasTex.needsUpdate = true;
        fireTickAccum = 0;

        if (sootMat) sootMat.uniforms.uFireGlow.value = fireEnergy;
        for (const b of bounceMats) {
          b.mat.uniforms.uOpacity.value = b.baseOpacity * fireEnergy;
        }
      }

      // Smooth ambience shader updates
      const targetAurora = amb.windowBackdrop === 'aurora-night' ? 1 : 0;
      auroraMixCur += (targetAurora - auroraMixCur) * Math.min(1, dt * 2.6);
      const targetLamp = amb.deskLampOn ? 1 : 0;
      deskLampCur += (targetLamp - deskLampCur) * Math.min(1, dt * 4.5);

      if (outdoorMat) {
        outdoorMat.uniforms.uAuroraMix.value = auroraMixCur;
        outdoorMat.uniforms.uTime.value = elapsed;
      }
      if (lampGlowMat) {
        lampGlowMat.uniforms.uOpacity.value = 0.14 * deskLampCur;
      }
      if (lampDimMat) {
        lampDimMat.uniforms.uDimStrength.value = 1 - deskLampCur;
      }
      if (fairyMat) {
        fairyMat.uniforms.uTime.value = elapsed;
        fairyMat.uniforms.uTwinkle.value =
          amb.treeLightsMode === 'twinkle' && !prefersReducedMotion ? 1 : 0;
        fairyMat.uniforms.uBrightness.value = (amb.treeLightBrightness / 100) * 0.78;
      }
      if (candleMat) {
        candleMat.uniforms.uTime.value = elapsed;
        candleMat.uniforms.uTwinkle.value = prefersReducedMotion ? 0 : 0.44;
      }
      if (steamMat) {
        steamMat.uniforms.uTime.value = elapsed;
      }

      // Advance 3D Outdoor Falling Snow behind 3DGS wooden mullions
      const snowNorm = amb.snowIntensity / 100;
      if (snowMat && snowPosAttr) {
        snowMat.uniforms.uOpacity.value = snowNorm * 0.92;
        if (snowNorm > 0.01 && !prefersReducedMotion) {
          const fPx = sceneMeta.focalLengthPx || 1092.633;
          const [wPx, hPx] = sceneMeta.inputSize || [1376, 768];
          const speedScale = 0.55 + snowNorm * 0.95;
          for (let i = 0; i < SNOW_COUNT; i++) {
            const idx = i * 3;
            snowPos[idx] +=
              (snowVel[idx] + Math.sin(elapsed * 1.15 + snowPhase[i]) * 0.09) * dt * speedScale;
            snowPos[idx + 1] += snowVel[idx + 1] * dt * speedScale;
            if (snowPos[idx + 1] < -0.65) {
              resetSnowFlake(i, false, fPx, wPx, hPx);
            }
          }
          snowPosAttr.needsUpdate = true;
        }
      }

      // Advance gentle warm floating dust motes
      if (dustPosAttr && !prefersReducedMotion) {
        for (let i = 0; i < DUST_COUNT; i++) {
          const m = i * 4;
          const ph = dustMeta[m + 3];
          dustPos[i * 3] = dustMeta[m] + Math.sin(elapsed * 0.35 + ph) * 0.08;
          dustPos[i * 3 + 1] = dustMeta[m + 1] + Math.cos(elapsed * 0.28 + ph * 1.3) * 0.06;
        }
        dustPosAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('dblclick', onDoubleClick);
      dom.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener('change', onReducedMotion);
      delete (window as unknown as Record<string, unknown>).__vintageGaussianDebug;
      delete (window as unknown as Record<string, unknown>).__vintageSpatialDebug;
      if (splatMesh) {
        scene.remove(splatMesh);
        splatMesh.dispose();
      }
      scene.remove(spark);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className={`relative w-full h-full overflow-hidden bg-[#0b0806] select-none ${
        interactionLocked
          ? 'cursor-default'
          : hoveredTarget
            ? 'cursor-pointer'
            : 'cursor-grab active:cursor-grabbing'
      }`}
      data-cabin-engine="gaussian"
      data-gaussian-ready={ready ? 'true' : 'false'}
      data-hovered-target={hoveredTarget ?? ''}
    >
      {/* 3D-Projected Restrained Interactive Pin & Hover Label Layer (ref-driven at 60fps, zero clutter by default!) */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {CABIN_INTERACTIVE_ANCHORS.map((anchor, idx) => {
          const isHovered = hoveredTarget === anchor.id && !interactionLocked;
          return (
            <button
              key={anchor.id}
              ref={(el) => {
                pinRefs.current[idx] = el;
              }}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!interactionLocked) {
                  onTriggerInteractiveTarget?.(anchor.id);
                }
              }}
              aria-label={`${anchor.labelZh} (${anchor.labelEn})`}
              data-anchor-id={anchor.id}
              className="absolute left-0 top-0 flex flex-col items-center transition-opacity duration-250 focus:outline-none cursor-pointer"
              style={{ opacity: 0 }}
            >
              {/* Restrained Champagne-Gold Diamond Shimmer Cue */}
              <span
                className="relative flex items-center justify-center w-4 h-4"
                aria-hidden="true"
              >
                <span
                  className="absolute w-3.5 h-3.5 rounded-full transition-transform duration-300"
                  style={{
                    background: 'radial-gradient(circle, rgba(236, 200, 128, 0.52) 0%, transparent 72%)',
                    transform: isHovered ? 'scale(1.65)' : 'scale(1.1)',
                  }}
                />
                <span
                  className="w-2 h-2 rotate-45 border transition-all duration-250"
                  style={{
                    borderColor: '#F4EBDC',
                    backgroundColor: isHovered ? '#E5C380' : 'rgba(110, 30, 43, 0.85)',
                    boxShadow: isHovered
                      ? '0 0 14px rgba(240, 204, 130, 0.85)'
                      : '0 0 8px rgba(216, 183, 123, 0.55)',
                    transform: isHovered ? 'rotate(45deg) scale(1.2)' : 'rotate(45deg) scale(1)',
                  }}
                />
              </span>

              {/* Delicate Editorial Label (shown cleanly ONLY when hovered so scene stays serene!) */}
              <span
                className="mt-1.5 px-2.5 py-1 rounded-[2px] border backdrop-blur-md whitespace-nowrap transition-all duration-250 shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
                style={{
                  opacity: isHovered ? 1 : 0,
                  transform: isHovered ? 'translateY(0px)' : 'translateY(4px)',
                  backgroundColor: 'rgba(22, 14, 10, 0.84)',
                  borderColor: 'rgba(216, 183, 123, 0.48)',
                  color: '#F4EBDC',
                }}
              >
                <span className="font-cinzel text-[8px] uppercase tracking-[0.2em] text-[#D8B77B] mr-1.5">
                  {anchor.labelEn}
                </span>
                <span className="text-[11px] tracking-[0.12em]">{anchor.labelZh}</span>
              </span>
            </button>
          );
        })}
      </div>

      {!ready && !loadError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-editorial italic text-base tracking-[0.18em] text-[#f4ebdc]/75 animate-pulse">
          Entering Vintage Noel Cabin...
        </div>
      )}
      {loadError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm tracking-wider text-amber-200/80">
          {loadError}
        </div>
      )}
    </div>
  );
}
