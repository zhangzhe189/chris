import * as THREE from 'three';
import { V4_SCENE_FEATURES } from './v4SceneFeatures';

const GPU_FIRE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Pure GPU Fragment Shader Wood-Burning Fireplace (Zero CPU pixel loops, Zero CanvasTexture uploads!)
 *
 * Reproduces the exact sculpted 4-jet 3-octave FBM oak flames, warm arched hearth back-glow,
 * breathing crimson ember bed, and rising golden sparks of `proceduralFireEngine.ts` directly
 * on the GPU at native fragment sharpness.
 */
const GPU_FIRE_FRAG = /* glsl */ `
  uniform float uSimTime;
  uniform float uLevel;
  uniform float uFlamePower;
  uniform float uSurge;
  uniform float uReducedMotion;
  uniform float uIsMobile;
  uniform vec4 uCropRect;    // (x0, y0, x1, y1)
  uniform vec4 uFireBounds;  // (x0, y0, x1, y1)
  uniform vec4 uEmberSpan;   // (ex0, ex1, ey0, ey1)
  uniform vec2 uGlowCenter;  // normalized (cx, cy) inside crop
  varying vec2 vUv;

  float hash21(vec2 p) {
    // Wrap integer lattice cleanly to [0, 255] so precision never drifts and adjacent cells match bit-identically
    vec2 q = mod(p, 256.0);
    return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float sampleNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm3(vec2 p) {
    return
      sampleNoise(p) * 0.54 +
      sampleNoise(p * vec2(2.07, 2.09) + vec2(11.4, 5.1)) * 0.30 +
      sampleNoise(p * vec2(4.19, 4.11) + vec2(27.2, 19.7)) * 0.16;
  }

  // Smooth blackbody-inspired 4-stop sRGB wood-fire ramp matching proceduralFireEngine.ts
  vec3 evalFlameColor(float h) {
    vec3 c0 = vec3(0.647, 0.133, 0.024); // deep ember crimson
    vec3 c1 = vec3(0.902, 0.337, 0.055); // rich hearth orange
    vec3 c2 = vec3(1.000, 0.706, 0.204); // warm golden amber
    vec3 c3 = vec3(1.000, 0.902, 0.604); // bright candle ivory
    vec3 c4 = vec3(1.000, 0.980, 0.886); // incandescent core
    if (h < 0.24) return mix(c0, c1, h / 0.24);
    if (h < 0.56) return mix(c1, c2, (h - 0.24) / 0.32);
    if (h < 0.84) return mix(c2, c3, (h - 0.56) / 0.28);
    return mix(c3, c4, clamp((h - 0.84) / 0.16, 0.0, 1.0));
  }

  void main() {
    // Convert quad UV back to normalized image coordinates (vUv.y=1 is top y0, vUv.y=0 is bottom y1)
    float nx = mix(uCropRect.x, uCropRect.z, vUv.x);
    float ny = mix(uCropRect.w, uCropRect.y, vUv.y);

    // Local coordinates inside firebox bounds: u in [0,1] left->right, v in [0,1] bottom->top
    float u = (nx - uFireBounds.x) / max(0.001, uFireBounds.z - uFireBounds.x);
    float v = (uFireBounds.w - ny) / max(0.001, uFireBounds.w - uFireBounds.y);

    // Soft arched firebox cavity mask (3DGS stone arch & charred oak logs occlude cleanly in front)
    float archMask;
    if (uIsMobile > 0.5) {
      // Mobile portrait hearth sits flush on the left edge (x0 = 0)
      float rightWall = smoothstep(1.04, 0.84, u);
      float topArch = smoothstep(1.06, 0.76, v + max(0.0, u - 0.35) * 0.22);
      float botFloor = smoothstep(-0.04, 0.12, v);
      archMask = rightWall * topArch * botFloor;
    } else {
      // Desktop rounded stone arch
      float cx = (u - 0.5) * 2.0;
      float sideWall = smoothstep(1.06, 0.78, abs(cx));
      float archCeil = 1.02 - 0.26 * cx * cx;
      float topArch = smoothstep(archCeil + 0.04, archCeil - 0.18, v);
      float botFloor = smoothstep(-0.04, 0.10, v);
      archMask = sideWall * topArch * botFloor;
    }

    if (archMask <= 0.002) discard;

    float simT = uSimTime;
    float flamePower = uFlamePower;
    float level = uLevel;

    // 1. Warm Hearth Cavity Back-Glow (soft pulsing amber wash behind the logs)
    float flickerWave =
      sin(simT * 3.3) * 0.35 +
      sin(simT * 6.1 + 1.2) * 0.35 +
      sin(simT * 9.7 + 2.4) * 0.30;
    float cavityPulse = 0.88 + flickerWave * 0.12;
    vec2 gDelta = (vUv - uGlowCenter) / vec2(0.56, 0.60);
    float gDist = length(gDelta);
    float backGlowWeight = exp(-gDist * gDist * 2.6) * smoothstep(1.1, 0.0, gDist);
    float backGlowAlpha = (0.14 + flamePower * 0.44) * cavityPulse * backGlowWeight;
    vec3 backGlowCol = mix(vec3(0.77, 0.24, 0.06), vec3(1.0, 0.58, 0.19), exp(-gDist * 1.8));

    vec3 outCol = backGlowCol * backGlowAlpha;
    float outAlpha = backGlowAlpha * 0.82;

    // 2. Breathing Crimson Ember Bed along the oak log base
    float exSpan = max(0.001, uEmberSpan.y - uEmberSpan.x);
    float eySpan = max(0.001, uEmberSpan.w - uEmberSpan.z);
    float eu = (nx - uEmberSpan.x) / exSpan;
    float ev = (ny - uEmberSpan.z) / eySpan;
    if (eu > -0.25 && eu < 1.25 && ev > -0.6 && ev < 1.5) {
      float bedMask = smoothstep(-0.22, 0.12, eu) * smoothstep(1.22, 0.88, eu) *
                      smoothstep(-0.55, 0.28, ev) * smoothstep(1.45, 0.55, ev);
      float coalCells = sampleNoise(vec2(eu * 9.5, ev * 3.2 + 1.7));
      float coalPulse = 0.58 + 0.42 * sin(simT * (0.7 + coalCells * 0.9) + eu * 18.0 + coalCells * 6.28);
      float emberStrength = bedMask * (0.35 + 0.65 * coalCells) * coalPulse * (0.28 + level * 0.52);
      vec3 emberCol = mix(vec3(0.82, 0.19, 0.05), vec3(1.0, 0.65, 0.22), coalCells * coalPulse);
      outCol += emberCol * emberStrength * 0.72;
      outAlpha = clamp(outAlpha + emberStrength * 0.55, 0.0, 1.0);
    }

    // 3. Sculpted 4-Jet 3-Octave FBM Wood-Fire Tongues
    if (flamePower > 0.02 && u > -0.05 && u < 1.05 && v > 0.03 && v < 1.06) {
      float heightScale = 0.44 + flamePower * 0.46;
      float rise = max(0.0, (v - 0.07) / max(0.22, heightScale));

      if (rise <= 1.18) {
        float swayGlobal = sin(simT * 1.65) * 0.055 + sin(simT * 3.1 + 0.9) * 0.028;
        float scrollY = simT * (3.15 + flamePower * 1.25);

        float jet0X = 0.25 + sin(simT * 2.4 + 0.3) * 0.032;
        float jet1X = 0.46 + sin(simT * 1.9 + 1.4) * 0.036;
        float jet2X = 0.66 + cos(simT * 2.2 + 0.8) * 0.032;
        float jet3X = 0.81 + sin(simT * 2.7 + 2.1) * 0.024;

        float widthEnv = max(0.11, pow(1.0 - min(1.0, rise) * 0.78, 0.85));
        float sway = swayGlobal * rise * rise;
        float bottomFade = smoothstep(0.045, 0.16, v);
        float verticalDecay = pow(max(0.0, 1.0 - rise * 0.88), 1.05);

        float warpX = (fbm3(vec2(u * 3.4 + 3.7, v * 2.5 - scrollY * 0.78)) - 0.5) * 0.36 * (0.28 + rise * 1.15);
        float uw = u + sway + warpX;

        float d0 = (uw - jet0X) / (0.145 * widthEnv);
        float d1 = (uw - jet1X) / (0.175 * widthEnv);
        float d2 = (uw - jet2X) / (0.145 * widthEnv);
        float d3 = (uw - jet3X) / (0.115 * widthEnv);

        float fuel0 = exp(-d0 * d0) * max(0.0, 1.0 - rise * 0.36) * 0.88;
        float fuel1 = exp(-d1 * d1) * 1.08;
        float fuel2 = exp(-d2 * d2) * max(0.0, 1.0 - rise * 0.24) * 0.94;
        float fuel3 = exp(-d3 * d3) * max(0.0, 1.0 - rise * 0.48) * 0.76;
        float baseFuel = max(max(fuel0, fuel1), max(fuel2, fuel3));

        if (baseFuel >= 0.08) {
          float turb = fbm3(vec2(uw * 4.8, v * 3.3 - scrollY));
          float fineTongue = sampleNoise(vec2(uw * 11.5 + 2.1, v * 5.8 - scrollY * 1.62));
          float rawTemp =
            (baseFuel * verticalDecay * (0.64 + turb * 0.76 + fineTongue * 0.26) - rise * 0.16) *
            bottomFade *
            (0.84 + flamePower * 0.32);

          float flameAlpha = smoothstep(0.24, 0.44, rawTemp);
          if (flameAlpha > 0.008) {
            float h = clamp((rawTemp - 0.24) / 0.72, 0.0, 1.0);
            vec3 fCol = evalFlameColor(h);
            // Match proceduralFireEngine source-over + 0.34*flamePower screen bloom
            float srcA = flameAlpha * 0.92;
            outCol = mix(outCol, fCol, srcA);
            vec3 screenBoost = 1.0 - (1.0 - outCol) * (1.0 - fCol * flameAlpha * 0.34 * flamePower);
            outCol = mix(outCol, screenBoost, 0.85);
            outAlpha = clamp(max(outAlpha, srcA), 0.0, 0.98);
          }
        }
      }
    }

    // 4. Procedural Rising Twinkling Hearth Sparks (Zero CPU updates!)
    if (uReducedMotion < 0.5 && (level > 0.12 || uSurge > 0.05) && u > 0.04 && u < 0.96 && v > 0.06 && v < 0.98) {
      float sparkSpeed = (0.42 + level * 0.26 + uSurge * 0.08);
      vec2 sGrid = vec2(u * 7.5, v * 5.5 - simT * sparkSpeed);
      vec2 cellId = floor(sGrid);
      vec2 cellUv = fract(sGrid);
      float rnd = hash21(cellId);
      float densityThresh = clamp(0.76 - level * 0.14 - uSurge * 0.18, 0.38, 0.84);
      if (rnd > densityThresh) {
        float ph = rnd * 6.2831;
        vec2 center = vec2(
          0.5 + sin(simT * 3.1 + ph) * 0.26,
          0.5 + cos(simT * 2.3 + ph * 1.4) * 0.18
        );
        float d = length((cellUv - center) * vec2(1.0, 1.25));
        float env = smoothstep(0.08, 0.25, v) * smoothstep(0.98, 0.42, v);
        float twinkle = 0.55 + 0.45 * sin(simT * 13.0 + ph * 3.1);
        float dotSpark = exp(-d * d * 220.0) * env * twinkle * (0.62 + level * 0.42 + uSurge * 0.25);
        outCol += vec3(1.0, 0.80, 0.38) * dotSpark;
        outAlpha = clamp(outAlpha + dotSpark * 0.85, 0.0, 1.0);
      }
    }

    outAlpha *= archMask;
    if (outAlpha < 0.004) discard;
    gl_FragColor = vec4(clamp(outCol, 0.0, 1.25), outAlpha);
  }
`;

