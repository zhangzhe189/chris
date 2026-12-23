/**
 * Unified Whisper-Crafted Procedural Web Audio Engine for Interactive SFX
 * across Outdoor, 1F Vintage Noel Cabin, and 2F Hidden Christmas Attic.
 *
 * - Zero external audio file fetches (0ms latency, works offline).
 * - Automatically wakes/resumes AudioContext on any user click/tap.
 * - Strictly respects the global SOUND toggle (`isPlaying`) across all scenes & modals.
 */

export type CozyInteractionSfxKind =
  | 'gift-unbox'
  | 'letter-unseal'
  | 'letter-unfold'
  | 'stocking-card'
  | 'photo-open'
  | 'photo-flip'
  | 'wish-open'
  | 'wish-seal'
  | 'book-place'
  | 'window-exit';

let sharedAudioCtx: AudioContext | null = null;
let globalSoundEnabled = true;

export function setCozyInteractionSoundEnabled(enabled: boolean): void {
  globalSoundEnabled = enabled;
}

export function isCozyInteractionSoundEnabled(): boolean {
  return globalSoundEnabled;
}

export function recordCozySfxDebug(kind: string): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as { __cozySfxLog?: Array<{ kind: string; at: number }> };
  if (!win.__cozySfxLog) win.__cozySfxLog = [];
  win.__cozySfxLog.push({ kind, at: Math.round(performance.now()) });
  if (win.__cozySfxLog.length > 32) {
    win.__cozySfxLog.shift();
  }
}

