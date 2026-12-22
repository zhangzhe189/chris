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
  /** Tight cover overscan (1.035 keeps 100% of A-frame beams & rug framing with safe parallax margin) */
  overscan: number;
}

/**
 * Carefully bounded single-image SHARP camera presets for Hidden Christmas Attic.
 * Never exceeds the safe depth cone — prioritizes crisp beams, window, bed & furniture integrity
 * over wide synthetic orbiting.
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
 * Honest temporary mobile portrait framing presets for the 16:9 master:
 * Because no independent 9:16 mobile master exists yet, portrait viewports NEVER stretch
 * the image; instead they use unstretched cover framing + curated horizontal gaze presets
 * (`desk` left, `overview` center bed/window, `memories` right credenza) + smooth touch pan.
 */
export const ATTIC_CAMERA_PRESETS_MOBILE: Record<AtticViewPreset, AtticCameraPresetPose> = {
  overview: {
    truckXFrac: 0.0,
    truckYFrac: 0.0,
    dollyFrac: -0.04,
    lookXFrac: 0.0,
    lookYFrac: -0.01,
    overscan: 1.0,
  },
  desk: {
    truckXFrac: -0.04,
    truckYFrac: -0.015,
    dollyFrac: 0.03,
    lookXFrac: -0.34,
    lookYFrac: -0.065,
    overscan: 1.0,
  },
  bed: {
    truckXFrac: 0.0,
    truckYFrac: 0.01,
    dollyFrac: 0.02,
    lookXFrac: 0.0,
    lookYFrac: 0.02,
    overscan: 1.0,
  },
  memories: {
    truckXFrac: 0.04,
    truckYFrac: -0.02,
    dollyFrac: 0.03,
    lookXFrac: 0.36,
    lookYFrac: -0.065,
    overscan: 1.0,
  },
};

/**
 * Tight safe exploration bounds derived from Apple SHARP single-image geometry limits.
 * Prevents furniture stretching, beam tearing, or exposed void edges.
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
    // Allow slightly wider horizontal gaze sweep on portrait viewports so left desk & right credenza
    // remain reachable without stretching the 16:9 reconstruction
    maxYawRad: 0.42,
    maxPitchRad: 0.085,
    maxTruckXFrac: 0.085,
    maxTruckYFrac: 0.04,
    minDollyFrac: -0.05,
    maxDollyFrac: 0.15,
    parallaxYawRad: 0.018,
    parallaxPitchRad: 0.01,
  },
} as const;

export function getAtticFocusPoseForTarget(
  targetId: AtticCoreTargetId,
  isPortrait: boolean
): AtticCameraPresetPose {
  const anchor = getAtticAnchorById(targetId);
  const presets = isPortrait ? ATTIC_CAMERA_PRESETS_MOBILE : ATTIC_CAMERA_PRESETS_DESKTOP;
  const base = presets[anchor.focusPreset];
  const [lx, ly, dollyDelta] = anchor.focusLookOffset;
  return {
    truckXFrac: base.truckXFrac * 0.85,
    truckYFrac: base.truckYFrac * 0.85,
    dollyFrac: Math.min(0.16, base.dollyFrac + Math.abs(dollyDelta) * 0.35),
    lookXFrac: isPortrait ? base.lookXFrac * 0.65 + lx * 0.65 : lx,
    lookYFrac: ly,
    overscan: isPortrait ? 1.0 : 1.06,
  };
}

/** Computes locked-aspect cover stage geometry for 2.5D fallback (zero distortion) */
export interface Attic25DStageGeometry {
  width: number;
  height: number;
  left: number;
  top: number;
  isPortrait: boolean;
}

export function computeAttic25DStage(
  vw: number,
  vh: number,
  panFracX: number
): Attic25DStageGeometry {
  const artAspect = 16 / 9;
  const viewAspect = vw / Math.max(1, vh);
  const isPortrait = viewAspect < 0.88;

  let width: number;
  let height: number;
  if (viewAspect >= artAspect) {
    width = vw * 1.04;
    height = width / artAspect;
  } else {
    height = vh * 1.04;
    width = height * artAspect;
  }

  const maxShiftX = Math.max(0, (width - vw) * 0.5);
  const clampedPan = Math.max(-1, Math.min(1, panFracX));
  const left = (vw - width) * 0.5 - clampedPan * maxShiftX;
  const top = (vh - height) * 0.5;

  return { width, height, left, top, isPortrait };
}
