// PixelBand — sintetizador WebAudio (sin samples: carga instantánea, cero latencia de red)
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const NOTES = { bass: [33, 36, 38, 40], melody: [69, 72, 74, 76] }; // La menor pentatónica
export const GM_PERC = [36, 38, 42, 49]; // bombo, tarola, hi-hat cerrado, platillo
export const FX_NOTES = [84, 76, 60, 88];

export class Synth {
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    // cadena maestra: compresor tipo limitador + soft-clip (tanh) → nunca satura aunque toquen 80
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18; this.comp.knee.value = 6; this.comp.ratio.value = 12;
    this.comp.attack.value = 0.002; this.comp.release.value = 0.12;
    const clip = ctx.createWaveShaper(); const curve = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) { const x = (i / 1023.5) - 1; curve[i] = Math.tanh(1.4 * x) / Math.tanh(1.4); }
    clip.curve = curve;
    this.out_ = ctx.createGain(); this.out_.gain.value = 0.85;
    this.master = ctx.createGain(); this.master.gain.value = 0.8;
    this.master.connect(this.comp).connect(clip).connect(this.out_).connect(ctx.destination);
    this.voices = new Map();
    // envío de delay (eco) para melodía / fx
    this.delay = ctx.createDelay(1); this.fb = ctx.createGain(); this.wet = ctx.createGain();
    this.fb.gain.value = 0.32; this.wet.gain.value = 0.28;
    this.delay.connect(this.fb).connect(this.delay); this.delay.connect(this.wet).connect(this.master);
    this.setBpm(112);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 256;
    this.out_.connect(this.analyser);
  }
  setBpm(bpm) { if (this.delay) this.delay.delayTime.value = (60 / bpm) * 0.75; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  out(pan, vel, send = 0) {
    const g = this.ctx.createGain(); g.gain.value = vel;
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (p) { p.pan.value = pan; g.connect(p).connect(this.master); } else g.connect(this.master);
    if (send) { const s = this.ctx.createGain(); s.gain.value = send; g.connect(s).connect(this.delay); }
    return g;
  }
  env(param, t, a, peak, dec, end = 0.0001) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(end, t + a + dec);
  }
  osc(type, f, t, dur, dest) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    o.connect(dest); o.start(t); o.stop(t + dur + 0.05); return o;
  }
  noiseSrc(t, dur, dest) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    s.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); return s;
  }
  filt(type, f, q = 1) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }

  play(inst, pad, t = this.now, vel = 1, pan = 0) {
    if (!this.ctx) return;
    t = Math.max(t, this.now);
    // limitador de voces: el mismo sonido en el mismo paso suena UNA vez (como una sección),
    // y por instrumento máximo 3 voces por paso; el volumen baja con la raíz de las voces
    const slot = Math.round(t * 200), k1 = inst + pad + ':' + Math.sign(pan) + ':' + slot, k2 = inst + ':' + slot;
    if (this.voices.has(k1)) return;
    const nv = (this.voices.get(k2) || 0) + 1;
    if (nv > 3) return;
    this.voices.set(k1, 1); this.voices.set(k2, nv);
    if (this.voices.size > 4000) this.voices.clear();
    vel /= Math.sqrt(nv);
    const fn = this[inst]; if (fn) fn.call(this, pad, t, vel, pan);
  }

  perc(pad, t, vel, pan) {
    const ctx = this.ctx;
    if (pad === 0) { // bombo
      const g = ctx.createGain(); g.connect(this.out(pan * 0.3, vel * 1.1));
      const o = this.osc('sine', 160, t, 0.5, g);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      this.env(g.gain, t, 0.002, 1, 0.42);
    } else if (pad === 1) { // tarola
      const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.7));
      const bp = this.filt('bandpass', 1900, 0.8); bp.connect(g); this.noiseSrc(t, 0.25, bp);
      this.env(g.gain, t, 0.001, 1, 0.2);
      const g2 = ctx.createGain(); g2.connect(this.out(pan, vel * 0.5));
      const o = this.osc('triangle', 220, t, 0.15, g2); o.frequency.exponentialRampToValueAtTime(140, t + 0.1);
      this.env(g2.gain, t, 0.001, 1, 0.12);
    } else if (pad === 2) { // hi-hat
      const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.35));
      const hp = this.filt('highpass', 7500); hp.connect(g); this.noiseSrc(t, 0.08, hp);
      this.env(g.gain, t, 0.001, 1, 0.055);
    } else { // platillo
      const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.4, 0.1));
      const hp = this.filt('highpass', 4500); hp.connect(g); this.noiseSrc(t, 1.3, hp);
      this.env(g.gain, t, 0.002, 1, 1.1);
    }
  }
  bass(pad, t, vel, pan) {
    const f = mtof(NOTES.bass[pad]);
    const g = this.ctx.createGain(); g.connect(this.out(pan * 0.3, vel * 0.75));
    const lp = this.filt('lowpass', 900, 6); lp.connect(g);
    lp.frequency.setValueAtTime(1400, t); lp.frequency.exponentialRampToValueAtTime(220, t + 0.25);
    this.osc('sawtooth', f, t, 0.45, lp); this.osc('square', f / 2, t, 0.45, lp);
    this.env(g.gain, t, 0.005, 1, 0.4);
  }
  melody(pad, t, vel, pan) {
    const f = mtof(NOTES.melody[pad]);
    const g = this.ctx.createGain(); g.connect(this.out(pan, vel * 0.32, 0.6));
    this.osc('square', f, t, 0.4, g); const o2 = this.osc('triangle', f * 2, t, 0.4, g); o2.detune.value = 6;
    this.env(g.gain, t, 0.004, 1, 0.34);
  }
  fx(pad, t, vel, pan) {
    const ctx = this.ctx;
    if (pad === 0) { // láser
      const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.25, 0.7));
      const o = this.osc('square', 1800, t, 0.25, g); o.frequency.exponentialRampToValueAtTime(90, t + 0.22);
      this.env(g.gain, t, 0.002, 1, 0.22);
    } else if (pad === 1) { // "yeah" vocal formantes
      const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.6, 0.4));
      const src = ctx.createGain();
      const o = this.osc('sawtooth', 180, t, 0.4, src); o.frequency.linearRampToValueAtTime(140, t + 0.35);
      [[700, 900], [1200, 1700]].forEach(([a, b]) => {
        const bp = this.filt('bandpass', a, 6); bp.frequency.linearRampToValueAtTime(b, t + 0.3); src.connect(bp).connect(g);
      });
      this.env(g.gain, t, 0.02, 1, 0.36);
    } else if (pad === 2) { // scratch
      const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.7));
      const bp = this.filt('bandpass', 600, 3); bp.connect(g);
      bp.frequency.setValueAtTime(400, t); bp.frequency.linearRampToValueAtTime(2600, t + 0.08); bp.frequency.linearRampToValueAtTime(500, t + 0.18);
      this.noiseSrc(t, 0.2, bp); this.env(g.gain, t, 0.005, 1, 0.18);
    } else { // arpegio
      [81, 88, 93].forEach((m, i) => {
        const tt = t + i * 0.05; const g = ctx.createGain(); g.connect(this.out(pan, vel * 0.2, 0.6));
        this.osc('square', mtof(m), tt, 0.1, g); this.env(g.gain, tt, 0.002, 1, 0.09);
      });
    }
  }
  click(t, accent) { // metrónomo suave de la base
    const g = this.ctx.createGain(); g.connect(this.out(0, accent ? 0.13 : 0.06));
    const hp = this.filt('highpass', 9000); hp.connect(g); this.noiseSrc(t, 0.04, hp); this.env(g.gain, t, 0.001, 1, 0.03);
  }
  drumroll(dur = 3) {
    const t0 = this.now + 0.05; let t = t0, i = 0;
    while (t < t0 + dur) { this.perc(1, t, 0.25 + 0.6 * ((t - t0) / dur), (i++ % 2) ? 0.3 : -0.3); t += 0.07 - 0.035 * ((t - t0) / dur); }
    this.perc(3, t0 + dur, 1, 0); this.perc(0, t0 + dur, 1, 0);
  }
  fanfare(t = this.now + 0.05) {
    [69, 72, 76, 81, 76, 81].forEach((m, i) => {
      const tt = t + i * 0.12; const g = this.ctx.createGain(); g.connect(this.out(0, 0.28, 0.5));
      this.osc('square', mtof(m), tt, i === 5 ? 0.7 : 0.12, g); this.env(g.gain, tt, 0.003, 1, i === 5 ? 0.65 : 0.11);
    });
  }
  level() { // nivel RMS de la mezcla
    if (!this.analyser) return 0;
    const a = new Uint8Array(this.analyser.fftSize); this.analyser.getByteTimeDomainData(a);
    let s = 0; for (const v of a) s += ((v - 128) / 128) ** 2; return Math.sqrt(s / a.length);
  }
}
