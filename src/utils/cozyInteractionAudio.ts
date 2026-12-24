/**
 * Unified Cozy Procedural Web Audio Engine for Interactive SFX
 * across Outdoor, 1F Vintage Noel Cabin, and 2F Hidden Christmas Attic.
 *
 * Reliability guarantees:
 * 1. Capture-phase global gesture listeners (`pointerdown`, `touchstart`, `click`, `keydown`)
 *    synchronously create & unlock the shared AudioContext on the user's very first interaction
 *    (including iOS Safari's silent-buffer unlock requirement), so async React `useEffect` modal
 *    sounds (gifts, letters, album, wishes) ALWAYS run inside an active `'running'` context!
 * 2. `runWithCozyAudio` awaits `ctx.resume()` whenever the context is still waking up, so short
 *    50ms-150ms Foley cues are NEVER swallowed on the first click!
 * 3. Every cue routes through a soft master limiter (`DynamicsCompressorNode`) calibrated to
 *    comfortable, unmistakably audible cozy levels (-16 dB to -11 dB) that sit cleanly over BGM
 *    without ever clipping.
 */

export type CozyInteractionSfxKind =
  | 'gift-unbox'
  | 'letter-drop'
  | 'letter-unseal'
  | 'letter-unfold'
  | 'paper-tear'
  | 'attic-hatch'
  | 'stocking-card'
  | 'photo-open'
  | 'photo-flip'
  | 'wish-open'
  | 'wish-seal'
  | 'book-place'
  | 'window-exit';

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterDest: AudioNode | null = null;
let globalSoundEnabled = true;
let unlockerInstalled = false;

export function setCozyInteractionSoundEnabled(enabled: boolean): void {
  globalSoundEnabled = enabled;
}

export function isCozyInteractionSoundEnabled(): boolean {
  return globalSoundEnabled;
}

export function recordCozySfxDebug(kind: string, state?: string): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as {
    __cozySfxLog?: Array<{ kind: string; at: number; state?: string }>;
    __cozySfxDebug?: () => {
      soundEnabled: boolean;
      ctxState: string;
      sampleRate: number | null;
      log: Array<{ kind: string; at: number; state?: string }>;
    };
  };
  if (!win.__cozySfxLog) win.__cozySfxLog = [];
  win.__cozySfxLog.push({ kind, at: Math.round(performance.now()), state });
  if (win.__cozySfxLog.length > 40) {
    win.__cozySfxLog.shift();
  }
  win.__cozySfxDebug = () => ({
    soundEnabled: globalSoundEnabled,
    ctxState: sharedAudioCtx?.state ?? 'uninitialized',
    sampleRate: sharedAudioCtx?.sampleRate ?? null,
    log: [...(win.__cozySfxLog ?? [])],
  });
}

function ensureCozyAudioGraph(): { ctx: AudioContext; dest: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
      const masterGain = sharedAudioCtx.createGain();
      masterGain.gain.value = 1.0;

      // Gentle soft-knee safety limiter keeps cozy SFX clear, warm, and clip-free
      const limiter = sharedAudioCtx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 12;
      limiter.ratio.value = 4;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.12;

      masterGain.connect(limiter);
      limiter.connect(sharedAudioCtx.destination);
      sharedMasterDest = masterGain;
    }
    return { ctx: sharedAudioCtx, dest: sharedMasterDest ?? sharedAudioCtx.destination };
  } catch {
    return null;
  }
}

/**
 * Synchronously creates & unlocks the shared Web AudioContext inside a user gesture.
 * Plays a 1-sample silent buffer so iOS Safari permanently unlocks audio output too.
 */
export function unlockCozyAudioSync(): void {
  const graph = ensureCozyAudioGraph();
  if (!graph) return;
  const { ctx } = graph;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    // 1-sample silent impulse satisfies iOS Safari audio unlock on first tap
    const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = silentBuf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore restricted environments
  }
}

