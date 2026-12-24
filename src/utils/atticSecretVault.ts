import type { CabinLivingTargetId } from '../components/cabin25d/cabinLivingFeedback';
import type { HandLandmark21 } from '../components/cabin25d/cabinGestureTypes';
import {
  isCozyInteractionSoundEnabled,
  recordCozySfxDebug,
  runWithCozyAudio,
} from './cozyInteractionAudio';

/**
 * Secret Attic Ritual & Passcode Configuration
 *
 * 1. Perform the 3-step 1F Cozy Winter Ritual (compact fireplace -> tree -> teddy cluster):
 *      Step 1: Warm the Fireplace Hearth (`fireplace-hearth`)
 *      Step 2: Shimmer the Christmas Tree Lights (`tree-lights`)
 *      Step 3: Pat the Christmas Teddy Bear (`teddy-bear`)
 * 2. A wax-sealed secret invitation letter drifts down from above.
 * 3. Enter the 3-digit secret code (`5 · 1 · 4`) either by tapping the brass
 *    keypad OR holding up fingers 5 -> 1 -> 4 to the camera (local MediaPipe Hands).
 * 4. Once unlocked, `localStorage` remembers the brass attic key so the user can
 *    revisit the Hidden Attic effortlessly from the discreet 1F top-right shortcut!
 */
export const ATTIC_RITUAL_SEQUENCE: readonly CabinLivingTargetId[] = [
  'fireplace-hearth',
  'tree-lights',
  'teddy-bear',
] as const;

export const ATTIC_SECRET_PASSCODE = '514';
export const ATTIC_UNLOCK_STORAGE_KEY = 'christmas-wonderland:attic-unlocked:v1';

