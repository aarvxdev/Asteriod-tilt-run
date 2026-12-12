/**
 * Procedural Web Audio synthesizer for Asteroid Tilt Run.
 * Zero external audio assets; safe against autoplay policies and pause silencing.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.setupGraph(this.ctx);
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private setupGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Reusable 1.5-second white noise buffer for whooshes, rumble, and debris blasts.
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    // Warm dual-oscillator ion drive drone modulated smoothly by flight speed.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 2.2;

    const eGain = ctx.createGain();
    eGain.gain.value = 0.0001;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 54;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 81.2;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(eGain);
    eGain.connect(master);

    oscA.start();
    oscB.start();

    this.engineFilter = filter;
    this.engineGain = eGain;
    this.engineOscA = oscA;
    this.engineOscB = oscB;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(next ? 0 : 0.42, this.ctx.currentTime, 0.03);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateEngine(active: boolean, speed: number, boosting: boolean): void {
    if (!this.ctx || !this.engineGain || !this.engineOscA || !this.engineOscB || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }
    const t = Math.max(0, Math.min(1, (speed - 54) / 145));
    const baseFreq = 50 + t * 44 + (boosting ? 24 : 0);
    this.engineOscA.frequency.setTargetAtTime(baseFreq, now, 0.09);
    this.engineOscB.frequency.setTargetAtTime(baseFreq * 1.498, now, 0.09);
    this.engineFilter.frequency.setTargetAtTime(160 + t * 320 + (boosting ? 480 : 0), now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.075 + t * 0.05 + (boosting ? 0.065 : 0), now, 0.08);
  }

  playNearMiss(chain: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    // Filtered aerodynamic Doppler swoosh.
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(1150 * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(260, now + 0.22);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.25);
    }

    // Crisp warm harmonic ping rising across near-miss chain.
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const root = (440 + Math.min(chain - 1, 4) * 85) * jitter;
    osc.frequency.setValueAtTime(root, now);
    osc.frequency.exponentialRampToValueAtTime(root * 1.26, now + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  playCellPickup(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.052;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.17, start + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.27);
    });
  }

  playPhaseUp(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [146.83, 220, 293.66];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.122, now + 0.52);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(320, now);
      lp.frequency.exponentialRampToValueAtTime(1400, now + 0.32);
      lp.frequency.exponentialRampToValueAtTime(380, now + 0.72);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.085, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.78);
    }
  }

  playImpact(heavy: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 128 : 155, now);
    sub.frequency.exponentialRampToValueAtTime(heavy ? 28 : 42, now + (heavy ? 0.55 : 0.28));

    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(heavy ? 0.65 : 0.45, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.62 : 0.32));

    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + (heavy ? 0.64 : 0.34));

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(heavy ? 1600 : 980, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + (heavy ? 0.85 : 0.34));

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.52 : 0.3, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.9 : 0.36));

      src.connect(lp);
      lp.connect(ng);
      ng.connect(this.masterGain);
      src.start(now);
      src.stop(now + (heavy ? 0.92 : 0.38));
    }
  }

  playEmpPulse(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const sweep = this.ctx.createOscillator();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(520, now);
    sweep.frequency.exponentialRampToValueAtTime(48, now + 0.52);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.6;
    filter.frequency.setValueAtTime(1800, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.55);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.46, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    sweep.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    sweep.start(now);
    sweep.stop(now + 0.6);

    const ping = this.ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(880, now);
    ping.frequency.exponentialRampToValueAtTime(1320, now + 0.16);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.001, now);
    pg.gain.linearRampToValueAtTime(0.22, now + 0.01);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    ping.connect(pg);
    pg.connect(this.masterGain);
    ping.start(now);
    ping.stop(now + 0.26);
  }

  playBarrelRoll(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.0;
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(1650, now + 0.14);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.3);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.26, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.31);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.33);
    }
  }

  playOverdrive(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t0 = now + idx * 0.048;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t0 + 0.34);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    });
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.engineGain = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineFilter = null;
    this.noiseBuffer = null;
  }
}
