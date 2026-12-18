import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  AppearanceConfig,
  AudioMetrics,
  GalleryPhoto,
  HandData,
  SceneConfig,
  SceneState,
} from '../../../types';
import { PhotoGallery3D } from '../PhotoGallery3D';
import { OutdoorV2HybridTree } from './OutdoorV2HybridTree';
import type { OutdoorV4TreeMode } from './outdoorV3PropsTypes';
import {
  stepBloomChoreography,
  type OutdoorBloomChoreographyState,
} from './outdoorV2BloomChoreography';

export type OutdoorEdition = 'v3' | 'v2';

/**
 * Outdoor V3+ scene master plate revision:
 * - `'v5_1'` (Default): Finalized unbroken snow courtyard + solid right cabin wall (no side windows)
 * - `'v5_0'` (Rollback): Preserved Outdoor V3/V5.0 stone-path courtyard & windowed right cabin wall
 */
export type OutdoorMasterRevision = 'v5_1' | 'v5_0';

export function resolveInitialOutdoorMasterRev(): OutdoorMasterRevision {
  if (typeof window === 'undefined') return 'v5_1';
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('outdoorMaster') || params.get('outdoorRev') || '').toLowerCase();
  const engine = (params.get('outdoorEngine') || '').toLowerCase();
  if (
    raw === 'v5_0' ||
    raw === 'v5.0' ||
    raw === 'v3' ||
    raw === 'v3-legacy' ||
    raw === 'legacy' ||
    raw === 'stone-path' ||
    engine === 'v5.0-gaussian' ||
    engine === 'v5.0-2.5d' ||
    engine === 'v3-legacy' ||
    engine === 'v3-legacy-2.5d'
  ) {
    return 'v5_0';
  }
  return 'v5_1';
}

export function getOutdoorAssetFolder(
  edition: OutdoorEdition,
  masterRev: OutdoorMasterRevision = 'v5_1'
): 'outdoor_v5_1' | 'outdoor_v3' | 'outdoor_v2' {
  if (edition === 'v2') return 'outdoor_v2';
  return masterRev === 'v5_1' ? 'outdoor_v5_1' : 'outdoor_v3';
}

export interface OutdoorV2TreeCalibration {
  /** Metric 3D position of the tree assembly center in SHARP/Three.js camera space */
  treeCenter: [number, number, number];
  /** Uniform scale transforming the 13.5-unit Midnight Glow tree into real metric space */
  treeScale: number;
  /** Exact metric snow clearing ground Y directly beneath treeCenter.x / treeCenter.z */
  groundY: number;
  /** Reconstructed clearing snow surface normal [nx, ny, nz] */
  groundNormal: [number, number, number];
  /** Exact SHARP fitted snow plane equation in Three.js world coordinates: y = a*x + b*z + c */
  groundPlane: { a: number; b: number; c: number };
  /** Ground warm contact light radius in meters */
  glowRadius: number;
  /** Snowfall depth envelope [nearZ, farZ] (negative Three.js Z) */
  snowZRange: [number, number];
  /** Snowfall lateral half-span in meters */
  snowHalfX: number;
  /** Snowfall vertical [minY, maxY] in meters */
  snowYRange: [number, number];
  /** Optional Bloom galaxy horizontal center in local tree units (defaults to GALAXY_CENTER_X = -0.52) */
  galaxyCenterX?: number;
  /** Optional Bloom galaxy vertical offset in local tree units */
  galaxyCenterYOff?: number;
  /** Subtle warm golden snow spill multiplier under the tree in Quiet mode (0 = V2 minimal, 0.24 = V3 warm clearing bounce) */
  snowWarmGlowBoost?: number;
  /** Subtle lower-canopy NormalBlending optical volume boost (0 = V2 baseline, 1 = V3 fence-veiling sculpted depth; zero brightness/Bloom increase) */
  lowerVolumeBoost?: number;
}

/**
 * Exact metric calibrations computed directly from Apple SHARP `outdoor_v2_{desktop,mobile}_meta.json`
 * (preserved legacy Outdoor V2 baseline).
 */
export const OUTDOOR_V2_CALIBRATION: Record<'desktop' | 'mobile', OutdoorV2TreeCalibration> = {
  desktop: {
    // Clearing ground at (-0.25, -14.2) -> y = -2.651m; scale = 0.445 -> bottom at -2.65m, star at +3.62m
    treeCenter: [-0.25, 0.28, -14.2],
    treeScale: 0.445,
    groundY: -2.65,
    groundNormal: [-0.0052, 0.9972, -0.0749],
    groundPlane: { a: 0.00521, b: 0.07511, c: -1.5829 },
    glowRadius: 5.4,
    snowZRange: [-2.8, -28.0],
    snowHalfX: 11.5,
    snowYRange: [-3.2, 6.8],
  },
  mobile: {
    // Clearing ground at (-0.30, -13.2) -> y = -2.904m; scale = 0.415 -> bottom at -2.90m, star at +2.94m
    treeCenter: [-0.3, -0.15, -13.2],
    treeScale: 0.415,
    groundY: -2.9,
    groundNormal: [-0.0218, 0.9992, -0.0343],
    groundPlane: { a: 0.02181, b: 0.03429, c: -2.4447 },
    glowRadius: 4.8,
    snowZRange: [-2.6, -26.0],
    snowHalfX: 7.2,
    snowYRange: [-3.4, 7.6],
  },
};

/**
 * Exact metric calibrations computed directly from Apple SHARP `outdoor_v3_{desktop,mobile}_meta.json`
 * (`clearingPlane` RMSE 1.54cm Desktop / 2.66cm Mobile) & matched to the finalized woodland full-effect refs.
 */
