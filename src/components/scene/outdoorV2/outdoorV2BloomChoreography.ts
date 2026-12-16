import * as THREE from 'three';
import type { SceneState } from '../../../types';

/**
 * Asymmetric reversible Bloom choreography durations (Phase 2.3.2):
 * - Forward (Quiet -> Bloom): 3.8s ceremonial unfolding (Awaken -> Peel -> Galaxy -> Memories)
 * - Reverse (Bloom -> Quiet): 2.4s poised spiral return (Memories fade -> Helical coil -> Grounded rest)
 */
export const BLOOM_FORWARD_DURATION = 3.8;
export const BLOOM_REVERSE_DURATION = 2.4;

/**
 * Shared 3D tilted stardust galaxy coordinate frame (in OutdoorV2 tree local units).
 * Matches the Stage 3 / Stage 4 storyboard sweep: lower-left closer over foreground snow,
 * rising gracefully toward upper-right before the distant pines & cabin.
 */
export const GALAXY_CENTER_X = -0.52; // Shifts tilted galaxy subtly left so right spiral tail clears the cabin cleanly
export const GALAXY_CENTER_Y = 0.18;  // Lifts galaxy gracefully above grounded snow gifts while staying below aurora
export const GALAXY_ROLL_RAD = 0.245; // ~14.0 deg: lower-left over snow clearing, rising toward upper-right ridge
export const GALAXY_PITCH_RAD = 0.375; // ~21.5 deg: rich 3D elliptical depth without flattening into a pancake

const COS_PITCH = Math.cos(GALAXY_PITCH_RAD);
const SIN_PITCH = Math.sin(GALAXY_PITCH_RAD);
const INV_SQRT2 = Math.SQRT1_2;

/**
 * Projects a point (gx, gy, gz) in camera-aligned galaxy coordinates (+X right, +Y up, +Z toward camera)
 * through the 3D galaxy roll/pitch inclination and into OutdoorV2 tree local coordinates
 * (compensating for the tree assembly's -Math.PI/4 Y rotation).
 * Supports independent mobile portrait diagonal roll lift & vertical centering without altering desktop framing.
 */
export function projectCameraGalaxyToTreeLocal(
  gx: number,
  gy: number,
  gz: number,
  out: THREE.Vector3,
  scaleXZ = 1.0,
  rollBoostRad = 0.0,
  centerYOffset = 0.0,
  centerX = GALAXY_CENTER_X
): THREE.Vector3 {
  const roll = GALAXY_ROLL_RAD + rollBoostRad;
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const x1 = gx * cosR - gy * sinR + centerX * scaleXZ;
  const y1 = gx * sinR + gy * cosR;
  const y2 = y1 * COS_PITCH - gz * SIN_PITCH;
  const z2 = y1 * SIN_PITCH + gz * COS_PITCH;
  return out.set(INV_SQRT2 * (x1 + z2), y2 + GALAXY_CENTER_Y + centerYOffset, INV_SQRT2 * (-x1 + z2));
}

export type OutdoorBloomStageName =
  | 'quiet'
  | 'awakening'
  | 'deconstruction'
  | 'galaxy'
  | 'memories'
  | 'return';

export interface OutdoorBloomChoreographyState {
  /** Master continuous reversible timeline progress in [0, 1] */
  u: number;
  /** Smoothly damped return-direction cue in [0, 1] (0 = opening, 1 = returning; always 0 at endpoints) */
  returnCue: number;
  /** Stage 1 (0.00-0.85s): Starlight Awakening intensity in [0, 1] */
  wAwaken: number;
  /** Stage 1 descending ribbon energy wave coordinate along tree height (1 = apex -> 0 = snow base) */
  awakenWaveH: number;
  /** Stage 2->3 (0.68-2.81s): Particle peel & spiral unfolding master progress in [0, 1] */
  wDeconstruct: number;
  /** Stage 3 (1.75-2.89s): Mature 3D tilted stardust galaxy presence in [0, 1] */
  wGalaxy: number;
  /** Stage 4 (2.77-3.80s forward; first 0.65s fade-out on return): Polaroid memories visibility in [0, 1] */
  wMemories: number;
  /** Starburst glide progress from spire apex (0) to calm galaxy center (1) */
  starCenterT: number;
  /** Subtle upward starburst anticipation lift during Stage 2 peel (in local tree units) */
  starLiftY: number;
  /** Ribbon morph weight from spruce-hugging helix (0) to flowing 3D galaxy main veins (1) */
  ribbonGalaxyT: number;
  /** Smooth snow-ground tree shadow retention (1 in Quiet -> softly released in Galaxy) */
  rootShadowRetention: number;
  /** Restrained wide warm starlight reflection cast on snowdrifts during Stage 3/4 */
  snowStarlightReflect: number;
  /** Subtle camera breathing openness in [0, 1] */
  cameraBreath: number;
  /** Human-readable active stage label for QA & telemetry */
  stageName: OutdoorBloomStageName;
  /** Optional QA stage override (0..5) for identical-frame visual verification */
  stageOverride: number | null;
}

