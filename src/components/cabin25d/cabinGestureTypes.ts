export type CabinGestureKind = 'IDLE' | 'POINT' | 'PINCH' | 'OPEN_PALM' | 'FIST';

export type CabinGestureStage = 'idle' | 'camera' | 'model' | 'ready' | 'error';

/**
 * Pinch Lock intent state for drift-free Air Trackpad clicking:
 *  - FREE:    Normal fingertip relative cursor control
 *  - LOCKED:  Thumb & index approaching (click intent detected) -> cursor hard-frozen at target
 *  - PINCHED: True pinch threshold crossed -> single-shot click fired at locked coordinates
 */
export type PinchLockPhase = 'FREE' | 'LOCKED' | 'PINCHED';

export interface HandLandmark21 {
  x: number;
  y: number;
  z: number;
}

/**
 * Shared mutable ref payload written by the decoupled MediaPipe gesture scheduler
 * and read at 60fps by VintageCabinGaussianScene's existing Three.js render loop
 * with zero per-frame React re-renders.
 */
export interface CabinGestureFrame {
  /** Whether Vintage Noel gesture mode is turned ON */
  enabled: boolean;
  /** Whether a hand is currently tracked inside the camera frame */
  isPresent: boolean;
  /** Classified stable gesture state */
  gesture: CabinGestureKind;
  /** Smoothed normalized screen pointer [0..1] (horizontally mirrored for selfie cam) */
  pointerX: number;
  pointerY: number;
  /** Smoothed normalized palm center [0..1] (mirrored) */
  palmX: number;
  palmY: number;
  /** Frame-step palm delta for Open Palm camera orbit (deadzone-filtered & clamped) */
  palmDx: number;
  palmDy: number;
  /** Monotonically incremented ONCE per distinct Pinch rising edge (never repeats while held) */
  pinchSequence: number;
  /** Pre-pinch stabilized pointer coordinates locked when Pinch fires */
  pinchX: number;
  pinchY: number;
  /** Normalized thumb-index ratio (debug / cursor micro-feedback) */
  pinchRatio: number;
  /** Pinch Lock intent phase (FREE -> LOCKED -> PINCHED -> LOCKED -> FREE) */
  pinchLockPhase: PinchLockPhase;
  /** Timestamp (ms) of the latest processed inference frame */
  timestamp: number;
  /** Pinch sequence already consumed by a modal overlay (prevents 3D scene click-through) */
  consumedPinchSequence: number;
  /** Brief cooldown timestamp (ms) after closing a modal so residual gestures never trigger the 3D scene */
  sceneCooldownUntil: number;
  /** Label of the 3D object currently hovered by the gesture cursor (written by scene) */
  hoveredTargetId: string | null;
  /** Visually magnetized screen X/Y [0..1] when gently pulled toward a nearby 3D hotspot */
  snappedX: number;
  snappedY: number;
  /** Whether the cursor is currently gently magnetized to a 3D hotspot */
  isMagnetSnapped: boolean;
}

export function createEmptyCabinGestureFrame(enabled = false): CabinGestureFrame {
  return {
    enabled,
    isPresent: false,
    gesture: 'IDLE',
    pointerX: 0.5,
    pointerY: 0.5,
    palmX: 0.5,
    palmY: 0.5,
    palmDx: 0,
    palmDy: 0,
    pinchSequence: 0,
    pinchX: 0.5,
    pinchY: 0.5,
    pinchRatio: 1,
    pinchLockPhase: 'FREE',
    timestamp: 0,
    consumedPinchSequence: 0,
    sceneCooldownUntil: 0,
    hoveredTargetId: null,
    snappedX: 0.5,
    snappedY: 0.5,
    isMagnetSnapped: false,
  };
}
