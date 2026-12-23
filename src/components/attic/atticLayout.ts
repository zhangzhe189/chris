import type { AtticViewportVariant } from './atticAssets';
import type { AtticCoreTargetId, AtticViewPreset } from './atticInteractiveData';
import { getAtticAnchorById } from './atticInteractiveData';

export interface AtticCameraPresetPose {
  /** Normalized horizontal camera offset relative to sceneDepthZ0 */
  truckXFrac: number;
  /** Normalized vertical camera offset relative to sceneDepthZ0 */
  truckYFrac: number;
  /** Normalized forward dolly offset relative to sceneDepthZ0 */
  dollyFrac: number;
  /** Target look point offset [x, y] normalized to sceneDepthZ0 */
  lookXFrac: number;
  lookYFrac: number;
  /** Tight cover overscan keeping beams, window & rug intact with safe parallax margin */
  overscan: number;
}

/**
 * Bounded single-image SHARP camera presets for Desktop 16:9 Hidden Christmas Attic.
 */
export const ATTIC_CAMERA_PRESETS_DESKTOP: Record<AtticViewPreset, AtticCameraPresetPose> = {
  overview: {
    truckXFrac: 0.0,
    truckYFrac: 0.0,
    dollyFrac: 0.0,
    lookXFrac: 0.0,
    lookYFrac: 0.0,
    overscan: 1.032,
  },
  desk: {
    truckXFrac: -0.055,
    truckYFrac: -0.018,
    dollyFrac: 0.085,
    lookXFrac: -0.22,
    lookYFrac: -0.065,
    overscan: 1.055,
  },
  bed: {
    truckXFrac: 0.0,
    truckYFrac: 0.008,
    dollyFrac: 0.065,
    lookXFrac: 0.0,
    lookYFrac: 0.015,
    overscan: 1.045,
  },
  memories: {
    truckXFrac: 0.058,
    truckYFrac: -0.022,
    dollyFrac: 0.09,
    lookXFrac: 0.24,
    lookYFrac: -0.065,
    overscan: 1.055,
  },
};

/**
 * Bounded single-image SHARP camera presets for the independent Mobile 9:16 reconstruction.
 * Full vertical attic (ridge beam, upper/lower garlands, window, bed, desk, credenza & rug)
 * sits naturally inside the default overview without any horizontal clipping or stretching!
 */
export const ATTIC_CAMERA_PRESETS_MOBILE: Record<AtticViewPreset, AtticCameraPresetPose> = {
  overview: {
    truckXFrac: 0.0,
    truckYFrac: 0.0,
    dollyFrac: 0.0,
    lookXFrac: 0.0,
    lookYFrac: 0.0,
    overscan: 1.0,
  },
  desk: {
    truckXFrac: -0.015,
    truckYFrac: -0.014,
    dollyFrac: 0.055,
    lookXFrac: -0.098,
    lookYFrac: -0.04,
    overscan: 1.02,
  },
  bed: {
    truckXFrac: 0.0,
    truckYFrac: -0.01,
    dollyFrac: 0.075,
    lookXFrac: 0.0,
    lookYFrac: -0.025,
    overscan: 1.03,
  },
  memories: {
    truckXFrac: 0.016,
    truckYFrac: -0.014,
    dollyFrac: 0.055,
    lookXFrac: 0.106,
    lookYFrac: -0.038,
    overscan: 1.02,
  },
};

/**
 * Tight safe exploration bounds matched to each independent SHARP depth cone.
 * Prevents furniture stretching, beam tearing, or exposed void edges on both variants.
 */
export const ATTIC_SAFE_CAMERA_LIMITS = {
  desktop: {
    maxYawRad: 0.145,
    maxPitchRad: 0.075,
    maxTruckXFrac: 0.068,
    maxTruckYFrac: 0.036,
    minDollyFrac: -0.035,
    maxDollyFrac: 0.17,
    parallaxYawRad: 0.026,
    parallaxPitchRad: 0.014,
  },
  mobile: {
    maxYawRad: 0.14,
    maxPitchRad: 0.082,
    maxTruckXFrac: 0.062,
    maxTruckYFrac: 0.04,
    minDollyFrac: -0.03,
    maxDollyFrac: 0.18,
    parallaxYawRad: 0.02,
    parallaxPitchRad: 0.012,
  },
} as const;

export function getAtticFocusPoseForTarget(
  targetId: AtticCoreTargetId,
  variant: AtticViewportVariant
): AtticCameraPresetPose {
  const anchor = getAtticAnchorById(targetId);
  const presets = variant === 'mobile' ? ATTIC_CAMERA_PRESETS_MOBILE : ATTIC_CAMERA_PRESETS_DESKTOP;
  const base = presets[anchor.focusPreset];
  const [lx, ly, dollyDelta] = anchor.focusLookOffset;
  return {
    truckXFrac: base.truckXFrac * 0.9,
    truckYFrac: base.truckYFrac * 0.9,
    dollyFrac: Math.min(0.16, base.dollyFrac + Math.abs(dollyDelta) * 0.3),
    lookXFrac: variant === 'mobile' ? base.lookXFrac : lx,
    lookYFrac: variant === 'mobile' ? base.lookYFrac : ly,
    overscan: variant === 'mobile' ? 1.045 : 1.06,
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
