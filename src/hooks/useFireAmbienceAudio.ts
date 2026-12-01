import { useEffect, useRef } from 'react';

interface UseFireAmbienceAudioOptions {
  /** Whether wood-burning fireplace ambient audio is enabled */
  enabled: boolean;
  /** Independent volume [0..100] */
  volume: number;
  /** Fireplace flame strength [0..100] subtly modulates hearth draft & crackle cadence */
  fireIntensity: number;
}

/**
 * Independent Procedural Wood-Burning Fireplace Audio Engine (Web Audio API).
 * - Zero audio file downloads, seamless continuous playback, completely decoupled from music playback!
 * - Synthesizes 3 realistic acoustic layers:
 *   1. Deep warm hearth air draft / low rumble (filtered brown noise + slow organic breath LFO).
 *   2. Gentle continuous ember hiss (soft bandpassed pink noise).
 *   3. Randomized organic dry-wood crackles & tiny resin pops panned subtly left toward the hearth.
 * - Smooth fade in/out with zero pops; automatically mutes when tab enters background or unmounts.
 */
export function useFireAmbienceAudio({
  enabled,
  volume,
  fireIntensity,
}: UseFireAmbienceAudioOptions): void {
  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const rumbleGainRef = useRef<GainNode | null>(null);
  const hissGainRef = useRef<GainNode | null>(null);
  const crackleBusRef = useRef<GainNode | null>(null);
  const crackleTimerRef = useRef<number | null>(null);
  const enabledRef = useRef(enabled);
  const volumeRef = useRef(volume);
  const intensityRef = useRef(fireIntensity);
  const hiddenRef = useRef(typeof document !== 'undefined' ? document.hidden : false);

  enabledRef.current = enabled;
  volumeRef.current = volume;
  intensityRef.current = fireIntensity;

  useEffect(() => {
    const computeTargetGain = () => {
      if (!enabledRef.current || hiddenRef.current) return 0;
      const v = Math.max(0, Math.min(1, volumeRef.current / 100));
      const f = 0.45 + Math.max(0, Math.min(1, intensityRef.current / 100)) * 0.55;
      // Smooth perceptual curve so 50% feels cozy and 100% never overwhelms music
      return Math.pow(v, 1.35) * 0.52 * f;
    };

    const ensureGraph = (): AudioContext | null => {
      if (ctxRef.current) return ctxRef.current;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0;

      // Subtle left stereo placement matching the left-hand stone fireplace
      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = -0.22;
        master.connect(panner);
        panner.connect(ctx.destination);
      } else {
        master.connect(ctx.destination);
      }

      // Create seamless 4-second looping brown-noise & pink-noise buffers
      const sr = ctx.sampleRate;
      const len = sr * 4;
      const brownBuf = ctx.createBuffer(1, len, sr);
      const brownData = brownBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.024 * white) / 1.024;
        brownData[i] = lastOut * 3.1;
      }
      // Crossfade seam ends for click-free infinite loop
      const fadeSamples = Math.min(2048, Math.floor(len * 0.04));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        brownData[len - fadeSamples + i] =
          brownData[len - fadeSamples + i] * (1 - t) + brownData[i] * t;
      }

      const pinkBuf = ctx.createBuffer(1, len, sr);
      const pinkData = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.07;
        b6 = white * 0.115926;
      }

      // Layer 1: Warm Low Hearth Draft & Fire Rumble
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = brownBuf;
      rumbleSrc.loop = true;
      const rumbleLp = ctx.createBiquadFilter();
      rumbleLp.type = 'lowpass';
      rumbleLp.frequency.value = 175;
      rumbleLp.Q.value = 0.7;
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0.58;

      // Subtle breathing LFO modulating hearth draft cutoff
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.24;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 48;
      lfo.connect(lfoDepth);
      lfoDepth.connect(rumbleLp.frequency);

      rumbleSrc.connect(rumbleLp);
      rumbleLp.connect(rumbleGain);
      rumbleGain.connect(master);
      rumbleSrc.start();
      lfo.start();

      // Layer 2: Soft Continuous Glowing Ember Warmth Hiss
      const hissSrc = ctx.createBufferSource();
      hissSrc.buffer = pinkBuf;
      hissSrc.loop = true;
      const hissBp = ctx.createBiquadFilter();
      hissBp.type = 'bandpass';
      hissBp.frequency.value = 780;
      hissBp.Q.value = 0.65;
      const hissGain = ctx.createGain();
      hissGain.gain.value = 0.14;
      hissSrc.connect(hissBp);
      hissBp.connect(hissGain);
      hissGain.connect(master);
      hissSrc.start();

      // Layer 3: Bus for Poisson-triggered organic dry wood crackles & pops
      const crackleBus = ctx.createGain();
      crackleBus.gain.value = 0.72;
      crackleBus.connect(master);

      ctxRef.current = ctx;
      masterGainRef.current = master;
      rumbleGainRef.current = rumbleGain;
      hissGainRef.current = hissGain;
      crackleBusRef.current = crackleBus;
      return ctx;
    };

    const triggerCrackle = () => {
      const ctx = ctxRef.current;
      const bus = crackleBusRef.current;
      if (!ctx || !bus || ctx.state !== 'running' || !enabledRef.current || hiddenRef.current) return;

      const sr = ctx.sampleRate;
      // Occasional deeper timber pop vs frequent crisp bark crackle
      const isDeepPop = Math.random() < 0.24;
      const durSec = isDeepPop ? 0.014 + Math.random() * 0.016 : 0.004 + Math.random() * 0.009;
      const frames = Math.max(32, Math.floor(sr * durSec));
      const buf = ctx.createBuffer(1, frames, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        const env = Math.pow(1 - i / frames, isDeepPop ? 2.1 : 3.2);
        data[i] = (Math.random() * 2 - 1) * env;
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = isDeepPop
        ? 950 + Math.random() * 900
        : 2100 + Math.random() * 3400;
      filter.Q.value = isDeepPop ? 1.8 : 2.6 + Math.random() * 2.2;

      const gain = ctx.createGain();
      const level = 0.35 + (intensityRef.current / 100) * 0.65;
      gain.gain.value = (isDeepPop ? 0.34 : 0.16 + Math.random() * 0.26) * level;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      src.start();
    };

    const scheduleNextCrackle = () => {
      if (crackleTimerRef.current !== null) {
        window.clearTimeout(crackleTimerRef.current);
        crackleTimerRef.current = null;
      }
      if (!enabledRef.current) return;

      const level = Math.max(0.05, intensityRef.current / 100);
      // Mean interval ~360ms at cozy fire, ~190ms at lively fire, randomized exponentially
      const meanMs = 520 - level * 310;
      const delayMs = Math.max(55, Math.min(1800, -Math.log(1 - Math.random() * 0.96) * meanMs));
      crackleTimerRef.current = window.setTimeout(() => {
        triggerCrackle();
        // Occasional realistic double-snap crackle
        if (Math.random() < 0.28) {
          window.setTimeout(triggerCrackle, 24 + Math.random() * 48);
        }
        scheduleNextCrackle();
      }, delayMs);
    };

    const syncGain = () => {
      const ctx = ctxRef.current;
      const master = masterGainRef.current;
      if (!ctx || !master) return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(computeTargetGain(), now, 0.16);
    };

    if (enabled) {
      const ctx = ensureGraph();
      if (ctx) {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        syncGain();
        scheduleNextCrackle();
      }
    } else {
      syncGain();
      if (crackleTimerRef.current !== null) {
        window.clearTimeout(crackleTimerRef.current);
        crackleTimerRef.current = null;
      }
    }

    const onVisibility = () => {
      hiddenRef.current = document.hidden;
      syncGain();
    };
    const onUnlockGesture = () => {
      if (enabledRef.current && ctxRef.current && ctxRef.current.state === 'suspended') {
        ctxRef.current.resume().then(syncGain).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', onUnlockGesture, { passive: true });

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', onUnlockGesture);
      if (crackleTimerRef.current !== null) {
        window.clearTimeout(crackleTimerRef.current);
        crackleTimerRef.current = null;
      }
    };
  }, [enabled, volume, fireIntensity]);

  // Clean shutdown when unmounting (e.g., switching to Midnight Glow or Memory Galaxy)
  useEffect(() => {
    return () => {
      if (crackleTimerRef.current !== null) {
        window.clearTimeout(crackleTimerRef.current);
      }
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);
}
