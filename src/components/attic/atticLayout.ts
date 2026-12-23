import type { AtticViewportVariant } from './atticAssets';
import type { AtticCoreTargetId, AtticViewPreset } from './atticInteractiveData';
import { getAtticAnchorById } from './atticInteractiveData';

export interface AtticCameraPresetPose {
  /** Base camera position offset relative to bedPivotZ (matches 1F VintageCabinGaussianScene convention) */
  posFrac: [number, number, number];
  /** Base 3D orbit pivot / lookAt target relative to bedPivotZ (`[0, 0, -1]` = exact bed center depth) */
  targetFrac: [number, number, number];
  /** Cover overscan providing clean margin for bed-centered spherical parallax without exposing borders */
  overscan: number;
  /** Scales subtle idle mouse parallax in closer focused presets */
  parallaxScale: number;
}

/**
 * Bed-centered 3D orbital presets for Desktop 16:9 Hidden Christmas Attic.
 * Mirrors 1F Vintage Noel's tree-centered spherical orbit, pivoting around the measured 3D bed center!
 */
export const ATTIC_CAMERA_PRESETS_DESKTOP: Record<AtticViewPreset, AtticCameraPresetPose> = {
  overview: {
    posFrac: [0.0, 0.0, 0.0],
    targetFrac: [0.0, 0.0, -1.0],
    overscan: 1.045,
    parallaxScale: 1.0,
  },
  desk: {
    posFrac: [-0.075, -0.015, -0.14],
    targetFrac: [-0.20, -0.055, -0.96],
    overscan: 1.06,
    parallaxScale: 0.55,
  },
  bed: {
    posFrac: [0.0, 0.005, -0.16],
    targetFrac: [0.0, -0.01, -1.0],
    overscan: 1.05,
    parallaxScale: 0.65,
  },
  memories: {
    posFrac: [0.08, -0.015, -0.14],
    targetFrac: [0.22, -0.05, -0.96],
    overscan: 1.06,
    parallaxScale: 0.55,
  },
};

/**
 * Bed-centered 3D orbital presets for the independent Mobile 9:16 reconstruction.
 * Keeps the soaring A-frame ceiling, window, bed, desk & credenza crisp inside SHARP's safe cone.
 */
export const ATTIC_CAMERA_PRESETS_MOBILE: Record<AtticViewPreset, AtticCameraPresetPose> = {
  overview: {
    posFrac: [0.0, 0.0, 0.0],
    targetFrac: [0.0, 0.0, -1.0],
    overscan: 1.025,
    parallaxScale: 0.85,
  },
  desk: {
    posFrac: [-0.032, -0.014, -0.08],
    targetFrac: [-0.115, -0.04, -0.98],
    overscan: 1.03,
    parallaxScale: 0.5,
  },
  bed: {
    posFrac: [0.0, -0.008, -0.11],
    targetFrac: [0.0, -0.025, -1.0],
    overscan: 1.035,
    parallaxScale: 0.6,
  },
  memories: {
    posFrac: [0.034, -0.014, -0.08],
    targetFrac: [0.122, -0.038, -0.98],
    overscan: 1.03,
    parallaxScale: 0.5,
  },
};

/**
 * Tight safe bed-centered spherical orbit bounds matched to Apple SHARP's depth cone.
 * Because the camera orbits around the bed rather than panning blindly into outer voids,
 * yaw/pitch deliver rich foreground-vs-background 3D parallax with zero edge tearing!
 */
export const ATTIC_SAFE_CAMERA_LIMITS = {
  desktop: {
    maxYawRad: 0.20,
    maxPitchRad: 0.10,
    maxTruckXFrac: 0.08,
    maxTruckYFrac: 0.045,
    minDollyFrac: -0.05,
    maxDollyFrac: 0.24,
    parallaxYawRad: 0.046,
    parallaxPitchRad: 0.020,
  },
  mobile: {
    maxYawRad: 0.145,
    maxPitchRad: 0.085,
    maxTruckXFrac: 0.065,
    maxTruckYFrac: 0.04,
    minDollyFrac: -0.04,
    maxDollyFrac: 0.20,
    parallaxYawRad: 0.028,
    parallaxPitchRad: 0.014,
  },
} as const;

export function getAtticFocusPoseForTarget(
  targetId: AtticCoreTargetId | 'pillow-pine',
  variant: AtticViewportVariant
): AtticCameraPresetPose {
  if (targetId === 'pillow-pine') {
    if (variant === 'mobile') {
      return {
        posFrac: [-0.018, -0.008, -0.12],
        targetFrac: [-0.065, -0.025, -0.98],
        overscan: 1.035,
        parallaxScale: 0.25,
      };
    }
    return {
      posFrac: [-0.032, -0.008, -0.17],
      targetFrac: [-0.105, -0.025, -0.98],
      overscan: 1.055,
      parallaxScale: 0.25,
    };
  }
  const anchor = getAtticAnchorById(targetId);
  const presets = variant === 'mobile' ? ATTIC_CAMERA_PRESETS_MOBILE : ATTIC_CAMERA_PRESETS_DESKTOP;
  const base = presets[anchor.focusPreset];
  const [lx, ly, dollyDelta] = anchor.focusLookOffset;
  if (variant === 'mobile') {
    return {
      posFrac: [
        base.posFrac[0],
        base.posFrac[1],
        Math.max(-0.14, base.posFrac[2] - Math.abs(dollyDelta) * 0.22),
      ],
      targetFrac: [...base.targetFrac],
      overscan: 1.035,
      parallaxScale: 0.25,
    };
  }
  return {
    posFrac: [
      base.posFrac[0] * 0.9,
      base.posFrac[1] * 0.9,
      Math.max(-0.20, base.posFrac[2] - Math.abs(dollyDelta) * 0.28),
    ],
    targetFrac: [lx * 0.88, ly * 0.88, -0.96],
    overscan: 1.06,
    parallaxScale: 0.25,
  };
}

/** Computes locked-aspect cover stage geometry for 2.5D fallback (zero distortion on both 16:9 & 9:16) */
export interface Attic25DStageGeometry {
  width: number;
  height: number;
  left: number;
  top: number;
  variant: AtticViewportVariant;
}

export function computeAttic25DStage(
  vw: number,
  vh: number,
  variant: AtticViewportVariant,
  panFracX: number
): Attic25DStageGeometry {
  const artAspect = variant === 'mobile' ? 9 / 16 : 16 / 9;
  const viewAspect = vw / Math.max(1, vh);

  let width: number;
  let height: number;
  if (viewAspect >= artAspect) {
    width = vw * 1.03;
    height = width / artAspect;
  } else {
    height = vh * 1.03;
    width = height * artAspect;
  }

  const maxShiftX = Math.max(0, (width - vw) * 0.5);
  const clampedPan = Math.max(-1, Math.min(1, panFracX));
  const left = (vw - width) * 0.5 - clampedPan * maxShiftX;
  const top = (vh - height) * 0.5;

  return { width, height, left, top, variant };
}