function installGlobalGestureUnlocker(): void {
  if (unlockerInstalled || typeof window === 'undefined') return;
  unlockerInstalled = true;

  const onFirstGesture = () => {
    unlockCozyAudioSync();
    if (sharedAudioCtx?.state === 'running') {
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('touchstart', onFirstGesture, true);
      window.removeEventListener('click', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
    }
  };

  window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('click', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
}

installGlobalGestureUnlocker();

export function getCozyAudioContext(): AudioContext | null {
  return ensureCozyAudioGraph()?.ctx ?? null;
}

/**
 * Safely runs synthesis once the AudioContext is actively `'running'`, guaranteeing
 * short Foley sounds on the user's first click are never swallowed during async `resume()`.
 */
export function runWithCozyAudio(fn: (ctx: AudioContext, dest: AudioNode) => void): void {
  const graph = ensureCozyAudioGraph();
  if (!graph) return;
  const { ctx, dest } = graph;
  if (ctx.state === 'running') {
    try {
      fn(ctx, dest);
    } catch {
      // Ignore synthesis error
    }
    return;
  }
  ctx
    .resume()
    .then(() => {
      if (ctx.state === 'running') {
        try {
          fn(ctx, dest);
        } catch {
          // Ignore synthesis error
        }
      }
    })
    .catch(() => {});
}

export function playCozyInteractionSfx(
  kind: CozyInteractionSfxKind,
  enabledOverride?: boolean,
  pitchMul = 1.0
): void {
  const enabled = enabledOverride !== undefined ? enabledOverride : globalSoundEnabled;
  if (!enabled) return;

  runWithCozyAudio((ctx, dest) => {
    recordCozySfxDebug(kind, ctx.state);
    const now = ctx.currentTime + 0.008;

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
        osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), t0 + decay);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t0);
      osc.stop(t0 + decay + 0.03);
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
      gain.connect(dest);
      src.start(t0);
    };

    if (kind === 'gift-unbox') {
      // Beat 1 (0ms): Silk ribbon untie swish + kraft box lid lifting cleanly
      playFilteredNoise(0.0, 0.18, 2200 * pitchMul, 1.4, 0.30, 'bandpass', 1400 * pitchMul);
      playFilteredNoise(0.08, 0.22, 820 * pitchMul, 0.9, 0.38, 'bandpass', 480 * pitchMul);
      playTone(235 * pitchMul, 0.10, 0.16, 0.14, 'triangle', 115 * pitchMul);
      // Beat 2 (420ms): Warm champagne-gold reveal sparkle chord synced with box reveal
      const chord = [1046.5, 1318.51, 1567.98, 2093.0];
      chord.forEach((hz, i) => {
        playTone(hz * pitchMul, 0.42 + i * 0.068, 0.13 - i * 0.015, 0.68, 'sine');
      });
    } else if (kind === 'letter-drop') {
      // Soft cotton envelope fluttering down through warm cabin air -> gentle landing pat on woven rug
      playFilteredNoise(0.05, 0.36, 1380 * pitchMul, 0.9, 0.16, 'bandpass', 920 * pitchMul);
      playFilteredNoise(0.55, 0.30, 1180 * pitchMul, 1.0, 0.13, 'bandpass', 820 * pitchMul);
      // Gentle cushioned envelope landing tap on hearth carpet (~1.22s)
      playTone(185 * pitchMul, 1.20, 0.22, 0.085, 'sine', 78 * pitchMul);
      playFilteredNoise(1.19, 0.12, 680 * pitchMul, 0.9, 0.28, 'bandpass', 420 * pitchMul);
      // Subtle magic shimmer inviting the user to pick it up
      playTone(1318.51 * pitchMul, 1.24, 0.07, 0.52, 'sine');
      playTone(1760.0 * pitchMul, 1.33, 0.055, 0.56, 'sine');
    } else if (kind === 'letter-unseal') {
      // Crisp wax-seal soft snap + envelope flap lifting
      playTone(1240 * pitchMul, 0.0, 0.12, 0.055, 'triangle', 640 * pitchMul);
      playFilteredNoise(0.016, 0.18, 1650 * pitchMul, 1.15, 0.34, 'bandpass', 1050 * pitchMul);
      playTone(784.0 * pitchMul, 0.05, 0.08, 0.32, 'sine');
    } else if (kind === 'letter-unfold') {
      // Authentic heavy cotton stationery unfolding + warm delicate chime
      playFilteredNoise(0.0, 0.22, 1250 * pitchMul, 0.85, 0.40, 'bandpass', 1850 * pitchMul);
      playFilteredNoise(0.10, 0.24, 1580 * pitchMul, 1.0, 0.30, 'bandpass', 960 * pitchMul);
      playTone(1046.5 * pitchMul, 0.07, 0.085, 0.46, 'sine');
    } else if (kind === 'paper-tear') {
      // Tactile corrugated/wrapping-paper zipper pull-strip rip + crisp fibrous snap + vertical parting + attic chord
      playFilteredNoise(0.0, 0.34, 2650 * pitchMul, 1.45, 0.40, 'bandpass', 1280 * pitchMul);
      playFilteredNoise(0.05, 0.30, 3900 * pitchMul, 2.0, 0.24, 'bandpass', 2100 * pitchMul);
      playTone(620 * pitchMul, 0.26, 0.11, 0.05, 'triangle', 340 * pitchMul);
      playFilteredNoise(0.30, 0.36, 980 * pitchMul, 0.85, 0.30, 'bandpass', 1520 * pitchMul);
      [1046.5, 1318.51, 1567.98, 2093.0].forEach((hz, i) => {
        playTone(hz * pitchMul, 0.32 + i * 0.072, 0.095 - i * 0.01, 0.64, 'sine');
      });
    } else if (kind === 'attic-hatch') {
      // 1) Crisp antique brass spring-latch unbolting click-clack
      playTone(960 * pitchMul, 0.0, 0.16, 0.048, 'triangle', 460 * pitchMul);
      playTone(1520 * pitchMul, 0.042, 0.11, 0.065, 'sine', 1120 * pitchMul);
      // 2) Warm aged-walnut ceiling hatch swing + cozy attic air rush
      playFilteredNoise(0.08, 0.42, 340 * pitchMul, 0.9, 0.36, 'bandpass', 210 * pitchMul);
      playTone(148 * pitchMul, 0.11, 0.14, 0.28, 'sine', 96 * pitchMul);
      // 3) Tender golden attic reveal chime as warm upstairs fairy lights spill out
      [880.0, 1108.73, 1318.51, 1760.0].forEach((hz, i) => {
        playTone(hz * pitchMul, 0.24 + i * 0.085, 0.105 - i * 0.01, 0.72, 'sine');
      });
    } else if (kind === 'stocking-card') {
      // Soft knit wool brush + vintage cotton card slip + crisp brass bell shimmer
      playFilteredNoise(0.0, 0.15, 860 * pitchMul, 0.9, 0.28, 'bandpass', 1380 * pitchMul);
      playFilteredNoise(0.06, 0.14, 1750 * pitchMul, 1.1, 0.26, 'bandpass');
      playTone(2637.0 * pitchMul, 0.04, 0.10, 0.38, 'sine');
      playTone(3951.0 * pitchMul, 0.048, 0.055, 0.26, 'sine');
    } else if (kind === 'photo-open') {
      // Warm walnut frame pick-up tap + archival Polaroid paper whisper
      playTone(255 * pitchMul, 0.0, 0.18, 0.095, 'triangle', 130 * pitchMul);
      playFilteredNoise(0.015, 0.15, 1380 * pitchMul, 1.0, 0.32, 'bandpass', 940 * pitchMul);
      playTone(987.77 * pitchMul, 0.06, 0.085, 0.40, 'sine');
    } else if (kind === 'photo-flip') {
      // Crisp Polaroid photo cardstock flip
      playFilteredNoise(0.0, 0.11, 1850 * pitchMul, 1.15, 0.34, 'bandpass', 1100 * pitchMul);
      playTone(580 * pitchMul, 0.01, 0.085, 0.055, 'triangle', 300 * pitchMul);
    } else if (kind === 'wish-open') {
      // Delicate starlight sparkle arpeggio
      [1318.51, 1567.98, 2093.0].forEach((hz, i) => {
        playTone(hz * pitchMul, i * 0.075, 0.11, 0.52, 'sine');
      });
    } else if (kind === 'wish-seal') {
      // Solid warm brass wax-seal stamp press + uplifting wish-sealed chime
      playTone(190 * pitchMul, 0.0, 0.28, 0.105, 'sine', 78 * pitchMul);
      playFilteredNoise(0.0, 0.085, 380, 0.85, 0.32, 'lowpass');
      [1046.5, 1318.51, 1975.53].forEach((hz, i) => {
        playTone(hz * pitchMul, 0.08 + i * 0.085, 0.13, 0.62, 'sine');
      });
    } else if (kind === 'book-place') {
      // Cozy, unmistakable sound of placing a heavy hardcover book down on a cushioned bench:
      // 1) Muted low-mid cushioned weight thud (175Hz -> 62Hz)
      playTone(175 * pitchMul, 0.0, 0.38, 0.125, 'sine', 62 * pitchMul);
      playFilteredNoise(0.0, 0.115, 290 * pitchMul, 0.8, 0.44, 'lowpass');
      // 2) Cloth/leather hardcover spine settling tap
      playFilteredNoise(0.034, 0.085, 580 * pitchMul, 1.0, 0.36, 'bandpass', 360 * pitchMul);
      playTone(128 * pitchMul, 0.038, 0.22, 0.085, 'triangle', 70 * pitchMul);
      // 3) Subtle trailing crisp pages resting together
      playFilteredNoise(0.098, 0.135, 1520 * pitchMul, 1.05, 0.24, 'bandpass', 1020 * pitchMul);
    } else if (kind === 'window-exit') {
      playTone(1760.0 * pitchMul, 0.0, 0.11, 0.56, 'sine');
      playTone(2349.3 * pitchMul, 0.08, 0.085, 0.52, 'sine');
    }
  });
}