export const OUTDOOR_V3_CALIBRATION: Record<'desktop' | 'mobile', OutdoorV2TreeCalibration> = {
  desktop: {
    // Ray (u=0.365, v=0.722) hits SHARP clearingPlane at (-2.336, -2.160, -13.764);
    // scale=0.412 -> bottom nestled at -2.16m, star at +3.44m (screen v~0.115), cleanly between left bench (-10.9m) & cabin (-19.5m)
    treeCenter: [-2.34, 0.54, -13.76],
    treeScale: 0.412,
    groundY: -2.16,
    groundNormal: [0.0134, 0.9994, -0.0314],
    groundPlane: { a: -0.01338, b: 0.0314, c: -1.7595 },
    glowRadius: 4.55,
    snowZRange: [-3.4, -26.0],
    snowHalfX: 11.2,
    snowYRange: [-2.6, 6.2],
    // Shifts Stage 3/4 Bloom galaxy & Polaroids cleanly UP and left of the cabin gable roof into the deep starry sky
    galaxyCenterX: 2.05,
    galaxyCenterYOff: 2.05,
    snowWarmGlowBoost: 0.24,
    lowerVolumeBoost: 1.0,
  },
  mobile: {
    // Ray (u=0.348, v=0.660) hits SHARP clearingPlane at (-2.015, -3.771, -18.75);
    // scale=0.465 -> bottom at -3.77m, star at +2.64m, clearing both cabin porch right & 390x844 viewport left!
    treeCenter: [-2.015, -0.632, -18.75],
    treeScale: 0.465,
    groundY: -3.771,
    groundNormal: [0.0447, 0.9975, -0.0556],
    groundPlane: { a: -0.04478, b: 0.05579, c: -2.8156 },
    glowRadius: 4.9,
    snowZRange: [-3.4, -30.0],
    snowHalfX: 8.6,
    snowYRange: [-4.2, 8.8],
    // Lifts Stage 3/4 Bloom galaxy & Polaroids cleanly ABOVE the cabin roof into the wide starry upper sky on 9:16 & 390x844
    galaxyCenterX: 2.25,
    galaxyCenterYOff: 5.45,
    snowWarmGlowBoost: 0.24,
    lowerVolumeBoost: 1.0,
  },
};

/**
 * Exact metric calibrations computed directly from Apple SHARP `outdoor_v5_1_{desktop,mobile}_meta.json`
 * (Unbroken snow courtyard + solid right cabin wall; `clearingPlane` RMSE 1.42cm Desktop / 3.50cm Mobile).
 */
export const OUTDOOR_V5_1_CALIBRATION: Record<'desktop' | 'mobile', OutdoorV2TreeCalibration> = {
  desktop: {
    // Ray (u=0.365, v=0.722) hits V5.1 SHARP clearingPlane at (-2.2083, -2.0427, -13.0135);
    // scale=0.3896 preserves exact 1:1 visual Hybrid spruce proportions & grounding on new snow slope!
    treeCenter: [-2.208, 0.511, -13.014],
    treeScale: 0.3896,
    groundY: -2.043,
    groundNormal: [0.0048, 0.9997, -0.0253],
    groundPlane: { a: -0.00476, b: 0.02536, c: -1.7232 },
    glowRadius: 4.3,
    snowZRange: [-3.4, -25.0],
    snowHalfX: 10.8,
    snowYRange: [-2.5, 6.0],
    galaxyCenterX: 2.05,
    galaxyCenterYOff: 2.05,
    snowWarmGlowBoost: 0.24,
    lowerVolumeBoost: 1.0,
  },
  mobile: {
    // Ray (u=0.348, v=0.660) hits V5.1 SHARP clearingPlane at (-1.8597, -3.4802, -17.3039);
    // scale=0.4291 preserves exact 1:1 visual Hybrid spruce proportions & grounding on mobile portrait!
    treeCenter: [-1.86, -0.584, -17.304],
    treeScale: 0.4291,
    groundY: -3.48,
    groundNormal: [0.0319, 0.9981, -0.0531],
    groundPlane: { a: -0.03197, b: 0.05325, c: -2.6182 },
    glowRadius: 4.52,
    snowZRange: [-3.4, -28.0],
    snowHalfX: 8.2,
    snowYRange: [-3.9, 8.4],
    galaxyCenterX: 2.25,
    galaxyCenterYOff: 5.45,
    snowWarmGlowBoost: 0.24,
    lowerVolumeBoost: 1.0,
  },
};

export function getOutdoorCalibration(
  edition: OutdoorEdition,
  variant: 'desktop' | 'mobile',
  masterRev: OutdoorMasterRevision = 'v5_1'
): OutdoorV2TreeCalibration {
  if (edition === 'v2') return OUTDOOR_V2_CALIBRATION[variant];
  return masterRev === 'v5_1' ? OUTDOOR_V5_1_CALIBRATION[variant] : OUTDOOR_V3_CALIBRATION[variant];
}

/**
 * Reserved 3D spatial anchor registry for Outdoor V3 (measured directly from Apple SHARP metric reconstructions).
 * Used to coordinate future dynamic environmental layers, emissive lighting accents, standalone 3D props,
 * and cabin entrance transitions without overlapping the Gaussian depth buffer or V6-B particle tree.
 */
export interface OutdoorV3SpatialAnchor {
  id: string;
  layer: 'sky-dynamic' | 'atmosphere-dynamic' | 'light-accent' | 'standalone-prop' | 'portal-trigger';
  /** Approximate metric 3D position in Three.js camera space [x, y, z] */
  pos3: [number, number, number];
  /** Normalized master UV rectangle [u0, v0, u1, v1] for 2.5D fallback / hotspot projection */
  uvRect: [number, number, number, number];
  /** Depth occlusion discipline against SHARP splats */
  depthPolicy: 'depth-tested' | 'behind-foreground-boughs' | 'sky-backdrop';
}