export interface GpuFireController {
  material: THREE.ShaderMaterial;
  /** Lightweight analytical fire tick (< 0.005ms CPU, zero texture upload) returning hearth energy (0..1) */
  update: (
    dt: number,
    intensity0to100: number,
    reducedMotion: boolean,
    surge0to1?: number
  ) => number;
  dispose: () => void;
}

export function createGpuFireMaterial(
  variant: 'desktop' | 'mobile',
  cropRectOverride?: [number, number, number, number],
  boundsRectOverride?: [number, number, number, number]
): GpuFireController {
  const features = V4_SCENE_FEATURES[variant];
  const crop: [number, number, number, number] = cropRectOverride ?? [
    features.fireboxCrop.x0,
    features.fireboxCrop.y0,
    features.fireboxCrop.x1,
    features.fireboxCrop.y1,
  ];
  const bounds: [number, number, number, number] = boundsRectOverride ?? [
    features.fireboxBounds.x0,
    features.fireboxBounds.y0,
    features.fireboxBounds.x1,
    features.fireboxBounds.y1,
  ];
  const [ex0, ex1] = features.emberSpanX;
  const [ey0, ey1] = features.emberSpanY;

  const boxW = Math.max(0.001, crop[2] - crop[0]);
  const boxH = Math.max(0.001, crop[3] - crop[1]);
  const glowCxUv = (features.fireboxBounds.centerX - crop[0]) / boxW;
  const glowCyImg = features.fireboxBounds.centerY + (bounds[3] - bounds[1]) * 0.06;
  const glowCyUv = 1.0 - (glowCyImg - crop[1]) / boxH;

  const material = new THREE.ShaderMaterial({
    vertexShader: GPU_FIRE_VERT,
    fragmentShader: GPU_FIRE_FRAG,
    uniforms: {
      uSimTime: { value: 16.8 },
      uLevel: { value: 0.62 },
      uFlamePower: { value: Math.pow(0.62, 0.82) },
      uSurge: { value: 0.0 },
      uReducedMotion: { value: 0.0 },
      uIsMobile: { value: variant === 'mobile' ? 1.0 : 0.0 },
      uCropRect: { value: new THREE.Vector4(...crop) },
      uFireBounds: { value: new THREE.Vector4(...bounds) },
      uEmberSpan: { value: new THREE.Vector4(ex0, ex1, ey0, ey1) },
      uGlowCenter: { value: new THREE.Vector2(glowCxUv, glowCyUv) },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  let simTime = 16.8;
  let smoothedEnergy = 0.62;

  const update = (
    dt: number,
    intensity0to100: number,
    reducedMotion: boolean,
    surge0to1 = 0
  ): number => {
    const surge = Math.max(0, Math.min(1, surge0to1));
    const effectiveIntensity = Math.min(100, intensity0to100 + surge * 28);
    const level = Math.max(0, Math.min(1, effectiveIntensity / 100));
    const flamePower = Math.pow(level, 0.82);

    if (!reducedMotion) {
      simTime += dt * (0.82 + level * 0.32 + surge * 0.04);
    }

    material.uniforms.uSimTime.value = simTime;
    material.uniforms.uLevel.value = level;
    material.uniforms.uFlamePower.value = flamePower;
    material.uniforms.uSurge.value = surge;
    material.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;

    // Analytical organic hearth flicker energy matching proceduralFireEngine output (0 CPU loops!)
    const wave =
      Math.sin(simTime * 3.3) * 0.35 +
      Math.sin(simTime * 6.1 + 1.2) * 0.35 +
      Math.sin(simTime * 9.7 + 2.4) * 0.3;
    const targetEnergy =
      level < 0.02
        ? 0.1
        : Math.max(0.18, Math.min(1.0, 0.24 + flamePower * 0.68 * (0.88 + wave * 0.12)));
    smoothedEnergy += (targetEnergy - smoothedEnergy) * Math.min(1, dt * 6.5);
    return smoothedEnergy;
  };

  const dispose = () => {
    material.dispose();
  };

  return { material, update, dispose };
}
