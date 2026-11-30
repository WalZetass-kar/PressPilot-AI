/**
 * Procedural Web Audio API synthesizer for subtle Virtual Office background ambience:
 * - Warm room air / HVAC bed (low-passed pink-brown noise)
 * - Low-level distant office chatter murmur (formant-filtered noise with slow syllabic LFOs)
 * - Soft keyboard typing bursts (short bandpass click transients + tactile body thump, stereo panned)
 * Zero external MP3/WAV dependencies; AudioContext starts strictly on user interaction.
 */
export class OfficeAmbienceAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private chatterGain: GainNode | null = null;
  private roomToneSource: AudioBufferSourceNode | null = null;
  private chatterSources: AudioBufferSourceNode[] = [];
  private lfoOscs: OscillatorNode[] = [];
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private disposed = false;
  private nightMode = false;
  private activityLevel = 1; // 0..9 active agents
  private typingTimerId: number | null = null;
  private burstRemaining = 0;
  private currentPan = 0;

  private ensureContext(): boolean {
    if (this.disposed) return false;
    if (this.ctx) return true;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master limiter + volume control
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.15;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = masterGain;

    // Generate 4-second seamless pink-tinted stereo noise buffer
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;
        data[i] = Math.max(-1, Math.min(1, pink));
      }
      // Cross-fade loop ends (first/last 2048 samples) so loop boundary is click-free
      const fadeLen = Math.min(2048, Math.floor(length / 8));
      for (let i = 0; i < fadeLen; i++) {
        const t = i / fadeLen;
        const endIdx = length - fadeLen + i;
        const blended = data[endIdx] * (1 - t) + data[i] * t;
        data[i] = blended;
      }
    }
    this.noiseBuffer = buffer;

    // Layer 1: Warm room air / soft office acoustic bed
    const roomSrc = ctx.createBufferSource();
    roomSrc.buffer = buffer;
    roomSrc.loop = true;

    const roomLp = ctx.createBiquadFilter();
    roomLp.type = 'lowpass';
    roomLp.frequency.value = 340;
    roomLp.Q.value = 0.6;

    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.16;

    roomSrc.connect(roomLp);
    roomLp.connect(roomGain);
    roomGain.connect(masterGain);
    roomSrc.start();
    this.roomToneSource = roomSrc;

    // Layer 2: Low-level distant office chatter murmur (3 soft speech-formant bands)
    const chatterBus = ctx.createGain();
    chatterBus.gain.value = 0.24;
    chatterBus.connect(masterGain);
    this.chatterGain = chatterBus;

    const chatterBands = [
      { freq: 290, q: 3.2, pan: -0.42, lfoHz: 2.3, baseGain: 0.11, modDepth: 0.07 },
      { freq: 520, q: 3.8, pan: 0.38, lfoHz: 3.1, baseGain: 0.08, modDepth: 0.06 },
      { freq: 860, q: 4.5, pan: -0.12, lfoHz: 1.7, baseGain: 0.045, modDepth: 0.035 },
    ];

    chatterBands.forEach((band, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = (idx * 1.1) % 3.5;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = band.freq;
      bp.Q.value = band.q;

      const panner = ctx.createStereoPanner();
      panner.pan.value = band.pan;

      const vca = ctx.createGain();
      vca.gain.value = band.baseGain;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = band.lfoHz;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = band.modDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(vca.gain);
      lfo.start();

      src.connect(bp);
      bp.connect(vca);
      vca.connect(panner);
      panner.connect(chatterBus);
      src.start();

      this.chatterSources.push(src);
      this.lfoOscs.push(lfo);
    });

    return true;
  }

  private playKeystroke(isSpacebar: boolean) {
    const ctx = this.ctx;
    const masterGain = this.masterGain;
    const noiseBuffer = this.noiseBuffer;
    if (!ctx || !masterGain || !noiseBuffer || !this.enabled || document.hidden) return;

    const now = ctx.currentTime;

    // 1. Tactile key switch click (short filtered noise burst)
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = noiseBuffer;
    const offset = Math.random() * 3.5;
    const duration = isSpacebar ? 0.03 : 0.02;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isSpacebar
      ? 1100 + Math.random() * 260
      : 2100 + Math.random() * 1150;
    bp.Q.value = isSpacebar ? 1.8 : 2.5;

    const clickGain = ctx.createGain();
    const peak = (isSpacebar ? 0.14 : 0.095) * (0.7 + Math.random() * 0.55);
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(peak, now + 0.002);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, this.currentPan + (Math.random() - 0.5) * 0.08));

    clickSrc.connect(bp);
    bp.connect(clickGain);
    clickGain.connect(panner);
    panner.connect(masterGain);

    clickSrc.start(now, offset, duration + 0.01);

    // 2. Soft plastic/desk resonance thump
    const thumpOsc = ctx.createOscillator();
    thumpOsc.type = 'triangle';
    const startFreq = isSpacebar ? 155 : 230 + Math.random() * 45;
    thumpOsc.frequency.setValueAtTime(startFreq, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(isSpacebar ? 68 : 95, now + 0.022);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(isSpacebar ? 0.05 : 0.028, now + 0.0015);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(panner);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.026);
  }

  private scheduleNextTypingTick = () => {
    if (!this.enabled || this.disposed) return;

    if (this.burstRemaining <= 0) {
      // Start a new realistic typing burst from a random desk pan
      this.burstRemaining = 4 + Math.floor(Math.random() * 11);
      this.currentPan = (Math.random() * 2 - 1) * 0.7;
      const busyFactor = Math.max(0.55, 1.35 - this.activityLevel * 0.09);
      const pauseMs = (750 + Math.random() * 1750) * busyFactor;
      this.typingTimerId = window.setTimeout(this.scheduleNextTypingTick, pauseMs);
      return;
    }

    const isSpace = this.burstRemaining === 1 || Math.random() < 0.16;
    this.playKeystroke(isSpace);
    this.burstRemaining -= 1;

    const cadenceMs = isSpace ? 120 + Math.random() * 75 : 75 + Math.random() * 85;
    this.typingTimerId = window.setTimeout(this.scheduleNextTypingTick, cadenceMs);
  };

  private updateChatterLevel() {
    if (this.ctx && this.chatterGain && this.enabled) {
      const base = this.nightMode ? 0.1 : 0.18;
      const scale = this.nightMode ? 0.02 : 0.035;
      const target = base + Math.min(this.nightMode ? 0.14 : 0.24, this.activityLevel * scale);
      this.chatterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.6);
    }
  }

  public setActivityLevel(activeCount: number) {
    this.activityLevel = Math.max(0, Math.min(9, activeCount));
    this.updateChatterLevel();
  }

  public setNightMode(isNight: boolean) {
    this.nightMode = isNight;
    this.updateChatterLevel();
  }

  public async start(): Promise<boolean> {
    if (this.disposed) return false;
    if (!this.ensureContext() || !this.ctx || !this.masterGain) return false;

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.enabled = true;
    this.masterGain.gain.setTargetAtTime(0.42, this.ctx.currentTime, 0.32);

    if (this.typingTimerId === null) {
      this.burstRemaining = 5;
      this.typingTimerId = window.setTimeout(this.scheduleNextTypingTick, 180);
    }
    return true;
  }

  public stop() {
    this.enabled = false;
    if (this.typingTimerId !== null) {
      window.clearTimeout(this.typingTimerId);
      this.typingTimerId = null;
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.14);
    }
  }

  public dispose() {
    this.disposed = true;
    this.stop();
    try {
      this.roomToneSource?.stop();
      this.chatterSources.forEach((s) => s.stop());
      this.lfoOscs.forEach((o) => o.stop());
      void this.ctx?.close();
    } catch {
      // ignore already-stopped nodes
    }
    this.ctx = null;
    this.masterGain = null;
    this.chatterGain = null;
    this.roomToneSource = null;
    this.chatterSources = [];
    this.lfoOscs = [];
    this.noiseBuffer = null;
  }
}