export function getCozyAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playCozyInteractionSfx(
  kind: CozyInteractionSfxKind,
  enabledOverride?: boolean,
  pitchMul = 1.0
): void {
  const enabled = enabledOverride !== undefined ? enabledOverride : globalSoundEnabled;
  if (!enabled) return;
  recordCozySfxDebug(kind);

  const ctx = getCozyAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    const playTone = (
      freqStart: number,
      offset: number,
      peak: number,
      decay: number,
      type: OscillatorType = 'sine',
      freqEnd?: number
    ) => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, t0);
      if (freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + decay);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.009);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + decay + 0.025);
    };

    const playFilteredNoise = (
      offset: number,
      duration: number,
      freqStartHz: number,
      q: number,
      peak: number,
      filterType: BiquadFilterType = 'bandpass',
      freqEndHz?: number
    ) => {
      const sampleRate = ctx.sampleRate;
      const len = Math.max(1, Math.floor(sampleRate * duration));
      const buf = ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        // Organic smooth attack + natural decay envelope
        const frac = i / len;
        const env = Math.sin(Math.pow(frac, 0.72) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      const t0 = now + offset;
      filter.frequency.setValueAtTime(freqStartHz, t0);
      if (freqEndHz !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEndHz), t0 + duration);
      }
      filter.Q.value = q;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peak, t0);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
    };

    if (kind === 'gift-unbox') {
      // Beat 1 (0ms): Silk ribbon untie swish + kraft cardboard box lid lifting smoothly
      playFilteredNoise(0.0, 0.16, 2300 * pitchMul, 1.8, 0.022, 'bandpass', 1450 * pitchMul);
      playFilteredNoise(0.08, 0.19, 860 * pitchMul, 1.1, 0.036, 'bandpass', 520 * pitchMul);
      playTone(230 * pitchMul, 0.11, 0.024, 0.13, 'triangle', 120 * pitchMul);
      // Beat 2 (450ms): Warm champagne-gold reveal sparkle chord synced with box opening
      const chord = [1046.5, 1318.51, 1567.98, 2093.0];
      chord.forEach((hz, i) => {
        playTone(hz * pitchMul, 0.44 + i * 0.065, 0.014 - i * 0.0015, 0.62, 'sine');
      });
    } else if (kind === 'letter-unseal') {
      // Delicate wax-seal soft snap + envelope flap lifting
      playTone(1240 * pitchMul, 0.0, 0.012, 0.042, 'triangle', 680 * pitchMul);
      playFilteredNoise(0.018, 0.16, 1650 * pitchMul, 1.35, 0.028, 'bandpass', 1100 * pitchMul);
      playTone(784.0 * pitchMul, 0.05, 0.007, 0.28, 'sine');
    } else if (kind === 'letter-unfold') {
      // Tactile heavy cotton stationery paper unfolding + gentle warm resonance
      playFilteredNoise(0.0, 0.19, 1220 * pitchMul, 0.95, 0.034, 'bandpass', 1820 * pitchMul);
      playFilteredNoise(0.09, 0.21, 1580 * pitchMul, 1.15, 0.024, 'bandpass', 980 * pitchMul);
      playTone(1046.5 * pitchMul, 0.07, 0.007, 0.42, 'sine');
    } else if (kind === 'stocking-card') {
      // Soft knit wool brush + vintage cardstock slip + faint tiny brass bell
      playFilteredNoise(0.0, 0.13, 820 * pitchMul, 1.0, 0.024, 'bandpass', 1350 * pitchMul);
      playFilteredNoise(0.06, 0.12, 1720 * pitchMul, 1.25, 0.022, 'bandpass');
      playTone(2637.0 * pitchMul, 0.04, 0.011, 0.34, 'sine');
      playTone(3951.0 * pitchMul, 0.045, 0.005, 0.22, 'sine');
    } else if (kind === 'photo-open') {
      // Warm walnut frame pick-up tap + archival Polaroid sleeve whisper
      playTone(255 * pitchMul, 0.0, 0.024, 0.085, 'triangle', 135 * pitchMul);
      playFilteredNoise(0.015, 0.13, 1380 * pitchMul, 1.15, 0.026, 'bandpass', 960 * pitchMul);
      playTone(987.77 * pitchMul, 0.06, 0.007, 0.36, 'sine');
    } else if (kind === 'photo-flip') {
      // Crisp Polaroid photo cardstock flip
      playFilteredNoise(0.0, 0.095, 1820 * pitchMul, 1.35, 0.028, 'bandpass', 1120 * pitchMul);
      playTone(580 * pitchMul, 0.01, 0.008, 0.045, 'triangle', 320 * pitchMul);
    } else if (kind === 'wish-open') {
      // Gentle starlight sparkle arpeggio
      [1318.51, 1567.98, 2093.0].forEach((hz, i) => {
        playTone(hz * pitchMul, i * 0.075, 0.011, 0.48, 'sine');
      });
    } else if (kind === 'wish-seal') {
      // Solid warm brass wax-seal stamp press + uplifting wish-sealed chime
      playTone(190 * pitchMul, 0.0, 0.042, 0.095, 'sine', 82 * pitchMul);
      playFilteredNoise(0.0, 0.07, 360, 0.9, 0.036, 'lowpass');
      [1046.5, 1318.51, 1975.53].forEach((hz, i) => {
        playTone(hz * pitchMul, 0.08 + i * 0.085, 0.014, 0.56, 'sine');
      });
    } else if (kind === 'book-place') {
      // Cozy, unmistakable sound of placing a heavy hardcover book down on a cushioned bench:
      // 1) Muted low-mid cushioned weight thud (170Hz -> 66Hz)
      playTone(170 * pitchMul, 0.0, 0.082, 0.11, 'sine', 66 * pitchMul);
      playFilteredNoise(0.0, 0.10, 260 * pitchMul, 0.85, 0.078, 'lowpass');
      // 2) Cloth/leather hardcover spine settling tap
      playFilteredNoise(0.034, 0.075, 560 * pitchMul, 1.15, 0.044, 'bandpass', 360 * pitchMul);
      playTone(125 * pitchMul, 0.038, 0.036, 0.075, 'triangle', 72 * pitchMul);
      // 3) Subtle trailing crisp pages resting together
      playFilteredNoise(0.098, 0.115, 1480 * pitchMul, 1.2, 0.019, 'bandpass', 1020 * pitchMul);
    } else if (kind === 'window-exit') {
      playTone(1760.0 * pitchMul, 0.0, 0.011, 0.52, 'sine');
      playTone(2349.3 * pitchMul, 0.08, 0.008, 0.48, 'sine');
    }
  } catch {
    // Gracefully skip if audio output is unavailable
  }
}