export function createInitialBloomChoreography(
  initialSceneState: SceneState
): OutdoorBloomChoreographyState {
  const initialStage = resolveInitialBloomStageOverride();
  const state: OutdoorBloomChoreographyState = {
    u: initialSceneState === 'BLOOM' ? 1 : 0,
    returnCue: 0,
    wAwaken: 0,
    awakenWaveH: 1,
    wDeconstruct: 0,
    wGalaxy: 0,
    wMemories: 0,
    starCenterT: 0,
    starLiftY: 0,
    ribbonGalaxyT: 0,
    rootShadowRetention: 1,
    snowStarlightReflect: 0,
    cameraBreath: 0,
    stageName: initialSceneState === 'BLOOM' ? 'memories' : 'quiet',
    stageOverride: initialStage,
  };
  if (initialStage !== null) {
    applyStageOverrideSnapshot(state, initialStage);
  } else {
    evaluateBloomChoreographyCurves(state);
  }
  return state;
}

/** Optional deterministic QA URL override: ?bloomStage=0|1|2|3|4|5 */
export function resolveInitialBloomStageOverride(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('bloomStage');
  if (raw === null || raw === '') return null;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 5) {
    return parsed;
  }
  return null;
}

/**
 * Snap choreography cleanly to one of the 6 deterministic storyboard moments (0 = Quiet, 1..5 = Stages 1..5).
 * Used strictly for visual QA / side-by-side comparison against the 5 Nano Banana keyframes.
 */
export function applyStageOverrideSnapshot(
  state: OutdoorBloomChoreographyState,
  stage: number
): void {
  state.stageOverride = stage;
  switch (stage) {
    case 0:
      state.u = 0.0;
      state.returnCue = 0.0;
      break;
    case 1:
      // Stage 1 — Starlight Awakening: peak starlight flare & golden energy wave cascading down ribbons
      state.u = 0.145;
      state.returnCue = 0.0;
      break;
    case 2:
      // Stage 2 — Stardust Deconstruction: outer bough tips peeling outward in fluid helical currents
      state.u = 0.425;
      state.returnCue = 0.0;
      break;
    case 3:
      // Stage 3 — Starlight Galaxy Bloom: full 3D tilted stardust galaxy, zero Polaroids yet
      state.u = 0.725;
      state.returnCue = 0.0;
      break;
    case 4:
      // Stage 4 — Memories Emerging: full 3D galaxy + staggered warm Polaroids floating spaciously
      state.u = 1.0;
      state.returnCue = 0.0;
      break;
    case 5:
      // Stage 5 — Starlight Return: Polaroids dissolved, outer golden streams coiling inward to rebuild tree
      state.u = 0.455;
      state.returnCue = 1.0;
      break;
    default:
      state.u = 0.0;
      state.returnCue = 0.0;
      break;
  }
  evaluateBloomChoreographyCurves(state);
}

/**
 * Evaluates all 5 stage weights purely as continuous functions of (u, returnCue),
 * guaranteeing zero particle teleportation or discontinuity on mid-flight reversal.
 */
