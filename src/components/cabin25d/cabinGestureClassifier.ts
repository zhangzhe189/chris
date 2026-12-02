import type { CabinGestureFrame, CabinGestureKind, HandLandmark21 } from './cabinGestureTypes';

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

function distAspect(a: HandLandmark21, b: HandLandmark21, aspect: number): number {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Maps an ergonomic inner box of the mirrored webcam frame to [0..1] full screen
 * so users can comfortably reach corner objects (stockings on far left, desk lamp / window on far right)
 * without stretching their hand out of the camera field of view.
 */
function mapActiveRegion(mirroredX: number, rawY: number): { x: number; y: number } {
  const mxMin = 0.11;
  const mxMax = 0.89;
  const myMin = 0.11;
  const myMax = 0.87;
  return {
    x: clamp01((mirroredX - mxMin) / (mxMax - mxMin)),
    y: clamp01((rawY - myMin) / (myMax - myMin)),
  };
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

  reset(val = 0.5) {
    this.prevValue = val;
    this.prevDeriv = 0;
    this.initialized = false;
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
}

/**
 * Dedicated 4-gesture classifier & smoothing state machine for Vintage Noel:
 *  1. POINT     — Index finger tip controls warm-white cursor & triggers 3D hover
 *  2. PINCH     — Thumb + index pinch triggers single-shot click (must release to re-arm)
 *  3. OPEN_PALM — Open palm left/right/up/down smoothly glides cabin camera within safe bounds
 *  4. FIST      — Closed fist immediately halts camera motion, clears hover, never clicks
 */
export class CabinGestureClassifier {
  private readonly ptrFilterX = new OneEuroAxis(1.65, 2.8);
  private readonly ptrFilterY = new OneEuroAxis(1.65, 2.8);
  private readonly palmFilterX = new OneEuroAxis(1.15, 1.4);
  private readonly palmFilterY = new OneEuroAxis(1.15, 1.4);

  private stableGesture: CabinGestureKind = 'IDLE';
  private pendingGesture: CabinGestureKind = 'IDLE';
  private pendingCount = 0;

  private missedFrames = 0;
  private isPinched = false;
  private pinchArmed = true;
  private lastPinchFiredAt = 0;
  private pinchSequence = 0;

  // Stabilized pre-pinch pointer anchor so bringing thumb to index never drifts cursor off target
  private prePinchX = 0.5;
  private prePinchY = 0.5;
  private lockedPinchX = 0.5;
  private lockedPinchY = 0.5;

  private prevOpenPalmReady = false;
  private prevPalmX = 0.5;
  private prevPalmY = 0.5;
  private lastTimestamp = 0;

  reset(): void {
    this.ptrFilterX.reset(0.5);
    this.ptrFilterY.reset(0.5);
    this.palmFilterX.reset(0.5);
    this.palmFilterY.reset(0.5);
    this.stableGesture = 'IDLE';
    this.pendingGesture = 'IDLE';
    this.pendingCount = 0;
    this.missedFrames = 0;
    this.isPinched = false;
    this.pinchArmed = true;
    this.prevOpenPalmReady = false;
    this.lastTimestamp = 0;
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
        };
      }

      this.stableGesture = 'IDLE';
      this.pendingGesture = 'IDLE';
      this.pendingCount = 0;
      this.isPinched = false;
      this.pinchArmed = true;
      this.prevOpenPalmReady = false;
      this.ptrFilterX.reset(outFrame.pointerX);
      this.ptrFilterY.reset(outFrame.pointerY);
      this.palmFilterX.reset(0.5);
      this.palmFilterY.reset(0.5);

      outFrame.isPresent = false;
      outFrame.gesture = 'IDLE';
      outFrame.palmDx = 0;
      outFrame.palmDy = 0;
      outFrame.pinchRatio = 1;
      outFrame.timestamp = nowMs;

      return {
        gesture: 'IDLE',
        isPresent: false,
        pointerX: outFrame.pointerX,
        pointerY: outFrame.pointerY,
        palmX: 0.5,
        palmY: 0.5,
        palmDx: 0,
        palmDy: 0,
        pinchFired: false,
        pinchX: this.lockedPinchX,
        pinchY: this.lockedPinchY,
        pinchRatio: 1,
      };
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

    // 2. Pinch hysteresis (never triggers on closed fist; requires clear release to re-arm!)
    const PINCH_ENTER = 0.44;
    const PINCH_EXIT = 0.60;
    const PINCH_COOLDOWN_MS = 300;

    let pinchFired = false;
    if (isFistRaw) {
      this.isPinched = false;
    } else if (this.isPinched) {
      if (pinchRatio > PINCH_EXIT) {
        this.isPinched = false;
        this.pinchArmed = true;
      }
    } else if (pinchRatio < PINCH_ENTER) {
      this.isPinched = true;
      if (this.pinchArmed && nowMs - this.lastPinchFiredAt >= PINCH_COOLDOWN_MS) {
        this.pinchArmed = false;
        this.lastPinchFiredAt = nowMs;
        this.pinchSequence += 1;
        pinchFired = true;
      }
    } else if (pinchRatio > PINCH_EXIT) {
      this.pinchArmed = true;
    }

    // 3. Raw candidate classification across the 4 core gestures
    let rawGesture: CabinGestureKind;
    if (isFistRaw) {
      rawGesture = 'FIST';
    } else if (this.isPinched) {
      rawGesture = 'PINCH';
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

    // 5. Index-tip screen pointer with ergonomic active-region mapping + One-Euro smoothing
    const wasAbsent = !outFrame.isPresent;
    const mappedPtr = mapActiveRegion(1 - indexTip.x, indexTip.y);
    const filteredPtrX = this.ptrFilterX.filter(mappedPtr.x, dtSec);
    const filteredPtrY = this.ptrFilterY.filter(mappedPtr.y, dtSec);
    if (wasAbsent) {
      this.prePinchX = filteredPtrX;
      this.prePinchY = filteredPtrY;
      this.lockedPinchX = filteredPtrX;
      this.lockedPinchY = filteredPtrY;
    }

    // Magnetic pre-pinch stabilization:
    // While thumb is comfortably away (pinchRatio > 0.62), track live fingertip cleanly.
    // As thumb approaches index (0.44..0.62), blend toward pre-pinch anchor so closing fingers doesn't pull cursor off target!
    let finalPtrX = filteredPtrX;
    let finalPtrY = filteredPtrY;
    if (this.stableGesture === 'PINCH') {
      if (pinchFired) {
        this.lockedPinchX = this.prePinchX;
        this.lockedPinchY = this.prePinchY;
      }
      finalPtrX = this.lockedPinchX;
      finalPtrY = this.lockedPinchY;
    } else if (pinchRatio > 0.60) {
      this.prePinchX = filteredPtrX;
      this.prePinchY = filteredPtrY;
    } else {
      const approach = clamp01((pinchRatio - PINCH_ENTER) / (0.60 - PINCH_ENTER));
      const blend = 0.25 + 0.75 * approach;
      finalPtrX = this.prePinchX + (filteredPtrX - this.prePinchX) * blend;
      finalPtrY = this.prePinchY + (filteredPtrY - this.prePinchY) * blend;
      this.prePinchX = finalPtrX;
      this.prePinchY = finalPtrY;
    }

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
    };
  }
}