export const OUTDOOR_V3_RESERVED_ANCHORS: Record<'desktop' | 'mobile', OutdoorV3SpatialAnchor[]> = {
  desktop: [
    { id: 'sky-aurora', layer: 'sky-dynamic', pos3: [8.76, 14.91, -55.37], uvRect: [0.45, 0.06, 0.82, 0.26], depthPolicy: 'sky-backdrop' },
    { id: 'sky-meteors', layer: 'sky-dynamic', pos3: [-3.0, 15.68, -52.62], uvRect: [0.28, 0.02, 0.68, 0.2], depthPolicy: 'sky-backdrop' },
    { id: 'chimney-smoke', layer: 'atmosphere-dynamic', pos3: [5.02, 3.67, -25.1], uvRect: [0.64, 0.25, 0.678, 0.33], depthPolicy: 'behind-foreground-boughs' },
    { id: 'cabin-eaves-lights', layer: 'light-accent', pos3: [4.72, 0.28, -20.42], uvRect: [0.55, 0.455, 0.8, 0.51], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-left', layer: 'light-accent', pos3: [-3.46, 2.37, -7.75], uvRect: [0.0, 0.0, 0.27, 0.3], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-right', layer: 'light-accent', pos3: [3.05, 1.9, -6.38], uvRect: [0.67, 0.0, 1.0, 0.27], depthPolicy: 'depth-tested' },
    { id: 'lantern-left-kerosene', layer: 'light-accent', pos3: [-2.4, -1.74, -6.15], uvRect: [0.165, 0.805, 0.212, 0.945], depthPolicy: 'depth-tested' },
    { id: 'lantern-right-kerosene', layer: 'light-accent', pos3: [1.94, -1.77, -6.12], uvRect: [0.73, 0.815, 0.775, 0.955], depthPolicy: 'depth-tested' },
    { id: 'cabin-windows-warm', layer: 'light-accent', pos3: [6.33, 0.12, -20.74], uvRect: [0.62, 0.33, 0.89, 0.58], depthPolicy: 'depth-tested' },
    { id: 'prop-snowman-sled', layer: 'standalone-prop', pos3: [5.04, -2.06, -12.39], uvRect: [0.76, 0.67, 0.89, 0.77], depthPolicy: 'depth-tested' },
    { id: 'prop-merry-sign', layer: 'standalone-prop', pos3: [1.66, -1.5, -6.61], uvRect: [0.658, 0.695, 0.742, 0.925], depthPolicy: 'depth-tested' },
    { id: 'portal-cabin-entrance', layer: 'portal-trigger', pos3: [3.93, -2.16, -19.54], uvRect: [0.6, 0.5, 0.72, 0.685], depthPolicy: 'depth-tested' },
  ],
  mobile: [
    { id: 'sky-aurora', layer: 'sky-dynamic', pos3: [11.61, 39.8, -143.25], uvRect: [0.36, 0.15, 0.9, 0.36], depthPolicy: 'sky-backdrop' },
    { id: 'sky-meteors', layer: 'sky-dynamic', pos3: [-0.69, 25.53, -58.05], uvRect: [0.18, 0.08, 0.82, 0.28], depthPolicy: 'sky-backdrop' },
    { id: 'chimney-smoke', layer: 'atmosphere-dynamic', pos3: [4.31, 3.4, -34.68], uvRect: [0.645, 0.395, 0.705, 0.445], depthPolicy: 'behind-foreground-boughs' },
    { id: 'cabin-eaves-lights', layer: 'light-accent', pos3: [4.17, -0.77, -28.42], uvRect: [0.51, 0.5, 0.88, 0.545], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-left', layer: 'light-accent', pos3: [-1.28, 3.38, -5.89], uvRect: [0.0, 0.0, 0.44, 0.28], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-right', layer: 'light-accent', pos3: [1.65, 3.56, -6.49], uvRect: [0.55, 0.0, 1.0, 0.19], depthPolicy: 'depth-tested' },
    { id: 'lantern-left-kerosene', layer: 'light-accent', pos3: [-0.98, -2.76, -5.84], uvRect: [0.22, 0.81, 0.305, 0.91], depthPolicy: 'depth-tested' },
    { id: 'lantern-right-kerosene', layer: 'light-accent', pos3: [1.48, -2.84, -6.33], uvRect: [0.79, 0.795, 0.87, 0.89], depthPolicy: 'depth-tested' },
    { id: 'cabin-windows-warm', layer: 'light-accent', pos3: [6.34, -1.2, -27.14], uvRect: [0.615, 0.44, 0.99, 0.58], depthPolicy: 'depth-tested' },
    { id: 'prop-snowman-sled', layer: 'standalone-prop', pos3: [3.88, -3.57, -16.05], uvRect: [0.75, 0.63, 0.94, 0.705], depthPolicy: 'depth-tested' },
    { id: 'prop-merry-sign', layer: 'standalone-prop', pos3: [1.16, -2.55, -7.07], uvRect: [0.655, 0.7, 0.81, 0.855], depthPolicy: 'depth-tested' },
    { id: 'portal-cabin-entrance', layer: 'portal-trigger', pos3: [3.06, -4.29, -27.8], uvRect: [0.58, 0.525, 0.74, 0.64], depthPolicy: 'depth-tested' },
  ],
};