export function loadAtticUnlocked(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('resetAtticLock') === '1') {
      window.localStorage.removeItem(ATTIC_UNLOCK_STORAGE_KEY);
      return false;
    }
    return window.localStorage.getItem(ATTIC_UNLOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistAtticUnlocked(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ATTIC_UNLOCK_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

export function clearAtticUnlocked(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ATTIC_UNLOCK_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

// ============================================================================
// Pure Geometric MediaPipe 21-Landmark Hand Digit Classifier (0 .. 5)
// Works cleanly for BOTH left & right hands with high separation between 4 & 5!
// ============================================================================

export type HandDigit = 0 | 1 | 2 | 3 | 4 | 5;

export interface HandDigitDetection {
  digit: HandDigit | null;
  confidence: number;
  fingers: {
    thumb: boolean;
    index: boolean;
    middle: boolean;
    ring: boolean;
    pinky: boolean;
  };
}

function distAspect(a: HandLandmark21, b: HandLandmark21, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/**
 * Classifies raised fingers (0..5) directly from MediaPipe's 21 hand landmarks.
 *
 * Key geometric invariants:
 * - Index/Middle/Ring/Pinky extension checks tip-to-wrist vs PIP-to-wrist & DIP-to-wrist
 *   plus tip-to-MCP reach normalized by palm scale (rotation-invariant!).
 * - Thumb extension cleanly separates `4` (thumb tucked across palm) from `5` (open hand)
 *   using normalized distance from thumb tip (4) to pinky MCP (17), middle MCP (9), and index MCP (5).
 */
export function detectHandDigit(
  landmarks: HandLandmark21[] | null | undefined,
  aspect = 4 / 3
): HandDigitDetection {
  const empty: HandDigitDetection = {
    digit: null,
    confidence: 0,
    fingers: { thumb: false, index: false, middle: false, ring: false, pinky: false },
  };
  if (!landmarks || landmarks.length < 21) return empty;

  const wrist = landmarks[0];
  const thumbMcp = landmarks[2];
  const thumbIp = landmarks[3];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];
  const ringMcp = landmarks[13];
  const pinkyMcp = landmarks[17];

  const palmLen = distAspect(wrist, middleMcp, aspect);
  const palmWidth = distAspect(indexMcp, pinkyMcp, aspect);
  const palmScale = Math.max(0.045, palmLen, palmWidth * 1.15);

  const checkFinger = (mcpIdx: number, pipIdx: number, dipIdx: number, tipIdx: number) => {
    const tipToWrist = distAspect(landmarks[tipIdx], wrist, aspect);
    const pipToWrist = distAspect(landmarks[pipIdx], wrist, aspect);
    const dipToWrist = distAspect(landmarks[dipIdx], wrist, aspect);
    const tipToMcp = distAspect(landmarks[tipIdx], landmarks[mcpIdx], aspect);

    const extended =
      tipToWrist > pipToWrist * 1.1 &&
      tipToWrist > dipToWrist * 1.02 &&
      tipToMcp > palmScale * 0.46;
    const curled = tipToWrist < pipToWrist * 1.05 || tipToMcp < palmScale * 0.37;
    return { extended, curled };
  };

  const idx = checkFinger(5, 6, 7, 8);
  const mid = checkFinger(9, 10, 11, 12);
  const rng = checkFinger(13, 14, 15, 16);
  const pnk = checkFinger(17, 18, 19, 20);

  // Thumb abduction metrics (works identically for left & right hands, mirrored or unmirrored!)
  const thumbToPinky = distAspect(thumbTip, pinkyMcp, aspect) / palmScale;
  const thumbToRing = distAspect(thumbTip, ringMcp, aspect) / palmScale;
  const thumbToMiddle = distAspect(thumbTip, middleMcp, aspect) / palmScale;
  const thumbToIndex = distAspect(thumbTip, indexMcp, aspect) / palmScale;
  const thumbTipToMcp = distAspect(thumbTip, thumbMcp, aspect) / palmScale;
  const thumbIpToPinky = distAspect(thumbIp, pinkyMcp, aspect) / palmScale;

  // Extended thumb: stretches outward away from palm center & pinky MCP
  const thumbExtended =
    thumbToPinky > 1.02 &&
    thumbToRing > 0.86 &&
    thumbToMiddle > 0.68 &&
    thumbToIndex > 0.44 &&
    thumbTipToMcp > 0.36 &&
    thumbToPinky > thumbIpToPinky * 1.03;

  // Tucked thumb (classic "4" gesture): folded inward across palm
  const thumbTucked =
    thumbToPinky < 0.90 ||
    thumbToMiddle < 0.60 ||
    thumbToIndex < 0.40;

  const fingers = {
    thumb: thumbExtended,
    index: idx.extended,
    middle: mid.extended,
    ring: rng.extended,
    pinky: pnk.extended,
  };

  // Exact high-clarity canonical digit patterns (avoids ambiguous transitional frames!)
  // 5: all four fingers up + thumb clearly abducted outward
  if (idx.extended && mid.extended && rng.extended && pnk.extended && thumbExtended) {
    return { digit: 5, confidence: 0.96, fingers };
  }

  // 4: all four fingers up + thumb clearly tucked across palm
  if (idx.extended && mid.extended && rng.extended && pnk.extended && thumbTucked && !thumbExtended) {
    return { digit: 4, confidence: 0.95, fingers };
  }

  // 1: index finger cleanly raised, middle/ring/pinky cleanly curled (forgiving on relaxed thumb!)
  if (idx.extended && mid.curled && rng.curled && pnk.curled) {
    return { digit: 1, confidence: 0.95, fingers };
  }

  // 2: index + middle raised, ring + pinky curled
  if (idx.extended && mid.extended && rng.curled && pnk.curled) {
    return { digit: 2, confidence: 0.9, fingers };
  }

  // 3: index + middle + ring raised, pinky curled (or thumb + index + middle raised)
  if (
    (idx.extended && mid.extended && rng.extended && pnk.curled) ||
    (thumbExtended && idx.extended && mid.extended && rng.curled && pnk.curled)
  ) {
    return { digit: 3, confidence: 0.88, fingers };
  }

  // 0: closed fist (all four curled & thumb not extended)
  if (idx.curled && mid.curled && rng.curled && pnk.curled && !thumbExtended) {
    return { digit: 0, confidence: 0.86, fingers };
  }

  return { digit: null, confidence: 0, fingers };
}

// ============================================================================
// Subtle Procedural Music-Box & Brass Passcode Acoustic Cues
// ============================================================================

export function playSecretRitualStepCue(stepIndex: number): void {
  if (!isCozyInteractionSoundEnabled()) return;
  // Whisper-delicate ascending music-box notes (Do -> Mi -> Sol+Octave chord)
  runWithCozyAudio((ctx, dest) => {
    recordCozySfxDebug(`attic-ritual:step-${stepIndex + 1}`, ctx.state);
    const now = ctx.currentTime + 0.01;
    const playBell = (hz: number, offset: number, peak: number, decay: number) => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + decay + 0.04);
    };

    if (stepIndex === 0) {
      playBell(1046.5, 0.06, 0.085, 0.55); // C6 subtle whisper
    } else if (stepIndex === 1) {
      playBell(1318.51, 0.06, 0.095, 0.62); // E6 subtle whisper
    } else {
      // Magical 4-note celesta arpeggio heralding the drifting secret letter!
      playBell(1046.5, 0.04, 0.10, 0.72);
      playBell(1318.51, 0.14, 0.11, 0.78);
      playBell(1567.98, 0.25, 0.12, 0.88);
      playBell(2093.0, 0.38, 0.13, 1.15);
    }
  });
}

export function playSecretPasscodeSfx(kind: 'digit' | 'unlock' | 'error'): void {
  if (!isCozyInteractionSoundEnabled()) return;
  runWithCozyAudio((ctx, dest) => {
    recordCozySfxDebug(`attic-passcode:${kind}`, ctx.state);
    const now = ctx.currentTime + 0.008;
    const tone = (
      hz: number,
      offset: number,
      peak: number,
      decay: number,
      type: OscillatorType = 'sine',
      endHz?: number
    ) => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(hz, t0);
      if (endHz !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), t0 + decay);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + decay + 0.03);
    };

    if (kind === 'digit') {
      // Crisp antique brass lock click + delicate celesta ping
      tone(740, 0.0, 0.12, 0.055, 'triangle', 420);
      tone(1567.98, 0.012, 0.095, 0.34, 'sine');
    } else if (kind === 'unlock') {
      // Brass latch unbolting + warm festive attic reveal chord
      tone(340, 0.0, 0.18, 0.11, 'triangle', 175);
      tone(880, 0.06, 0.11, 0.62, 'sine');
      tone(1108.73, 0.15, 0.12, 0.72, 'sine');
      tone(1318.51, 0.24, 0.13, 0.85, 'sine');
      tone(1760.0, 0.35, 0.14, 1.15, 'triangle');
    } else {
      // Gentle muted wooden double-tap (soft, never harsh buzzer)
      tone(310, 0.0, 0.14, 0.14, 'triangle', 220);
      tone(245, 0.12, 0.12, 0.18, 'sine', 180);
    }
  });
}
