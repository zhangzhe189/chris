import type {
  CabinGestureFrame,
  CabinGestureKind,
  HandLandmark21,
  PinchLockPhase,
} from './cabinGestureTypes';

// [mcp, pip, tip] for Index, Middle, Ring, Pinky
const FOUR_FINGERS: ReadonlyArray<readonly [number, number, number]> = [
  [5, 6, 8],
  [9, 10, 12],
  [13, 14, 16],
  [17, 18, 20],
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampRange(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function distAspect(a: HandLandmark21, b: HandLandmark21, aspect: number): number {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Lightweight 1D One-Euro velocity-adaptive filter:
 * - Rock-steady smoothing when finger hovers slowly over a small 3D object
 * - Crisp, low-latency response when sweeping across the cabin
 */
class OneEuroAxis {
  private prevValue = 0.5;
  private prevDeriv = 0;
  private initialized = false;

  constructor(
    private readonly minCutoff: number,
    private readonly beta: number,
    private readonly dCutoff = 1.2
  ) {}

  reset(val = 0.5, markInitialized = false) {
    this.prevValue = val;
    this.prevDeriv = 0;
    this.initialized = markInitialized;
  }

  private alpha(cutoff: number, dtSec: number): number {
    const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
    return 1 / (1 + tau / Math.max(0.008, dtSec));
  }

  filter(raw: number, dtSec: number): number {
    if (!this.initialized) {
      this.prevValue = raw;
      this.prevDeriv = 0;
      this.initialized = true;
      return raw;
    }
    const deriv = (raw - this.prevValue) / Math.max(0.008, dtSec);
    const aD = this.alpha(this.dCutoff, dtSec);
    const smoothDeriv = this.prevDeriv + aD * (deriv - this.prevDeriv);
    this.prevDeriv = smoothDeriv;

    const cutoff = this.minCutoff + this.beta * Math.abs(smoothDeriv);
    const aX = this.alpha(cutoff, dtSec);
    const next = this.prevValue + aX * (raw - this.prevValue);
    this.prevValue = next;
    return next;
  }
}

export interface ClassifierStepOutput {
  gesture: CabinGestureKind;
  isPresent: boolean;
  pointerX: number;
  pointerY: number;
  palmX: number;
  palmY: number;
  palmDx: number;
  palmDy: number;
  pinchFired: boolean;
  pinchX: number;
  pinchY: number;
  pinchRatio: number;
  pinchLockPhase: PinchLockPhase;
}

/**
 * Dedicated 4-gesture classifier & smoothing state machine for Vintage Noel:
 *  1. POINT     — Index finger tip controls warm-white cursor & triggers 3D hover
 *  2. PINCH     — Thumb + index pinch triggers single-shot click (must release to re-arm)
 *  3. OPEN_PALM — Open palm left/right/up/down smoothly glides cabin camera within safe bounds
 *  4. FIST      — Closed fist immediately halts camera motion, clears hover, never clicks
 */
export class CabinGestureClassifier {
  // Smooth raw mirrored fingertip before computing Air Trackpad relative deltas
  private readonly ptrInputFilterX = new OneEuroAxis(1.9, 3.2);
  private readonly ptrInputFilterY = new OneEuroAxis(1.9, 3.2);
  private readonly palmFilterX = new OneEuroAxis(1.15, 1.4);
  private readonly palmFilterY = new OneEuroAxis(1.15, 1.4);

  // Persistent Air Trackpad virtual cursor [0..1] (preserved cleanly across FIST clutches!)
  private cursorX = 0.5;
  private cursorY = 0.5;
  private trackAnchorReady = false;
  private prevTrackX = 0.5;
  private prevTrackY = 0.5;
  private smoothPalmScale = 0.145;
  private absentSinceMs = 0;

  private stableGesture: CabinGestureKind = 'IDLE';
  private pendingGesture: CabinGestureKind = 'IDLE';
  private pendingCount = 0;

  private missedFrames = 0;
  private isPinched = false;
  private pinchArmed = true;
  private lastPinchFiredAt = 0;
  private pinchSequence = 0;
  private pinchLockPhase: PinchLockPhase = 'FREE';

  // Locked cursor coordinates captured the instant Pinch Lock engages (prevents index-flex drift!)
  private lockedPinchX = 0.5;
  private lockedPinchY = 0.5;

  private prevOpenPalmReady = false;
  private prevPalmX = 0.5;
  private prevPalmY = 0.5;
  private lastTimestamp = 0;

  reset(): void {
    this.ptrInputFilterX.reset(0.5);
    this.ptrInputFilterY.reset(0.5);
    this.palmFilterX.reset(0.5);
    this.palmFilterY.reset(0.5);
    this.cursorX = 0.5;
    this.cursorY = 0.5;
    this.trackAnchorReady = false;
    this.prevTrackX = 0.5;
    this.prevTrackY = 0.5;
    this.smoothPalmScale = 0.145;
    this.absentSinceMs = 0;
    this.stableGesture = 'IDLE';
    this.pendingGesture = 'IDLE';
    this.pendingCount = 0;
    this.missedFrames = 0;
    this.isPinched = false;
    this.pinchArmed = true;
    this.pinchLockPhase = 'FREE';
    this.lockedPinchX = 0.5;
    this.lockedPinchY = 0.5;
    this.prevOpenPalmReady = false;
    this.lastTimestamp = 0;
  }

  /** Programmatically place the virtual Air Trackpad cursor (used for recentering or deterministic QA) */
  setCursor(x: number, y: number): void {
    this.cursorX = clampRange(x, 0.015, 0.985);
    this.cursorY = clampRange(y, 0.015, 0.985);
    this.lockedPinchX = this.cursorX;
    this.lockedPinchY = this.cursorY;
    this.pinchLockPhase = 'FREE';
    this.trackAnchorReady = false;
  }

  /**
   * Process a single MediaPipe Hands frame (or `null` when no hand is detected)
   * and write the resulting smoothed state directly into `outFrame`.
   */
  step(
    landmarks: HandLandmark21[] | null | undefined,
    aspect: number,
    nowMs: number,
    outFrame: CabinGestureFrame
  ): ClassifierStepOutput {
    const dtSec =
      this.lastTimestamp > 0 ? Math.min(0.15, Math.max(0.012, (nowMs - this.lastTimestamp) / 1000)) : 0.045;
    this.lastTimestamp = nowMs;

    if (!landmarks || landmarks.length < 21) {
      this.missedFrames += 1;
      // Gracefully bridge 1-2 frame motion blur drops before declaring hand absent
      if (this.missedFrames < 3 && outFrame.isPresent) {
        outFrame.palmDx = 0;
        outFrame.palmDy = 0;
        outFrame.timestamp = nowMs;
        return {
          gesture: outFrame.gesture,
          isPresent: true,
          pointerX: outFrame.pointerX,
          pointerY: outFrame.pointerY,
          palmX: outFrame.palmX,
          palmY: outFrame.palmY,
          palmDx: 0,
          palmDy: 0,
          pinchFired: false,
          pinchX: this.lockedPinchX,
          pinchY: this.lockedPinchY,
          pinchRatio: outFrame.pinchRatio,
          pinchLockPhase: this.pinchLockPhase,
        };
      }

      this.stableGesture = 'IDLE';
      this.pendingGesture = 'IDLE';
      this.pendingCount = 0;
      this.isPinched = false;
      this.pinchArmed = true;
      this.pinchLockPhase = 'FREE';
      this.trackAnchorReady = false;
      this.prevOpenPalmReady = false;
      this.ptrInputFilterX.reset(0.5);
      this.ptrInputFilterY.reset(0.5);
      this.palmFilterX.reset(0.5);
      this.palmFilterY.reset(0.5);
      if (this.absentSinceMs === 0) {
        this.absentSinceMs = nowMs;
      }

      outFrame.isPresent = false;
      outFrame.gesture = 'IDLE';
      outFrame.palmDx = 0;
      outFrame.palmDy = 0;
      outFrame.pinchRatio = 1;
      outFrame.pinchLockPhase = 'FREE';
      outFrame.isMagnetSnapped = false;
      outFrame.timestamp = nowMs;

      return {
        gesture: 'IDLE',
        isPresent: false,
        pointerX: this.cursorX,
        pointerY: this.cursorY,
        palmX: 0.5,
        palmY: 0.5,
        palmDx: 0,
        palmDy: 0,
        pinchFired: false,
        pinchX: this.lockedPinchX,
        pinchY: this.lockedPinchY,
        pinchRatio: 1,
        pinchLockPhase: 'FREE',
      };
    }

    // Re-center gently ONLY after a long absence (> 6s); brief drops preserve cursor position like a trackpad clutch!
    if (this.absentSinceMs > 0) {
      if (nowMs - this.absentSinceMs > 6000) {
        this.cursorX = 0.5;
        this.cursorY = 0.5;
        this.lockedPinchX = 0.5;
        this.lockedPinchY = 0.5;
      }
      this.absentSinceMs = 0;
    }
    this.missedFrames = 0;

    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    const indexPip = landmarks[6];
    const indexTip = landmarks[8];
    const middleMcp = landmarks[9];
    const pinkyMcp = landmarks[17];
    const thumbTip = landmarks[4];

    const palmLen = distAspect(wrist, middleMcp, aspect);
    const palmWidth = distAspect(indexMcp, pinkyMcp, aspect);
    const palmScale = Math.max(0.045, palmLen, palmWidth * 1.15);

    let extendedFourCount = 0;
    let otherExtendedCount = 0; // middle, ring, pinky
    let indexExtended = false;
    let curledCount = 0;

    for (let f = 0; f < FOUR_FINGERS.length; f++) {
      const [mcpIdx, pipIdx, tipIdx] = FOUR_FINGERS[f];
      const tipToWrist = distAspect(landmarks[tipIdx], wrist, aspect);
      const pipToWrist = distAspect(landmarks[pipIdx], wrist, aspect);
      const tipToMcp = distAspect(landmarks[tipIdx], landmarks[mcpIdx], aspect);

      const isExt = tipToWrist > pipToWrist * 1.08 && tipToMcp > palmScale * 0.43;
      const isCurled = tipToWrist < pipToWrist * 1.07 || tipToMcp < palmScale * 0.36;
      if (isExt) {
        extendedFourCount += 1;
        if (f === 0) indexExtended = true;
        else otherExtendedCount += 1;
      }
      if (isCurled) {
        curledCount += 1;
      }
    }

    const indexTipToWrist = distAspect(indexTip, wrist, aspect);
    const indexPipToWrist = distAspect(indexPip, wrist, aspect);
    const indexTipToMcp = distAspect(indexTip, indexMcp, aspect);
    const pinchRatio = distAspect(thumbTip, indexTip, aspect) / palmScale;

    // 1. Distinguish closed FIST vs intentional thumb-index PINCH:
    //    In a closed fist all 4 fingers fold tight into the palm (indexTip tucked near/inside indexPip).
    //    In a pinch (from POINT or OK-gesture), the index & thumb meet forward in front of MCP.
    const indexFoldedTight =
      indexTipToWrist < indexPipToWrist * 1.05 && indexTipToMcp < palmScale * 0.42;
    const isFistRaw = extendedFourCount === 0 && curledCount >= 4 && indexFoldedTight;

    // 2. Two-stage Pinch Lock + Pinch Click hysteresis (normalized thumb-index distance / palmScale):
    //    - Stage A (LOCK):  enter < 0.68, exit > 0.78 -> captures & hard-freezes cursor early BEFORE index flexion drifts it!
    //    - Stage B (CLICK): enter < 0.46, exit > 0.58 -> gentle relaxed pinch registers reliably on first try; release stays LOCKED
    //      until fingers open past 0.78 so release recoil never springs the cursor away.
    const PINCH_LOCK_ENTER = 0.68;
    const PINCH_LOCK_EXIT = 0.78;
    const PINCH_CLICK_ENTER = 0.46;
    const PINCH_CLICK_EXIT = 0.58;
    const PINCH_COOLDOWN_MS = 280;

    let pinchFired = false;
    if (isFistRaw) {
      this.isPinched = false;
      this.pinchLockPhase = 'FREE';
    } else if (this.pinchLockPhase === 'PINCHED') {
      if (pinchRatio > PINCH_LOCK_EXIT) {
        // Released cleanly all the way open -> unlock back to FREE & re-arm
        this.isPinched = false;
        this.pinchArmed = true;
        this.pinchLockPhase = 'FREE';
      } else if (pinchRatio > PINCH_CLICK_EXIT) {
        // Opening past click threshold -> re-arm click while holding cursor frozen through release recoil
        this.isPinched = false;
        this.pinchArmed = true;
        this.pinchLockPhase = 'LOCKED';
      }
    } else if (this.pinchLockPhase === 'LOCKED') {
      if (pinchRatio < PINCH_CLICK_ENTER) {
        // Crossed true pinch threshold -> fire single-shot click at the already-frozen locked position!
        this.isPinched = true;
        this.pinchLockPhase = 'PINCHED';
        if (this.pinchArmed && nowMs - this.lastPinchFiredAt >= PINCH_COOLDOWN_MS) {
          this.pinchArmed = false;
          this.lastPinchFiredAt = nowMs;
          this.pinchSequence += 1;
          pinchFired = true;
        }
      } else if (pinchRatio > PINCH_LOCK_EXIT) {
        // User backed off without clicking -> unlock smoothly back to normal Air Trackpad movement
        this.pinchArmed = true;
        this.pinchLockPhase = 'FREE';
      } else if (pinchRatio > PINCH_CLICK_EXIT) {
        this.pinchArmed = true;
      }
    } else {
      // Currently FREE:
      if (pinchRatio < PINCH_CLICK_ENTER) {
        // Fast single-frame pinch jump: capture current cursor FIRST, lock, and fire click once!
        this.lockedPinchX = this.cursorX;
        this.lockedPinchY = this.cursorY;
        this.isPinched = true;
        this.pinchLockPhase = 'PINCHED';
        if (this.pinchArmed && nowMs - this.lastPinchFiredAt >= PINCH_COOLDOWN_MS) {
          this.pinchArmed = false;
          this.lastPinchFiredAt = nowMs;
          this.pinchSequence += 1;
          pinchFired = true;
        }
      } else if (pinchRatio < PINCH_LOCK_ENTER && this.stableGesture === 'POINT') {
        // Thumb & index began approaching during POINT -> engage Pinch Lock & freeze cursor immediately!
        this.lockedPinchX = this.cursorX;
        this.lockedPinchY = this.cursorY;
        this.pinchLockPhase = 'LOCKED';
      } else if (pinchRatio > PINCH_CLICK_EXIT) {
        this.pinchArmed = true;
      }
    }

    // 3. Raw candidate classification across the 4 core gestures
    let rawGesture: CabinGestureKind;
    if (isFistRaw) {
      rawGesture = 'FIST';
    } else if (this.isPinched) {
      rawGesture = 'PINCH';
    } else if (this.pinchLockPhase === 'LOCKED') {
      // Hold POINT cleanly while thumb & index are closing toward a click (prevents momentary index curl -> FIST)
      rawGesture = 'POINT';
    } else if (indexExtended && otherExtendedCount === 0) {
      rawGesture = 'POINT';
    } else if (
      extendedFourCount >= 3 ||
      (this.stableGesture === 'OPEN_PALM' && extendedFourCount >= 2 && otherExtendedCount >= 1)
    ) {
      rawGesture = 'OPEN_PALM';
    } else if (extendedFourCount <= 1 && !indexExtended) {
      rawGesture = 'FIST';
    } else if (indexExtended && otherExtendedCount <= 1 && this.stableGesture === 'POINT') {
      // Hysteresis: tolerate slight middle-finger lift while pointing
      rawGesture = 'POINT';
    } else {
      rawGesture = this.stableGesture === 'IDLE' ? 'OPEN_PALM' : this.stableGesture;
    }

    // 4. Anti-flicker temporal confirmation (FIST and fresh PINCH respond immediately for crisp UX)
    if (rawGesture === this.stableGesture) {
      this.pendingGesture = rawGesture;
      this.pendingCount = 0;
    } else if (rawGesture === 'FIST' || rawGesture === 'PINCH') {
      this.stableGesture = rawGesture;
      this.pendingGesture = rawGesture;
      this.pendingCount = 0;
    } else {
      if (this.pendingGesture === rawGesture) {
        this.pendingCount += 1;
      } else {
        this.pendingGesture = rawGesture;
        this.pendingCount = 1;
      }
      if (this.pendingCount >= 2 || this.stableGesture === 'IDLE') {
        this.stableGesture = rawGesture;
        this.pendingCount = 0;
      }
    }

    // 5. Air Trackpad Relative Displacement + Velocity-Adaptive Pointer Acceleration + Pinch Lock Freeze
    //    - Unchanged Air Trackpad relative algorithm when pinchLockPhase === 'FREE'
    //    - Hard-frozen cursor during LOCKED & PINCHED; relative anchor re-calibrated seamlessly on unlock!
    //    - FIST / OPEN_PALM / hand drop preserves exact Air Trackpad clutch behavior.
    this.smoothPalmScale += (palmScale - this.smoothPalmScale) * Math.min(1, dtSec * 5.0);
    const rawMirroredX = clamp01(1 - indexTip.x);
    const rawInputY = clamp01(indexTip.y);

    if (this.pinchLockPhase !== 'FREE' && (this.stableGesture === 'POINT' || this.stableGesture === 'PINCH')) {
      // Pinch Lock (LOCKED) or active click (PINCHED): cursor is strictly frozen at lockedPinchX/Y!
      // Clear trackAnchorReady so unlocking back to FREE re-calibrates relative anchor with ZERO jump!
      this.trackAnchorReady = false;
      this.prevTrackX = rawMirroredX;
      this.prevTrackY = rawInputY;
      this.cursorX = this.lockedPinchX;
      this.cursorY = this.lockedPinchY;
    } else if (this.stableGesture === 'POINT') {
      if (!this.trackAnchorReady) {
        // First frame entering FREE POINT (after idle, FIST clutch, OPEN_PALM, or Pinch Lock unlock):
        // snap input filter cleanly to current fingertip so resuming has ZERO phantom convergence jump!
        this.ptrInputFilterX.reset(rawMirroredX, true);
        this.ptrInputFilterY.reset(rawInputY, true);
        this.trackAnchorReady = true;
        this.prevTrackX = rawMirroredX;
        this.prevTrackY = rawInputY;
      } else {
        const smoothInX = this.ptrInputFilterX.filter(rawMirroredX, dtSec);
        const smoothInY = this.ptrInputFilterY.filter(rawInputY, dtSec);
        const rawDx = smoothInX - this.prevTrackX;
        const rawDy = smoothInY - this.prevTrackY;
        this.prevTrackX = smoothInX;
        this.prevTrackY = smoothInY;

        // Distance-invariant scale normalization so sitting near/far from the webcam feels consistent
        const scaleNorm = clampRange(0.145 / Math.max(0.06, this.smoothPalmScale), 0.72, 1.38);
        const nx = rawDx * scaleNorm;
        const ny = rawDy * scaleNorm;
        const radial = Math.hypot(nx, ny);

        // Smooth radial deadzone kills MediaPipe micro-tremor without creating diagonal axis-sticking
        const DEADZONE = 0.0014;
        if (radial > DEADZONE) {
          const effR = radial - DEADZONE;
          const ux = nx / radial;
          const uy = ny / radial;

          // Velocity-adaptive pointer acceleration curve (precision aim <-> effortless full-screen sweep)
          const vel = effR / dtSec;
          const accelT = smoothstep(0.08, 0.72, vel);
          // Sticky-magnet friction: when locked onto an interactive 3D object, slow tremor is damped (~0.58x)
          // while deliberate sweeps (vel > 0.28) break free smoothly at full speed!
          const magnetFriction = outFrame.isMagnetSnapped
            ? 0.56 + 0.44 * smoothstep(0.14, 0.42, vel)
            : 1.0;
          const gainX = (1.65 + accelT * 2.15) * magnetFriction;
          const gainY = (1.50 + accelT * 1.85) * magnetFriction;

          const stepX = clampRange(ux * effR * gainX, -0.13, 0.13);
          const stepY = clampRange(uy * effR * gainY, -0.13, 0.13);
          this.cursorX = clampRange(this.cursorX + stepX, 0.015, 0.985);
          this.cursorY = clampRange(this.cursorY + stepY, 0.015, 0.985);
        }
      }
      this.lockedPinchX = this.cursorX;
      this.lockedPinchY = this.cursorY;
    } else {
      // FIST or OPEN_PALM: disengage trackpad clutch cleanly while preserving cursor position
      this.pinchLockPhase = 'FREE';
      this.trackAnchorReady = false;
      this.prevTrackX = rawMirroredX;
      this.prevTrackY = rawInputY;
    }

    const finalPtrX = this.cursorX;
    const finalPtrY = this.cursorY;

    // 6. Open-palm center tracking & deadzone-filtered camera delta
    const rawPalmMirroredX = 1 - (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) * 0.25;
    const rawPalmY = (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) * 0.25;
    const smoothPalmX = this.palmFilterX.filter(clamp01(rawPalmMirroredX), dtSec);
    const smoothPalmY = this.palmFilterY.filter(clamp01(rawPalmY), dtSec);

    let palmDx = 0;
    let palmDy = 0;
    if (this.stableGesture === 'OPEN_PALM') {
      if (!this.prevOpenPalmReady) {
        // First frame entering OPEN_PALM: anchor smoothly with zero sudden jump
        this.prevOpenPalmReady = true;
        this.prevPalmX = smoothPalmX;
        this.prevPalmY = smoothPalmY;
      } else {
        const dx = smoothPalmX - this.prevPalmX;
        const dy = smoothPalmY - this.prevPalmY;
        this.prevPalmX = smoothPalmX;
        this.prevPalmY = smoothPalmY;

        // Soft deadzone eliminates micro-tremor when holding open hand steady
        const deadX = 0.0032;
        const deadY = 0.0038;
        const adjDx = Math.abs(dx) > deadX ? dx - Math.sign(dx) * deadX : 0;
        const adjDy = Math.abs(dy) > deadY ? dy - Math.sign(dy) * deadY : 0;

        palmDx = Math.max(-0.065, Math.min(0.065, adjDx));
        palmDy = Math.max(-0.055, Math.min(0.055, adjDy));
      }
    } else {
      // Immediately clear palm anchor whenever leaving OPEN_PALM (e.g. FIST or POINT)
      this.prevOpenPalmReady = false;
      this.prevPalmX = smoothPalmX;
      this.prevPalmY = smoothPalmY;
    }

    outFrame.isPresent = true;
    outFrame.gesture = this.stableGesture;
    outFrame.pointerX = finalPtrX;
    outFrame.pointerY = finalPtrY;
    outFrame.palmX = smoothPalmX;
    outFrame.palmY = smoothPalmY;
    outFrame.palmDx = palmDx;
    outFrame.palmDy = palmDy;
    outFrame.pinchSequence = this.pinchSequence;
    outFrame.pinchX = this.lockedPinchX;
    outFrame.pinchY = this.lockedPinchY;
    outFrame.pinchRatio = pinchRatio;
    outFrame.pinchLockPhase = this.pinchLockPhase;
    outFrame.timestamp = nowMs;

    return {
      gesture: this.stableGesture,
      isPresent: true,
      pointerX: finalPtrX,
      pointerY: finalPtrY,
      palmX: smoothPalmX,
      palmY: smoothPalmY,
      palmDx,
      palmDy,
      pinchFired,
      pinchX: this.lockedPinchX,
      pinchY: this.lockedPinchY,
      pinchRatio,
      pinchLockPhase: this.pinchLockPhase,
    };
  }
}