export const OUTDOOR_V5_1_RESERVED_ANCHORS: Record<'desktop' | 'mobile', OutdoorV3SpatialAnchor[]> = {
  desktop: [
    { id: 'sky-aurora', layer: 'sky-dynamic', pos3: [8.76, 14.91, -55.37], uvRect: [0.45, 0.06, 0.82, 0.26], depthPolicy: 'sky-backdrop' },
    { id: 'sky-meteors', layer: 'sky-dynamic', pos3: [-3.0, 15.68, -52.62], uvRect: [0.28, 0.02, 0.68, 0.2], depthPolicy: 'sky-backdrop' },
    { id: 'chimney-smoke', layer: 'atmosphere-dynamic', pos3: [4.596, 3.349, -22.987], uvRect: [0.64, 0.25, 0.678, 0.33], depthPolicy: 'behind-foreground-boughs' },
    { id: 'cabin-eaves-lights', layer: 'light-accent', pos3: [4.42, 0.26, -19.05], uvRect: [0.55, 0.455, 0.8, 0.51], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-left', layer: 'light-accent', pos3: [-3.42, 2.34, -7.65], uvRect: [0.0, 0.0, 0.27, 0.3], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-right', layer: 'light-accent', pos3: [3.0, 1.87, -6.28], uvRect: [0.67, 0.0, 1.0, 0.27], depthPolicy: 'depth-tested' },
    { id: 'lantern-left-kerosene', layer: 'light-accent', pos3: [-2.366, -1.715, -6.07], uvRect: [0.165, 0.805, 0.212, 0.945], depthPolicy: 'depth-tested' },
    { id: 'lantern-right-kerosene', layer: 'light-accent', pos3: [1.898, -1.732, -5.989], uvRect: [0.73, 0.815, 0.775, 0.955], depthPolicy: 'depth-tested' },
    { id: 'cabin-windows-warm', layer: 'light-accent', pos3: [5.18, 0.15, -19.47], uvRect: [0.62, 0.33, 0.78, 0.58], depthPolicy: 'depth-tested' },
    { id: 'prop-snowman-sled', layer: 'standalone-prop', pos3: [4.785, -1.959, -11.762], uvRect: [0.76, 0.67, 0.89, 0.77], depthPolicy: 'depth-tested' },
    { id: 'prop-merry-sign', layer: 'standalone-prop', pos3: [1.62, -1.469, -6.45], uvRect: [0.658, 0.695, 0.742, 0.925], depthPolicy: 'depth-tested' },
    { id: 'portal-cabin-entrance', layer: 'portal-trigger', pos3: [3.666, -2.005, -18.21], uvRect: [0.6, 0.5, 0.72, 0.685], depthPolicy: 'depth-tested' },
  ],
  mobile: [
    { id: 'sky-aurora', layer: 'sky-dynamic', pos3: [11.61, 39.8, -143.25], uvRect: [0.36, 0.15, 0.9, 0.36], depthPolicy: 'sky-backdrop' },
    { id: 'sky-meteors', layer: 'sky-dynamic', pos3: [-0.69, 25.53, -58.05], uvRect: [0.18, 0.08, 0.82, 0.28], depthPolicy: 'sky-backdrop' },
    { id: 'chimney-smoke', layer: 'atmosphere-dynamic', pos3: [3.856, 3.043, -31.066], uvRect: [0.645, 0.395, 0.705, 0.445], depthPolicy: 'behind-foreground-boughs' },
    { id: 'cabin-eaves-lights', layer: 'light-accent', pos3: [3.74, -0.68, -25.4], uvRect: [0.51, 0.5, 0.88, 0.545], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-left', layer: 'light-accent', pos3: [-1.22, 3.22, -5.6], uvRect: [0.0, 0.0, 0.44, 0.28], depthPolicy: 'depth-tested' },
    { id: 'fg-bough-lights-right', layer: 'light-accent', pos3: [1.58, 3.4, -6.18], uvRect: [0.55, 0.0, 1.0, 0.19], depthPolicy: 'depth-tested' },
    { id: 'lantern-left-kerosene', layer: 'light-accent', pos3: [-0.927, -2.625, -5.546], uvRect: [0.22, 0.81, 0.305, 0.91], depthPolicy: 'depth-tested' },
    { id: 'lantern-right-kerosene', layer: 'light-accent', pos3: [1.388, -2.674, -5.964], uvRect: [0.79, 0.795, 0.87, 0.89], depthPolicy: 'depth-tested' },
    { id: 'cabin-windows-warm', layer: 'light-accent', pos3: [4.66, -0.78, -25.25], uvRect: [0.615, 0.44, 0.865, 0.58], depthPolicy: 'depth-tested' },
    { id: 'prop-snowman-sled', layer: 'standalone-prop', pos3: [3.59, -3.295, -14.752], uvRect: [0.75, 0.63, 0.94, 0.705], depthPolicy: 'depth-tested' },
    { id: 'prop-merry-sign', layer: 'standalone-prop', pos3: [1.08, -2.368, -6.594], uvRect: [0.655, 0.7, 0.81, 0.855], depthPolicy: 'depth-tested' },
    { id: 'portal-cabin-entrance', layer: 'portal-trigger', pos3: [2.722, -3.817, -24.744], uvRect: [0.58, 0.525, 0.74, 0.64], depthPolicy: 'depth-tested' },
  ],
};

export function getOutdoorReservedAnchors(
  variant: 'desktop' | 'mobile',
  masterRev: OutdoorMasterRevision = 'v5_1'
): OutdoorV3SpatialAnchor[] {
  return masterRev === 'v5_1'
    ? OUTDOOR_V5_1_RESERVED_ANCHORS[variant]
    : OUTDOOR_V3_RESERVED_ANCHORS[variant];
}

export function computeCoverFovDeg(
  nativeFovYDeg: number,
  viewportAspect: number,
  overscan: number,
  artAspect: number
): number {
  const halfTanY = Math.tan(THREE.MathUtils.degToRad(nativeFovYDeg * 0.5));
  const halfTanX = halfTanY * artAspect;
  // Cover: viewport fits strictly inside reconstructed artwork frustum without black bars
  const neededHalfTanY = Math.min(halfTanY, halfTanX / Math.max(0.25, viewportAspect));
  const adjusted = neededHalfTanY / Math.max(1.0, overscan);
  return THREE.MathUtils.radToDeg(2 * Math.atan(adjusted));
}

interface SnowContactGlowProxyProps {
  calibration: OutdoorV2TreeCalibration;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  groundCoreColor: string;
  useBloomComposer?: boolean;
  isLite: boolean;
  treeMode?: OutdoorV4TreeMode;
}

/**
 * Ground Contact Fusion Proxy placed directly on SHARP's reconstructed clearing snow plane.
 * Combines:
 * 1. Subtle soft base-contact shadow (grounds the tree skirt in Quiet, releases gracefully in Galaxy)
 * 2. Cozy warm golden snow bounce glaze + restrained snow-hugging stardust shimmer (zero hard disc!)
 * 3. Warm point light softly illuminating surrounding snow & gifts across all 5 Bloom stages
 */
export function SnowContactGlowProxy({
  calibration,
  bloomChoreoRef,
  groundCoreColor,
  useBloomComposer = true,
  isLite,
  treeMode = 'particle',
}: SnowContactGlowProxyProps) {
  const planeQuat = useMemo(() => {
    const n = new THREE.Vector3(...calibration.groundNormal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  }, [calibration.groundNormal]);

  const warmSpillStrength = calibration.snowWarmGlowBoost ?? 0.0;
  const glowUniforms = useMemo(
    () => ({
      uColorCore: { value: new THREE.Color(groundCoreColor) },
      uColorWarm: { value: new THREE.Color('#ffbe66') },
      uStrength: { value: 1.0 },
      uGalaxyReflect: { value: 0.0 },
      uWarmSpill: { value: 0.0 },
      uTime: { value: 0 },
      uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
    }),
    [useBloomComposer]
  );

  const warmGlazeUniforms = useMemo(
    () => ({
      uOpacity: { value: warmSpillStrength },
      uHybridBoost: { value: treeMode === 'hybrid' ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
    }),
    [warmSpillStrength, treeMode, useBloomComposer]
  );

  useEffect(() => {
    glowUniforms.uColorCore.value.set(groundCoreColor);
  }, [groundCoreColor, glowUniforms]);

  const baseAoOpacity = warmSpillStrength > 0 ? 0.50 : 0.42;
  const shadowUniforms = useMemo(
    () => ({
      uOpacity: { value: baseAoOpacity },
      uDirectSrgb: { value: useBloomComposer ? 0.0 : 1.0 },
    }),
    [baseAoOpacity, useBloomComposer]
  );

  // Subtle irregular snow-hugging stardust specks along broken ground curves (zero glowing pad!)
  const moteCount = isLite ? 16 : 28;
  const moteData = useMemo(() => {
    const positions = new Float32Array(moteCount * 3);
    const colors = new Float32Array(moteCount * 3);
    const baseColors = new Float32Array(moteCount * 3);
    const phases = new Float32Array(moteCount);
    const c1 = new THREE.Color('#e6d2a4');
    const c2 = new THREE.Color('#fbf2dc');
    const tmp = new THREE.Color();

    let s = 20261210;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    // Place motes along 3 broken asymmetrical ground drift arcs hugging the snow
    const arcCenters = [-2.42, -0.32, 1.82];
    for (let i = 0; i < moteCount; i++) {
      const arcIdx = i % arcCenters.length;
      const arcSpan = arcIdx === 1 ? 1.18 : 0.96;
      const u = rnd();
      const theta = arcCenters[arcIdx] + (u - 0.5) * arcSpan + (rnd() - 0.5) * 0.16;
      const rNorm = 0.26 + u * 0.44 + (rnd() - 0.5) * 0.12;
      const r = rNorm * calibration.glowRadius * 0.72;
      positions[i * 3] = Math.cos(theta) * r * 1.08;
      // Hug right onto the snow drifts (1.8cm..6.5cm above snow)
      positions[i * 3 + 1] = 0.018 + Math.pow(rnd(), 1.6) * 0.048;
      positions[i * 3 + 2] = Math.sin(theta) * r * 0.88;

      const edgeFade = Math.sin(u * Math.PI);
      const falloff = Math.max(0.18, edgeFade * (1.0 - rNorm * 0.55));
      tmp.copy(c1).lerp(c2, rnd() * 0.55).multiplyScalar(falloff);
      baseColors[i * 3] = tmp.r;
      baseColors[i * 3 + 1] = tmp.g;
      baseColors[i * 3 + 2] = tmp.b;
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
      phases[i] = u * 6.0 + arcIdx * 2.1 + rnd() * 0.8;
    }
    return { positions, colors, baseColors, phases };
  }, [moteCount, groundCoreColor, calibration.glowRadius]);

  const moteTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,250,236,1)');
      g.addColorStop(0.35, 'rgba(248,214,148,0.75)');
      g.addColorStop(1, 'rgba(248,214,148,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => moteTex.dispose(), [moteTex]);

  const motesRef = useRef<THREE.Points | null>(null);
  const baseLightRef = useRef<THREE.PointLight | null>(null);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const choreo = bloomChoreoRef.current;
    const quietTreeStrength = choreo.rootShadowRetention;
    const galaxyReflect = choreo.snowStarlightReflect;
    const breath = 0.93 + 0.07 * Math.sin(t * 1.15);

    // In standalone 'image' control mode, keep snow unlit in Quiet (no golden fairy bounce) until Bloom runs!
    const imageUnlitFactor =
      treeMode === 'image' ? THREE.MathUtils.smoothstep(choreo.u, 0.03, 0.26) : 1.0;
    // Outdoor V4.1: richer warm golden snow bounce pool under gift-free Hybrid tree (warm vs cool snow contrast!)
    const hybridGlazeScale = treeMode === 'hybrid' ? (useBloomComposer ? 1.88 : 2.15) : 1.0;

    glowUniforms.uTime.value = t;
    glowUniforms.uStrength.value =
      quietTreeStrength * breath * imageUnlitFactor * (treeMode === 'hybrid' ? 0.92 : 1.0);
    glowUniforms.uWarmSpill.value = treeMode === 'hybrid' ? 0.115 : 0.0;
    glowUniforms.uGalaxyReflect.value = galaxyReflect * breath;
    glowUniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    shadowUniforms.uOpacity.value =
      baseAoOpacity * quietTreeStrength * (treeMode === 'particle' ? 1.0 : 0.56);
    shadowUniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    warmGlazeUniforms.uTime.value = t;
    warmGlazeUniforms.uHybridBoost.value = treeMode === 'hybrid' ? 1.0 : 0.0;
    warmGlazeUniforms.uDirectSrgb.value = useBloomComposer ? 0.0 : 1.0;
    warmGlazeUniforms.uOpacity.value =
      warmSpillStrength * Math.max(quietTreeStrength * imageUnlitFactor * hybridGlazeScale, galaxyReflect * 0.42) * breath;

    if (baseLightRef.current) {
      // Gifts remain on snow: warm overhead starlight gently lifts gift satin sheen in Stage 3/4!
      baseLightRef.current.intensity = (5.0 + choreo.wAwaken * 0.8 + galaxyReflect * 1.3) * breath;
    }

    if (motesRef.current) {
      const attr = motesRef.current.geometry.attributes.color as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const { baseColors, phases } = moteData;
      const moteVis = Math.max(quietTreeStrength * imageUnlitFactor * (treeMode === 'hybrid' ? 0.68 : 1.0), galaxyReflect * 0.42);
      for (let i = 0; i < moteCount; i++) {
        const idx = i * 3;
        const sh = (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.65 + phases[i]))) * moteVis;
        arr[idx] = baseColors[idx] * sh;
        arr[idx + 1] = baseColors[idx + 1] * sh;
        arr[idx + 2] = baseColors[idx + 2] * sh;
      }
      attr.needsUpdate = true;
    }
  });

  // Tighter, natural footprint directly cradling the tree root & inner snow hollow
  const planeDiameter = calibration.glowRadius * 1.62;

  return (
    <group
      position={[calibration.treeCenter[0], calibration.groundY + 0.042, calibration.treeCenter[2]]}
      quaternion={planeQuat}
    >
      {/* 1. True Tree-Root Contact Shadow (AO) + Pressed-Snow Depression Hollow (eliminates floating disc!) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} renderOrder={4}>
        <planeGeometry args={[calibration.glowRadius * 1.34, calibration.glowRadius * 1.16]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          depthTest
          uniforms={shadowUniforms}
          vertexShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            uniform float uOpacity;
            uniform float uDirectSrgb;
            varying vec2 vUv;
            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              // Organic irregular conifer-skirt snow footprint (avoids geometric compass circle!)
              float ang = atan(p.y, p.x);
              float wobble = 1.0 + 0.095 * sin(ang * 3.0 + 0.6) + 0.065 * cos(ang * 5.0 - 1.1) + 0.04 * sin(ang * 7.0 + 0.3);
              vec2 q = p * vec2(1.0, 1.12);
              float dist = length(q) / wobble;

              // 1) Central Tree-Root Contact AO: rich cool winter shadow directly beneath the trunk & root mound
              float rootShadow = exp(-dist * dist * 6.4) * 0.96;
              // 2) Pressed-Snow Depression Shading: deeper cool shadow along the back-left concave slope of the snow dimple
              //    (away from the front-left lantern & moonlight) creating genuine concave snow compression!
              float slopeDir = clamp((-q.y * 0.76 + q.x * 0.44) * 1.45 + 0.32, 0.0, 1.0);
              float dimpleWall = exp(-pow(dist - 0.32, 2.0) * 22.0) * slopeDir * 0.88;
              // 3) Soft wide conifer-skirt canopy shade anchoring the lower drooping boughs & inner edge onto snow
              float skirtShade = exp(-dist * dist * 2.35) * 0.44;
              float giftArcAO = exp(-pow(dist - 0.58, 2.0) * 16.0) * 0.24;

              float borderFade = 1.0 - smoothstep(0.62, 0.97, dist);
              float ao = clamp((rootShadow + dimpleWall + skirtShade + giftArcAO) * uOpacity * borderFade, 0.0, 0.46);
              if (ao < 0.004) discard;
              // Cool moonlit snow shadow indigo (natural winter snow shade, never muddy black!)
              vec3 col = vec3(0.052, 0.092, 0.225);
              if (uDirectSrgb > 0.5) {
                gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), ao);
              } else {
                gl_FragColor = vec4(col, ao);
              }
            }
          `}
        />
      </mesh>

      {/* 1B. Cozy Lantern-Gold Snow Bounce Glaze (NormalBlending tints bright sunlit snow warmly without white-out!) */}
      {warmSpillStrength > 0 && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0]} renderOrder={4}>
          <planeGeometry
            args={[
              calibration.glowRadius * (treeMode === 'hybrid' ? 2.28 : 1.92),
              calibration.glowRadius * (treeMode === 'hybrid' ? 1.82 : 1.56),
            ]}
          />
          <shaderMaterial
            transparent
            depthWrite={false}
            depthTest
            uniforms={warmGlazeUniforms}
            vertexShader={/* glsl */ `
              varying vec2 vUv;
              void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `}
            fragmentShader={/* glsl */ `
              uniform float uOpacity;
              uniform float uHybridBoost;
              uniform float uTime;
              uniform float uDirectSrgb;
              varying vec2 vUv;
              void main() {
                vec2 p = (vUv - 0.5) * 2.0;
                float ang = atan(p.y, p.x);
                float wobble = 1.0 + 0.08 * sin(ang * 3.0 - 0.4) + 0.05 * cos(ang * 5.0 + 0.8);
                vec2 q = p * vec2(1.0, 1.14);
                float d = length(q) / wobble;
                if (d > 1.0) discard;

                // Soft feathered radial golden reflection matching the kerosene lanterns on bright snow
                float innerPool = exp(-d * d * mix(4.4, 3.0, uHybridBoost));
                float wideWash = exp(-d * d * mix(1.95, 1.45, uHybridBoost)) * mix(0.46, 0.64, uHybridBoost);
                // Preserve crisp dark trunk contact shadow right at the center foot in gift-free Hybrid mode
                float trunkRecess = 1.0 - uHybridBoost * 0.48 * exp(-dot(p * vec2(5.4, 6.8), p * vec2(5.4, 6.8)));
                float snowDriftGrain = 0.88 + 0.12 * sin(p.x * 9.5 + p.y * 7.2 + uTime * 0.35);
                float edge = 1.0 - smoothstep(0.50, 0.98, d);
                float maxAlpha = mix(0.34, 0.54, uHybridBoost);
                float alpha = clamp((innerPool + wideWash) * trunkRecess * snowDriftGrain * edge * uOpacity, 0.0, maxAlpha);
                if (alpha < 0.003) discard;

                // Rich honey-amber & champagne-gold lantern spill matching foreground kerosene lanterns on snow!
                vec3 warmCore = mix(vec3(0.98, 0.78, 0.42), vec3(0.98, 0.66, 0.20), uHybridBoost * 0.68);
                vec3 amberOuter = mix(vec3(0.92, 0.65, 0.28), vec3(0.88, 0.48, 0.12), uHybridBoost * 0.62);
                vec3 col = mix(warmCore, amberOuter, smoothstep(0.08, 0.74, d));
                if (uDirectSrgb > 0.5) {
                  gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), alpha);
                } else {
                  gl_FragColor = vec4(col, alpha);
                }
              }
            `}
          />
        </mesh>
      )}

      {/* 2. Broken, Organic Ground-Flowing Stardust Drift Trails + Subtle Pressed-Snow Rim Light
             (ZERO complete circular ring, ZERO magic-circle hover pad!) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.020, 0]} renderOrder={5}>
        <planeGeometry args={[planeDiameter * 1.02, planeDiameter * 0.88]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          depthTest
          blending={THREE.AdditiveBlending}
          uniforms={glowUniforms}
          vertexShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            uniform vec3 uColorCore;
            uniform vec3 uColorWarm;
            uniform float uStrength;
            uniform float uGalaxyReflect;
            uniform float uWarmSpill;
            uniform float uTime;
            uniform float uDirectSrgb;
            varying vec2 vUv;
            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              float r2 = dot(p, p);
              float r = sqrt(r2);
              float ang = atan(p.y, p.x);

              // A) Subtle concave snow-dimple front rim highlight (catches delicate pale starlight on pressed snow lip)
              float frontLipDir = clamp(p.y * 0.82 - p.x * 0.46 + 0.16, 0.0, 1.0);
              float snowLipRim = exp(-pow(r - 0.36, 2.0) * 34.0) * frontLipDir * 0.068;

              // B) Whisper-soft uneven root reflection + optional cozy snow warm spill (feathered, organic, zero hard disc!)
              float rootBounce = exp(-r2 * 26.0) * (0.032 + 0.014 * sin(ang * 2.0 + 0.9));
              float snowRipple = 0.80 + 0.20 * sin(p.x * 6.2 + p.y * 4.8 + 0.4);
              float warmSnowSpill = exp(-r2 * 4.2) * snowRipple * uWarmSpill;

              // C) 2 Ultra-Subtle Broken Snow-Surface Stardust Trails (>60% empty snow gaps — never a ring!)
              float rWarp1 = r + 0.068 * sin(ang * 2.0 + 0.8) + 0.036 * cos(ang * 3.0 - 0.5);
              float strand1 = exp(-pow(rWarp1 - 0.38, 2.0) * 155.0);
              float break1 = smoothstep(0.28, 0.84, sin(ang * 2.0 - 0.65) * 0.58 + cos(ang * 3.0 + 1.1) * 0.42);
              float flow1 = 0.66 + 0.34 * sin(ang * 6.0 - uTime * 1.15);

              float rWarp2 = r + 0.075 * cos(ang * 2.0 - 1.2) - 0.036 * sin(ang * 4.0 + 0.4);
              float strand2 = exp(-pow(rWarp2 - 0.54, 2.0) * 135.0);
              float break2 = smoothstep(0.36, 0.88, cos(ang * 2.0 + 1.45) * 0.62 + sin(ang * 3.0 - 0.9) * 0.38);
              float flow2 = 0.62 + 0.38 * sin(ang * 5.0 - uTime * 0.92 + 2.0);

              // Fine grainy shimmer texture along the broken snow-drift trails
              float dustGrain = 0.70 + 0.30 * sin(p.x * 38.0 + p.y * 29.0 - uTime * 0.7);
              float driftTrails = (strand1 * break1 * flow1 * 0.095 + strand2 * break2 * flow2 * 0.062) * dustGrain;

              // D) Stage 3/4 Restrained Wide Warm Champagne Reflection on Snowdrifts from Overhead Galaxy
              //    (broad, soft, non-circular snow-ripple wash — strictly capped <= 0.13 so ZERO bright disc!)
              float rippleMod = 0.76 + 0.24 * sin(p.x * 7.5 + p.y * 5.2 + 0.6);
              float galaxySnowWash = exp(-r2 * 2.65) * rippleMod * 0.115 * uGalaxyReflect;

              float borderFade = 1.0 - smoothstep(0.58, 0.94, r);
              float quietPart = (rootBounce + warmSnowSpill + snowLipRim + driftTrails) * uStrength;
              float intensity = (quietPart + galaxySnowWash) * borderFade;

              // Crisp pale champagne & warm ivory tint (zero heavy yellow fog!)
              vec3 col = mix(
                vec3(0.98, 0.92, 0.78),
                mix(vec3(0.96, 0.87, 0.68), uColorCore, smoothstep(0.22, 0.58, r)),
                smoothstep(0.0, 0.34, r)
              );
              col = mix(col, vec3(0.97, 0.94, 0.88), clamp(snowLipRim * 8.0, 0.0, 0.55));

              float outAlpha = clamp(intensity, 0.0, 0.22);
              if (outAlpha < 0.003) discard;
              if (uDirectSrgb > 0.5) {
                gl_FragColor = vec4(pow(max(min(col, vec3(1.0)), vec3(0.0)), vec3(1.0 / 2.2)), outAlpha);
              } else {
                gl_FragColor = vec4(col, outAlpha);
              }
            }
          `}
        />
      </mesh>

      {/* 3. Balanced Warm Point Light illuminating the inner faces & satin lids of the flanking gifts */}
      <pointLight
        ref={baseLightRef}
        position={[0, 0.90, 0.45]}
        color="#f7cf86"
        intensity={5.0}
        distance={10}
        decay={2}
      />

      {/* 4. Broken Ground-Flowing Snow-Hugging Stardust Motes */}
      <points ref={motesRef} renderOrder={6} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[moteData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[moteData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={moteTex}
          size={0.048}
          vertexColors
          transparent
          opacity={0.30}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}

interface OutdoorV2SnowfallProps {
  calibration: OutdoorV2TreeCalibration;
  isLite: boolean;
}

/**
 * Lightweight 3-depth volumetric snowfall calibrated directly into SHARP metric camera space
 * so flakes drift naturally in front of the lantern, around/behind the particle Christmas tree,
 * and across the snowy clearing without overwhelming the photographic master.
 */
export function OutdoorV2Snowfall({ calibration, isLite }: OutdoorV2SnowfallProps) {
  const nearRef = useRef<THREE.Points | null>(null);
  const midRef = useRef<THREE.Points | null>(null);

  const [crispTex, bokehTex] = useMemo(() => {
    const makeTex = (bokeh: boolean) => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
        if (!bokeh) {
          g.addColorStop(0, 'rgba(255,255,255,0.98)');
          g.addColorStop(0.32, 'rgba(232,242,255,0.72)');
          g.addColorStop(1, 'rgba(200,220,248,0)');
        } else {
          g.addColorStop(0, 'rgba(255,250,240,0.58)');
          g.addColorStop(0.55, 'rgba(225,235,250,0.22)');
          g.addColorStop(1, 'rgba(210,224,245,0)');
        }
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    };
    return [makeTex(false), makeTex(true)];
  }, []);

  useEffect(() => {
    return () => {
      crispTex.dispose();
      bokehTex.dispose();
    };
  }, [crispTex, bokehTex]);

  const midCount = isLite ? 180 : 420;
  const nearCount = isLite ? 32 : 76;
  const [zNear, zFar] = calibration.snowZRange;
  const [yMin, yMax] = calibration.snowYRange;
  const halfX = calibration.snowHalfX;

  const buildLayer = (count: number, z0: number, z1: number, speedMin: number, speedSpan: number) => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const meta: Array<{ speed: number; phase: number; drift: number }> = [];
    const cCool = new THREE.Color('#e6f0ff');
    const cWarm = new THREE.Color('#ffebc6');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const z = z0 + Math.random() * (z1 - z0);
      const depthScale = Math.abs(z) / 14.0;
      const x = (Math.random() * 2 - 1) * halfX * Math.max(0.45, depthScale);
      const y = yMin + Math.random() * (yMax - yMin);
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const dTree = Math.hypot(x - calibration.treeCenter[0], z - calibration.treeCenter[2]);
      const warmMix = Math.exp(-(dTree * dTree) / 22.0) * 0.72 + (Math.random() < 0.16 ? 0.45 : 0);
      tmp.copy(cCool).lerp(cWarm, Math.min(1, warmMix));
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      meta.push({
        speed: speedMin + Math.random() * speedSpan,
        phase: Math.random() * Math.PI * 2,
        drift: 0.14 + Math.random() * 0.28,
      });
    }
    return { positions, colors, meta };
  };

  const midData = useMemo(
    () => buildLayer(midCount, zNear - 3.5, zFar, 0.42, 0.65),
    [midCount, zNear, zFar, halfX, yMin, yMax]
  );
  const nearData = useMemo(
    () => buildLayer(nearCount, zNear, zNear - 5.5, 0.58, 0.72),
    [nearCount, zNear, halfX, yMin, yMax]
  );

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();

    const step = (
      pts: THREE.Points | null,
      meta: Array<{ speed: number; phase: number; drift: number }>,
      count: number
    ) => {
      if (!pts) return;
      const attr = pts.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const m = meta[i];
        arr[idx + 1] -= m.speed * dt;
        arr[idx] += (0.08 + Math.sin(t * 0.7 + m.phase) * m.drift) * dt;
        if (arr[idx + 1] < yMin) {
          arr[idx + 1] = yMax;
          const depthScale = Math.abs(arr[idx + 2]) / 14.0;
          arr[idx] = (Math.random() * 2 - 1) * halfX * Math.max(0.45, depthScale);
        }
      }
      attr.needsUpdate = true;
    };

    step(midRef.current, midData.meta, midCount);
    step(nearRef.current, nearData.meta, nearCount);
  });

  return (
    <group name="OutdoorV2VolumetricSnowfall">
      <points ref={midRef} renderOrder={7} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[midData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[midData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={crispTex}
          size={0.11}
          vertexColors
          transparent
          opacity={0.58}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      <points ref={nearRef} renderOrder={8} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[nearData.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[nearData.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={bokehTex}
          size={0.28}
          vertexColors
          transparent
          opacity={0.26}
          sizeAttenuation
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}

interface OutdoorV2ParticleTreeAssemblyProps {
  sceneState: SceneState;
  bloomProgressRef: MutableRefObject<number>;
  bloomChoreoRef: MutableRefObject<OutdoorBloomChoreographyState>;
  calibration: OutdoorV2TreeCalibration;
  appearance: AppearanceConfig;
  config: SceneConfig;
  photos: GalleryPhoto[];
  audioMetricsRef: MutableRefObject<AudioMetrics>;
  handDataRef: MutableRefObject<HandData>;
  focusedPhotoId: string | null;
  onSelectPhoto: (id: string | null) => void;
  useBloomComposer?: boolean;
  isLite: boolean;
  hideProceduralGifts?: boolean;
  treeMode?: OutdoorV4TreeMode;
}

/**
 * Midnight Glow Outdoor V2 Stardust-Sculpted Tree Assembly mounted in SHARP metric 3D space:
 * Drives the reversible 5-stage Bloom choreography (3.8s forward / 2.4s return),
 * GPU-accelerated 40k particles + galaxy main-vein ribbons, snow-grounded gifts, and mobile-adaptive Polaroids.
 */
export function OutdoorV2ParticleTreeAssembly({
  sceneState,
  bloomProgressRef,
  bloomChoreoRef,
  calibration,
  appearance,
  config,
  photos,
  audioMetricsRef,
  handDataRef,
  focusedPhotoId,
  onSelectPhoto,
  useBloomComposer = true,
  isLite,
  hideProceduralGifts = false,
  treeMode = 'particle',
}: OutdoorV2ParticleTreeAssemblyProps) {
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const galaxySpinRef = useRef(0);
  const rotVelYRef = useRef(0);
  const pitchRef = useRef(0);
  const pinchLockUntilRef = useRef(0);

  // Cleanly release any residual hand spin & stage override on unmount / scene exit
  useEffect(() => {
    return () => {
      rotVelYRef.current = 0;
      pitchRef.current = 0;
    };
  }, []);

  useFrame((_state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);

    // Advance continuous reversible 5-stage Bloom timeline (3.8s forward / 2.4s return)
    // Pass unclamped rawDelta so stepBloomChoreography's 100ms spike guard keeps wall-clock pacing accurate down to 10 FPS
    const choreo = bloomChoreoRef.current;
    stepBloomChoreography(choreo, sceneState, rawDelta);
    bloomProgressRef.current = choreo.u;

    const hand = handDataRef.current;
    const nowMs = performance.now();
    if (hand.source === 'camera' && hand.gesture === 'PINCH') {
      pinchLockUntilRef.current = nowMs + 480;
    }

    const allowHandExplore =
      hand.source === 'camera' &&
      hand.isPresent &&
      !focusedPhotoId &&
      nowMs > pinchLockUntilRef.current &&
      hand.gesture !== 'PINCH';

    if (allowHandExplore) {
      if (Math.abs(hand.vx) > 0.0001) {
        const gain = choreo.wGalaxy > 0.3 ? 3.8 : 2.9;
        rotVelYRef.current = THREE.MathUtils.clamp(rotVelYRef.current + hand.vx * gain, -2.4, 2.4);
      }
      if (Math.abs(hand.vy) > 0.0001) {
        pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + hand.vy * 0.55, -0.22, 0.22);
      }
    }

    rotVelYRef.current *= Math.exp(-delta * 3.4);
    if (Math.abs(rotVelYRef.current) < 0.0005) rotVelYRef.current = 0;
    if (!allowHandExplore || Math.abs(hand.vy) < 0.0001) {
      pitchRef.current *= Math.exp(-delta * 1.8);
    }

    // In Bloom galaxy mode, hand swipe & calm orbital drift spin directly along the tilted galaxy normal
    // (preserving the diagonal galaxy plane without wobbling the grounded gift ring!)
    if (choreo.wGalaxy > 0.02 && !focusedPhotoId && choreo.stageOverride === null) {
      const calmDrift = appearance.motion.treeRotationSpeed * 0.18 * choreo.wGalaxy;
      galaxySpinRef.current += (calmDrift + rotVelYRef.current * 0.72) * delta;
    } else if (choreo.u <= 0.002) {
      galaxySpinRef.current = 0;
    }

    const group = spinGroupRef.current;
    if (!group) return;
    // Subtle hand pitch tilt only; keep tree & grounded gifts firmly anchored to snow clearing orientation
    const quietSpin = choreo.wGalaxy < 0.15 ? rotVelYRef.current * 0.45 : 0;
    if (Math.abs(quietSpin) > 0.0005) {
      group.rotation.y += quietSpin * delta;
    } else if (Math.abs(group.rotation.y) > 0.0005) {
      // Gently recenter toward 0 when returning to Quiet so default framing stays pristine
      group.rotation.y *= Math.exp(-delta * 3.5);
    }
    group.rotation.x += (pitchRef.current * (1.0 - choreo.wGalaxy * 0.6) - group.rotation.x) * Math.min(1, delta * 4.5);
  });

  return (
    <group name="OutdoorV2ParticleTreeWorld">
      {/* Grounded Contact Shadow & Restrained Golden Snow Reflection aligned to reconstructed snow plane */}
      <SnowContactGlowProxy
        calibration={calibration}
        bloomChoreoRef={bloomChoreoRef}
        groundCoreColor={config.ringColor}
        useBloomComposer={useBloomComposer}
        isLite={isLite}
        treeMode={treeMode}
      />

      {/* Metric-Positioned & Scaled Midnight Glow Stardust Tree + Tilted Galaxy Polaroids */}
      <group
        position={calibration.treeCenter}
        scale={calibration.treeScale}
        rotation={[0, -Math.PI / 4, 0]}
      >
        <group ref={spinGroupRef}>
          <OutdoorV2HybridTree
            bloomChoreoRef={bloomChoreoRef}
            galaxySpinRef={galaxySpinRef}
            audioMetricsRef={audioMetricsRef}
            calibration={calibration}
            color1={config.particleColor1}
            color2={config.particleColor2}
            starColor={config.starColor}
            garlandColors={config.garlandColors}
            boxColor1={config.boxColor1}
            boxColor2={config.boxColor2}
            ribbonColor={config.ribbonColor}
            bellColor={config.bellColor}
            twinkleIntensity={appearance.motion.twinkleIntensity}
            garlandFlowSpeed={appearance.motion.garlandFlowSpeed}
            useBloomComposer={useBloomComposer}
            isLite={isLite}
            hideProceduralGifts={hideProceduralGifts}
            treeMode={treeMode}
          />
          <PhotoGallery3D
            photos={photos}
            bloomProgressRef={bloomProgressRef}
            bloomChoreoRef={bloomChoreoRef}
            galaxySpinRef={galaxySpinRef}
            handDataRef={handDataRef}
            focusedPhotoId={focusedPhotoId}
            onSelectPhoto={onSelectPhoto}
            accentColor={config.accentColor}
            polaroidStyle={appearance.features}
            floatAmp={appearance.motion.polaroidFloatAmp}
            revealInBloomOnly
            galaxyCenterX={calibration.galaxyCenterX}
            galaxyCenterYOff={calibration.galaxyCenterYOff}
          />
        </group>
      </group>
    </group>
  );
}