export function evaluateBloomChoreographyCurves(
  state: OutdoorBloomChoreographyState
): void {
  const u = THREE.MathUtils.clamp(state.u, 0, 1);
  // Envelope guarantees returnCue smoothly vanishes at both rest endpoints (u=0 and u=1)
  const endpointEnvelope = Math.sin(u * Math.PI);
  const rc = THREE.MathUtils.clamp(state.returnCue, 0, 1) * endpointEnvelope;

  // Stage 1: Starlight Awakening (0.00 - 0.85s -> u in [0.00, 0.224])
  const awakenRise = THREE.MathUtils.smoothstep(u, 0.0, 0.085);
  const awakenFall = 1.0 - THREE.MathUtils.smoothstep(u, 0.175, 0.33);
  state.wAwaken = awakenRise * awakenFall * (1.0 - rc * 0.85);
  state.awakenWaveH = 1.0 - THREE.MathUtils.clamp((u - 0.015) / 0.215, 0, 1);

  // Stage 2 -> Stage 3: Staggered Branch-Tip Peel & Helical Unfolding (u in [0.18, 0.74])
  state.wDeconstruct = THREE.MathUtils.smoothstep(u, 0.18, 0.74);

  // Stage 3: Volumetric 3D Tilted Galaxy Maturity (u in [0.46, 0.76])
  state.wGalaxy = THREE.MathUtils.smoothstep(u, 0.46, 0.76);

  // Stage 4: Staggered Polaroid Memories Emergence (u in [0.73, 1.00])
  // On 2.4s reverse, u drops 1.00 -> 0.73 in the first 0.65s, fading memories out BEFORE tree re-condenses!
  state.wMemories = THREE.MathUtils.smoothstep(u, 0.73, 1.0);

  // 8-Point Starburst smooth path:
  // - Stays anchored at apex during Stage 1 awakening
  // - Gently lifts +0.46 local units during early Stage 2 peel to lead the rising streams
  // - Glides smoothly down to the tilted galaxy center by Stage 3
  // - On Stage 5 return, gently leads back toward spire slightly ahead of trailing outer dust
  const starRawT = THREE.MathUtils.smoothstep(u, 0.27, 0.74);
  state.starCenterT = THREE.MathUtils.clamp(starRawT - rc * 0.14, 0, 1);
  const liftEnv = Math.sin(THREE.MathUtils.smoothstep(u, 0.16, 0.50) * Math.PI);
  state.starLiftY = liftEnv * 0.44 * (1.0 - rc * 0.55);

  // Ribbons transform continuously from tree-wrapping spirals -> sweeping 3D galaxy main veins
  state.ribbonGalaxyT = THREE.MathUtils.smoothstep(u, 0.20, 0.75);

  // Ground contact shadow softens cleanly as the tree lifts off snow, returning smoothly on Stage 5 landing
  state.rootShadowRetention = 1.0 - THREE.MathUtils.smoothstep(u, 0.24, 0.62);

  // Restrained wide warm starlight reflection across snowdrifts during Stage 3/4 (zero bright fog disc!)
  state.snowStarlightReflect = THREE.MathUtils.smoothstep(u, 0.34, 0.76);

  // Subtle camera breath well within SHARP's artifact-free depth cone
  state.cameraBreath = THREE.MathUtils.smoothstep(u, 0.28, 0.80);

  // Stage label
  if (u <= 0.002) {
    state.stageName = 'quiet';
  } else if (state.returnCue > 0.5 && u < 0.95) {
    state.stageName = 'return';
  } else if (u < 0.22) {
    state.stageName = 'awakening';
  } else if (u < 0.60) {
    state.stageName = 'deconstruction';
  } else if (u < 0.74) {
    state.stageName = 'galaxy';
  } else {
    state.stageName = 'memories';
  }
}

/**
 * Advances the reversible Bloom timeline smoothly by `delta` seconds toward `sceneState`.
 * Supports arbitrary mid-flight reversal, rapid toggling, and clean scene exit without snapping.
 */
export function stepBloomChoreography(
  state: OutdoorBloomChoreographyState,
  sceneState: SceneState,
  delta: number
): void {
  if (state.stageOverride !== null) {
    applyStageOverrideSnapshot(state, state.stageOverride);
    return;
  }

  const dt = Math.min(Math.max(delta, 0), 0.1);
  const targetU = sceneState === 'BLOOM' ? 1 : 0;

  if (targetU > state.u) {
    state.u = Math.min(1, state.u + dt / BLOOM_FORWARD_DURATION);
    state.returnCue = Math.max(0, state.returnCue - dt * 3.6);
  } else if (targetU < state.u) {
    state.u = Math.max(0, state.u - dt / BLOOM_REVERSE_DURATION);
    state.returnCue = Math.min(1, state.returnCue + dt * 3.6);
  } else if (targetU === 0 && state.returnCue > 0) {
    state.returnCue = Math.max(0, state.returnCue - dt * 4.0);
  }

  evaluateBloomChoreographyCurves(state);
}
