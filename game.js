/* Elemental Survivor — pure JS HTML5 canvas game. No dependencies. */
(() => {
'use strict';

// ---------------------------------------------------------------- utils
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const lerp = (a, b, t) => a + (b - a) * t;
const fmtTime = s => { s = Math.floor(s); const m = Math.floor(s / 60); return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const $ = id => document.getElementById(id);

const canvas = $('game');
const ctx = canvas.getContext('2d');
const VS = 1.35;
let W = 0, H = 0, DPR = 1, SCALE = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.floor(W * DPR); canvas.height = Math.floor(H * DPR);
  SCALE = clamp(Math.min(W, H) / 620, 0.72, 1.15) * VS;
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));
resize();

// ---------------------------------------------------------------- audio (Diablo-style procedural Web Audio engine)
const IMPORTANT_SFX = new Set(['levelup', 'boss', 'gameover', 'hurt', 'meteor', 'thunder', 'explode', 'kill_boss', 'dash', 'choose', 'wave', 'heal', 'magnet']);
const Audio_ = {
  ctx: null, muted: false, musicOn: true, master: null, comp: null, sfxBus: null, musicBus: null, rev: null, noiseBuf: null,
  voices: 0, maxVoices: 46, last: {}, amb: null, boss: false, nextBeat: 0, beatIdx: 0, nextHeart: 0, duckT: -1,
  gemCombo: 0, gemLast: 0, played: 0, errors: 0, lastErr: null,
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') { try { this.ctx.resume().catch(() => {}); } catch (e) {} } return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.9;
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -16; this.comp.knee.value = 14; this.comp.ratio.value = 5; this.comp.attack.value = 0.003; this.comp.release.value = 0.25;
      this.master.connect(this.comp); this.comp.connect(c.destination);
      this.sfxBus = c.createGain(); this.sfxBus.gain.value = 0.8; this.sfxBus.connect(this.master);
      this.musicBus = c.createGain(); this.musicBus.gain.value = this.musicOn ? 0.6 : 0; this.musicBus.connect(this.master);
      // dark cavern convolution reverb
      this.rev = c.createConvolver(); this.rev.buffer = this.makeIR(3.4);
      const revOut = c.createGain(); revOut.gain.value = 0.8; this.rev.connect(revOut); revOut.connect(this.master);
      // shared noise
      const len = Math.floor(c.sampleRate * 3);
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // silent buffer: unlocks iOS Safari output on the first gesture
      const sb = c.createBuffer(1, 1, 22050), ss = c.createBufferSource(); ss.buffer = sb; ss.connect(c.destination); ss.start(0);
      if (c.state !== 'running') c.resume().catch(() => {});
      this.startAmbience();
    } catch (e) { this.ctx = null; this.errors++; this.lastErr = String(e); }
  },
  makeIR(sec) {
    const c = this.ctx, rate = c.sampleRate, len = Math.floor(rate * sec), buf = c.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const n = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8);
        const k = 0.55 - 0.47 * t; // darker as it decays
        lp += k * (n - lp);
        d[i] = lp * (i < rate * 0.012 ? i / (rate * 0.012) : 1) * 1.6;
      }
      // a few early cavern reflections
      for (const [tm, g] of [[0.031, 0.5], [0.047, 0.38], [0.073, 0.3], [0.109, 0.22]]) { const j = Math.floor((tm + ch * 0.004) * rate); if (j < len) d[j] += g; }
    }
    return buf;
  },
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
    try { localStorage.setItem('es_muted', m ? '1' : '0'); } catch (e) {}
  },
  setMusic(on) {
    this.musicOn = on;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.6 : 0, this.ctx.currentTime, 0.3);
    try { localStorage.setItem('es_music', on ? '1' : '0'); } catch (e) {}
  },
  th(key, ms) { const n = performance.now(); if (this.last[key] && n - this.last[key] < ms) return false; this.last[key] = n; return true; },
  // one voice = gain -> (stereo panner) -> bus + reverb send
  voice(o, dur, bus) {
    const c = this.ctx, g = c.createGain(); g.gain.value = o.vol === undefined ? 1 : o.vol;
    let node = g;
    if (o.x !== undefined && c.createStereoPanner) {
      let pan = 0; try { pan = clamp((o.x - P.x) / 450, -0.8, 0.8); } catch (e) {}
      if (Math.abs(pan) > 0.02) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p; }
    }
    node.connect(bus || this.sfxBus);
    const wet = o.wet === undefined ? 0.25 : o.wet;
    if (wet > 0) { const s = c.createGain(); s.gain.value = wet; node.connect(s); s.connect(this.rev); }
    this.voices++; setTimeout(() => { this.voices--; }, (dur + 0.25) * 1000);
    return g;
  },
  tone(dest, f, dur, o = {}) {
    const c = this.ctx, t = c.currentTime + (o.at || 0);
    const osc = c.createOscillator(); osc.type = o.type || 'sine';
    const fr = f * (1 + (Math.random() - 0.5) * (o.jit === undefined ? 0.03 : o.jit));
    osc.frequency.setValueAtTime(fr, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2 * fr / f), t + (o.glide || dur));
    if (o.detune) osc.detune.value = o.detune;
    const g = c.createGain(), v = o.vol === undefined ? 0.2 : o.vol, a = o.attack || 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = osc;
    if (o.lp) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(o.lp, t); if (o.lp2) fl.frequency.exponentialRampToValueAtTime(o.lp2, t + dur); fl.Q.value = o.q || 0.7; osc.connect(fl); n = fl; }
    n.connect(g); g.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.05);
  },
  noise(dest, dur, o = {}) {
    const c = this.ctx, t = c.currentTime + (o.at || 0);
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    s.playbackRate.value = o.rate || (0.9 + Math.random() * 0.2);
    const f = c.createBiquadFilter(); f.type = o.type || 'lowpass';
    const fj = 1 + (Math.random() - 0.5) * 0.16;
    f.frequency.setValueAtTime((o.f || 2000) * fj, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.f2 * fj), t + (o.glide || dur));
    f.Q.value = o.q || 0.8;
    const g = c.createGain(), v = o.vol === undefined ? 0.3 : o.vol, a = o.attack || 0.003;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
  },
  bell(dest, f, dur, vol, at = 0) { // inharmonic cathedral bell partials
    [[1, 1], [2.0, 0.5], [2.76, 0.35], [5.4, 0.18], [0.5, 0.4]].forEach(([m, g]) => this.tone(dest, f * m, dur * (m > 2 ? 0.6 : 1), { vol: vol * g, at, attack: 0.003, jit: 0.004 }));
  },
  sfx(name, o = {}) {
    if (NET.mode === 'host' && !o.local) NET.emit(['s', name, o.x == null ? undefined : Math.round(o.x), o.mat || o.kind || o.jumps]);
    if (!this.ctx || this.muted) return;
    if (!IMPORTANT_SFX.has(name) && this.voices > this.maxVoices) return;
    try { if (this.play(name, o) !== false) this.played++; } catch (e) { this.errors++; this.lastErr = name + ': ' + e; }
  },
  play(name, o) {
    const x = o.x;
    switch (name) {
      case 'fireball': {
        if (!this.th('fb', 110)) return false;
        const v = this.voice({ x, wet: 0.2, vol: 0.9 }, 0.5);
        this.noise(v, 0.42, { type: 'bandpass', f: 500, f2: 1900, q: 1.4, vol: 0.32, attack: 0.07 });
        this.noise(v, 0.3, { type: 'lowpass', f: 450, vol: 0.18, attack: 0.03 });
        this.tone(v, 140, 0.25, { type: 'sawtooth', f2: 70, vol: 0.05, lp: 500 });
        break;
      }
      case 'explode': {
        if (!this.th('ex', 75)) return false;
        const v = this.voice({ x, wet: 0.35 }, 0.8);
        this.tone(v, 130, 0.55, { f2: 32, vol: 0.75 });
        this.noise(v, 0.4, { f: 3200, f2: 260, vol: 0.5 });
        this.noise(v, 0.16, { type: 'bandpass', f: 1200, q: 0.7, vol: 0.25 });
        for (let i = 0; i < 6; i++) this.noise(v, 0.025, { type: 'highpass', f: 3500 + Math.random() * 3000, vol: 0.12, at: 0.08 + Math.random() * 0.4 });
        break;
      }
      case 'meteorFall': {
        if (!this.th('mf', 200)) return false;
        const v = this.voice({ x, wet: 0.45, vol: 0.9 }, 1.0);
        this.tone(v, 1900, 0.9, { f2: 260, vol: 0.1, attack: 0.15 });
        this.noise(v, 0.9, { type: 'bandpass', f: 2600, f2: 400, q: 6, vol: 0.12, attack: 0.2 });
        break;
      }
      case 'meteor': {
        if (!this.th('me', 90)) return false;
        const v = this.voice({ x, wet: 0.6 }, 1.8);
        this.tone(v, 95, 1.2, { f2: 24, vol: 1 });
        this.tone(v, 58, 0.9, { type: 'triangle', f2: 28, vol: 0.45 });
        this.noise(v, 1.6, { f: 1800, f2: 70, vol: 0.7, attack: 0.01 });
        this.noise(v, 0.09, { type: 'highpass', f: 2000, vol: 0.4 });
        for (let i = 0; i < 8; i++) this.noise(v, 0.03, { type: 'highpass', f: 3000 + Math.random() * 3000, vol: 0.1, at: 0.15 + Math.random() * 0.8 });
        break;
      }
      case 'frost': {
        if (!this.th('fr', 110)) return false;
        const v = this.voice({ x, wet: 0.4, vol: 0.85 }, 0.5);
        const f = 2400 + Math.random() * 500;
        this.tone(v, f, 0.35, { vol: 0.08 }); this.tone(v, f * 1.5, 0.3, { vol: 0.05, at: 0.015 }); this.tone(v, f * 2.13, 0.22, { vol: 0.035, at: 0.03 });
        this.noise(v, 0.07, { type: 'highpass', f: 6000, vol: 0.1 });
        break;
      }
      case 'shatter': {
        if (!this.th('sh', 70)) return false;
        const v = this.voice({ x, wet: 0.3, vol: 0.8 }, 0.3);
        for (let i = 0; i < 5; i++) this.tone(v, 3000 + Math.random() * 4500, 0.06 + Math.random() * 0.1, { type: 'triangle', vol: 0.045, at: Math.random() * 0.06, jit: 0 });
        this.noise(v, 0.12, { type: 'highpass', f: 4200, vol: 0.16 });
        break;
      }
      case 'blizzard': {
        const v = this.voice({ x, wet: 0.55 }, 1.5);
        this.noise(v, 1.1, { type: 'bandpass', f: 300, f2: 3200, q: 1.6, vol: 0.42, attack: 0.25 });
        this.noise(v, 0.16, { f: 900, vol: 0.45, at: 0.02 });
        this.tone(v, 72, 0.45, { f2: 38, vol: 0.5 });
        [1760, 2217, 2637, 3520].forEach((f, i) => this.tone(v, f, 1.2, { vol: 0.03, at: 0.1 + i * 0.09, attack: 0.05 }));
        break;
      }
      case 'chain': {
        if (!this.th('ch', 90)) return false;
        const v = this.voice({ x, wet: 0.25, vol: 0.9 }, 0.5);
        this.noise(v, 0.05, { type: 'highpass', f: 3000, vol: 0.5 });
        this.tone(v, 92, 0.28, { type: 'sawtooth', vol: 0.09, lp: 2400 });
        this.tone(v, 184, 0.22, { type: 'square', vol: 0.04, lp: 3000 });
        const n = Math.min(8, o.jumps || 3);
        for (let i = 0; i < n; i++) this.noise(v, 0.035, { type: 'bandpass', f: 3500 + Math.random() * 2500, q: 2, vol: 0.22, at: 0.03 + i * 0.035 });
        break;
      }
      case 'thunder': {
        if (!this.th('th', 120)) return false;
        const v = this.voice({ x, wet: 0.7 }, 2.4);
        this.noise(v, 0.13, { type: 'highpass', f: 1500, vol: 0.75 });
        this.noise(v, 2.2, { f: 650, f2: 55, vol: 0.85, attack: 0.05, at: 0.02 });
        this.tone(v, 62, 1.5, { f2: 28, vol: 0.55, at: 0.03 });
        break;
      }
      case 'orb': {
        if (!this.th('or', 110)) return false;
        const v = this.voice({ x, wet: 0.5, vol: 0.8 }, 0.6);
        const f = [660, 784, 880, 988][Math.floor(Math.random() * 4)];
        this.tone(v, f, 0.5, { vol: 0.09 }); this.tone(v, f * 2.01, 0.38, { vol: 0.035 }); this.tone(v, f * 0.5, 0.3, { vol: 0.05, type: 'triangle' });
        break;
      }
      case 'gale': {
        const v = this.voice({ x, wet: 0.35 }, 0.8);
        this.noise(v, 0.6, { type: 'bandpass', f: 200, f2: 1700, q: 3, vol: 0.5, attack: 0.08 });
        this.tone(v, 115, 0.3, { f2: 44, vol: 0.65 });
        this.noise(v, 0.2, { f: 500, vol: 0.4 });
        break;
      }
      case 'hit': {
        if (!this.th('hit', 38)) return false;
        const mat = o.mat || 'flesh';
        const v = this.voice({ x, wet: 0.12, vol: 0.75 }, 0.3);
        if (mat === 'bone') {
          for (let i = 0; i < 3; i++) this.tone(v, 850 + Math.random() * 700, 0.04, { type: 'triangle', vol: 0.1, at: i * 0.018, jit: 0 });
          this.noise(v, 0.06, { type: 'bandpass', f: 2600, q: 1.5, vol: 0.2 });
        } else if (mat === 'stone' || mat === 'boss') {
          this.tone(v, mat === 'boss' ? 75 : 95, 0.2, { f2: 38, vol: 0.5 });
          this.noise(v, 0.16, { f: 1500, f2: 280, vol: 0.38 });
        } else {
          this.tone(v, 165, 0.12, { f2: 60, vol: 0.38 });
          this.noise(v, 0.1, { type: 'bandpass', f: 650, f2: 180, q: 1.2, vol: 0.32 });
        }
        break;
      }
      case 'crit': {
        if (!this.th('crit', 110)) return false;
        const v = this.voice({ x, wet: 0.4, vol: 0.8 }, 0.7);
        this.tone(v, 420, 0.55, { vol: 0.1, jit: 0.02 }); this.tone(v, 420 * 2.76, 0.4, { vol: 0.05 }); this.tone(v, 420 * 5.4, 0.25, { vol: 0.03 });
        this.tone(v, 110, 0.25, { f2: 52, vol: 0.45 });
        break;
      }
      case 'kill': {
        if (!this.th('kill', 55)) return false;
        const mat = o.mat || 'flesh';
        const v = this.voice({ x, wet: 0.22, vol: 0.8 }, 0.5);
        if (mat === 'bone') {
          for (let i = 0; i < 7; i++) this.tone(v, 700 + Math.random() * 1100, 0.045, { type: 'triangle', vol: 0.09, at: Math.random() * 0.18, jit: 0 });
          this.noise(v, 0.2, { type: 'bandpass', f: 2200, q: 1, vol: 0.15 });
        } else if (mat === 'stone') {
          this.noise(v, 0.4, { f: 2200, f2: 180, vol: 0.55 });
          this.tone(v, 72, 0.35, { f2: 30, vol: 0.55 });
          for (let i = 0; i < 4; i++) this.noise(v, 0.05, { type: 'bandpass', f: 900 + Math.random() * 900, q: 2, vol: 0.18, at: 0.05 + Math.random() * 0.25 });
        } else {
          this.noise(v, 0.24, { type: 'bandpass', f: 900, f2: 140, q: 1.4, vol: 0.34 });
          this.tone(v, 125, 0.22, { f2: 42, vol: 0.38 });
          this.noise(v, 0.06, { type: 'lowpass', f: 2500, vol: 0.12, at: 0.06 });
        }
        break;
      }
      case 'kill_boss': {
        const v = this.voice({ x, wet: 0.8 }, 4);
        this.tone(v, 60, 2.5, { f2: 22, vol: 0.9 });
        this.noise(v, 2.5, { f: 1600, f2: 60, vol: 0.8 });
        this.bell(v, 98, 3.5, 0.25, 0.1);
        break;
      }
      case 'gem': {
        if (!this.th('gem', 45)) return false;
        const now = performance.now();
        this.gemCombo = now - this.gemLast < 450 ? Math.min(this.gemCombo + 1, 12) : 0;
        this.gemLast = now;
        const steps = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
        const f = 1175 * Math.pow(2, steps[this.gemCombo] / 12);
        const v = this.voice({ x, wet: 0.3, vol: 0.7 }, 0.3);
        this.tone(v, f, 0.2, { vol: 0.09, jit: 0 }); this.tone(v, f * 2, 0.1, { vol: 0.03, jit: 0 }); this.tone(v, f * 1.5, 0.14, { type: 'triangle', vol: 0.025, jit: 0, at: 0.01 });
        this.noise(v, 0.02, { type: 'highpass', f: 7500, vol: 0.06 });
        break;
      }
      case 'heal': {
        const v = this.voice({ wet: 0.5 }, 1.2);
        [523, 659, 784, 1047].forEach((f, i) => this.tone(v, f, 0.7, { vol: 0.07, at: i * 0.06, attack: 0.02 }));
        this.noise(v, 0.6, { type: 'highpass', f: 5000, vol: 0.05, attack: 0.1 });
        break;
      }
      case 'magnet': {
        const v = this.voice({ wet: 0.5 }, 1);
        this.tone(v, 300, 0.7, { f2: 1400, vol: 0.1, attack: 0.1 });
        this.noise(v, 0.7, { type: 'bandpass', f: 400, f2: 4000, q: 3, vol: 0.2, attack: 0.1 });
        break;
      }
      case 'hurt': {
        if (!this.th('hurt', 120)) return false;
        const v = this.voice({ wet: 0.15 }, 0.5);
        this.tone(v, 92, 0.32, { f2: 40, vol: 0.75 });
        this.noise(v, 0.26, { f: 420, vol: 0.5 });
        this.tone(v, 70, 0.22, { type: 'sawtooth', lp: 300, vol: 0.16 });
        break;
      }
      case 'heartbeat': {
        const v = this.voice({ wet: 0.1, vol: 0.9 }, 0.6);
        this.tone(v, 58, 0.16, { f2: 34, vol: 0.55, at: o.at || 0 });
        this.tone(v, 54, 0.16, { f2: 32, vol: 0.38, at: (o.at || 0) + 0.23 });
        break;
      }
      case 'dash': {
        const v = this.voice({ wet: 0.35 }, 0.5);
        this.noise(v, 0.35, { type: 'bandpass', f: 400, f2: 4200, q: 4, vol: 0.4, attack: 0.02 });
        this.tone(v, 300, 0.26, { f2: 1250, vol: 0.07 }); this.tone(v, 306, 0.26, { f2: 1270, vol: 0.06, type: 'triangle' });
        break;
      }
      case 'levelup': {
        const v = this.voice({ wet: 0.7 }, 3);
        [130.8, 196, 261.6, 329.6].forEach((f, i) => this.bell(v, f, 2.6, 0.09, i * 0.03));
        [130.8, 164.8, 196].forEach(f => this.tone(v, f, 1.3, { type: 'sawtooth', lp: 400, lp2: 1600, vol: 0.06, attack: 0.09 }));
        [1047, 1319, 1568, 2093, 2637].forEach((f, i) => this.tone(v, f, 0.9, { vol: 0.04, at: 0.2 + i * 0.11, attack: 0.03 }));
        this.noise(v, 1.2, { type: 'highpass', f: 3000, f2: 9000, vol: 0.05, attack: 0.4 });
        break;
      }
      case 'choose': {
        const v = this.voice({ wet: 0.5 }, 1);
        this.bell(v, 392, 1.0, 0.08); this.tone(v, 784, 0.4, { vol: 0.05, at: 0.05 });
        break;
      }
      case 'boss': {
        const v = this.voice({ wet: 0.85 }, 4.5);
        // war horn
        [55, 82.4, 110].forEach((f, i) => this.tone(v, f, 2.4, { type: 'sawtooth', lp: 220, lp2: 900, vol: [0.32, 0.2, 0.08][i], attack: 0.45, jit: 0.01 }));
        // demonic gong
        [65, 96, 150, 201].forEach((f, i) => this.tone(v, f, 4, { vol: [0.3, 0.15, 0.1, 0.06][i], at: 0.15, attack: 0.005 }));
        this.noise(v, 3.2, { f: 130, vol: 0.8, attack: 0.3 });
        break;
      }
      case 'bossAtk': {
        if (!this.th('ba', 400)) return false;
        const v = this.voice({ x, wet: 0.5 }, 1.2);
        this.tone(v, 49, 0.9, { type: 'sawtooth', lp: 300, vol: 0.25, attack: 0.08 });
        this.noise(v, 0.7, { type: 'bandpass', f: 300, f2: 120, q: 2, vol: 0.35, attack: 0.05 });
        break;
      }
      case 'slam': {
        const v = this.voice({ x, wet: 0.6 }, 1.5);
        this.tone(v, 80, 1.0, { f2: 25, vol: 0.9 });
        this.noise(v, 1.0, { f: 1200, f2: 60, vol: 0.6 });
        break;
      }
      case 'wave': {
        const v = this.voice({ wet: 0.7, vol: 0.8 }, 2);
        this.tone(v, 70, 0.6, { f2: 40, vol: 0.6 }); this.tone(v, 62, 0.7, { f2: 36, vol: 0.5, at: 0.35 });
        this.noise(v, 0.2, { f: 400, vol: 0.25 }); this.noise(v, 0.2, { f: 400, vol: 0.2, at: 0.35 });
        this.bell(v, 196, 1.6, 0.05, 0.1);
        break;
      }
      case 'shoot': {
        if (!this.th('sh2', 140)) return false;
        const v = this.voice({ x, wet: 0.25, vol: 0.6 }, 0.3);
        if (o.kind === 'void') { this.tone(v, 300, 0.25, { f2: 120, type: 'triangle', vol: 0.1 }); this.noise(v, 0.2, { type: 'bandpass', f: 700, q: 3, vol: 0.12 }); }
        else { this.tone(v, 520, 0.1, { f2: 260, type: 'triangle', vol: 0.08 }); this.noise(v, 0.08, { type: 'highpass', f: 2500, vol: 0.1 }); }
        break;
      }
      case 'gameover': {
        const v = this.voice({ wet: 0.85 }, 5);
        this.bell(v, 73.4, 4.5, 0.3);
        this.bell(v, 69.3, 4.5, 0.22, 1.4);
        [220, 207.6, 174.6, 146.8].forEach((f, i) => this.tone(v, f, 1.0, { type: 'sawtooth', lp: 500, vol: 0.05, at: i * 0.35, attack: 0.06 }));
        break;
      }
      default: return false;
    }
  },
  // ---- dark sanctuary ambience + boss rhythm
  startAmbience() {
    const c = this.ctx; if (this.amb) return;
    const A = this.amb = {};
    A.duck = c.createGain(); A.duck.gain.value = 0.7; A.duck.connect(this.musicBus);
    const revSend = c.createGain(); revSend.gain.value = 0.6; A.duck.connect(revSend); revSend.connect(this.rev);
    const lfo = (freq, depth, param) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = freq; g.gain.value = depth; o.connect(g); g.connect(param); o.start(); return o; };
    // sub drone
    const dl = c.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 140;
    const dg = c.createGain(); dg.gain.value = 0.2; dl.connect(dg); dg.connect(A.duck);
    [41.2, 41.7, 61.7].forEach((f, i) => { const o = c.createOscillator(); o.type = i === 2 ? 'triangle' : 'sine'; o.frequency.value = f; const g = c.createGain(); g.gain.value = i === 2 ? 0.25 : 0.6; o.connect(g); g.connect(dl); o.start(); });
    lfo(0.06, 0.07, dg.gain);
    // minor cathedral pad (A minor add9, breathing)
    A.pad = c.createGain(); A.pad.gain.value = 0.045;
    const pl = c.createBiquadFilter(); pl.type = 'lowpass'; pl.frequency.value = 520; pl.Q.value = 0.6;
    pl.connect(A.pad); A.pad.connect(A.duck);
    lfo(0.045, 220, pl.frequency);
    lfo(0.07, 0.022, A.pad.gain);
    [110, 130.8, 164.8, 246.9].forEach(f => [-7, 7].forEach(dt => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt; o.connect(pl); o.start(); }));
    // hollow dungeon wind
    const ws = c.createBufferSource(); ws.buffer = this.noiseBuf; ws.loop = true; ws.playbackRate.value = 0.5;
    const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 480; wf.Q.value = 1.1;
    const wg = c.createGain(); wg.gain.value = 0.07;
    ws.connect(wf); wf.connect(wg); wg.connect(A.duck); ws.start();
    lfo(0.09, 260, wf.frequency); lfo(0.05, 0.04, wg.gain);
    // boss layer: low growling drone (faded in on boss waves)
    A.bossG = c.createGain(); A.bossG.gain.value = 0;
    const bl = c.createBiquadFilter(); bl.type = 'lowpass'; bl.frequency.value = 200; bl.Q.value = 3;
    bl.connect(A.bossG); A.bossG.connect(A.duck);
    [36.7, 55, 55.4].forEach(f => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(bl); o.start(); });
    lfo(1.6, 70, bl.frequency);
  },
  drum(at, i) {
    const v = this.voice({ wet: 0.4, vol: 0.9 }, 1, this.amb.duck);
    const s = i % 8;
    if (s === 0 || s === 3 || s === 6) { this.tone(v, 72, 0.45, { f2: 36, vol: s === 0 ? 0.75 : 0.55, at, jit: 0 }); this.noise(v, 0.12, { f: 320, vol: 0.25, at }); }
    else if (s === 4) { this.tone(v, 120, 0.3, { f2: 70, vol: 0.35, at, jit: 0 }); this.noise(v, 0.15, { type: 'bandpass', f: 900, vol: 0.15, at }); }
    else this.noise(v, 0.04, { type: 'highpass', f: 6000, vol: 0.035, at });
  },
  tick(state, hpFrac, bossAlive) {
    const c = this.ctx; if (!c || !this.amb || c.state !== 'running') return;
    const now = c.currentTime;
    const inRun = state === 'playing' || state === 'levelup' || state === 'paused';
    const wantBoss = !!bossAlive && inRun;
    if (wantBoss !== this.boss) {
      this.boss = wantBoss;
      this.amb.bossG.gain.setTargetAtTime(wantBoss ? 0.22 : 0, now, 0.9);
      this.amb.pad.gain.setTargetAtTime(wantBoss ? 0.025 : 0.045, now, 1.2);
      this.nextBeat = now + 0.1;
    }
    const duck = state === 'playing' ? 1 : state === 'levelup' ? 0.75 : state === 'gameover' ? 0.35 : 0.65;
    if (duck !== this.duckT) { this.duckT = duck; this.amb.duck.gain.setTargetAtTime(duck, now, 0.5); }
    if (this.muted) return;
    if (this.boss && state === 'playing' && this.musicOn) {
      if (this.nextBeat < now) this.nextBeat = now + 0.05;
      while (this.nextBeat < now + 0.2) { this.drum(this.nextBeat - now, this.beatIdx++); this.nextBeat += 0.27; }
    }
    if (state === 'playing' && hpFrac > 0 && hpFrac < 0.3) {
      if (this.nextHeart < now) this.nextHeart = now + 0.05;
      if (this.nextHeart < now + 0.2) { this.sfx('heartbeat', { at: this.nextHeart - now, local: true }); this.nextHeart += hpFrac < 0.15 ? 0.78 : 1.05; }
    }
  },
};
try { Audio_.muted = localStorage.getItem('es_muted') === '1'; Audio_.musicOn = localStorage.getItem('es_music') !== '0'; } catch (e) {}
const unlockAudio = () => Audio_.init();
['pointerdown', 'touchstart', 'touchend', 'keydown', 'mousedown'].forEach(ev => window.addEventListener(ev, unlockAudio, { passive: true, capture: true }));
const MAT = { slime: 'flesh', imp: 'flesh', bat: 'flesh', spitter: 'flesh', archer: 'bone', golem: 'stone', boss: 'boss' };

// ---------------------------------------------------------------- glow sprites (pre-rendered radial gradients)
const glowCache = {};
function glowSprite(color) {
  if (glowCache[color]) return glowCache[color];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, color); grd.addColorStop(0.25, color); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.globalAlpha = 0.9; g.fillRect(0, 0, 64, 64);
  glowCache[color] = c; return c;
}
function drawGlow(x, y, r, color, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- gothic dungeon visuals: floor, runes, braziers, decals, lighting, ambience
const hash2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const frac = v => v - Math.floor(v);
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const RUNE_GLYPHS = [
  [[0, -1, 0, 1], [0, -1, 0.6, -0.4], [0, -0.2, 0.6, 0.4]],
  [[0, -1, 0, 1], [-0.6, -0.5, 0, 0], [0.6, -0.5, 0, 0]],
  [[-0.5, -1, -0.5, 1], [-0.5, -1, 0.5, 0], [0.5, 0, -0.5, 1]],
  [[0, -1, 0, 1], [-0.6, -1, 0.6, 1]],
  [[-0.5, -1, 0.5, 0], [0.5, 0, -0.5, 1], [0.5, -1, 0.5, 1]],
  [[0, -1, 0, 1], [-0.6, 0.6, 0, 0], [0.6, 0.6, 0, 0], [-0.5, -0.6, 0.5, -0.6]],
  [[-0.5, 1, 0, -1], [0, -1, 0.5, 1], [-0.3, 0.2, 0.3, 0.2]],
  [[-0.5, -1, -0.5, 1], [0.5, -1, 0.5, 1], [-0.5, -0.3, 0.5, 0.3]],
];
function runeGlyph(g, x, y, s, idx) {
  g.beginPath();
  for (const [a, b, c, d] of RUNE_GLYPHS[idx % RUNE_GLYPHS.length]) { g.moveTo(x + a * s, y + b * s); g.lineTo(x + c * s, y + d * s); }
  g.stroke();
}
let floorPattern = null, runeSprite = null;
function makeFloor() {
  const S = 512, rnd = seeded(1337);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#07060a'; g.fillRect(0, 0, S, S); // grout
  const rowH = 64;
  for (let row = 0; row < S / rowH; row++) {
    let x = -rnd() * 60;
    while (x < S) {
      const w = 70 + rnd() * 80, y = row * rowH;
      const v = 22 + rnd() * 12, tint = rnd() * 4;
      for (const ox of [0, -S, S]) {
        const sx = x + ox + 2, sy = y + 2, sw = w - 4, sh = rowH - 4;
        if (sx > S || sx + sw < 0) continue;
        const grd = g.createLinearGradient(sx, sy, sx + sw, sy + sh);
        grd.addColorStop(0, 'rgb(' + (v + 6 + tint) + ',' + (v + 3) + ',' + (v + 8) + ')');
        grd.addColorStop(1, 'rgb(' + (v - 6) + ',' + (v - 8) + ',' + (v - 3) + ')');
        g.fillStyle = grd; g.fillRect(sx, sy, sw, sh);
        g.fillStyle = 'rgba(255,240,220,0.045)'; g.fillRect(sx, sy, sw, 2); g.fillRect(sx, sy, 2, sh); // bevel
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(sx, sy + sh - 2, sw, 2); g.fillRect(sx + sw - 2, sy, 2, sh);
      }
      x += w;
    }
  }
  // speckles / weathering
  for (let i = 0; i < 5000; i++) { const a = rnd(); g.fillStyle = a < 0.5 ? 'rgba(0,0,0,0.25)' : 'rgba(190,170,160,0.05)'; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
  // grime blotches
  for (let i = 0; i < 14; i++) { const x = rnd() * S, y = rnd() * S, r = 20 + rnd() * 60; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  // cracks
  g.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    let x = rnd() * S, y = rnd() * S, a = rnd() * TAU;
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 1 + rnd();
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { a += (rnd() - 0.5) * 1.2; x += Math.cos(a) * (6 + rnd() * 10); y += Math.sin(a) * (6 + rnd() * 10); g.lineTo(x, y); }
    g.stroke();
  }
  floorPattern = ctx.createPattern(c, 'repeat');
  // etched rune circle sprite
  const R = 200; runeSprite = document.createElement('canvas'); runeSprite.width = runeSprite.height = R * 2;
  const r = runeSprite.getContext('2d');
  r.translate(R, R); r.lineCap = 'round';
  const etch = (fn) => { r.strokeStyle = 'rgba(0,0,0,0.6)'; r.lineWidth = 3; fn(1.5); r.strokeStyle = 'rgba(150,110,200,0.22)'; r.lineWidth = 1.3; fn(0); };
  etch(o => { r.beginPath(); r.arc(o, o, R * 0.95, 0, TAU); r.stroke(); r.beginPath(); r.arc(o, o, R * 0.78, 0, TAU); r.stroke(); r.beginPath(); r.arc(o, o, R * 0.3, 0, TAU); r.stroke(); });
  etch(o => { r.beginPath(); for (let i = 0; i <= 7; i++) { const a = i * 3 / 7 * TAU - Math.PI / 2; const px = Math.cos(a) * R * 0.76 + o, py = Math.sin(a) * R * 0.76 + o; i ? r.lineTo(px, py) : r.moveTo(px, py); } r.stroke(); });
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU, px = Math.cos(a) * R * 0.865, py = Math.sin(a) * R * 0.865;
    r.strokeStyle = 'rgba(0,0,0,0.6)'; r.lineWidth = 3; runeGlyph(r, px + 1, py + 1, 9, i);
    r.strokeStyle = 'rgba(170,120,230,0.3)'; r.lineWidth = 1.5; runeGlyph(r, px, py, 9, i);
  }
}

// --- decals (ring buffer)
const DECAL_MAX = 90;
const decalSprites = { scorch: [], frost: [], crack: [], ichor: {} };
function makeDecalSprites() {
  for (let v = 0; v < 3; v++) {
    const rnd = seeded(77 + v);
    let c = document.createElement('canvas'); c.width = c.height = 128; let g = c.getContext('2d');
    for (let i = 0; i < 16; i++) { const x = 64 + (rnd() - 0.5) * 60, y = 64 + (rnd() - 0.5) * 60, r = 14 + rnd() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(8,4,2,0.55)'); gr.addColorStop(1, 'rgba(8,4,2,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
    g.strokeStyle = 'rgba(10,5,2,0.5)'; g.lineWidth = 2;
    for (let i = 0; i < 9; i++) { const a = rnd() * TAU, l = 30 + rnd() * 30; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * l, 64 + Math.sin(a) * l); g.stroke(); }
    g.fillStyle = 'rgba(255,90,20,0.12)'; g.beginPath(); g.arc(64, 64, 14, 0, TAU); g.fill();
    c._k = 's' + decalSprites.scorch.length; decalSprites.scorch.push(c);
    c = document.createElement('canvas'); c.width = c.height = 128; g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 62); gr.addColorStop(0, 'rgba(180,230,255,0.38)'); gr.addColorStop(0.7, 'rgba(140,200,240,0.2)'); gr.addColorStop(1, 'rgba(140,200,240,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(235,250,255,0.45)'; g.lineWidth = 1.2;
    for (let i = 0; i < 12; i++) { const a = rnd() * TAU, l = 20 + rnd() * 38; const ex = 64 + Math.cos(a) * l, ey = 64 + Math.sin(a) * l; g.beginPath(); g.moveTo(64 + Math.cos(a) * 8, 64 + Math.sin(a) * 8); g.lineTo(ex, ey); g.moveTo(64 + Math.cos(a) * l * 0.6, 64 + Math.sin(a) * l * 0.6); g.lineTo(64 + Math.cos(a + 0.4) * l * 0.8, 64 + Math.sin(a + 0.4) * l * 0.8); g.stroke(); }
    c._k = 'f' + decalSprites.frost.length; decalSprites.frost.push(c);
    c = document.createElement('canvas'); c.width = c.height = 256; g = c.getContext('2d'); g.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      let x = 128, y = 128, a = i / 10 * TAU + rnd() * 0.4;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 7; k++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * (12 + rnd() * 10); y += Math.sin(a) * (12 + rnd() * 10); g.lineTo(x, y); }
      g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 5; g.stroke();
      g.strokeStyle = 'rgba(120,10,20,0.5)'; g.lineWidth = 1.5; g.stroke();
    }
    c._k = 'c' + decalSprites.crack.length; decalSprites.crack.push(c);
  }
}
function ichorSprite(color) {
  if (decalSprites.ichor[color]) return decalSprites.ichor[color];
  const rnd = seeded(color.length * 97 + color.charCodeAt(2));
  const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
  g.fillStyle = color; g.globalAlpha = 0.7;
  g.beginPath(); for (let i = 0; i <= 14; i++) { const a = i / 14 * TAU, r = 18 + rnd() * 12; i ? g.lineTo(48 + Math.cos(a) * r, 48 + Math.sin(a) * r) : g.moveTo(48 + Math.cos(a) * r, 48 + Math.sin(a) * r); } g.fill();
  for (let i = 0; i < 12; i++) { const a = rnd() * TAU, d = 24 + rnd() * 20; g.beginPath(); g.arc(48 + Math.cos(a) * d, 48 + Math.sin(a) * d, 1.5 + rnd() * 4, 0, TAU); g.fill(); }
  g.globalAlpha = 0.25; g.fillStyle = '#000'; g.beginPath(); g.arc(48, 48, 14, 0, TAU); g.fill();
  c._k = 'i' + color; decalSprites.ichor[color] = c; return c;
}
const ICHOR = { slime: '#2f7a1c', imp: '#5a0c08', bat: '#2a103c', spitter: '#4a0f60', archer: '#8a8470', golem: '#4a4c54', boss: '#4a0010' };
function addDecal(x, y, r, sprite, life = 14) {
  if (!sprite) return;
  if (NET.mode === 'host') NET.emit(['d', Math.round(x), Math.round(y), Math.round(r), sprite._k, life]);
  if (!G.decals) G.decals = [];
  if (G.decals.length >= DECAL_MAX) G.decals.shift();
  G.decals.push({ x, y, r, sprite, rot: rand(TAU), life, max: life });
}
function updateDecals(dt) { for (const d of G.decals) d.life -= dt; if (G.decals.length && G.decals[0].life <= 0) G.decals = G.decals.filter(d => d.life > 0); }
function drawDecals() {
  const vw = W / SCALE / 2 + 150, vh = H / SCALE / 2 + 150;
  for (const d of G.decals) {
    if (d.life <= 0 || Math.abs(d.x - camX) > vw + d.r || Math.abs(d.y - camY) > vh + d.r) continue;
    ctx.globalAlpha = clamp(d.life / 3, 0, 1) * 0.9;
    ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot);
    ctx.drawImage(d.sprite, -d.r, -d.r, d.r * 2, d.r * 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// --- braziers
const flicker = (seed, t) => 0.86 + 0.08 * Math.sin(t * 9.3 + seed) + 0.06 * Math.sin(t * 23.7 + seed * 3.1);
function braziersInView() {
  const C = 440, out = [], vw = W / SCALE / 2 + 260, vh = H / SCALE / 2 + 300;
  for (let gx = Math.floor((camX - vw) / C); gx <= Math.floor((camX + vw) / C); gx++)
    for (let gy = Math.floor((camY - vh) / C); gy <= Math.floor((camY + vh) / C); gy++) {
      const h = hash2(gx + 17, gy - 9); if (h < 0.42) continue;
      const x = gx * C + 70 + frac(h * 7.31) * 400, y = gy * C + 70 + frac(h * 3.77) * 400;
      if (Math.abs(x) < 140 && Math.abs(y) < 140) continue;
      out.push({ x, y, seed: h * 100 });
    }
  return out;
}
function drawBrazierBase(b) {
  const x = b.x, y = b.y;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(x, y + 2, 24, 7, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#141116'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 15, y); ctx.lineTo(x - 6, y - 24); ctx.moveTo(x + 15, y); ctx.lineTo(x + 6, y - 24); ctx.moveTo(x, y + 4); ctx.lineTo(x, y - 22); ctx.stroke();
  ctx.strokeStyle = '#3a3036'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x - 15, y); ctx.lineTo(x - 6, y - 24); ctx.stroke();
  ctx.fillStyle = '#231d1e'; ctx.beginPath(); ctx.moveTo(x - 21, y - 31); ctx.quadraticCurveTo(x, y - 6, x + 21, y - 31); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#5a463a'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#3c302a'; ctx.beginPath(); ctx.ellipse(x, y - 31, 21, 5, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ff5a1a'; ctx.beginPath(); ctx.ellipse(x, y - 32, 16, 3.4, 0, 0, TAU); ctx.fill();
}
function drawBrazierFlame(b, t) {
  const x = b.x, y = b.y - 32, f = flicker(b.seed, t);
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(x, y - 10, 46 * f, '#ff5a10', 0.85);
  const cols = ['rgba(255,80,20,0.85)', 'rgba(255,160,50,0.85)', 'rgba(255,240,180,0.9)'], sz = [1, 0.68, 0.38];
  for (let i = 0; i < 3; i++) {
    const s = sz[i], w = 14 * s, h = (36 + 7 * Math.sin(t * 11 + b.seed + i)) * s * f, sw = Math.sin(t * 7 + b.seed * 2 + i) * 5 * s;
    ctx.fillStyle = cols[i];
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w * 0.9, y - h * 0.55, x + sw, y - h); ctx.quadraticCurveTo(x + w * 0.9, y - h * 0.55, x + w, y); ctx.closePath(); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  if ((G.state === 'playing' || G.state === 'title') && Math.random() < 0.12 && G.parts.length < 600)
    G.parts.push({ x: x + rand(-8, 8), y: y - 18, vx: rand(-14, 14), vy: rand(-70, -35), life: 1.1, max: 1.1, color: pick(['#ff8a2a', '#ffc060', '#ff5a1a']), size: rand(1.2, 2.4), drag: 0.6 });
}

// --- light map (darkness layer with additive light pools)
const lightCv = document.createElement('canvas'), lctx = lightCv.getContext('2d');
const LIGHT_RES = 0.5;
const lightSprite = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return c;
})();
function collectLights(brz, inGame) {
  const L = [], t = performance.now() / 1000;
  for (const b of brz) { const f = flicker(b.seed, t); L.push({ x: b.x, y: b.y - 34, r: 280 * f, i: 0.95, c: '#ff6a1a', tint: 0.2 * f }); }
  if (!inGame) return L;
  for (const P of G.players) {
    const C = WIZ_PAL[P.pid] || WIZ_PAL.solo;
    L.push({ x: P.x, y: P.y - 12, r: P.downed ? 220 : 360, i: 1, c: '#ffa850', tint: 0.07 });
    if (P.downed) L.push({ x: P.x, y: P.y, r: 150, i: 0.8, c: '#ffd060', tint: 0.25 });
    else L.push({ x: P.x + P.facing * 20, y: P.y - 30, r: 120 * flicker(3, t), i: 0.9, c: C.orb, tint: 0.18 });
    if (P.dashT > 0) L.push({ x: P.x, y: P.y, r: 160, i: 0.8, c: '#b98cff', tint: 0.3 });
  }
  for (const p of G.projs) L.push(p.kind === 'fireball' ? { x: p.x, y: p.y, r: 130, i: 0.95, c: '#ff6a1a', tint: 0.28 } : { x: p.x, y: p.y, r: 60, i: 0.6, c: '#6fd6ff', tint: 0.2 });
  for (const p of G.eprojs) if (p.kind === 'void') L.push({ x: p.x, y: p.y, r: 55, i: 0.6, c: '#a040ff', tint: 0.25 });
  for (const m of G.meteors) { const k = 1 - m.t / m.total; L.push({ x: m.x, y: m.y, r: m.radius * (0.6 + k * 1.2), i: 0.4 + k * 0.6, c: '#ff5a1a', tint: 0.2 + k * 0.25 }); }
  for (const z of G.zones) L.push({ x: z.x, y: z.y, r: z.r * 1.8 * flicker(z.x, t), i: 0.8 * clamp(z.life / z.max * 2, 0, 1), c: '#ff6a1a', tint: 0.22 });
  for (const f of G.fx) {
    const a = clamp(f.life / f.max, 0, 1);
    if (f.type === 'blast') L.push({ x: f.x, y: f.y, r: f.r1 * 2.6, i: a, c: f.color || '#ff8a2a', tint: 0.45 * a });
    else if (f.type === 'bolt') { const e = f.pts[f.pts.length - 1]; L.push({ x: e.x, y: e.y, r: 280, i: a, c: '#fff2a0', tint: 0.45 * a }); }
    else if (f.type === 'blizzard') L.push({ x: f.x, y: f.y, r: lerp(f.r0, f.r1, 1 - a) * 1.4, i: a, c: '#7fd8ff', tint: 0.35 * a });
    else if (f.type === 'gale') L.push({ x: f.x, y: f.y, r: f.r1, i: a * 0.5, c: '#8fffd0', tint: 0.15 * a });
    else if (f.type === 'slamWarn' || f.type === 'bossCrack') L.push({ x: f.x, y: f.y, r: (f.r || 220) * 1.5, i: 0.5, c: '#ff2030', tint: 0.3 });
  }
  for (const P of G.players) if (P.spells.orbs && !P.downed) { const s = SPELLS.orbs.stats(P.spells.orbs); for (let i = 0; i < s.count; i++) { const a = P.orbA + i / s.count * TAU; L.push({ x: P.x + Math.cos(a) * s.radius, y: P.y + Math.sin(a) * s.radius * 0.9, r: 80, i: 0.7, c: '#a070ff', tint: 0.25 }); } }
  for (const e of G.enemies) if (e.type === 'boss') L.push({ x: e.x, y: e.y, r: 230, i: 0.6, c: '#ff1030', tint: 0.18 });
  for (const p of G.pickups) L.push({ x: p.x, y: p.y, r: 70, i: 0.6, c: p.type === 'heal' ? '#ff3050' : '#4aa8ff', tint: 0.2 });
  for (const pl of G.pillars) { const o = G.players.find(q => q.pid === pl.pid) || P; L.push({ x: o.x, y: o.y, r: 380, i: 1, c: '#ffd060', tint: 0.4 * clamp(1 - pl.t / pl.max, 0, 1) }); }
  return L.length > 90 ? L.slice(0, 90) : L;
}
function renderLighting(L, sx, sy) {
  const lw = Math.max(1, Math.ceil(W * LIGHT_RES)), lh = Math.max(1, Math.ceil(H * LIGHT_RES));
  if (lightCv.width !== lw || lightCv.height !== lh) { lightCv.width = lw; lightCv.height = lh; }
  lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.globalCompositeOperation = 'source-over'; lctx.globalAlpha = 1;
  lctx.clearRect(0, 0, lw, lh);
  let dark = G.state === 'title' ? 0.6 : 0.68;
  dark *= 1 - clamp(G.lightFlash || 0, 0, 1) * 0.7;
  lctx.fillStyle = 'rgba(3,1,8,' + dark + ')'; lctx.fillRect(0, 0, lw, lh);
  lctx.globalCompositeOperation = 'destination-out';
  const k = SCALE * LIGHT_RES;
  for (const l of L) {
    const px = ((l.x - camX) * SCALE + W / 2 + sx) * LIGHT_RES, py = ((l.y - camY) * SCALE + H / 2 + sy) * LIGHT_RES, r = l.r * k;
    if (px + r < 0 || px - r > lw || py + r < 0 || py - r > lh) continue;
    lctx.globalAlpha = clamp(l.i, 0, 1);
    lctx.drawImage(lightSprite, px - r, py - r, r * 2, r * 2);
  }
  lctx.globalAlpha = 1; lctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(lightCv, 0, 0, canvas.width, canvas.height);
  worldTransform(sx, sy);
  ctx.globalCompositeOperation = 'lighter';
  for (const l of L) if (l.tint > 0.01) drawGlow(l.x, l.y, l.r * 0.7, l.c, clamp(l.tint, 0, 1));
  ctx.globalCompositeOperation = 'source-over';
}

// --- ambient embers, ash and creeping mist
const AMB = { motes: [], mist: [] };
let mistSprite = null;
function makeMist() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'); const rnd = seeded(9);
  for (let i = 0; i < 18; i++) { const x = 40 + rnd() * 176, y = 30 + rnd() * 68, r = 30 + rnd() * 40; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(150,140,175,0.28)'); gr.addColorStop(1, 'rgba(150,140,175,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128); }
  mistSprite = c;
}
function newMote() {
  const ember = Math.random() < 0.4;
  return { x: camX + rand(-1, 1) * W / SCALE / 2, y: camY + rand(-1, 1) * H / SCALE / 2, vx: rand(-10, 10), vy: ember ? rand(-38, -14) : rand(-6, 8), sw: rand(1, 3), t: 0, life: rand(4, 9), size: ember ? rand(1.1, 2.4) : rand(1, 2), ember };
}
function updateAmbient(dt) {
  const vw = W / SCALE / 2 + 60, vh = H / SCALE / 2 + 60, n = W * H > 500000 ? 70 : 45;
  while (AMB.motes.length < n) AMB.motes.push(newMote());
  for (const m of AMB.motes) {
    m.t += dt; m.x += (m.vx + Math.sin(m.t * m.sw) * 8) * dt; m.y += m.vy * dt;
    if (m.t > m.life || Math.abs(m.x - camX) > vw || Math.abs(m.y - camY) > vh) Object.assign(m, newMote());
  }
  while (AMB.mist.length < 7) AMB.mist.push({ x: camX + rand(-1, 1) * W / SCALE, y: camY + rand(-1, 1) * H / SCALE, r: rand(220, 420), vx: rand(6, 16) * (Math.random() < 0.5 ? -1 : 1), a: rand(0.07, 0.13) });
  for (const m of AMB.mist) {
    m.x += m.vx * dt;
    if (Math.abs(m.x - camX) > W / SCALE / 2 + m.r + 100 || Math.abs(m.y - camY) > H / SCALE / 2 + m.r + 100) { m.x = camX - Math.sign(m.vx) * (W / SCALE / 2 + m.r) ; m.y = camY + rand(-1, 1) * H / SCALE / 2; }
  }
}
function drawAmbient() {
  if (!mistSprite) makeMist();
  for (const m of AMB.mist) { ctx.globalAlpha = m.a; ctx.drawImage(mistSprite, m.x - m.r, m.y - m.r * 0.4, m.r * 2, m.r * 0.8); }
  ctx.globalAlpha = 1;
  for (const m of AMB.motes) {
    const a = Math.sin(Math.PI * clamp(m.t / m.life, 0, 1));
    if (m.ember) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(m.x, m.y, m.size * 6, '#ff6a1a', a * 0.5);
      ctx.globalAlpha = a; ctx.fillStyle = '#ffb060'; ctx.beginPath(); ctx.arc(m.x, m.y, m.size, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    } else { ctx.globalAlpha = a * 0.35; ctx.fillStyle = '#b4aabb'; ctx.fillRect(m.x, m.y, m.size, m.size); }
  }
  ctx.globalAlpha = 1;
}

// --- level-up pillar of light
function drawPillar(dt) {
  if (!G.pillars || !G.pillars.length) return;
  for (const p of G.pillars) p.t += dt;
  G.pillars = G.pillars.filter(p => p.t <= p.max);
  for (const p of G.pillars) {
  const owner = G.players.find(q => q.pid === p.pid) || P;
  const k = p.t / p.max, a = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
  const x = owner.x, y = owner.y, topY = y - H / SCALE, w = 50 * (1 - k * 0.5);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
  g.addColorStop(0, 'rgba(255,190,70,0)'); g.addColorStop(0.3, 'rgba(255,190,70,' + 0.45 * a + ')'); g.addColorStop(0.5, 'rgba(255,250,225,' + 0.9 * a + ')'); g.addColorStop(0.7, 'rgba(255,190,70,' + 0.45 * a + ')'); g.addColorStop(1, 'rgba(255,190,70,0)');
  ctx.fillStyle = g; ctx.fillRect(x - w, topY, w * 2, y - topY + 6);
  drawGlow(x, y, 140, '#ffc040', a * 0.8);
  const r = 30 + Math.min(1, k * 1.6) * 170;
  ctx.globalAlpha = a; ctx.strokeStyle = '#ffd86b'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(x, y + 8, r, r * 0.55, 0, 0, TAU); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y + 8, r * 0.82, r * 0.82 * 0.55, 0, 0, TAU); ctx.stroke();
  ctx.strokeStyle = '#ffe9a0'; ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) { const an = i / 12 * TAU + p.t * 1.2; runeGlyph(ctx, x + Math.cos(an) * r * 0.91, y + 8 + Math.sin(an) * r * 0.91 * 0.55, 6, i); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
}

// ---------------------------------------------------------------- spell & passive definitions
const ELEMENTS = {
  fire: { name: 'FIRE', color: '#ff7a2a', glow: '#ff5a1a' },
  ice: { name: 'ICE', color: '#6fd6ff', glow: '#3fb8ff' },
  lightning: { name: 'LIGHTNING', color: '#ffe14d', glow: '#fff08a' },
  arcane: { name: 'ARCANE', color: '#b98cff', glow: '#9a5cff' },
  wind: { name: 'WIND', color: '#8fffd0', glow: '#4fe0b0' },
  passive: { name: 'PASSIVE', color: '#f0d27a', glow: '#f0d27a' },
};
const MAX_LV = 8;
const SPELLS = {
  fireball: {
    name: 'Fireball', icon: '🔥', el: 'fire', desc: 'Launches explosive fireballs at the nearest monster. Blasts burn enemies.',
    stats: lv => ({ cd: Math.max(0.35, 1.25 - (lv - 1) * 0.08), dmg: 16 + (lv - 1) * 6, count: 1 + Math.floor(lv / 2), radius: 55 + lv * 6, burn: 4 + lv * 1.5 }),
    up: 'More damage, bigger blast, +1 fireball every 2 levels, faster casts',
  },
  meteor: {
    name: 'Meteor Shower', icon: '☄️', el: 'fire', desc: 'Calls down delayed fiery meteors onto clusters of enemies.',
    stats: lv => ({ cd: Math.max(2.5, 5.5 - (lv - 1) * 0.35), dmg: 40 + (lv - 1) * 16, count: 1 + Math.ceil(lv / 2), radius: 80 + lv * 8 }),
    up: 'More meteors, heavier damage, wider impact, shorter cooldown',
  },
  frost: {
    name: 'Frost Shard', icon: '❄️', el: 'ice', desc: 'Fires piercing icicles that chill and slow enemies.',
    stats: lv => ({ cd: Math.max(0.3, 1.0 - (lv - 1) * 0.06), dmg: 9 + (lv - 1) * 3.5, count: 1 + Math.floor((lv + 1) / 2), pierce: 2 + lv, slow: Math.min(0.65, 0.3 + lv * 0.04) }),
    up: 'More shards, more damage and pierce, stronger chill',
  },
  blizzard: {
    name: 'Blizzard Nova', icon: '🌨️', el: 'ice', desc: 'An expanding frost ring around you that damages and freezes nearby monsters.',
    stats: lv => ({ cd: Math.max(3, 6.5 - (lv - 1) * 0.35), dmg: 14 + (lv - 1) * 7, radius: 140 + lv * 18, freeze: 0.8 + lv * 0.18 }),
    up: 'Wider ring, more damage, longer freeze',
  },
  chain: {
    name: 'Chain Lightning', icon: '⚡', el: 'lightning', desc: 'An instant bolt that jumps between multiple enemies.',
    stats: lv => ({ cd: Math.max(0.6, 2.2 - (lv - 1) * 0.15), dmg: 14 + (lv - 1) * 5, jumps: 2 + lv, range: 170 }),
    up: '+1 chain jump, more damage, faster casts',
  },
  thunder: {
    name: 'Thunder Strike', icon: '🌩️', el: 'lightning', desc: 'High-damage lightning bolts strike random nearby monsters.',
    stats: lv => ({ cd: Math.max(1.2, 3.2 - (lv - 1) * 0.2), dmg: 35 + (lv - 1) * 14, count: 1 + Math.floor((lv + 1) / 2), radius: 60 + lv * 4 }),
    up: 'More strikes, heavier damage, bigger strike radius',
  },
  orbs: {
    name: 'Arcane Orbs', icon: '🔮', el: 'arcane', desc: 'Glowing orbs orbit you, shredding enemies on contact.',
    stats: lv => ({ dmg: 8 + (lv - 1) * 3.5, count: 1 + Math.ceil(lv / 2), radius: 78 + lv * 3, tick: 0.35 }),
    up: 'More orbs, more damage, wider orbit',
  },
  gale: {
    name: 'Gale Pulse', icon: '🌪️', el: 'wind', desc: 'A wind shockwave that pushes enemies back and deals damage.',
    stats: lv => ({ cd: Math.max(1.8, 4.2 - (lv - 1) * 0.25), dmg: 10 + (lv - 1) * 5, radius: 120 + lv * 14, knock: 380 + lv * 30 }),
    up: 'Bigger shockwave, more damage, stronger push',
  },
};
const PASSIVES = {
  haste: { name: 'Arcane Haste', icon: '⏳', max: 5, desc: 'Cast all spells faster.', fmt: lv => '-' + (lv * 7) + '% cooldowns' },
  boots: { name: 'Swift Boots', icon: '👢', max: 5, desc: 'Move faster.', fmt: lv => '+' + (lv * 8) + '% move speed' },
  vitality: { name: 'Vitality', icon: '❤️', max: 5, desc: 'More max HP and heal.', fmt: lv => '+' + (lv * 20) + ' max HP' },
  magnet: { name: 'Soul Magnet', icon: '🧲', max: 5, desc: 'Pick up gems from further away.', fmt: lv => '+' + (lv * 30) + '% pickup range' },
  mastery: { name: 'Elemental Mastery', icon: '✨', max: 5, desc: 'All elemental spells deal more damage.', fmt: lv => '+' + (lv * 12) + '% damage' },
};

// ---------------------------------------------------------------- enemies
const ENEMIES = {
  slime: { name: 'Slime', r: 15, hp: 16, spd: 62, dmg: 8, xp: 1, color: '#6fdc5a', dark: '#2f7a28' },
  imp: { name: 'Imp', r: 14, hp: 22, spd: 80, dmg: 10, xp: 2, color: '#e0554a', dark: '#7a1f1a' },
  bat: { name: 'Shadow Bat', r: 12, hp: 12, spd: 135, dmg: 7, xp: 2, color: '#6a4aa8', dark: '#2a1a4a' },
  archer: { name: 'Bone Archer', r: 15, hp: 30, spd: 62, dmg: 8, xp: 3, color: '#d9d2b8', dark: '#6a6250' },
  spitter: { name: 'Void Spitter', r: 16, hp: 40, spd: 55, dmg: 9, xp: 4, color: '#9a3fd0', dark: '#3a1050' },
  golem: { name: 'Stone Golem', r: 28, hp: 150, spd: 38, dmg: 20, xp: 8, color: '#8a8f9c', dark: '#3e424c' },
  boss: { name: 'Boss', r: 52, hp: 1400, spd: 46, dmg: 28, xp: 60, color: '#c0304a', dark: '#400a18' },
};

// ---------------------------------------------------------------- game state
const G = {
  state: 'title', // title | playing | levelup | paused | gameover
  time: 0, wave: 1, kills: 0, spawnTimer: 0, shake: 0, shakeMag: 0,
  banner: null, bannerT: 0, bossAlive: false, bossWaveSpawned: 0,
  pendingLevels: 0, cards: [], flash: 0, hurtFlash: 0, levelFlash: 0,
  enemies: [], projs: [], eprojs: [], gems: [], pickups: [], parts: [], texts: [], fx: [], meteors: [], zones: [],
  orbsAngle: 0, dashCd: 0, dashT: 0, dashDir: { x: 1, y: 0 }, best: { wave: 0, kills: 0 }, decals: [], lightFlash: 0, redFlash: 0, pillar: null,
};
try { G.best.wave = +localStorage.getItem('es_best_wave') || 0; G.best.kills = +localStorage.getItem('es_best_kills') || 0; } catch (e) {}

let P = {
  pid: -1, name: '', dashT: 0, dashCd: 0, dashDir: { x: 1, y: 0 }, orbA: 0, kills: 0, downed: false, reviveT: 0, shield: 0, pending: 0, cards: null, cardSeq: 0,
  x: 0, y: 0, r: 16, hp: 100, maxHp: 100, level: 1, xp: 0, xpNext: 8,
  vx: 0, vy: 0, facing: 1, hurtT: 0, invuln: 0, walk: 0, moving: false,
  spells: {}, passives: {}, timers: {},
};
const SOLO_P = P;   // the single-player wizard; in co-op P is re-bound to whichever wizard is being simulated
let ME = P;         // the local player's wizard (camera, HUD, input)
let ATT = null;     // wizard credited for damage currently being dealt
let NEXT_EID = 1;
const NET = { mode: null, started: false, ev: [], lobby: [], peer: null, conn: null, myPid: 0, code: '' };
G.players = [P]; G.pillars = []; G.team = { level: 1, xp: 0, xpNext: 8 }; G.coopCards = null;

function xpForLevel(l) { return Math.floor(6 + l * 3.2 + Math.pow(l, 1.55) * 1.2); }

function resetGame() {
  P = SOLO_P; ME = SOLO_P;
  Object.assign(G, {
    time: 0, wave: 1, kills: 0, spawnTimer: 0.5, shake: 0, shakeMag: 0, banner: 'WAVE 1', bannerT: 2.2, bossAlive: false, bossWaveSpawned: 0,
    pendingLevels: 0, cards: [], flash: 0, hurtFlash: 0, levelFlash: 0,
    enemies: [], projs: [], eprojs: [], gems: [], pickups: [], parts: [], texts: [], fx: [], meteors: [], zones: [],
    orbsAngle: 0, dashCd: 0, dashT: 0, decals: [], lightFlash: 0, redFlash: 0, pillar: null,
  });
  Object.assign(P, { x: 0, y: 0, hp: 100, maxHp: 100, level: 1, xp: 0, xpNext: xpForLevel(1), vx: 0, vy: 0, facing: 1, hurtT: 0, invuln: 1, walk: 0, dashT: 0, dashCd: 0, dashDir: { x: 1, y: 0 }, orbA: 0, kills: 0, downed: false, reviveT: 0, shield: 0, pending: 0, cards: null, cardSeq: 0 });
  P.spells = { fireball: 1 }; P.passives = {}; P.timers = { fireball: 0.3 };
  joy.active = false;
  G.players = [P]; G.pillars = []; G.team = { level: 1, xp: 0, xpNext: xpForLevel(1) }; G.coopCards = null; G.lastShownSeq = -1;
}

// ---------------------------------------------------------------- derived stats
const pSpeed = () => 190 * (1 + 0.08 * (P.passives.boots || 0));
const pCdMul = () => Math.pow(0.93, P.passives.haste || 0);
const pDmgMul = () => 1 + 0.12 * (P.passives.mastery || 0);
const pPickup = () => 95 * (1 + 0.30 * (P.passives.magnet || 0));

// ---------------------------------------------------------------- particles / text / fx
function burst(x, y, color, n, speed = 120, life = 0.5, size = 3) {
  if (NET.mode === 'host') NET.emit(['b', Math.round(x), Math.round(y), color, n, speed, life, size]);
  if (G.parts.length > 700) n = Math.min(n, 3);
  for (let i = 0; i < n; i++) {
    const a = rand(TAU), s = rand(speed * 0.3, speed);
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(life * 0.5, life), max: life, color, size: rand(size * 0.6, size * 1.4), drag: 3 });
  }
}
function floatText(x, y, text, color = '#fff', size = 14, crit = false) {
  if (NET.mode === 'host') NET.emit(['t', Math.round(x), Math.round(y), text, color, size, crit ? 1 : 0]);
  if (G.texts.length > 120) G.texts.shift();
  G.texts.push({ x: x + rand(-8, 8), y, text, color, size, life: crit ? 0.9 : 0.7, max: crit ? 0.9 : 0.7, vy: -55, crit });
}
function ring(x, y, r0, r1, color, life = 0.4, width = 4) { G.fx.push({ type: 'ring', x, y, r0, r1, color, life, max: life, width }); }
function shake(mag, dur = 0.25, local = false) {
  if (NET.mode === 'host' && !local) NET.emit(['k', mag, dur]);
  G.shakeMag = Math.max(G.shakeMag, mag); G.shake = Math.max(G.shake, dur); }

// ---------------------------------------------------------------- spawning
function waveScale() {
  const w = G.wave;
  return { hp: 1 + (w - 1) * 0.24 + Math.pow(Math.max(0, w - 10), 1.25) * 0.03, spd: 1 + Math.min(0.5, (w - 1) * 0.02), dmg: 1 + (w - 1) * 0.07 };
}
function spawnPos(minD) {
  const a = rand(TAU);
  const d = Math.max(minD || 0, Math.hypot(W, H) / (2 * SCALE) + 60) + rand(0, 80);
  const c = G.players.length > 1 ? (pick(alivePlayers()) || P) : P;
  return { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d };
}
function spawnEnemy(type, pos) {
  const d = ENEMIES[type], s = waveScale();
  pos = pos || spawnPos();
  const bossTier = Math.floor(G.wave / 5);
  let hp = d.hp * s.hp;
  if (type === 'boss') hp = d.hp * (0.6 + bossTier * 0.75) * (1 + (G.wave - 1) * 0.08) * (1 + 0.35 * (G.players.length - 1));
  const e = {
    type, x: pos.x, y: pos.y, r: d.r, hp, maxHp: hp, spd: d.spd * s.spd * rand(0.92, 1.08), dmg: d.dmg * s.dmg,
    xp: d.xp, flash: 0, kx: 0, ky: 0, slow: 0, slowT: 0, frozen: 0, burn: 0, burnT: 0, burnTick: 0,
    t: rand(TAU), shootT: rand(1.2, 2.4), atkT: 3, phase: 0, dead: false, orbCd: 0, bossTier, summonT: 6, facing: 1, kbRes: type === 'golem' ? 0.25 : type === 'boss' ? 0.05 : 1,
  };
  e.id = NEXT_EID++;
  G.enemies.push(e);
  return e;
}
function chooseType() {
  const w = G.wave, r = Math.random();
  const pool = [['slime', 1]];
  if (w >= 2) pool.push(['imp', 0.6]);
  if (w >= 2) pool.push(['bat', 0.35 + w * 0.03]);
  if (w >= 3) pool.push(['archer', 0.3]);
  if (w >= 5) pool.push(['spitter', 0.25]);
  if (w >= 4) pool.push(['golem', 0.12 + w * 0.01]);
  let total = pool.reduce((a, b) => a + b[1], 0), x = r * total;
  for (const [t, wt] of pool) { x -= wt; if (x <= 0) return t; }
  return 'slime';
}
function startWave(n) {
  G.wave = n;
  const boss = n % 5 === 0;
  G.banner = boss ? 'WAVE ' + n + '  ·  BOSS!' : 'WAVE ' + n;
  G.bannerSub = boss ? pick(['The Infernal Colossus awakens', 'A towering horror approaches', 'The arena trembles...']) : (n === 1 ? 'Survive the endless horde' : pick(['The horde grows stronger', 'More monsters approach', 'Hold the line, wizard!', 'The darkness thickens']));
  G.bannerBoss = boss;
  G.bannerT = boss ? 3.2 : 2.2;
  Audio_.sfx(boss ? 'boss' : 'wave');
  if (boss && G.bossWaveSpawned !== n) {
    G.bossWaveSpawned = n;
    const ba = rand(TAU), bd = Math.min(300, Math.min(W, H) / SCALE * 0.38); const bp = G.players.length > 1 ? (pick(alivePlayers()) || P) : P; const b = spawnEnemy('boss', { x: bp.x + Math.cos(ba) * bd, y: bp.y + Math.sin(ba) * bd }); b.emerge = 1.4;
    G.fx.push({ type: 'bossCrack', x: b.x, y: b.y, r: 200, life: 2.6, max: 2.6 }); addDecal(b.x, b.y, 170, pick(decalSprites.crack), 30); G.redFlash = 0.5; shake(10, 0.8);
    b.name = ['Infernal Colossus', 'Void Titan', 'Frost Warden', 'Storm Lich'][Math.floor(n / 5 - 1) % 4];
    G.bossAlive = true;
    burst(b.x, b.y, '#ff4060', 40, 300, 1, 5);
  }
}
const WAVE_LEN = 30;

function updateSpawning(dt) {
  const newWave = Math.floor(G.time / WAVE_LEN) + 1;
  if (newWave !== G.wave) startWave(newWave);
  G.spawnTimer -= dt;
  const w = G.wave;
  const pm = 1 + 0.45 * (G.players.length - 1); // co-op: +45% spawn rate per extra wizard
  const interval = Math.max(pm > 1 ? 0.06 : 0.09, 0.85 / (1 + (w - 1) * 0.22) / pm);
  const cap = Math.min(260 + 60 * (G.players.length - 1), Math.round((40 + w * 14) * pm));
  if (G.spawnTimer <= 0) {
    G.spawnTimer += interval;
    if (G.enemies.length < cap) {
      const group = w >= 3 && Math.random() < 0.35 ? randInt(2, 3 + Math.min(4, Math.floor(w / 3))) : 1;
      const base = spawnPos();
      for (let i = 0; i < group && G.enemies.length < cap; i++) {
        const t = i === 0 ? chooseType() : (Math.random() < 0.7 ? chooseType() : 'slime');
        spawnEnemy(t, { x: base.x + rand(-50, 50), y: base.y + rand(-50, 50) });
      }
    }
  }
}

// ---------------------------------------------------------------- targeting
function nearestEnemy(x, y, maxD = Infinity, exclude = null) {
  let best = null, bd = maxD * maxD;
  for (const e of G.enemies) {
    if (e.dead || (exclude && exclude.has(e))) continue;
    const d = dist2(x, y, e.x, e.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function enemiesInRange(x, y, r) {
  const out = [];
  for (const e of G.enemies) if (!e.dead && dist2(x, y, e.x, e.y) < (r + e.r) * (r + e.r)) out.push(e);
  return out;
}

// ---------------------------------------------------------------- damage
function damageEnemy(e, dmg, opts = {}) {
  if (e.dead) return;
  if (ATT) e.lastHit = ATT;
  const crit = Math.random() < 0.08;
  if (crit) dmg *= 1.8;
  dmg *= opts.raw ? 1 : 1;
  e.hp -= dmg;
  e.flash = 0.1;
  if (!opts.noText) floatText(e.x, e.y - e.r - 4, String(Math.round(dmg)), crit ? '#ffe14d' : (opts.color || '#ffffff'), crit ? 20 : (e.type === 'boss' ? 17 : 14), crit);
  if (opts.knock) {
    const k = opts.knock * e.kbRes;
    e.kx += (opts.kx || 0) * k; e.ky += (opts.ky || 0) * k;
  }
  if (opts.slow) { e.slow = Math.max(e.slow, opts.slow); e.slowT = Math.max(e.slowT, opts.slowT || 2); }
  if (opts.freeze && e.type !== 'boss') e.frozen = Math.max(e.frozen, opts.freeze * (e.type === 'golem' ? 0.5 : 1));
  else if (opts.freeze) { e.slow = Math.max(e.slow, 0.5); e.slowT = Math.max(e.slowT, opts.freeze); }
  if (opts.burn) { e.burn = Math.max(e.burn, opts.burn); e.burnT = 3; }
  Audio_.sfx(crit ? 'crit' : 'hit', { x: e.x, mat: MAT[e.type] });
  if (e.hp <= 0) killEnemy(e);
}
function killEnemy(e) {
  if (e.dead) return;
  e.dead = true;
  G.kills++;
  if (e.lastHit) e.lastHit.kills = (e.lastHit.kills || 0) + 1;
  const d = ENEMIES[e.type];
  addDecal(e.x, e.y, e.type === 'boss' ? 120 : e.r * 1.7, ichorSprite(ICHOR[e.type] || '#300'), 16);
  Audio_.sfx(e.type === 'boss' ? 'kill_boss' : 'kill', { x: e.x, mat: MAT[e.type] });
  burst(e.x, e.y, d.color, e.type === 'boss' ? 70 : e.type === 'golem' ? 24 : 12, e.type === 'boss' ? 380 : 180, e.type === 'boss' ? 1.3 : 0.6, e.type === 'boss' ? 6 : 3.5);
  burst(e.x, e.y, '#ffffff', 4, 120, 0.3, 2);
  if (e.type === 'boss') {
    G.bossAlive = G.enemies.some(o => o !== e && o.type === 'boss' && !o.dead);
    shake(16, 0.6); G.flash = 0.3;
    for (let i = 0; i < 14; i++) dropGem(e.x + rand(-50, 50), e.y + rand(-50, 50), 10);
    G.pickups.push({ type: 'heal', x: e.x + 30, y: e.y, t: 0, big: true });
    G.pickups.push({ type: 'magnet', x: e.x - 30, y: e.y, t: 0 });
    floatText(e.x, e.y - e.r - 20, 'BOSS DEFEATED!', '#ffd86b', 26, true);
  } else {
    dropGem(e.x, e.y, e.xp);
    const r = Math.random();
    if (r < 0.012) G.pickups.push({ type: 'heal', x: e.x, y: e.y, t: 0 });
    else if (r < 0.018) G.pickups.push({ type: 'magnet', x: e.x, y: e.y, t: 0 });
  }
}
function dropGem(x, y, v) {
  if (G.gems.length > 500) { // merge into nearest gem to keep perf sane
    let best = G.gems[0], bd = Infinity;
    for (const g of G.gems) { const d = dist2(x, y, g.x, g.y); if (d < bd) { bd = d; best = g; } }
    best.v += v; return;
  }
  G.gems.push({ x, y, v, t: rand(TAU), pull: false });
}

// ---------------------------------------------------------------- spells
function castSpell(id) {
  const lv = P.spells[id]; if (!lv) return false;
  const s = SPELLS[id].stats(lv), dm = pDmgMul();
  switch (id) {
    case 'fireball': {
      const t = nearestEnemy(P.x, P.y, 700);
      if (!t) return false;
      const base = Math.atan2(t.y - P.y, t.x - P.x);
      for (let i = 0; i < s.count; i++) {
        const a = base + (i - (s.count - 1) / 2) * 0.18;
        G.projs.push({ kind: 'fireball', x: P.x, y: P.y - 6, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, r: 9, dmg: s.dmg * dm, radius: s.radius, burn: s.burn * dm, life: 2.2, target: t });
      }
      Audio_.sfx('fireball');
      return true;
    }
    case 'meteor': {
      if (!G.enemies.length) return false;
      // pick cluster centers: enemies with most neighbours
      const cand = G.enemies.filter(e => !e.dead && dist2(e.x, e.y, P.x, P.y) < 650 * 650);
      if (!cand.length) return false;
      const chosen = [];
      for (let i = 0; i < s.count; i++) {
        let best = null, bs = -1;
        for (let k = 0; k < 12; k++) {
          const c = pick(cand);
          if (chosen.some(o => dist2(o.x, o.y, c.x, c.y) < 90 * 90)) continue;
          let n = 0; for (const e of cand) if (dist2(e.x, e.y, c.x, c.y) < s.radius * s.radius) n++;
          if (n > bs) { bs = n; best = c; }
        }
        if (!best) best = pick(cand);
        chosen.push(best);
        G.meteors.push({ x: best.x + rand(-20, 20), y: best.y + rand(-20, 20), t: 0.9 + i * 0.15, total: 0.9 + i * 0.15, dmg: s.dmg * dm, radius: s.radius });
      }
      Audio_.sfx('meteorFall', { x: chosen[0].x });
      return true;
    }
    case 'frost': {
      const t = nearestEnemy(P.x, P.y, 650);
      if (!t) return false;
      const base = Math.atan2(t.y - P.y, t.x - P.x);
      for (let i = 0; i < s.count; i++) {
        const a = base + (i - (s.count - 1) / 2) * 0.16;
        G.projs.push({ kind: 'frost', x: P.x, y: P.y - 4, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, r: 6, dmg: s.dmg * dm, pierce: s.pierce, slow: s.slow, life: 1.6, hit: new Set(), ang: a });
      }
      Audio_.sfx('frost');
      return true;
    }
    case 'blizzard': {
      G.fx.push({ type: 'blizzard', x: P.x, y: P.y, follow: true, r0: 10, r1: s.radius, color: '#8fe3ff', life: 0.7, max: 0.7, hit: new Set(), dmg: s.dmg * dm, freeze: s.freeze });
      addDecal(P.x, P.y, s.radius * 0.75, pick(decalSprites.frost), 10); Audio_.sfx('blizzard');
      return true;
    }
    case 'chain': {
      let t = nearestEnemy(P.x, P.y, 420);
      if (!t) return false;
      const hit = new Set();
      const pts = [{ x: P.x, y: P.y - 10 }];
      let dmg = s.dmg * dm, from = t;
      for (let j = 0; j <= s.jumps && from; j++) {
        hit.add(from);
        pts.push({ x: from.x, y: from.y });
        const fx = from.x, fy = from.y;
        damageEnemy(from, dmg, { color: '#fff08a', knock: 40, kx: (fx - P.x) / (Math.hypot(fx - P.x, fy - P.y) || 1), ky: (fy - P.y) / (Math.hypot(fx - P.x, fy - P.y) || 1) });
        burst(fx, fy, '#fff08a', 5, 140, 0.3, 2.5);
        dmg *= 0.88;
        from = nearestEnemy(fx, fy, s.range, hit);
      }
      G.fx.push({ type: 'bolt', pts, life: 0.22, max: 0.22, color: '#fff6a0' });
      Audio_.sfx('chain', { jumps: s.jumps, x: pts[1] ? pts[1].x : P.x }); G.lightFlash = Math.max(G.lightFlash, 0.25);
      return true;
    }
    case 'thunder': {
      const cand = G.enemies.filter(e => !e.dead && dist2(e.x, e.y, P.x, P.y) < 520 * 520);
      if (!cand.length) return false;
      for (let i = 0; i < s.count && cand.length; i++) {
        const idx = Math.floor(Math.random() * cand.length);
        const t = cand.splice(idx, 1)[0];
        const pts = [];
        const sx = t.x + rand(-60, 60), sy = t.y - 520;
        for (let k = 0; k <= 8; k++) pts.push({ x: lerp(sx, t.x, k / 8) + (k > 0 && k < 8 ? rand(-18, 18) : 0), y: lerp(sy, t.y, k / 8) });
        G.fx.push({ type: 'bolt', pts, life: 0.3, max: 0.3, color: '#fff6a0', thick: 4 });
        ring(t.x, t.y, 5, s.radius, '#fff08a', 0.35, 4);
        for (const e of enemiesInRange(t.x, t.y, s.radius)) damageEnemy(e, s.dmg * dm, { color: '#fff08a' });
        burst(t.x, t.y, '#fff08a', 10, 200, 0.4, 3); addDecal(t.x, t.y, 45, pick(decalSprites.scorch), 8);
      }
      Audio_.sfx('thunder'); G.lightFlash = 0.7;
      shake(4, 0.15);
      return true;
    }
    case 'gale': {
      G.fx.push({ type: 'gale', x: P.x, y: P.y, r0: 10, r1: s.radius, color: '#a8ffe0', life: 0.45, max: 0.45 });
      for (const e of enemiesInRange(P.x, P.y, s.radius)) {
        const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy) || 1;
        damageEnemy(e, s.dmg * dm, { color: '#a8ffe0', knock: s.knock, kx: dx / d, ky: dy / d });
      }
      Audio_.sfx('gale');
      return true;
    }
    case 'orbs': return false; // passive-continuous
  }
  return false;
}

function updateSpells(dt) {
  for (const id in P.spells) {
    if (id === 'orbs') continue;
    P.timers[id] = (P.timers[id] || 0) - dt;
    if (P.timers[id] <= 0) {
      const cast = castSpell(id);
      if (cast && NET.mode) tagOwner();
      const cd = SPELLS[id].stats(P.spells[id]).cd * pCdMul();
      P.timers[id] = cast ? cd : 0.15;
      P.timers[id + '_max'] = cd;
    }
  }
  // arcane orbs
  if (P.spells.orbs) {
    const s = SPELLS.orbs.stats(P.spells.orbs);
    P.orbA += dt * 2.6;
    for (let i = 0; i < s.count; i++) {
      const a = P.orbA + i / s.count * TAU;
      const ox = P.x + Math.cos(a) * s.radius, oy = P.y + Math.sin(a) * s.radius * 0.9;
      if (Math.random() < dt * 20) G.parts.push({ x: ox, y: oy, vx: rand(-20, 20), vy: rand(-20, 20), life: 0.35, max: 0.35, color: '#c9a6ff', size: 2.5, drag: 2 });
      for (const e of G.enemies) {
        if (e.dead || e.orbCd > 0) continue;
        if (dist2(ox, oy, e.x, e.y) < (14 + e.r) * (14 + e.r)) {
          e.orbCd = s.tick;
          const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy) || 1;
          damageEnemy(e, s.dmg * pDmgMul(), { color: '#d9bfff', knock: 120, kx: dx / d, ky: dy / d });
          burst(ox, oy, '#c9a6ff', 5, 120, 0.3, 2.5);
          Audio_.sfx('orb', { x: ox });
        }
      }
    }
  }
}

function explodeFireball(p) {
  ring(p.x, p.y, 6, p.radius, '#ff9a3a', 0.35, 5);
  G.fx.push({ type: 'blast', x: p.x, y: p.y, r1: p.radius, life: 0.3, max: 0.3 });
  burst(p.x, p.y, '#ff8a2a', 18, 240, 0.5, 4);
  burst(p.x, p.y, '#ffe08a', 8, 160, 0.35, 3);
  for (const e of enemiesInRange(p.x, p.y, p.radius)) {
    const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
    damageEnemy(e, p.dmg, { color: '#ffb060', knock: 160, kx: dx / d, ky: dy / d, burn: p.burn });
  }
  Audio_.sfx('explode', { x: p.x }); addDecal(p.x, p.y, p.radius * 0.85, pick(decalSprites.scorch), 12);
  shake(2.5, 0.12);
}

function updateProjectiles(dt) {
  for (const p of G.projs) {
    ATT = p.owner || null;
    p.life -= dt;
    if (p.kind === 'fireball') {
      // light homing
      if (p.target && !p.target.dead) {
        const want = Math.atan2(p.target.y - p.y, p.target.x - p.x), cur = Math.atan2(p.vy, p.vx);
        let diff = want - cur; while (diff > Math.PI) diff -= TAU; while (diff < -Math.PI) diff += TAU;
        const na = cur + clamp(diff, -3.5 * dt, 3.5 * dt);
        p.vx = Math.cos(na) * 420; p.vy = Math.sin(na) * 420;
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (Math.random() < 0.9) G.parts.push({ x: p.x + rand(-4, 4), y: p.y + rand(-4, 4), vx: -p.vx * 0.1 + rand(-20, 20), vy: -p.vy * 0.1 + rand(-30, 10), life: 0.35, max: 0.35, color: pick(['#ff8a2a', '#ffd060', '#ff4a1a']), size: rand(2, 5), drag: 2 });
      let hitE = null;
      for (const e of G.enemies) { if (!e.dead && dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) * (p.r + e.r)) { hitE = e; break; } }
      if (hitE || p.life <= 0) { p.dead = true; explodeFireball(p); }
    } else if (p.kind === 'frost') {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (Math.random() < 0.6) G.parts.push({ x: p.x, y: p.y, vx: rand(-10, 10), vy: rand(-10, 10), life: 0.3, max: 0.3, color: '#bfefff', size: 2, drag: 2 });
      for (const e of G.enemies) {
        if (e.dead || p.hit.has(e)) continue;
        if (dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) * (p.r + e.r)) {
          p.hit.add(e);
          damageEnemy(e, p.dmg, { color: '#a8e8ff', slow: p.slow, slowT: 2.2, knock: 60, kx: Math.cos(p.ang), ky: Math.sin(p.ang) });
          burst(p.x, p.y, '#bfefff', 4, 100, 0.3, 2); Audio_.sfx('shatter', { x: p.x });
          p.pierce--;
          if (p.pierce < 0) { p.dead = true; break; }
        }
      }
      if (p.life <= 0) p.dead = true;
    }
  }
  G.projs = G.projs.filter(p => !p.dead);

  // meteors
  for (const m of G.meteors) {
    ATT = m.owner || null;
    m.t -= dt;
    if (m.t <= 0 && !m.done) {
      m.done = true;
      ring(m.x, m.y, 10, m.radius * 1.1, '#ff7a2a', 0.45, 6);
      G.fx.push({ type: 'blast', x: m.x, y: m.y, r1: m.radius, life: 0.4, max: 0.4 });
      burst(m.x, m.y, '#ff6a1a', 30, 320, 0.7, 5);
      burst(m.x, m.y, '#ffd060', 14, 220, 0.5, 3.5);
      for (const e of enemiesInRange(m.x, m.y, m.radius)) {
        const dx = e.x - m.x, dy = e.y - m.y, d = Math.hypot(dx, dy) || 1;
        damageEnemy(e, m.dmg, { color: '#ffb060', knock: 260, kx: dx / d, ky: dy / d, burn: m.dmg * 0.12 });
      }
      G.zones.push({ x: m.x, y: m.y, r: m.radius * 0.7, life: 2.2, max: 2.2, dps: m.dmg * 0.18, tick: 0 });
      Audio_.sfx('meteor', { x: m.x }); addDecal(m.x, m.y, m.radius * 1.1, pick(decalSprites.scorch), 16);
      shake(8, 0.3);
    }
  }
  G.meteors = G.meteors.filter(m => !m.done);

  // burning ground
  for (const z of G.zones) {
    z.life -= dt; z.tick -= dt;
    if (Math.random() < dt * 25) G.parts.push({ x: z.x + rand(-z.r, z.r), y: z.y + rand(-z.r, z.r) * 0.6, vx: rand(-10, 10), vy: rand(-60, -20), life: 0.5, max: 0.5, color: pick(['#ff7a2a', '#ffb040']), size: rand(2, 4), drag: 1 });
    if (z.tick <= 0) {
      z.tick = 0.4;
      for (const e of enemiesInRange(z.x, z.y, z.r)) damageEnemy(e, z.dps * 0.4, { color: '#ff9a50', noText: Math.random() < 0.5 });
    }
  }
  G.zones = G.zones.filter(z => z.life > 0);
}

// ---------------------------------------------------------------- enemies update
function hurtPlayer(dmg, p = P) {
  if (p.invuln > 0 || p.dashT > 0 || p.downed || p.shield > 0 || G.state !== 'playing') return;
  p.hp -= dmg;
  p.invuln = 0.55;
  p.hurtT = 0.25;
  if (p === ME) { G.hurtFlash = 0.35; shake(6, 0.2, true); Audio_.sfx('hurt', { local: true }); }
  floatText(p.x, p.y - 30, '-' + Math.round(dmg), '#ff5c7a', 16);
  if (p.hp <= 0) { p.hp = 0; if (NET.mode) downPlayer(p); else gameOver(); }
}

function updateEnemies(dt) {
  for (let ei = 0; ei < G.enemies.length; ei++) {
    const e = G.enemies[ei];
    if (e.dead) continue;
    e.t += dt;
    if (e.emerge > 0) { e.emerge -= dt; if (Math.random() < 0.6) burst(e.x + rand(-50, 50), e.y + rand(20, 50), '#5a3a3a', 2, 80, 0.6, 3); continue; }
    if (e.flash > 0) e.flash -= dt;
    if (e.orbCd > 0) e.orbCd -= dt;
    // burn DoT
    if (e.burnT > 0) {
      e.burnT -= dt; e.burnTick -= dt;
      if (Math.random() < dt * 8) G.parts.push({ x: e.x + rand(-e.r, e.r), y: e.y + rand(-e.r, e.r), vx: rand(-10, 10), vy: rand(-50, -20), life: 0.4, max: 0.4, color: '#ff8a2a', size: 2.5, drag: 1 });
      if (e.burnTick <= 0) { e.burnTick = 0.5; damageEnemy(e, e.burn * 0.5, { color: '#ff9a50' }); if (e.dead) continue; }
    }
    if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slow = 0; }
    let speedMul = 1 - e.slow;
    if (e.frozen > 0) { e.frozen -= dt; speedMul = 0; }

    const tp = nearestPlayer(e.x, e.y);
    const dx = tp.x - e.x, dy = tp.y - e.y, d = Math.hypot(dx, dy) || 1;
    const nx = dx / d, ny = dy / d;
    e.facing = nx < 0 ? -1 : 1;
    let mx = nx, my = ny, spd = e.spd;

    if (e.type === 'bat') { // weaving rusher
      const wob = Math.sin(e.t * 7) * 0.6;
      mx = nx * Math.cos(wob) - ny * Math.sin(wob); my = nx * Math.sin(wob) + ny * Math.cos(wob);
    } else if (e.type === 'archer' || e.type === 'spitter') {
      const pref = e.type === 'archer' ? 260 : 220;
      if (d < pref - 40) { mx = -nx; my = -ny; spd *= 0.8; }
      else if (d < pref + 40) { mx = -ny * 0.8; my = nx * 0.8; spd *= 0.6; }
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 520 && e.frozen <= 0) {
        e.shootT = e.type === 'archer' ? rand(2.2, 3.0) : rand(2.6, 3.4);
        if (e.type === 'archer') {
          G.eprojs.push({ kind: 'arrow', x: e.x, y: e.y, vx: nx * 260, vy: ny * 260, r: 4, dmg: e.dmg * 0.9, life: 3, ang: Math.atan2(ny, nx) });
        } else {
          for (let i = -1; i <= 1; i++) {
            const a = Math.atan2(ny, nx) + i * 0.25;
            G.eprojs.push({ kind: 'void', x: e.x, y: e.y, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, r: 7, dmg: e.dmg * 0.8, life: 3.5 });
          }
        }
        Audio_.sfx('shoot', { x: e.x, kind: e.type === 'archer' ? 'arrow' : 'void' });
      }
    } else if (e.type === 'boss') {
      e.atkT -= dt; e.summonT -= dt;
      if (e.atkT <= 0 && e.frozen <= 0) {
        e.atkT = Math.max(3.2, 5.5 - e.bossTier * 0.3);
        e.phase++;
        const mode = e.phase % 3;
        if (mode === 1) { // radial volley
          const n = 14 + e.bossTier * 2, off = rand(TAU);
          for (let i = 0; i < n; i++) { const a = off + i / n * TAU; G.eprojs.push({ kind: 'void', x: e.x, y: e.y, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, r: 8, dmg: e.dmg * 0.55, life: 5 }); }
          ring(e.x, e.y, e.r, e.r + 60, '#ff4060', 0.4, 5);
        } else if (mode === 2) { // slam: warning circle then damage
          G.fx.push({ type: 'slamWarn', x: tp.x, y: tp.y, r: 150, life: 1.0, max: 1.0, dmg: e.dmg * 1.1 });
        } else { // charge
          e.chargeT = 0.9; e.cx = nx; e.cy = ny;
          ring(e.x, e.y, e.r, e.r + 30, '#ffd060', 0.4, 4);
        }
        Audio_.sfx('bossAtk', { x: e.x });
      }
      if (e.summonT <= 0) {
        e.summonT = 9;
        for (let i = 0; i < 4 + e.bossTier; i++) spawnEnemy(pick(['imp', 'bat', 'slime']), { x: e.x + rand(-70, 70), y: e.y + rand(-70, 70) });
        burst(e.x, e.y, '#c060ff', 20, 200, 0.6, 4);
      }
      if (e.chargeT > 0) { e.chargeT -= dt; mx = e.cx; my = e.cy; spd = 330; }
    }

    // separation (cheap: check a few neighbours)
    let sx = 0, sy = 0;
    const idx = ei;
    for (let k = 1; k <= 4; k++) {
      const o = G.enemies[(idx + k) % G.enemies.length];
      if (!o || o === e || o.dead) continue;
      const dd = dist2(e.x, e.y, o.x, o.y), rr = (e.r + o.r) * 0.9;
      if (dd < rr * rr && dd > 0.01) { const q = Math.sqrt(dd); sx += (e.x - o.x) / q; sy += (e.y - o.y) / q; }
    }

    // knockback decay
    e.kx *= Math.exp(-8 * dt); e.ky *= Math.exp(-8 * dt);
    e.x += (mx * spd * speedMul + sx * 40 + e.kx) * dt;
    e.y += (my * spd * speedMul + sy * 40 + e.ky) * dt;

    // contact damage
    for (const pl of G.players) if (!pl.downed && dist2(e.x, e.y, pl.x, pl.y) < (e.r + pl.r - 2) * (e.r + pl.r - 2)) hurtPlayer(e.dmg, pl);

    // despawn far away (recycle)
    if (d > 2200 && e.type !== 'boss') { e.dead = true; e.recycled = true; }
  }
  G.enemies = G.enemies.filter(e => !e.dead);

  // enemy projectiles
  for (const p of G.eprojs) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'void' && Math.random() < 0.5) G.parts.push({ x: p.x, y: p.y, vx: 0, vy: 0, life: 0.3, max: 0.3, color: '#b050ff', size: 3, drag: 1 });
    const hp_ = hitPlayer(p.x, p.y, p.r);
    if (hp_) { hurtPlayer(p.dmg, hp_); p.dead = true; burst(p.x, p.y, p.kind === 'void' ? '#b050ff' : '#e8e0c0', 5, 100, 0.3, 2); }
    if (p.life <= 0) p.dead = true;
  }
  G.eprojs = G.eprojs.filter(p => !p.dead);
}

// ---------------------------------------------------------------- pickups & xp
function gainXp(v) {
  if (NET.mode === 'host') { coopGainXp(v); return; }
  P.xp += v;
  while (P.xp >= P.xpNext) {
    P.xp -= P.xpNext;
    P.level++;
    P.xpNext = xpForLevel(P.level);
    G.pendingLevels++;
  }
  if (G.pendingLevels > 0 && G.state === 'playing') openLevelUp();
}
function updatePickups(dt) {
  if (!NET.mode) { updatePickupsOne(dt); return; }
  const alive = alivePlayers(); if (!alive.length) return;
  for (const g of G.gems) g.own = nearestPlayer(g.x, g.y);
  for (const q of G.pickups) q.own = nearestPlayer(q.x, q.y);
  for (const p of alive) { P = p; updatePickupsOne(dt); }
  P = ME;
}
function updatePickupsOne(dt) {
  const pr = pPickup();
  for (const g of G.gems) {
    if (g.own && g.own !== P) continue;
    g.t += dt * 4;
    const d = Math.hypot(P.x - g.x, P.y - g.y);
    if (d < pr) g.pull = true;
    if (g.pull) {
      const sp = 260 + (pr - Math.min(d, pr)) * 4 + 300;
      g.x += (P.x - g.x) / (d || 1) * sp * dt; g.y += (P.y - g.y) / (d || 1) * sp * dt;
    }
    if (d < P.r + 10) { g.dead = true; gainXp(g.v); Audio_.sfx('gem', { x: g.x }); burst(g.x, g.y, '#b08cff', 3, 60, 0.25, 2); }
  }
  G.gems = G.gems.filter(g => !g.dead);
  for (const p of G.pickups) {
    if (p.own && p.own !== P) continue;
    p.t += dt;
    const d = Math.hypot(P.x - p.x, P.y - p.y);
    if (d < pr * 0.8) { p.x += (P.x - p.x) / (d || 1) * 220 * dt; p.y += (P.y - p.y) / (d || 1) * 220 * dt; }
    if (d < P.r + 14) {
      p.dead = true;
      if (p.type === 'heal') { const h = p.big ? P.maxHp * 0.5 : 30; P.hp = Math.min(P.maxHp, P.hp + h); floatText(P.x, P.y - 34, '+' + Math.round(h) + ' HP', '#6dff8a', 16); Audio_.sfx('heal', { x: P.x }); burst(P.x, P.y, '#6dff8a', 14, 120, 0.5, 3); }
      else { for (const g of G.gems) g.pull = true; floatText(P.x, P.y - 34, 'MAGNET!', '#8fd0ff', 16); Audio_.sfx('magnet'); ring(P.x, P.y, 10, 400, '#8fd0ff', 0.6, 3); }
    }
  }
  G.pickups = G.pickups.filter(p => !p.dead);
}

// ---------------------------------------------------------------- player
const keys = {};
const joy = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
function moveVector() {
  let x = 0, y = 0;
  if (keys.KeyA || keys.ArrowLeft) x -= 1;
  if (keys.KeyD || keys.ArrowRight) x += 1;
  if (keys.KeyW || keys.ArrowUp) y -= 1;
  if (keys.KeyS || keys.ArrowDown) y += 1;
  if (joy.active) { x += joy.dx; y += joy.dy; }
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  return { x, y, l: Math.min(1, l) };
}
function updatePlayer(dt) {
  const m = playerMove(P);
  const sp = pSpeed();
  if (P.dashT > 0) {
    P.dashT -= dt;
    P.x += P.dashDir.x * 820 * dt; P.y += P.dashDir.y * 820 * dt;
    G.parts.push({ x: P.x + rand(-6, 6), y: P.y + rand(-10, 14), vx: rand(-10, 10), vy: rand(-10, 10), life: 0.35, max: 0.35, color: '#b98cff', size: 6, drag: 1 });
  } else {
    P.x += m.x * sp * dt; P.y += m.y * sp * dt;
  }
  P.moving = m.l > 0.05;
  if (P.moving) { P.walk += dt * 10; if (Math.abs(m.x) > 0.1) P.facing = m.x < 0 ? -1 : 1; }
  if (P.dashCd > 0) P.dashCd -= dt;
  if (P.invuln > 0) P.invuln -= dt;
  if (P.hurtT > 0) P.hurtT -= dt;
  // staff tip sparkle
  if (Math.random() < dt * 12) G.parts.push({ x: P.x + P.facing * 22, y: P.y - 22, vx: rand(-15, 15), vy: rand(-30, -5), life: 0.5, max: 0.5, color: pick(['#ffb060', '#c9a6ff']), size: 2, drag: 1 });
}

// ---------------------------------------------------------------- fx update
function updateFx(dt) {
  for (const p of G.parts) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.exp(-p.drag * dt); p.vy *= Math.exp(-p.drag * dt);
  }
  G.parts = G.parts.filter(p => p.life > 0);
  for (const t of G.texts) { t.life -= dt; t.y += t.vy * dt; t.vy *= Math.exp(-2 * dt); }
  G.texts = G.texts.filter(t => t.life > 0);
  for (const f of G.fx) {
    f.life -= dt;
    const prog = 1 - f.life / f.max;
    if (f.type === 'blizzard') {
      if (f.follow) { const o = f.owner || P; f.x = o.x; f.y = o.y; }
      const r = lerp(f.r0, f.r1, prog);
      if (NET.mode !== 'guest') {
        ATT = f.owner || null;
        for (const e of G.enemies) {
          if (e.dead || f.hit.has(e)) continue;
          if (dist2(f.x, f.y, e.x, e.y) < (r + e.r) * (r + e.r)) {
            f.hit.add(e);
            damageEnemy(e, f.dmg, { color: '#a8e8ff', freeze: f.freeze, slow: 0.5, slowT: 3 });
          }
        }
        ATT = null;
      }
      if (Math.random() < 0.9) { const a = rand(TAU); G.parts.push({ x: f.x + Math.cos(a) * r, y: f.y + Math.sin(a) * r, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 - 20, life: 0.5, max: 0.5, color: '#dff6ff', size: 2.5, drag: 1 }); }
    } else if (f.type === 'slamWarn' && f.life <= 0 && !f.done && NET.mode !== 'guest') {
      f.done = true;
      ring(f.x, f.y, 10, f.r, '#ff4060', 0.4, 8);
      G.fx.push({ type: 'blast', x: f.x, y: f.y, r1: f.r, life: 0.35, max: 0.35, color: '#ff4060' });
      burst(f.x, f.y, '#ff4060', 30, 300, 0.6, 5);
      shake(12, 0.35);
      Audio_.sfx('slam', { x: f.x }); addDecal(f.x, f.y, f.r * 0.8, pick(decalSprites.scorch), 12);
      for (const pl of G.players) if (!pl.downed && dist2(f.x, f.y, pl.x, pl.y) < f.r * f.r) hurtPlayer(f.dmg, pl);
    }
  }
  G.fx = G.fx.filter(f => f.life > 0);
  if (G.shake > 0) { G.shake -= dt; if (G.shake <= 0) G.shakeMag = 0; }
  if (G.flash > 0) G.flash -= dt;
  if (G.hurtFlash > 0) G.hurtFlash -= dt;
  if (G.lightFlash > 0) G.lightFlash -= dt * 2.5;
  if (G.redFlash > 0) G.redFlash -= dt;
  if (G.bannerT > 0) G.bannerT -= dt;
}

// ---------------------------------------------------------------- update
function update(dt) {
  G.time += dt;
  updateSpawning(dt);
  for (const p of G.players) { if (p.downed) continue; P = p; ATT = p; updatePlayer(dt); updateSpells(dt); }
  P = ME; ATT = null;
  updateProjectiles(dt);
  ATT = null;
  updateEnemies(dt);
  updatePickups(dt);
  updateFx(dt);
  updateDecals(dt);
  if (NET.mode === 'host') coopUpdate(dt);
}

// ---------------------------------------------------------------- rendering
let camX = 0, camY = 0;
function drawFloor() {
  if (!floorPattern) { makeFloor(); makeDecalSprites(); }
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(SCALE, SCALE);
  ctx.translate(-camX, -camY);
  const vw = W / SCALE, vh = H / SCALE;
  ctx.fillStyle = floorPattern;
  ctx.fillRect(camX - vw / 2 - 4, camY - vh / 2 - 4, vw + 8, vh + 8);
  // ancient etched rune circles scattered through the sanctuary
  const C = 760;
  for (let gx = Math.floor((camX - vw / 2 - 250) / C); gx <= Math.floor((camX + vw / 2 + 250) / C); gx++)
    for (let gy = Math.floor((camY - vh / 2 - 250) / C); gy <= Math.floor((camY + vh / 2 + 250) / C); gy++) {
      const h = hash2(gx, gy); if (h < 0.4) continue;
      const x = gx * C + 160 + frac(h * 5.3) * 400, y = gy * C + 160 + frac(h * 9.1) * 400, r = 130 + h * 70;
      ctx.globalAlpha = 0.85; ctx.drawImage(runeSprite, x - r, y - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(x, y, r * 1.1, '#5a2ca0', 0.05 + 0.035 * Math.sin(G.time * 1.3 + h * 20));
      ctx.globalCompositeOperation = 'source-over';
    }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function worldTransform(sx = 0, sy = 0) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.translate(W / 2 + sx, H / 2 + sy);
  ctx.scale(SCALE, SCALE);
  ctx.translate(-camX, -camY);
}

function drawGem(g) {
  const tier = g.v >= 10 ? 2 : g.v >= 4 ? 1 : 0;
  const col = ['#4fc3ff', '#7dff6a', '#ff5a7a'][tier];
  const s = [5, 6.5, 8][tier] + Math.min(4, g.v / 20);
  const bob = Math.sin(g.t) * 1.5;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(g.x, g.y + bob, s * 3, col, 0.55);
  ctx.globalCompositeOperation = 'source-over';
  ctx.save(); ctx.translate(g.x, g.y + bob); ctx.rotate(Math.PI / 4 + Math.sin(g.t * 0.5) * 0.2);
  ctx.fillStyle = col; ctx.fillRect(-s / 1.4, -s / 1.4, s * 1.4, s * 1.4);
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(-s / 1.4, -s / 1.4, s * 0.6, s * 0.6);
  ctx.restore();
}
function drawPickup(p) {
  const bob = Math.sin(p.t * 3) * 3;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(p.x, p.y + bob, p.big ? 34 : 24, p.type === 'heal' ? '#ff4a6a' : '#4aa8ff', 0.7);
  ctx.globalCompositeOperation = 'source-over';
  if (p.type === 'heal') {
    const s = p.big ? 1.4 : 1;
    ctx.fillStyle = '#f4f0ff'; ctx.beginPath(); ctx.arc(p.x, p.y + bob + 2, 9 * s, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff3a5a'; ctx.fillRect(p.x - 2.5 * s, p.y + bob - 5 * s, 5 * s, 14 * s); ctx.fillRect(p.x - 7 * s, p.y + bob - 0.5 * s, 14 * s, 5 * s);
    ctx.fillStyle = '#b08050'; ctx.fillRect(p.x - 3 * s, p.y + bob - 11 * s, 6 * s, 5 * s);
  } else {
    ctx.lineWidth = 5; ctx.strokeStyle = '#e0404a';
    ctx.beginPath(); ctx.arc(p.x, p.y + bob, 8, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = '#d0d8ff'; ctx.beginPath(); ctx.moveTo(p.x - 8, p.y + bob); ctx.lineTo(p.x - 8, p.y + bob + 5); ctx.moveTo(p.x + 8, p.y + bob); ctx.lineTo(p.x + 8, p.y + bob + 5); ctx.stroke();
  }
}

function drawEnemy(e) {
  const d = ENEMIES[e.type];
  ctx.save();
  ctx.translate(e.x, e.y);
  if (e.emerge > 0) { const em = 1 - e.emerge / 1.4; ctx.globalAlpha = Math.max(0.05, em); ctx.translate(0, (1 - em) * 30); ctx.scale(0.55 + 0.45 * em, 0.55 + 0.45 * em); }
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, e.r * 0.85, e.r * 0.95, e.r * 0.35, 0, 0, TAU); ctx.fill();
  const flash = e.flash > 0;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = flash ? '#ffffff' : 'rgba(8,4,16,0.85)'; ctx.lineWidth = e.type === 'boss' ? 4 : 2.5;
  const frozen = e.frozen > 0;
  ctx.scale(e.facing, 1);
  const body = flash ? '#ffffff' : frozen ? '#a8e6ff' : d.color;
  const dark = flash ? '#ffffff' : d.dark;
  switch (e.type) {
    case 'slime': {
      const sq = 1 + Math.sin(e.t * 6) * 0.08;
      ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 2, e.r * sq * 1.1, e.r / sq, 0, Math.PI, TAU); ctx.lineTo(e.r * sq * 1.1, 6); ctx.quadraticCurveTo(0, 12, -e.r * sq * 1.1, 6); ctx.closePath(); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.ellipse(-5, -5, 4, 2.5, -0.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#10200a'; ctx.beginPath(); ctx.arc(5, -2, 2.4, 0, TAU); ctx.arc(-2, -2, 2.4, 0, TAU); ctx.fill();
      break;
    }
    case 'imp': {
      ctx.fillStyle = dark; // wings
      ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(-20, -14 + Math.sin(e.t * 12) * 4); ctx.lineTo(-14, 2); ctx.closePath(); { ctx.stroke(); ctx.fill(); }
      ctx.beginPath(); ctx.moveTo(4, -6); ctx.lineTo(16, -16 + Math.sin(e.t * 12) * 4); ctx.lineTo(14, 0); ctx.closePath(); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = body; ctx.beginPath(); ctx.arc(0, 0, e.r, 0, TAU); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = dark; ctx.beginPath(); ctx.moveTo(-8, -10); ctx.lineTo(-12, -20); ctx.lineTo(-3, -12); ctx.moveTo(8, -10); ctx.lineTo(12, -20); ctx.lineTo(3, -12); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.arc(5, -2, 2.5, 0, TAU); ctx.arc(-2, -2, 2.5, 0, TAU); ctx.fill();
      break;
    }
    case 'bat': {
      const flap = Math.sin(e.t * 18) * 8;
      ctx.fillStyle = dark;
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(-14, -12 - flap, -24, -4 - flap); ctx.lineTo(-16, 4); ctx.quadraticCurveTo(-12, 0, -4, 4); { ctx.stroke(); ctx.fill(); }
      ctx.beginPath(); ctx.moveTo(4, 0); ctx.quadraticCurveTo(14, -12 - flap, 24, -4 - flap); ctx.lineTo(16, 4); ctx.quadraticCurveTo(12, 0, 4, 4); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 0, 8, 10, 0, 0, TAU); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = '#ff3a6a'; ctx.beginPath(); ctx.arc(3, -3, 1.8, 0, TAU); ctx.arc(-3, -3, 1.8, 0, TAU); ctx.fill();
      break;
    }
    case 'archer': {
      ctx.fillStyle = flash ? '#fff' : '#4a4258'; ctx.fillRect(-9, -2, 18, 18); // cloak
      ctx.fillStyle = body; ctx.beginPath(); ctx.arc(0, -8, 9, 0, TAU); { ctx.stroke(); ctx.fill(); } // skull
      ctx.fillStyle = dark; ctx.fillRect(-6, -2, 12, 5);
      ctx.fillStyle = '#101018'; ctx.beginPath(); ctx.arc(4, -9, 2.6, 0, TAU); ctx.arc(-3, -9, 2.6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff5a3a'; ctx.beginPath(); ctx.arc(4, -9, 1.2, 0, TAU); ctx.arc(-3, -9, 1.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#a0784a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(12, 2, 12, -1.2, 1.2); ctx.stroke();
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(12 + Math.cos(-1.2) * 12, 2 + Math.sin(-1.2) * 12); ctx.lineTo(12 + Math.cos(1.2) * 12, 2 + Math.sin(1.2) * 12); ctx.stroke();
      break;
    }
    case 'spitter': {
      ctx.globalCompositeOperation = flash ? 'source-over' : 'source-over';
      ctx.fillStyle = body; ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, rr = e.r * (1 + 0.12 * Math.sin(e.t * 5 + i)); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(0, 0, e.r * 0.55, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e0a0ff'; ctx.beginPath(); ctx.arc(2, -1, 4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1a0520'; ctx.beginPath(); ctx.arc(3, -1, 2, 0, TAU); ctx.fill();
      break;
    }
    case 'golem': {
      const st = Math.sin(e.t * 4) * 2;
      ctx.fillStyle = dark; ctx.fillRect(-26, -4 + st, 12, 22); ctx.fillRect(14, -4 - st, 12, 22); // arms
      ctx.fillStyle = body; rr(ctx, -20, -22, 40, 40, 8); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = dark; rr(ctx, -12, 16, 10, 12, 3); ctx.fill(); rr(ctx, 2, 16, 10, 12, 3); ctx.fill();
      ctx.fillStyle = flash ? '#fff' : '#a0a6b4'; rr(ctx, -11, -34, 22, 16, 4); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = '#6fffe0'; ctx.fillRect(-7, -29, 5, 3); ctx.fillRect(3, -29, 5, 3);
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(-2, 0); ctx.lineTo(-8, 10); ctx.moveTo(8, -14); ctx.lineTo(12, -2); ctx.stroke();
      break;
    }
    case 'boss': {
      const pulse = 1 + Math.sin(e.t * 3) * 0.03;
      ctx.scale(pulse, pulse);
      ctx.globalCompositeOperation = 'lighter'; drawGlow(0, 0, e.r * 2, '#ff2040', 0.35); ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = dark; // horns
      ctx.beginPath(); ctx.moveTo(-30, -34); ctx.quadraticCurveTo(-60, -60, -50, -84); ctx.quadraticCurveTo(-40, -56, -18, -44); { ctx.stroke(); ctx.fill(); }
      ctx.beginPath(); ctx.moveTo(30, -34); ctx.quadraticCurveTo(60, -60, 50, -84); ctx.quadraticCurveTo(40, -56, 18, -44); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = dark; ctx.beginPath(); ctx.moveTo(-40, 0); ctx.lineTo(-80, -30 + Math.sin(e.t * 3) * 8); ctx.lineTo(-70, 30); ctx.closePath(); { ctx.stroke(); ctx.fill(); } // cape/wings
      ctx.beginPath(); ctx.moveTo(40, 0); ctx.lineTo(80, -30 + Math.sin(e.t * 3) * 8); ctx.lineTo(70, 30); ctx.closePath(); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 6, 46, 50, 0, 0, TAU); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = flash ? '#fff' : '#6a1428'; ctx.beginPath(); ctx.ellipse(0, 16, 26, 30, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = flash ? '#fff' : '#e0506a'; ctx.beginPath(); ctx.arc(0, -34, 24, 0, TAU); { ctx.stroke(); ctx.fill(); }
      ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.arc(9, -36, 4, 0, TAU); ctx.arc(-9, -36, 4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#200'; ctx.beginPath(); ctx.arc(9, -36, 1.8, 0, TAU); ctx.arc(-9, -36, 1.8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 6 - 2, -24); ctx.lineTo(i * 6, -18); ctx.lineTo(i * 6 + 2, -24); ctx.fill(); }
      break;
    }
  }
  if (e.slow > 0 && !frozen) { ctx.fillStyle = 'rgba(120,210,255,0.25)'; ctx.beginPath(); ctx.arc(0, 0, e.r + 2, 0, TAU); ctx.fill(); }
  if (frozen) { // icy tint + small crystals, keeps the monster readable
    ctx.fillStyle = 'rgba(140,215,255,0.28)'; ctx.beginPath(); ctx.arc(0, 0, e.r + 2, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(225,248,255,0.9)';
    for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.5, cx = Math.cos(a) * (e.r + 3), cy = Math.sin(a) * (e.r + 3) + e.r * 0.3; ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + 3, cy + 3); ctx.lineTo(cx - 3, cy + 3); ctx.closePath(); ctx.fill(); }
  }
  ctx.restore();
  // hp bars for tougher enemies
  if ((e.type === 'golem' || e.type === 'boss' || e.hp < e.maxHp) && e.type !== 'boss') {
    const w = e.r * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 12, w, 4);
    ctx.fillStyle = '#ff4d6d'; ctx.fillRect(e.x - w / 2, e.y - e.r - 12, w * clamp(e.hp / e.maxHp, 0, 1), 4);
  }
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

function drawWizard(p = P) {
  const C = WIZ_PAL[p.pid] || WIZ_PAL.solo;
  const x = p.x, y = p.y;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(0, 18, 16, 6, 0, 0, TAU); ctx.fill();
  // aura
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(0, 0, 46 + Math.sin(G.time * 4) * 4, p.dashT > 0 ? '#ffffff' : C.aura, 0.45);
  ctx.globalCompositeOperation = 'source-over';
  if (p.invuln > 0 && Math.floor(G.time * 20) % 2 === 0 && G.state === 'playing') ctx.globalAlpha = 0.55;
  if (p.downed) { ctx.translate(0, 10); ctx.rotate(-1.2 * p.facing); ctx.globalAlpha = 0.85; }
  ctx.scale(p.facing, 1);
  const bob = p.moving ? Math.sin(p.walk) * 1.5 : Math.sin(G.time * 2) * 1;
  ctx.translate(0, bob);
  // robe
  const robe = ctx.createLinearGradient(0, -6, 0, 20);
  robe.addColorStop(0, C.robe1); robe.addColorStop(1, C.robe2);
  ctx.fillStyle = p.hurtT > 0 ? '#ff8090' : robe;
  ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(7, -6); ctx.lineTo(14, 19); ctx.quadraticCurveTo(0, 23, -14, 19); ctx.closePath(); ctx.fill();
  ctx.fillStyle = C.trim; ctx.fillRect(-13.2, 16, 26.4, 3); // gold hem
  ctx.fillStyle = C.dark; ctx.fillRect(-2, -4, 4, 22); // front seam
  // belt
  ctx.fillStyle = C.trim; ctx.fillRect(-8, 3, 16, 2.5);
  // arms
  ctx.fillStyle = C.hat; ctx.beginPath(); ctx.ellipse(8, 0, 5, 3.5, 0.4, 0, TAU); ctx.fill();
  // head
  ctx.fillStyle = '#f1c9a5'; ctx.beginPath(); ctx.arc(1, -12, 7, 0, TAU); ctx.fill();
  // beard
  ctx.fillStyle = '#e8e8f0'; ctx.beginPath(); ctx.moveTo(-4, -10); ctx.quadraticCurveTo(1, 4, 7, -9); ctx.quadraticCurveTo(2, -6, -4, -10); ctx.fill();
  ctx.fillStyle = '#20203a'; ctx.beginPath(); ctx.arc(4, -13, 1.2, 0, TAU); ctx.fill();
  // hat
  ctx.fillStyle = C.dark; ctx.beginPath(); ctx.ellipse(0, -17, 14, 4, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = C.hat; ctx.beginPath(); ctx.moveTo(-8, -18); ctx.quadraticCurveTo(-4, -30, 3, -40); ctx.quadraticCurveTo(4, -30, 9, -18); ctx.closePath(); ctx.fill();
  ctx.fillStyle = C.trim; ctx.fillRect(-8.5, -20.5, 17, 3);
  ctx.fillStyle = '#ffe9a0'; ctx.beginPath(); ctx.arc(1, -27, 1.6, 0, TAU); ctx.fill();
  // staff
  ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(14, 18); ctx.lineTo(20, -26); ctx.stroke();
  ctx.restore();
  if (p.downed) { ctx.globalAlpha = 1; return; }
  // staff orb (not mirrored by alpha issues)
  const sx = x + p.facing * 20.5, sy = y - 30 + bob;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(sx, sy, 20, C.orb, 0.9);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff0c0'; ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawProjectiles() {
  ctx.globalCompositeOperation = 'lighter';
  for (const p of G.projs) {
    if (p.kind === 'fireball') {
      drawGlow(p.x, p.y, 26, '#ff6a1a', 0.9);
      ctx.fillStyle = '#fff2b0'; ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, TAU); ctx.fill();
    } else {
      const a = p.ang;
      drawGlow(p.x, p.y, 16, '#5ac8ff', 0.7);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
      ctx.fillStyle = '#dff6ff'; ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, 4); ctx.lineTo(-3, 0); ctx.lineTo(-6, -4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  for (const p of G.eprojs) {
    if (p.kind === 'arrow') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
      ctx.strokeStyle = '#e8e0c0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(8, 0); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(6, -3); ctx.lineTo(6, 3); ctx.fill();
      ctx.restore();
    } else {
      drawGlow(p.x, p.y, 18, '#a040ff', 0.9);
      ctx.fillStyle = '#f0c0ff'; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, TAU); ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawFxUnder() {
  for (const f of G.fx) if (f.type === 'bossCrack') {
    const a = clamp(f.life / f.max, 0, 1), k = 1 - a;
    if (!f.lines) { f.lines = []; for (let i = 0; i < 11; i++) { let x = 0, y = 0, an = i / 11 * TAU + rand(0.4); const pts = [[0, 0]]; for (let j = 0; j < 7; j++) { an += rand(-0.5, 0.5); x += Math.cos(an) * rand(18, 34); y += Math.sin(an) * rand(18, 34) * 0.7; pts.push([x, y]); } f.lines.push(pts); } }
    const grow = Math.min(1, k * 3), pulse = 0.6 + 0.4 * Math.sin(f.life * 14);
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(f.x, f.y, 180, '#ff1020', a * 0.6 * pulse);
    for (const [w, col] of [[7, 'rgba(255,20,30,' + 0.35 * a + ')'], [2.5, 'rgba(255,140,90,' + 0.9 * a * pulse + ')']]) {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath();
      for (const pts of f.lines) { const n = Math.max(1, Math.floor(pts.length * grow)); ctx.moveTo(f.x, f.y); for (let j = 1; j < n; j++) ctx.lineTo(f.x + pts[j][0], f.y + pts[j][1]); }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,40,50,' + a * 0.7 + ')'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(f.x, f.y, 40 + k * 260, (40 + k * 260) * 0.6, 0, 0, TAU); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
  for (const z of G.zones) {
    ctx.globalAlpha = clamp(z.life / z.max, 0, 1) * 0.5;
    ctx.fillStyle = '#ff5a1a'; ctx.beginPath(); ctx.ellipse(z.x, z.y, z.r, z.r * 0.7, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (const m of G.meteors) {
    const prog = 1 - m.t / m.total;
    ctx.strokeStyle = 'rgba(255,90,40,' + (0.4 + prog * 0.5) + ')'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(m.x, m.y, m.radius, m.radius * 0.75, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(255,80,30,' + (0.1 + prog * 0.25) + ')';
    ctx.beginPath(); ctx.ellipse(m.x, m.y, m.radius * prog, m.radius * 0.75 * prog, 0, 0, TAU); ctx.fill();
    // falling meteor
    const mx = m.x + (1 - prog) * 160, my = m.y - (1 - prog) * 420;
    ctx.globalCompositeOperation = 'lighter';
    const grd = ctx.createLinearGradient(mx, my, mx + 60, my - 160);
    grd.addColorStop(0, 'rgba(255,180,80,0.9)'); grd.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.strokeStyle = grd; ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + 60, my - 160); ctx.stroke();
    drawGlow(mx, my, 30, '#ff7a2a', 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#5a2a10'; ctx.beginPath(); ctx.arc(mx, my, 12, 0, TAU); ctx.fill();
  }
  for (const f of G.fx) if (f.type === 'slamWarn') {
    const prog = 1 - f.life / f.max;
    ctx.strokeStyle = 'rgba(255,60,90,0.9)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,40,70,' + (0.15 + prog * 0.3) + ')'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * prog, 0, TAU); ctx.fill();
  }
}

function drawFxOver() {
  ctx.globalCompositeOperation = 'lighter';
  for (const f of G.fx) {
    const prog = 1 - f.life / f.max;
    const a = 1 - prog;
    if (f.type === 'ring') {
      ctx.globalAlpha = a; ctx.strokeStyle = f.color; ctx.lineWidth = f.width * (1 - prog * 0.5);
      ctx.beginPath(); ctx.arc(f.x, f.y, lerp(f.r0, f.r1, prog), 0, TAU); ctx.stroke();
    } else if (f.type === 'blizzard') {
      const r = lerp(f.r0, f.r1, prog);
      ctx.globalAlpha = a * 0.35; ctx.fillStyle = '#6fd6ff'; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.fill();
      ctx.globalAlpha = a; ctx.strokeStyle = '#dff6ff'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#6fd6ff'; ctx.lineWidth = 18; ctx.globalAlpha = a * 0.5; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.stroke();
      // snowflakes on ring
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 12; i++) { const an = i / 12 * TAU + prog * 2; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(f.x + Math.cos(an) * r, f.y + Math.sin(an) * r, 3, 0, TAU); ctx.fill(); }
    } else if (f.type === 'gale') {
      const r = lerp(f.r0, f.r1, prog);
      ctx.globalAlpha = a * 0.8; ctx.strokeStyle = '#a8ffe0'; ctx.lineWidth = 6;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(f.x, f.y, Math.max(1, r - i * 14), prog * 3 + i * 2, prog * 3 + i * 2 + 4.5); ctx.stroke(); }
      ctx.globalAlpha = a * 0.2; ctx.fillStyle = '#a8ffe0'; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.fill();
    } else if (f.type === 'blast') {
      const r = f.r1 * (0.4 + prog * 0.7);
      ctx.globalAlpha = a;
      drawGlow(f.x, f.y, r * 1.3, f.color || '#ff8a2a', a);
      ctx.fillStyle = 'rgba(255,240,200,' + a * 0.6 + ')'; ctx.beginPath(); ctx.arc(f.x, f.y, r * 0.5, 0, TAU); ctx.fill();
    } else if (f.type === 'bolt') {
      ctx.globalAlpha = a;
      for (const [w, col] of [[(f.thick || 3) * 3, 'rgba(255,220,80,0.35)'], [f.thick || 3, '#fffbe0']]) {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < f.pts.length - 1; i++) {
          const A = f.pts[i], B = f.pts[i + 1];
          ctx.moveTo(A.x, A.y);
          const segs = f.type === 'bolt' && f.pts.length <= 12 && Math.hypot(B.x - A.x, B.y - A.y) > 60 ? 6 : 4;
          for (let k = 1; k < segs; k++) { const t = k / segs; ctx.lineTo(lerp(A.x, B.x, t) + rand(-7, 7), lerp(A.y, B.y, t) + rand(-7, 7)); }
          ctx.lineTo(B.x, B.y);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  // arcane orbs
  for (const P of G.players) if (P.spells.orbs && !P.downed && G.state !== 'title') {
    const s = SPELLS.orbs.stats(P.spells.orbs);
    for (let i = 0; i < s.count; i++) {
      const a = P.orbA + i / s.count * TAU;
      const ox = P.x + Math.cos(a) * s.radius, oy = P.y + Math.sin(a) * s.radius * 0.9;
      drawGlow(ox, oy, 26, '#9a5cff', 0.9);
      ctx.fillStyle = '#f0e0ff'; ctx.beginPath(); ctx.arc(ox, oy, 7, 0, TAU); ctx.fill();
    }
  }
  // particles
  for (const p of G.parts) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function drawTexts() {
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const t of G.texts) {
    const a = clamp(t.life / t.max * 1.5, 0, 1);
    ctx.globalAlpha = a;
    ctx.font = 'bold ' + t.size + 'px Georgia, "Times New Roman", serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}

function drawJoystick() {
  if (!joy.active) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalAlpha = 0.35; ctx.fillStyle = '#c9b3ff';
  ctx.beginPath(); ctx.arc(joy.ox, joy.oy, 56, 0, TAU); ctx.fill();
  ctx.globalAlpha = 0.7; ctx.strokeStyle = '#e6d6ff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.globalAlpha = 0.8; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(joy.ox + joy.dx * 56, joy.oy + joy.dy * 56, 24, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawBanner() {
  if (G.bannerT <= 0 || !G.banner || G.state === 'title') return;
  const t = G.bannerT;
  const a = clamp(Math.min(t / 0.5, (3.2 - t) / 0.3 + 0.2), 0, 1);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalAlpha = a;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const y = H * 0.24;
  const grd = ctx.createLinearGradient(0, y - 40, 0, y + 40);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(0.5, 'rgba(10,5,20,0.6)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grd; ctx.fillRect(0, y - 50, W, 100);
  ctx.font = 'bold ' + Math.round(clamp(W / 16, 30, 56)) + 'px Georgia, "Times New Roman", serif';
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(G.banner, W / 2, y);
  ctx.fillStyle = G.bannerBoss ? '#ff5c7a' : '#ffd86b'; ctx.fillText(G.banner, W / 2, y);
  if (G.bannerSub) { ctx.font = 'italic ' + Math.round(clamp(W / 40, 14, 20)) + 'px Georgia, "Times New Roman", serif'; ctx.fillStyle = '#e6d6ff'; ctx.fillText(G.bannerSub, W / 2, y + 38); }
  ctx.globalAlpha = 1;
}

function drawBossBar() {
  const b = G.enemies.find(e => e.type === 'boss');
  if (!b) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const w = Math.min(560, W * 0.84), x = (W - w) / 2, y = (W < 700 ? 104 : 96) + (NET.mode ? 36 : 0), h = 14;
  const em = b.emerge > 0 ? 1 - b.emerge / 1.4 : 1;
  ctx.globalAlpha = em;
  // ornate frame
  ctx.fillStyle = 'rgba(6,3,4,0.85)'; rr(ctx, x - 8, y - 5, w + 16, h + 10, 4); ctx.fill();
  ctx.strokeStyle = '#8a6a32'; ctx.lineWidth = 1.5; rr(ctx, x - 8, y - 5, w + 16, h + 10, 4); ctx.stroke();
  ctx.strokeStyle = 'rgba(201,162,90,0.35)'; ctx.lineWidth = 1; rr(ctx, x - 4, y - 2, w + 8, h + 4, 2); ctx.stroke();
  for (const sx of [x - 14, x + w + 14]) { ctx.fillStyle = '#c9a25a'; ctx.beginPath(); ctx.moveTo(sx, y + h / 2 - 9); ctx.lineTo(sx + 7, y + h / 2); ctx.lineTo(sx, y + h / 2 + 9); ctx.lineTo(sx - 7, y + h / 2); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#5a0010'; ctx.beginPath(); ctx.arc(sx, y + h / 2, 3, 0, TAU); ctx.fill(); }
  ctx.fillStyle = '#1a0306'; ctx.fillRect(x, y, w, h);
  const frac_ = clamp(b.hp / b.maxHp, 0, 1);
  if (b.lagHp === undefined || b.lagHp < frac_) b.lagHp = frac_;
  b.lagHp = Math.max(frac_, b.lagHp - 0.004);
  ctx.fillStyle = 'rgba(255,200,170,0.5)'; ctx.fillRect(x, y, w * b.lagHp, h);
  const grd = ctx.createLinearGradient(0, y, 0, y + h); grd.addColorStop(0, '#ff4a5a'); grd.addColorStop(0.45, '#b0101f'); grd.addColorStop(1, '#4a0008');
  ctx.fillStyle = grd; ctx.fillRect(x, y, w * frac_, h);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x, y + 1, w * frac_, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 1; i < 10; i++) ctx.fillRect(x + w * i / 10, y, 1, h);
  ctx.font = 'bold ' + (W < 700 ? 14 : 16) + 'px Georgia, "Times New Roman", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  const name = (b.name || 'Boss').toUpperCase().split('').join(String.fromCharCode(8202));
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.strokeText(name, W / 2, y - 8);
  ctx.fillStyle = '#e8c27a'; ctx.fillText(name, W / 2, y - 8);
  ctx.globalAlpha = 1;
}

let titleT = 0;
function render(dt) {
  camX = P.x; camY = P.y;
  if (G.state === 'title') { titleT += dt; camX = Math.cos(titleT * 0.08) * 260; camY = Math.sin(titleT * 0.08) * 260; }
  let sx = 0, sy = 0;
  if (G.shake > 0) { const m = G.shakeMag * clamp(G.shake / 0.2, 0, 1); sx = rand(-m, m); sy = rand(-m, m); }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#050307'; ctx.fillRect(0, 0, W, H);
  drawFloor();
  worldTransform(sx, sy);
  drawDecals();
  const inGame = G.state !== 'title';
  if (inGame) drawFxUnder();
  const brz = braziersInView();
  for (const b of brz) drawBrazierBase(b);
  if (inGame) {
    const list = G.enemies.slice().sort((a, b) => a.y - b.y);
    for (const e of list) drawEnemy(e);
    if (G.players.length > 1) { for (const pl of G.players.slice().sort((a, b) => a.y - b.y)) drawWizard(pl); } else drawWizard(P);
  }
  // darkness + dynamic light pools
  renderLighting(collectLights(brz, inGame), sx, sy);
  const t = performance.now() / 1000;
  for (const b of brz) drawBrazierFlame(b, t);
  if (inGame) {
    for (const g of G.gems) drawGem(g);
    for (const p of G.pickups) drawPickup(p);
    drawProjectiles();
  } else updateFx(dt);
  drawFxOver();
  updateAmbient(dt);
  drawAmbient();
  drawPillar(dt);
  if (inGame) drawTexts();
  if (inGame && NET.mode && NET.started) drawCoopWorld();
  // screen-space overlays
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,0,5,0.78)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (inGame) {
    const low = P.hp / P.maxHp < 0.3 && G.state !== 'gameover' ? 0.35 + 0.25 * Math.sin(G.time * 5.5) : 0;
    const hurt = clamp(G.hurtFlash, 0, 0.35) * 2.2;
    const red = Math.max(low, hurt);
    if (red > 0.01) {
      const cg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.7);
      cg.addColorStop(0, 'rgba(120,0,10,0)'); cg.addColorStop(0.7, 'rgba(140,0,15,' + red * 0.35 + ')'); cg.addColorStop(1, 'rgba(160,0,20,' + red * 0.85 + ')');
      ctx.fillStyle = cg; ctx.fillRect(0, 0, W, H);
    }
    if (G.redFlash > 0) { ctx.fillStyle = 'rgba(150,0,20,' + G.redFlash * 0.5 + ')'; ctx.fillRect(0, 0, W, H); }
  }
  if (G.flash > 0) { ctx.fillStyle = 'rgba(255,240,220,' + (G.flash * 1.1) + ')'; ctx.fillRect(0, 0, W, H); }
  if (inGame) {
    drawBanner();
    drawBossBar();
    if (NET.mode && NET.started) drawTeamArrows();
    drawJoystick();
  }
}

// ---------------------------------------------------------------- HUD
const hud = { last: '' };
function updateHud() {
  if (G.state === 'title') return;
  $('hpbar').style.height = clamp(P.hp / P.maxHp * 100, 0, 100) + '%';
  $('hptext').textContent = Math.ceil(P.hp);
  $('orb').classList.toggle('low', P.hp / P.maxHp < 0.3);
  $('xpbar').style.width = clamp(P.xp / P.xpNext * 100, 0, 100) + '%';
  $('xptext').textContent = 'LV ' + P.level;
  $('wave').textContent = G.wave;
  $('time').textContent = fmtTime(G.time);
  $('kills').textContent = G.kills;
  const sig = Object.entries(P.spells).map(e => e.join(':')).join(',') + '|' + Object.entries(P.passives).map(e => e.join(':')).join(',');
  if (sig !== hud.last) {
    hud.last = sig;
    let html = '';
    for (const id in P.spells) { const s = SPELLS[id]; html += '<div class="spell" data-id="' + id + '" style="border-color:' + ELEMENTS[s.el].color + '" title="' + s.name + '">' + s.icon + '<div class="cd"></div><span class="lv">' + P.spells[id] + '</span></div>'; }
    for (const id in P.passives) { const s = PASSIVES[id]; html += '<div class="spell passive" style="border-color:' + ELEMENTS.passive.color + '" title="' + s.name + '">' + s.icon + '<span class="lv">' + P.passives[id] + '</span></div>'; }
    $('spells').innerHTML = html;
  }
  for (const el of $('spells').querySelectorAll('.spell[data-id]')) {
    const id = el.dataset.id, cd = el.querySelector('.cd');
    const max = P.timers[id + '_max'] || 1;
    cd.style.height = id === 'orbs' ? '0%' : clamp((P.timers[id] || 0) / max * 100, 0, 100) + '%';
    cd.style.top = 'auto'; cd.style.bottom = '0';
  }
  const dbtn = $('dashBtn');
  $('dashCd').style.height = clamp(P.dashCd / 3 * 100, 0, 100) + '%';
  dbtn.style.opacity = P.dashCd > 0 ? '0.6' : '';
  updateParty();
}

// ---------------------------------------------------------------- level up
function buildPool() {
  const pool = [];
  for (const id in SPELLS) {
    const lv = P.spells[id] || 0;
    if (lv === 0) {
      if (Object.keys(P.spells).length >= 6) continue; // max 6 spells
      pool.push({ kind: 'spell', id, lv: 0 });
    } else if (lv < MAX_LV) pool.push({ kind: 'spell', id, lv });
  }
  for (const id in PASSIVES) {
    const lv = P.passives[id] || 0;
    if (lv < PASSIVES[id].max) pool.push({ kind: 'passive', id, lv });
  }
  return pool;
}
function rollCards() {
  const pool = buildPool();
  const out = [];
  // weighted: slightly favour owned upgrades early? keep uniform but ensure new spells appear sometimes
  while (out.length < 3 && pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  if (!out.length) out.push({ kind: 'heal', id: 'heal', lv: 0 });
  return out;
}
function cardHtml(c, i) {
  let el, icon, name, lvl, desc, next, isNew = false;
  if (c.kind === 'spell') {
    const s = SPELLS[c.id]; el = ELEMENTS[s.el]; icon = s.icon; name = s.name; desc = s.desc;
    isNew = c.lv === 0;
    lvl = isNew ? 'NEW' : 'Lv. ' + c.lv + ' → ' + (c.lv + 1);
    next = isNew ? 'Unlock this spell' : s.up;
  } else if (c.kind === 'passive') {
    const s = PASSIVES[c.id]; el = ELEMENTS.passive; icon = s.icon; name = s.name; desc = s.desc;
    isNew = c.lv === 0;
    lvl = isNew ? 'NEW · Lv. 1' : 'Lv. ' + c.lv + ' → ' + (c.lv + 1);
    next = s.fmt(c.lv + 1);
  } else {
    el = ELEMENTS.passive; icon = '💖'; name = 'Second Wind'; desc = 'Restore health.'; lvl = 'HEAL'; next = 'Heal 50% HP';
  }
  return '<button class="card" data-i="' + i + '" style="--c:' + el.color + '">' +
    '<span class="key">' + (i + 1) + '</span>' +
    '<span class="badge">' + el.name + '</span>' +
    '<div class="icon">' + icon + '</div>' +
    '<div class="name">' + name + '</div>' +
    '<div class="lvl' + (isNew ? ' new' : '') + '">' + lvl + '</div>' +
    '<div class="desc">' + desc + '</div>' +
    '<div class="next">' + next + '</div></button>';
}
function openLevelUp() {
  if (G.pendingLevels <= 0) return;
  G.state = 'levelup';
  joy.active = false;
  G.cards = rollCards();
  $('luTitle').textContent = 'LEVEL ' + P.level + '!';
  $('cards').innerHTML = G.cards.map(cardHtml).join('');
  $('levelup').classList.remove('hidden');
  Audio_.sfx('levelup');
  G.pillars.push({ t: 0, max: 1.8, pid: P.pid });
  ring(P.x, P.y, 10, 120, '#ffe9a0', 0.6, 4);
  G.levelOpenedAt = performance.now();
  $('cards').querySelectorAll('.card').forEach(btn => {
    btn.addEventListener('click', ev => { ev.stopPropagation(); chooseCard(+btn.dataset.i); });
  });
}
function chooseCard(i) {
  if (NET.mode) { coopChoose(i); return; }
  if (G.state !== 'levelup' || !G.cards[i]) return;
  if (performance.now() - G.levelOpenedAt < 150) return; // avoid accidental double taps
  const c = G.cards[i];
  if (c.kind === 'spell') {
    const wasNew = !P.spells[c.id];
    P.spells[c.id] = (P.spells[c.id] || 0) + 1;
    if (wasNew) P.timers[c.id] = 0.2;
  } else if (c.kind === 'passive') {
    P.passives[c.id] = (P.passives[c.id] || 0) + 1;
    if (c.id === 'vitality') { P.maxHp += 20; P.hp = Math.min(P.maxHp, P.hp + 20 + P.maxHp * 0.1); }
  } else P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.5);
  Audio_.sfx('choose');
  G.pendingLevels--;
  $('levelup').classList.add('hidden');
  G.cards = [];
  G.state = 'playing';
  hud.last = '';
  if (G.pendingLevels > 0) openLevelUp();
}

// ---------------------------------------------------------------- flow
function showOnly(id) {
  for (const s of ['title', 'levelup', 'pause', 'gameover', 'coop']) $(s).classList.toggle('hidden', s !== id);
}
function startGame() {
  if (NET.mode) NET.leave(true);
  Audio_.init();
  resetGame();
  $('luSub').textContent = 'Choose your power';
  G.state = 'playing';
  showOnly(null);
  $('hud').classList.remove('hidden');
  $('dashBtn').classList.remove('hidden');
  hud.last = '';
  lastTime = performance.now();
}
function togglePause() {
  if (NET.mode) { if (G.state === 'playing') coopMenu(); return; }
  if (G.state === 'playing') {
    $('pauseTitle').textContent = 'PAUSED'; $('quitBtn').textContent = 'Quit to Title'; $('pauseNote').classList.add('hidden');
    G.state = 'paused'; joy.active = false;
    let html = '';
    for (const id in P.spells) html += '<span style="--c:' + ELEMENTS[SPELLS[id].el].color + '">' + SPELLS[id].icon + ' ' + SPELLS[id].name + ' Lv.' + P.spells[id] + '</span>';
    for (const id in P.passives) html += '<span style="--c:' + ELEMENTS.passive.color + '">' + PASSIVES[id].icon + ' ' + PASSIVES[id].name + ' Lv.' + P.passives[id] + '</span>';
    $('ownedList').innerHTML = html;
    showOnly('pause');
  } else if (G.state === 'paused') {
    G.state = 'playing'; showOnly(null); lastTime = performance.now();
  }
}
function toTitle() {
  if (NET.mode) NET.leave(true);
  $('party').classList.add('hidden'); $('pause').classList.add('hidden');
  G.state = 'title'; showOnly('title');
  $('hud').classList.add('hidden'); $('dashBtn').classList.add('hidden');
  updateBestLine();
}
function gameOver() {
  if (G.state === 'gameover') return;
  G.state = 'gameover';
  joy.active = false;
  if (G.coopCards) hideCoopCards();
  $('pause').classList.add('hidden');
  Audio_.sfx('gameover');
  shake(14, 0.5);
  burst(ME.x, ME.y, '#b98cff', 50, 260, 1, 4);
  const stats = { wave: G.wave, level: NET.mode ? G.team.level : P.level, kills: G.kills, time: G.time, players: NET.mode ? G.players.map(p => ({ pid: p.pid, name: p.name, kills: p.kills || 0 })) : null };
  if (NET.mode === 'host') NET.broadcast({ t: 'over', stats });
  stats.newBest = saveBest(stats);
  setTimeout(() => { if (G.state === 'gameover') showGameOver(stats); }, 700);
}
function updateBestLine() { $('bestLine').textContent = 'Best Wave: ' + G.best.wave + ' · Best Kills: ' + G.best.kills; }
updateBestLine();

function updateMuteBtn() { $('muteBtn').textContent = Audio_.muted ? '🔇' : '🔊'; $('musicBtn').classList.toggle('off', !Audio_.musicOn); }
updateMuteBtn();

// ---------------------------------------------------------------- input
window.addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  const coopOpen = !$('coop').classList.contains('hidden');
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (G.coopCards) { const m2 = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }; if (e.code in m2) { chooseCard(m2[e.code]); return; } }
  if (G.state === 'levelup') {
    const map = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };
    if (e.code in map) chooseCard(map[e.code]);
    return;
  }
  if (e.code === 'Space') {
    if (G.state === 'title') { if (!coopOpen) startGame(); }
    else if (G.state === 'gameover' && !$('gameover').classList.contains('hidden')) { if (!NET.mode) startGame(); }
    else tryDash();
  }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'Enter' && G.state === 'title' && !coopOpen) startGame();
  if (e.code === 'KeyM') { Audio_.setMuted(!Audio_.muted); updateMuteBtn(); }
  if (e.code === 'KeyN') { Audio_.setMusic(!Audio_.musicOn); updateMuteBtn(); }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (G.state === 'playing' && !NET.mode) togglePause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'playing' && !NET.mode) togglePause(); });

// floating joystick
canvas.addEventListener('pointerdown', e => {
  if (G.state !== 'playing') return;
  if (joy.active) return;
  joy.active = true; joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.dx = 0; joy.dy = 0;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
});
canvas.addEventListener('pointermove', e => {
  if (!joy.active || e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const l = Math.hypot(dx, dy), max = 56;
  if (l > max) { // drag base along
    joy.ox += dx * (1 - max / l); joy.oy += dy * (1 - max / l);
    dx *= max / l; dy *= max / l;
  }
  joy.dx = dx / max; joy.dy = dy / max;
  if (l < 6) { joy.dx = 0; joy.dy = 0; }
});
const endJoy = e => { if (joy.active && e.pointerId === joy.id) { joy.active = false; joy.id = null; joy.dx = 0; joy.dy = 0; } };
canvas.addEventListener('pointerup', endJoy);
canvas.addEventListener('pointercancel', endJoy);
canvas.addEventListener('lostpointercapture', endJoy);
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => e.preventDefault());

$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', () => { if (NET.mode) NET.again(); else startGame(); });
$('menuBtn').addEventListener('click', toTitle);
$('quitBtn').addEventListener('click', toTitle);
$('resumeBtn').addEventListener('click', togglePause);
$('pauseBtn').addEventListener('click', e => { e.stopPropagation(); togglePause(); });
$('muteBtn').addEventListener('click', e => { e.stopPropagation(); Audio_.init(); Audio_.setMuted(!Audio_.muted); updateMuteBtn(); });
$('musicBtn').addEventListener('click', e => { e.stopPropagation(); Audio_.init(); Audio_.setMusic(!Audio_.musicOn); updateMuteBtn(); });
$('dashBtn').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); tryDash(); });

// ---------------------------------------------------------------- online co-op (PeerJS WebRTC, host-authoritative)
const WIZ_PAL = {
  solo: { robe1: '#5a3cc8', robe2: '#251460', trim: '#d8b04a', dark: '#3a2488', hat: '#4a30a8', aura: '#7a4cff', orb: '#ffb060', tag: '#c9a6ff' },
  0: { robe1: '#b0182c', robe2: '#3e050e', trim: '#f0c050', dark: '#5a0a14', hat: '#8a1020', aura: '#ff3048', orb: '#ffc050', tag: '#ff6a78' },
  1: { robe1: '#2058d0', robe2: '#0a1a58', trim: '#5fe0ff', dark: '#0e2a70', hat: '#1a44a8', aura: '#40a8ff', orb: '#8ff0ff', tag: '#6fd0ff' },
  2: { robe1: '#15985a', robe2: '#043a22', trim: '#8fffc8', dark: '#0a4a2c', hat: '#107a48', aura: '#30e090', orb: '#b0ffd8', tag: '#5fe8a0' },
  3: { robe1: '#7a3cc8', robe2: '#260c58', trim: '#e0b8ff', dark: '#3a1878', hat: '#5e2aa8', aura: '#b070ff', orb: '#f0d0ff', tag: '#c79cff' },
};
const PNAMES = ['Crimson', 'Sapphire', 'Emerald', 'Amethyst'];
const ETYPES = ['slime', 'imp', 'bat', 'archer', 'spitter', 'golem', 'boss'];
const REVIVE_R = 70, REVIVE_TIME = 3;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SPAWN_OFFS = [[0, 0], [60, 10], [-60, 10], [0, 60]];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanName = n => String(n || '').replace(/[<>&"'\u0000-\u001f]/g, '').trim().slice(0, 12);
function genCode() { let s = ''; for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return s; }
function myName() { const n = cleanName($('coopName').value); try { localStorage.setItem('es_name', n); } catch (e) {} return n; }

function makePlayer(pid, name) {
  const o = SPAWN_OFFS[pid] || [0, 0];
  return {
    pid, name: name || PNAMES[pid] || 'Wizard', x: o[0], y: o[1], r: 16, hp: 100, maxHp: 100, level: 1, xp: 0, xpNext: xpForLevel(1),
    vx: 0, vy: 0, facing: 1, hurtT: 0, invuln: 1.5, walk: 0, moving: false, spells: { fireball: 1 }, passives: {}, timers: { fireball: 0.3 + pid * 0.15 },
    dashT: 0, dashCd: 0, dashDir: { x: 1, y: 0 }, orbA: pid * 0.8, kills: 0, downed: false, reviveT: 0, shield: 0, pending: 0, cards: null, cardSeq: 0, input: { dx: 0, dy: 0 },
  };
}
function alivePlayers() { return G.players.filter(p => !p.downed); }
function nearestPlayer(x, y) { let b = null, bd = Infinity; for (const p of G.players) { if (p.downed) continue; const d = dist2(x, y, p.x, p.y); if (d < bd) { bd = d; b = p; } } return b || G.players[0] || P; }
function hitPlayer(x, y, r) { for (const p of G.players) if (!p.downed && dist2(x, y, p.x, p.y) < (r + p.r - 2) * (r + p.r - 2)) return p; return null; }
function tagOwner() { for (const q of G.projs) if (!q.owner) q.owner = P; for (const m of G.meteors) if (!m.owner) m.owner = P; for (const f of G.fx) if (f.type === 'blizzard' && !f.owner) f.owner = P; }
function playerMove(p) {
  if (p === ME) return moveVector();
  const i = p.input || { dx: 0, dy: 0 }; let x = i.dx || 0, y = i.dy || 0; const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  return { x, y, l: Math.min(1, l) };
}
function doDash(p, m) {
  if (G.state !== 'playing' || p.dashCd > 0 || p.downed) return;
  if (m.l > 0.1) { const l = Math.hypot(m.x, m.y) || 1; p.dashDir = { x: m.x / l, y: m.y / l }; }
  else p.dashDir = { x: p.facing, y: 0 };
  p.dashT = 0.18; p.dashCd = 3.0;
  p.invuln = Math.max(p.invuln, 0.3);
  Audio_.sfx('dash', { x: p.x });
  ring(p.x, p.y, 8, 50, p.pid >= 0 ? (WIZ_PAL[p.pid] || WIZ_PAL.solo).tag : '#c9a6ff', 0.3, 3);
}
function tryDash() {
  if (NET.mode === 'guest') {
    if (G.state !== 'playing' || ME.downed || (ME.dashCdLocal || 0) > 0 || ME.dashCd > 0.1) return;
    const m = moveVector(); let dir = { x: ME.facing, y: 0 };
    if (m.l > 0.1) { const l = Math.hypot(m.x, m.y) || 1; dir = { x: m.x / l, y: m.y / l }; }
    ME.dashT = 0.18; ME.dashDir = dir; ME.dashCdLocal = 3;
    NET.send({ t: 'dash', dx: dir.x, dy: dir.y });
    return;
  }
  doDash(ME, moveVector());
}
function coopGainXp(v) {
  const T = G.team; T.xp += v;
  while (T.xp >= T.xpNext) {
    T.xp -= T.xpNext; T.level++; T.xpNext = xpForLevel(T.level);
    for (const p of G.players) p.pending = (p.pending || 0) + 1;
    Audio_.sfx('levelup');
  }
  for (const p of G.players) { p.level = T.level; p.xp = T.xp; p.xpNext = T.xpNext; }
}
function downPlayer(p) {
  p.downed = true; p.hp = 0; p.reviveT = 0; p.dashT = 0;
  burst(p.x, p.y, '#ff3040', 30, 200, 0.8, 4);
  floatText(p.x, p.y - 46, p.name + ' is DOWN!', '#ff5c7a', 18, true);
  Audio_.sfx('slam', { x: p.x });
}
function revivePlayer(p) {
  p.downed = false; p.hp = Math.ceil(p.maxHp * 0.5); p.reviveT = 0; p.invuln = 2;
  ring(p.x, p.y, 10, 150, '#ffd86b', 0.6, 5);
  burst(p.x, p.y, '#ffe9a0', 34, 220, 0.8, 4);
  G.fx.push({ type: 'blast', x: p.x, y: p.y, r1: 90, life: 0.4, max: 0.4, color: '#ffd060' });
  floatText(p.x, p.y - 46, 'REVIVED!', '#ffd86b', 20, true);
  Audio_.sfx('heal', { x: p.x }); Audio_.sfx('choose', { x: p.x });
}
function coopUpdate(dt) {
  const alive = alivePlayers();
  for (const p of G.players) {
    if (p.shield > 0) p.shield -= dt;
    if (p.dashCd > 0 && p.downed) p.dashCd -= dt;
    if (p.pending > 0 && !p.cards) {
      const keep = P; P = p; p.cards = rollCards(); P = keep;
      p.cardSeq = (p.cardSeq || 0) + 1; p.shield = 10;
      G.pillars.push({ t: 0, max: 1.8, pid: p.pid }); NET.emit(['p', p.pid]);
      if (p === ME) showCoopCards(p.cards, p.cardSeq);
    }
    if (p.downed) {
      const helper = alive.some(q => dist2(q.x, q.y, p.x, p.y) < REVIVE_R * REVIVE_R);
      p.reviveT = helper ? p.reviveT + dt : Math.max(0, p.reviveT - dt * 0.5);
      if (p.reviveT >= REVIVE_TIME) revivePlayer(p);
    }
  }
  if (G.players.length && G.players.every(p => p.downed)) gameOver();
}
function applyCard(p, c) {
  if (!c) return;
  if (c.kind === 'spell') { const wasNew = !p.spells[c.id]; p.spells[c.id] = (p.spells[c.id] || 0) + 1; if (wasNew) p.timers[c.id] = 0.2; }
  else if (c.kind === 'passive') { p.passives[c.id] = (p.passives[c.id] || 0) + 1; if (c.id === 'vitality') { p.maxHp += 20; p.hp = Math.min(p.maxHp, p.hp + 20 + p.maxHp * 0.1); } }
  else p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.5);
}
function hostApplyPick(p, i, seq) {
  if (!p.cards || p.cardSeq !== seq || !p.cards[i]) return;
  applyCard(p, p.cards[i]);
  p.cards = null; p.pending = Math.max(0, p.pending - 1); p.shield = Math.min(p.shield, 1);
  hud.last = '';
}
function showCoopCards(cards, seq) {
  G.coopCards = { cards, seq, at: performance.now() }; G.lastShownSeq = seq;
  $('luTitle').textContent = 'LEVEL ' + G.team.level + '!';
  $('luSub').textContent = 'Choose your power · shielded while you choose';
  $('cards').innerHTML = cards.map(cardHtml).join('');
  $('levelup').classList.add('coopmode'); $('levelup').classList.remove('hidden');
  $('cards').querySelectorAll('.card').forEach(btn => btn.addEventListener('click', ev => { ev.stopPropagation(); chooseCard(+btn.dataset.i); }));
}
function hideCoopCards() { G.coopCards = null; $('levelup').classList.add('hidden'); $('levelup').classList.remove('coopmode'); }
function coopChoose(i) {
  const cc = G.coopCards; if (!cc || !cc.cards[i]) return;
  if (performance.now() - cc.at < 200) return;
  hideCoopCards(); Audio_.sfx('choose', { local: true });
  if (NET.mode === 'host') hostApplyPick(ME, i, cc.seq);
  else { NET.send({ t: 'pick', i, cs: cc.seq }); applyCard(ME, cc.cards[i]); hud.last = ''; }
}

// --- snapshots (host -> guests)
function serFx(f) {
  const o = {};
  for (const k in f) {
    const v = f[k];
    if (k === 'owner') o.op = v ? v.pid : null;
    else if (k === 'hit' || k === '_s' || k === 'lines' || k === 'done') continue;
    else o[k] = typeof v === 'number' ? Math.round(v * 100) / 100 : v;
  }
  return o;
}
function buildSnap() {
  const r = Math.round;
  for (const f of G.fx) if (!f._s) { f._s = 1; NET.emit(['f', serFx(f)]); }
  const boss = G.enemies.find(e => e.type === 'boss');
  return {
    t: 's', st: G.state, tm: +G.time.toFixed(2), wv: G.wave, kl: G.kills, lv: G.team.level, xp: G.team.xp, xn: G.team.xpNext,
    fl: [G.flash, G.redFlash, G.lightFlash].map(v => +Math.max(0, v).toFixed(2)),
    bn: G.bannerT > 0 ? [G.banner, G.bannerSub, G.bannerBoss ? 1 : 0, +G.bannerT.toFixed(2)] : null,
    bnm: boss ? boss.name : '',
    pl: G.players.map(p => ({ i: p.pid, n: p.name, x: r(p.x), y: r(p.y), h: Math.ceil(p.hp), m: p.maxHp, f: p.facing, d: p.downed ? 1 : 0, rv: +p.reviveT.toFixed(2), sh: +Math.max(0, p.shield).toFixed(1), da: p.dashT > 0 ? 1 : 0, mv: p.moving ? 1 : 0, iv: p.invuln > 0 ? 1 : 0, k: p.kills || 0, sp: p.spells, ps: p.passives, cd: p.cards || null, cs: p.cardSeq || 0, dc: +Math.max(0, p.dashCd).toFixed(2) })),
    en: G.enemies.map(e => [e.id, ETYPES.indexOf(e.type), r(e.x), r(e.y), Math.ceil(e.hp), Math.ceil(e.maxHp), (e.flash > 0 ? 1 : 0) | (e.frozen > 0 ? 2 : 0) | (e.slow > 0 ? 4 : 0) | (e.facing < 0 ? 8 : 0), e.emerge > 0 ? +e.emerge.toFixed(2) : 0]),
    pr: G.projs.map(p => [p.kind === 'fireball' ? 0 : 1, r(p.x), r(p.y), r(p.vx), r(p.vy)]),
    ep: G.eprojs.map(p => [p.kind === 'void' ? 1 : 0, r(p.x), r(p.y), r(p.vx), r(p.vy)]),
    gm: G.gems.slice(0, 300).map(g => [r(g.x), r(g.y), g.v]),
    pk: G.pickups.map(p => [p.type === 'heal' ? 0 : 1, r(p.x), r(p.y), p.big ? 1 : 0]),
    me: G.meteors.map(m => [r(m.x), r(m.y), +m.t.toFixed(2), m.total, r(m.radius)]),
    zn: G.zones.map(z => [r(z.x), r(z.y), r(z.r), +z.life.toFixed(2), z.max]),
    ev: NET.ev,
  };
}
function decalByKey(k) {
  if (!k) return null;
  if (k[0] === 'i') return ichorSprite(k.slice(1));
  const arr = { s: decalSprites.scorch, f: decalSprites.frost, c: decalSprites.crack }[k[0]];
  return arr ? arr[+k.slice(1)] : null;
}
function applyEvent(e) {
  switch (e[0]) {
    case 'b': burst(e[1], e[2], e[3], e[4], e[5], e[6], e[7]); break;
    case 't': floatText(e[1], e[2], e[3], e[4], e[5], !!e[6]); break;
    case 'k': shake(e[1], e[2], true); break;
    case 's': Audio_.sfx(e[1], { x: e[2], mat: e[3], kind: e[3], jumps: e[3] }); break;
    case 'd': { const sp = decalByKey(e[4]); if (sp) addDecal(e[1], e[2], e[3], sp, e[5]); break; }
    case 'f': { const f = Object.assign({}, e[1]); if (f.op != null) f.owner = G.players.find(p => p.pid === f.op) || null; delete f.op; f.hit = new Set(); G.fx.push(f); break; }
    case 'p': G.pillars.push({ t: 0, max: 1.8, pid: e[1] }); break;
  }
}
function applySnapshot(s) {
  if (!NET.started || G.state !== 'playing') return;
  G.time = s.tm; G.wave = s.wv; G.kills = s.kl; G.team.level = s.lv;
  if (s.bn) { G.banner = s.bn[0]; G.bannerSub = s.bn[1]; G.bannerBoss = !!s.bn[2]; G.bannerT = s.bn[3]; }
  G.flash = Math.max(G.flash, s.fl[0]); G.redFlash = Math.max(G.redFlash, s.fl[1]); G.lightFlash = Math.max(G.lightFlash, s.fl[2]);
  const seen = new Set();
  for (const q of s.pl) {
    seen.add(q.i);
    let p = G.players.find(o => o.pid === q.i);
    if (!p) { p = makePlayer(q.i, q.n); p.x = q.x; p.y = q.y; G.players.push(p); }
    p.name = q.n; p.tx = q.x; p.ty = q.y;
    if (p === ME) {
      if (q.h < p.hp - 0.5 && !q.d) { G.hurtFlash = 0.35; shake(6, 0.2, true); Audio_.sfx('hurt', { local: true }); }
      if (q.d && !p.downed) G.redFlash = 0.6;
      if (q.cd && q.cs !== G.lastShownSeq) showCoopCards(q.cd, q.cs);
      if (!q.cd && G.coopCards) hideCoopCards();
    } else { p.facing = q.f; p.moving_ = !!q.mv; p.dashT = q.da ? 0.1 : 0; }
    p.hp = q.h; p.maxHp = q.m; p.downed = !!q.d; p.reviveT = q.rv; p.shield = q.sh; p.invuln = q.iv ? 0.2 : 0;
    p.kills = q.k; p.spells = q.sp || {}; p.passives = q.ps || {}; p.dashCd = q.dc;
    p.level = s.lv; p.xp = s.xp; p.xpNext = s.xn;
  }
  G.players = G.players.filter(p => seen.has(p.pid) || p === ME);
  const map = G._emap || (G._emap = new Map()); const next = [];
  for (const a of s.en) {
    let e = map.get(a[0]); const type = ETYPES[a[1]] || 'slime';
    if (!e) { e = { id: a[0], type, r: ENEMIES[type].r, x: a[2], y: a[3], t: rand(TAU), flash: 0, frozen: 0, slow: 0, facing: 1 }; map.set(a[0], e); }
    e.tx = a[2]; e.ty = a[3]; e.hp = a[4]; e.maxHp = a[5];
    e.flash = a[6] & 1 ? 0.1 : 0; e.frozen = a[6] & 2 ? 1 : 0; e.slow = a[6] & 4 ? 0.3 : 0; e.facing = a[6] & 8 ? -1 : 1; e.emerge = a[7];
    if (type === 'boss') e.name = s.bnm;
    next.push(e);
  }
  if (map.size > next.length) { const ids = new Set(next.map(e => e.id)); for (const k of map.keys()) if (!ids.has(k)) map.delete(k); }
  G.enemies = next;
  G.projs = s.pr.map(a => ({ kind: a[0] ? 'frost' : 'fireball', x: a[1], y: a[2], vx: a[3], vy: a[4], ang: Math.atan2(a[4], a[3]) }));
  G.eprojs = s.ep.map(a => ({ kind: a[0] ? 'void' : 'arrow', x: a[1], y: a[2], vx: a[3], vy: a[4], r: a[0] ? 7 : 4, ang: Math.atan2(a[4], a[3]) }));
  G.gems = s.gm.map(a => ({ x: a[0], y: a[1], v: a[2], t: G.time * 4 + a[0] * 0.05 }));
  G.pickups = s.pk.map(a => ({ type: a[0] ? 'magnet' : 'heal', x: a[1], y: a[2], big: !!a[3], t: G.time }));
  G.meteors = s.me.map(a => ({ x: a[0], y: a[1], t: a[2], total: a[3], radius: a[4] }));
  G.zones = s.zn.map(a => ({ x: a[0], y: a[1], r: a[2], life: a[3], max: a[4] }));
  for (const e of s.ev) { try { applyEvent(e); } catch (err) {} }
}
function guestUpdate(dt) {
  if (G.state !== 'playing') { updateFx(dt); return; }
  G.time += dt;
  const k = Math.min(1, dt * 12);
  for (const p of G.players) {
    if (p === ME || p.tx === undefined) continue;
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
    p.moving = p.moving_ || Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y) > 2;
    if (p.moving) p.walk += dt * 10;
    p.orbA = (p.orbA || 0) + dt * 2.6;
  }
  // own wizard: client-side prediction + soft reconciliation toward the host's authoritative position
  const m = moveVector();
  if (!ME.downed) {
    if (ME.dashT > 0) { ME.dashT -= dt; ME.x += ME.dashDir.x * 820 * dt; ME.y += ME.dashDir.y * 820 * dt; }
    else { const sp = pSpeed(); ME.x += m.x * sp * dt; ME.y += m.y * sp * dt; }
    ME.moving = m.l > 0.05;
    if (ME.moving) { ME.walk += dt * 10; if (Math.abs(m.x) > 0.1) ME.facing = m.x < 0 ? -1 : 1; }
  } else ME.moving = false;
  if (ME.tx !== undefined) {
    const ex = ME.tx - ME.x, ey = ME.ty - ME.y, err = Math.hypot(ex, ey);
    const kk = ME.downed ? Math.min(1, dt * 10) : err > 140 ? 0.25 : ME.moving ? Math.min(1, dt * 1.5) : Math.min(1, dt * 6);
    ME.x += ex * kk; ME.y += ey * kk;
  }
  ME.orbA = (ME.orbA || 0) + dt * 2.6;
  if (ME.dashCdLocal > 0) ME.dashCdLocal -= dt;
  if (ME.hurtT > 0) ME.hurtT -= dt;
  for (const e of G.enemies) { if (e.tx === undefined) continue; e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; e.t += dt; }
  for (const q of G.projs) {
    q.x += q.vx * dt; q.y += q.vy * dt;
    if (q.kind === 'fireball' && Math.random() < 0.8) G.parts.push({ x: q.x + rand(-4, 4), y: q.y + rand(-4, 4), vx: -q.vx * 0.1 + rand(-20, 20), vy: -q.vy * 0.1 + rand(-30, 10), life: 0.35, max: 0.35, color: pick(['#ff8a2a', '#ffd060', '#ff4a1a']), size: rand(2, 5), drag: 2 });
  }
  for (const q of G.eprojs) { q.x += q.vx * dt; q.y += q.vy * dt; }
  for (const g of G.gems) g.t += dt * 4;
  for (const p of G.pickups) p.t += dt;
  for (const m2 of G.meteors) m2.t = Math.max(0.001, m2.t - dt);
  for (const z of G.zones) z.life -= dt;
  updateFx(dt); updateDecals(dt);
}

// --- coop world overlays: revive rings, shields, name tags; screen-edge teammate arrows; party HUD
function drawCoopWorld() {
  const t = performance.now() / 1000;
  for (const p of G.players) {
    const C = WIZ_PAL[p.pid] || WIZ_PAL.solo;
    if (p.downed) {
      const pulse = 0.6 + 0.4 * Math.sin(t * 5);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(p.x, p.y + 6, REVIVE_R * 1.3, '#ffb030', 0.22 * pulse);
      ctx.strokeStyle = 'rgba(255,210,110,' + (0.45 + 0.4 * pulse) + ')'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -t * 30;
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 6, REVIVE_R, REVIVE_R * 0.62, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      if (p.reviveT > 0) { ctx.strokeStyle = '#fff2b0'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(p.x, p.y + 6, REVIVE_R, REVIVE_R * 0.62, 0, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(p.reviveT / REVIVE_TIME, 0, 1)); ctx.stroke(); }
      ctx.globalCompositeOperation = 'source-over';
    } else if (p.shield > 0) {
      const a = 0.3 + 0.15 * Math.sin(t * 8);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(p.x, p.y - 8, 46, '#ffc040', a);
      ctx.strokeStyle = 'rgba(255,225,140,' + (a + 0.35) + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y - 8, 33, 0, TAU); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    const ny = p.y - (p.downed ? 26 : 50);
    ctx.font = 'bold 13px Georgia, "Times New Roman", serif';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.strokeText(p.name, p.x, ny);
    ctx.fillStyle = C.tag; ctx.fillText(p.name, p.x, ny);
    if (p.downed) {
      ctx.font = 'bold 11px Georgia, "Times New Roman", serif';
      const msg = p.reviveT > 0.05 ? 'REVIVING ' + Math.floor(p.reviveT / REVIVE_TIME * 100) + '%' : 'DOWNED · stand in the ring';
      ctx.strokeText(msg, p.x, ny - 15); ctx.fillStyle = '#ffd86b'; ctx.fillText(msg, p.x, ny - 15);
    } else if (p !== ME) {
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(p.x - 19, ny + 1, 38, 5);
      ctx.fillStyle = '#d8203a'; ctx.fillRect(p.x - 18, ny + 2, 36 * clamp(p.hp / p.maxHp, 0, 1), 3);
    }
  }
}
function drawTeamArrows() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const t = performance.now() / 1000, m = 36, top = W < 700 ? 150 : 140;
  for (const p of G.players) {
    if (p === ME) continue;
    const px = (p.x - camX) * SCALE + W / 2, py = (p.y - camY) * SCALE + H / 2;
    if (px > m && px < W - m && py > top && py < H - m) continue;
    const cx = W / 2, cy = (top + H - m) / 2, dx = px - cx, dy = py - cy;
    const hx = W / 2 - m, hy = (H - m - top) / 2;
    const k = Math.min(Math.abs(hx / (dx || 1e-6)), Math.abs(hy / (dy || 1e-6)));
    const ax = cx + dx * k, ay = cy + dy * k, ang = Math.atan2(dy, dx);
    const C = WIZ_PAL[p.pid] || WIZ_PAL.solo;
    const col = p.downed ? (Math.sin(t * 9) > 0 ? '#ff2a40' : '#ffd060') : C.tag;
    const s = p.downed ? 1.15 + 0.15 * Math.sin(t * 9) : 1;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.beginPath(); ctx.arc(-6, 0, 17, 0, TAU); ctx.fill();
    ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(-7, -12); ctx.lineTo(-2, 0); ctx.lineTo(-7, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    const lx = ax - Math.cos(ang) * 32, ly = ay - Math.sin(ang) * 30;
    ctx.font = 'bold 11px Georgia, "Times New Roman", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = (p.downed ? '✚ ' : '') + p.name.slice(0, 9);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.strokeText(label, lx, ly); ctx.fillStyle = col; ctx.fillText(label, lx, ly);
  }
}
function updateParty() {
  const el = $('party');
  if (!NET.mode || !NET.started || G.state === 'title') { if (!el.classList.contains('hidden')) el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const list = G.players.slice().sort((a, b) => a.pid - b.pid);
  const sig = list.map(p => p.pid + p.name + ':' + Math.ceil(p.hp) + '/' + p.maxHp + (p.downed ? 'd' + Math.round(p.reviveT * 10) : '') + (p.shield > 0 ? 's' : '')).join('|');
  if (sig === el._sig) return; el._sig = sig;
  el.innerHTML = list.map(p => {
    const C = WIZ_PAL[p.pid] || WIZ_PAL.solo, f = clamp(p.hp / p.maxHp, 0, 1) * 100;
    const st = p.downed ? (p.reviveT > 0.05 ? 'REVIVING ' + Math.floor(p.reviveT / REVIVE_TIME * 100) + '%' : 'DOWNED') : p.shield > 0 ? 'CHOOSING' : '';
    return '<div class="pchip' + (p.downed ? ' down' : '') + (p === ME ? ' me' : '') + '" style="--pc:' + C.tag + '"><div class="pn"><i></i>' + esc(p.name) + '</div><div class="ph"><b style="width:' + f.toFixed(0) + '%"></b></div>' + (st ? '<div class="pst">' + st + '</div>' : '') + '</div>';
  }).join('');
}
function enterPlay() {
  G.state = 'playing';
  showOnly(null);
  $('hud').classList.remove('hidden');
  $('dashBtn').classList.remove('hidden');
  $('luSub').textContent = 'Choose your power';
  hud.last = ''; $('party')._sig = '';
  lastTime = performance.now();
}
function saveBest(stats) {
  const newBest = stats.wave > G.best.wave || (stats.wave === G.best.wave && stats.kills > G.best.kills);
  G.best.wave = Math.max(G.best.wave, stats.wave);
  G.best.kills = Math.max(G.best.kills, stats.kills);
  try { localStorage.setItem('es_best_wave', G.best.wave); localStorage.setItem('es_best_kills', G.best.kills); } catch (e) {}
  return newBest;
}
function showGameOver(stats) {
  $('goStats').innerHTML =
    '<span>Wave</span><span>' + stats.wave + '</span>' +
    '<span>Level</span><span>' + stats.level + '</span>' +
    '<span>Kills</span><span>' + stats.kills + '</span>' +
    '<span>Time</span><span>' + fmtTime(stats.time) + '</span>' +
    '<span>Best Wave</span><span class="bestv">' + G.best.wave + (stats.newBest ? ' ★ NEW' : '') + '</span>';
  $('goParty').innerHTML = stats.players ? stats.players.map(p => '<div class="gop" style="--pc:' + (WIZ_PAL[p.pid] || WIZ_PAL.solo).tag + '"><i></i><span>' + esc(p.name) + '</span><b>' + p.kills + ' kills · Lv ' + stats.level + '</b></div>').join('') : '';
  $('goParty').classList.toggle('hidden', !stats.players);
  $('goTitle').textContent = stats.players ? 'THE PARTY HAS FALLEN' : 'YOU HAVE FALLEN';
  $('againBtn').textContent = NET.mode === 'host' ? 'RETURN TO LOBBY' : NET.mode === 'guest' ? 'BACK TO LOBBY' : 'RISE AGAIN';
  $('menuBtn').textContent = NET.mode ? 'Leave Co-op' : 'Title';
  showOnly('gameover');
}
function coopMenu() {
  const el = $('pause');
  if (el.classList.contains('hidden')) {
    let html = '';
    for (const id in P.spells) html += '<span style="--c:' + ELEMENTS[SPELLS[id].el].color + '">' + SPELLS[id].icon + ' ' + SPELLS[id].name + ' Lv.' + P.spells[id] + '</span>';
    $('ownedList').innerHTML = html;
    $('pauseTitle').textContent = 'CO-OP MENU'; $('resumeBtn').textContent = 'RESUME'; $('quitBtn').textContent = 'Leave Co-op';
    $('pauseNote').classList.remove('hidden');
    el.classList.remove('hidden');
  } else el.classList.add('hidden');
}

const NET_METHODS = {
  emit(e) { if (this.mode === 'host' && this.started && this.ev.length < 240) this.ev.push(e); },
  status(msg, err) { const s = $('coopStatus'); s.textContent = msg || ''; s.classList.toggle('err', !!err); },
  peerOpts() {
    const q = new URLSearchParams(location.search);
    const o = { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } };
    if (q.get('peerhost')) { o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 9000); o.path = q.get('peerpath') || '/'; o.secure = q.get('peersecure') === '1'; }
    return o;
  },
  makePeer(id) {
    const PC = window.Peer || (window.peerjs && window.peerjs.Peer);
    if (!PC) throw new Error('networking library failed to load');
    return id ? new PC(id, this.peerOpts()) : new PC(this.peerOpts());
  },
  errMsg(err) {
    const t = err && err.type;
    if (t === 'peer-unavailable') return 'Room not found or full.';
    if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Cannot reach the co-op server. Check your connection and try again.';
    if (t === 'browser-incompatible') return 'This browser does not support online co-op.';
    return 'Connection problem: ' + (t || (err && err.message) || 'unknown');
  },
  inviteLink() {
    const q = new URLSearchParams(location.search), out = new URLSearchParams();
    out.set('room', this.code);
    for (const k of ['peerhost', 'peerport', 'peerpath', 'peersecure']) if (q.get(k)) out.set(k, q.get(k));
    return location.origin + location.pathname + '?' + out.toString();
  },
  openScreen(code) {
    showOnly('coop');
    $('coopMenu').classList.remove('hidden'); $('coopLobby').classList.add('hidden');
    if (code) $('codeInput').value = code;
    $('coopBack').textContent = 'Back';
  },
  showLobby() {
    showOnly('coop');
    $('coopMenu').classList.add('hidden'); $('coopLobby').classList.remove('hidden');
    $('roomCode').textContent = this.code;
    $('inviteLink').textContent = this.inviteLink();
    $('startBtn').classList.toggle('hidden', this.mode !== 'host');
    $('waitHost').classList.toggle('hidden', this.mode === 'host');
    $('shareBtn').classList.toggle('hidden', !navigator.share);
    $('coopBack').textContent = 'Leave Room';
    this.renderLobby(this.lobbyList || this.lobby.map(l => ({ pid: l.pid, name: l.name })));
  },
  renderLobby(list) {
    this.lobbyList = list;
    let html = '';
    for (let i = 0; i < 4; i++) {
      const l = list.find(x => x.pid === i), C = WIZ_PAL[i];
      html += l ? '<div class="lslot" style="--pc:' + C.tag + '"><i></i><span>' + esc(l.name) + '</span><em>' + (i === 0 ? 'HOST' : PNAMES[i].toUpperCase()) + (i === this.myPid ? ' · YOU' : '') + '</em></div>'
        : '<div class="lslot empty"><i></i><span>Waiting for a wizard…</span></div>';
    }
    $('lobbyList').innerHTML = html;
    $('startBtn').textContent = 'START EXPEDITION (' + list.length + '/4)';
  },
  copyLink() {
    const link = this.inviteLink();
    const done = () => this.status('Invite link copied! Send it to your friends.');
    const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = link; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (e) { this.status('Copy failed. Share this link: ' + link, true); } };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(link).then(done, fallback); else fallback();
  },
  share() {
    const link = this.inviteLink();
    if (navigator.share) navigator.share({ title: 'Elemental Survivor · Co-op', text: 'Join my Elemental Survivor expedition! Room code ' + this.code, url: link }).catch(() => {});
    else this.copyLink();
  },
  hostRoom(tries = 0) {
    this.leave(true); Audio_.init();
    this.mode = 'host'; this.code = genCode(); this.name = myName() || PNAMES[0]; this.myPid = 0;
    this.status('Opening room…');
    let peer;
    try { peer = this.peer = this.makePeer('es-coop-' + this.code); } catch (e) { this.status('Co-op unavailable: ' + e.message, true); this.mode = null; return; }
    peer.on('open', () => {
      if (peer !== this.peer) return;
      this.lobby = [{ pid: 0, name: this.name, conn: null }]; this.lobbyList = null;
      this.showLobby(); this.status('Room open. Invite your party!');
    });
    peer.on('connection', conn => { if (peer === this.peer) this.onGuest(conn); });
    peer.on('error', err => {
      if (peer !== this.peer) return;
      if (err.type === 'unavailable-id' && tries < 4) { this.hostRoom(tries + 1); return; }
      if (err.type === 'peer-unavailable') return;
      this.status(this.errMsg(err), true);
    });
    peer.on('disconnected', () => { if (peer === this.peer) { try { peer.reconnect(); } catch (e) {} } });
  },
  onGuest(conn) {
    conn.on('data', d => this.onHostData(conn, d));
    conn.on('close', () => this.dropGuest(conn));
    conn.on('error', () => this.dropGuest(conn));
  },
  onHostData(conn, d) {
    if (!d || typeof d !== 'object' || this.mode !== 'host') return;
    if (d.t === 'hello') {
      if (this.lobby.some(l => l.conn === conn)) return;
      if (this.started) { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 400); return; }
      const used = new Set(this.lobby.map(l => l.pid)); let pid = -1;
      for (let i = 1; i < 4; i++) if (!used.has(i)) { pid = i; break; }
      if (pid < 0) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); return; }
      const name = cleanName(d.name) || PNAMES[pid];
      this.lobby.push({ pid, name, conn });
      conn.send({ t: 'welcome', pid, code: this.code });
      this.broadcastLobby();
      this.status(name + ' joined the room.');
      Audio_.sfx('choose', { local: true });
      return;
    }
    const pl = G.players.find(p => p.conn === conn);
    if (!pl) return;
    if (d.t === 'in') pl.input = { dx: clamp(+d.dx || 0, -1, 1), dy: clamp(+d.dy || 0, -1, 1) };
    else if (d.t === 'dash') doDash(pl, { x: clamp(+d.dx || 0, -1, 1), y: clamp(+d.dy || 0, -1, 1), l: 1 });
    else if (d.t === 'pick') hostApplyPick(pl, d.i | 0, d.cs | 0);
  },
  dropGuest(conn) {
    if (this.mode !== 'host') return;
    const i = this.lobby.findIndex(l => l.conn === conn); if (i < 0) return;
    const l = this.lobby.splice(i, 1)[0];
    const pi = G.players.findIndex(p => p.conn === conn);
    if (pi >= 0) { const p = G.players[pi]; G.players.splice(pi, 1); if (G.state === 'playing') floatText(p.x, p.y - 40, p.name + ' left', '#c9a25a', 16); }
    this.broadcastLobby(); this.status(l.name + ' left the room.');
  },
  broadcastLobby() { const list = this.lobby.map(l => ({ pid: l.pid, name: l.name })); this.broadcast({ t: 'lobby', list, code: this.code }); this.renderLobby(list); },
  broadcast(m) {
    for (const l of this.lobby) if (l.conn && l.conn.open) {
      const dc = l.conn.dataChannel;
      if (m.t === 's' && dc && dc.bufferedAmount > 512 * 1024) continue;
      try { l.conn.send(m); } catch (e) {}
    }
  },
  startExpedition() {
    if (this.mode !== 'host') return;
    Audio_.init(); resetGame();
    G.players = this.lobby.slice().sort((a, b) => a.pid - b.pid).map(l => { const p = makePlayer(l.pid, l.name); p.conn = l.conn; return p; });
    ME = G.players.find(p => p.pid === 0); P = ME;
    G.team = { level: 1, xp: 0, xpNext: xpForLevel(1) };
    this.started = true; this.ev = []; this.sendT = 0;
    this.broadcast({ t: 'start', list: this.lobby.map(l => ({ pid: l.pid, name: l.name })) });
    enterPlay();
  },
  joinRoom(code) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (code.length !== 4) { this.status('Enter the 4-character room code.', true); return; }
    this.leave(true); Audio_.init();
    this.mode = 'guest'; this.code = code; this.name = myName(); this.welcomed = false;
    this.status('Connecting to room ' + code + '…');
    let peer;
    try { peer = this.peer = this.makePeer(); } catch (e) { this.status('Co-op unavailable: ' + e.message, true); this.mode = null; return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.mode === 'guest' && !this.welcomed && peer === this.peer) { this.leave(true); this.status('Room not found or not responding. Check the code and try again.', true); } }, 15000);
    peer.on('open', () => {
      if (peer !== this.peer) return;
      const conn = this.conn = peer.connect('es-coop-' + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => { if (conn !== this.conn) return; conn.send({ t: 'hello', name: this.name }); this.status('Connected. Joining room…'); });
      conn.on('data', d => { if (conn === this.conn) this.onGuestData(d); });
      conn.on('close', () => { if (conn === this.conn) this.hostGone(); });
      conn.on('error', () => { if (conn === this.conn) this.hostGone(); });
    });
    peer.on('error', err => {
      if (peer !== this.peer) return;
      if (err.type === 'peer-unavailable') { this.leave(true); this.status('Room not found or full.', true); return; }
      if (!this.welcomed) { this.leave(true); }
      this.status(this.errMsg(err), true);
    });
  },
  onGuestData(d) {
    if (!d || typeof d !== 'object') return;
    switch (d.t) {
      case 'welcome': this.welcomed = true; clearTimeout(this.timer); this.myPid = d.pid; this.showLobby(); this.status('Joined room ' + this.code + '. Waiting for the host…'); Audio_.sfx('choose', { local: true }); break;
      case 'lobby':
        this.renderLobby(d.list);
        if (this.started && G.state === 'gameover') this.toLobbyView();
        break;
      case 'full': this.leave(true); this.status('Room not found or full.', true); break;
      case 'busy': this.leave(true); this.status('That expedition is already underway. Join when it ends.', true); break;
      case 'start': {
        resetGame();
        G.players = d.list.map(l => makePlayer(l.pid, l.name));
        ME = G.players.find(p => p.pid === this.myPid) || G.players[0]; P = ME;
        G._emap = new Map(); G.lastShownSeq = -1; G.team = { level: 1, xp: 0, xpNext: xpForLevel(1) };
        this.started = true; this.inT = 0;
        enterPlay();
        break;
      }
      case 's': applySnapshot(d); break;
      case 'over':
        if (G.state === 'playing') {
          G.state = 'gameover'; if (G.coopCards) hideCoopCards(); $('pause').classList.add('hidden');
          Audio_.sfx('gameover'); d.stats.newBest = saveBest(d.stats);
          setTimeout(() => { if (G.state === 'gameover' && this.mode === 'guest') showGameOver(d.stats); }, 700);
        }
        break;
    }
  },
  hostGone() {
    if (this.mode !== 'guest') return;
    const wasPlaying = this.started;
    this.leave(true);
    G.state = 'title'; $('hud').classList.add('hidden'); $('dashBtn').classList.add('hidden'); $('pause').classList.add('hidden');
    this.openScreen();
    this.status(wasPlaying || this.welcomed !== false ? 'Host disconnected. The expedition has ended.' : 'Host disconnected.', true);
  },
  toLobbyView() {
    this.started = false; G.state = 'title';
    $('hud').classList.add('hidden'); $('dashBtn').classList.add('hidden'); $('party').classList.add('hidden'); $('pause').classList.add('hidden');
    if (G.coopCards) hideCoopCards();
    this.showLobby();
  },
  again() {
    if (this.mode === 'host') { this.toLobbyView(); P = SOLO_P; ME = SOLO_P; G.players = [SOLO_P]; this.broadcastLobby(); this.status('Back in the lobby. Start another expedition when ready.'); }
    else if (this.mode === 'guest') { this.toLobbyView(); this.status('Waiting for the host to start another expedition…'); }
  },
  send(m) { if (this.conn && this.conn.open) { try { this.conn.send(m); } catch (e) {} } },
  tick(dt) {
    if (this.mode === 'host' && this.started && G.state === 'playing') {
      this.sendT -= dt;
      if (this.sendT <= 0) { this.sendT = 0.05; const snap = buildSnap(); this.ev = []; this.broadcast(snap); }
    }
    if (this.mode === 'guest' && this.started && G.state === 'playing') {
      this.inT -= dt;
      if (this.inT <= 0) { this.inT = 1 / 30; const m = moveVector(); this.send({ t: 'in', dx: Math.round(m.x * 100) / 100, dy: Math.round(m.y * 100) / 100 }); }
    }
  },
  leave(silent) {
    clearTimeout(this.timer);
    const peer = this.peer, conn = this.conn, lobby = this.lobby;
    this.peer = null; this.conn = null; this.lobby = []; this.lobbyList = null; this.mode = null; this.started = false; this.ev = [];
    try { if (conn) conn.close(); } catch (e) {}
    for (const l of lobby) { try { if (l.conn) l.conn.close(); } catch (e) {} }
    try { if (peer) peer.destroy(); } catch (e) {}
    if (G.coopCards) hideCoopCards();
    P = SOLO_P; ME = SOLO_P; G.players = [SOLO_P];
    if (!silent) this.status('');
  },
};
Object.assign(NET, NET_METHODS);

// co-op UI wiring
try { $('coopName').value = localStorage.getItem('es_name') || ''; } catch (e) {}
$('coopBtn').addEventListener('click', () => { Audio_.init(); NET.openScreen(); NET.status(''); });
$('hostBtn').addEventListener('click', () => NET.hostRoom());
$('joinBtn').addEventListener('click', () => NET.joinRoom($('codeInput').value));
$('codeInput').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });
$('codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') NET.joinRoom($('codeInput').value); });
$('copyBtn').addEventListener('click', () => NET.copyLink());
$('shareBtn').addEventListener('click', () => NET.share());
$('startBtn').addEventListener('click', () => NET.startExpedition());
$('coopBack').addEventListener('click', () => {
  const inRoom = !!NET.mode;
  NET.leave(true);
  if (inRoom) { NET.openScreen(); NET.status('You left the room.'); }
  else { NET.status(''); toTitle(); }
});
window.addEventListener('beforeunload', () => { try { NET.leave(true); } catch (e) {} });
{
  const room = new URLSearchParams(location.search).get('room');
  if (room) {
    const code = room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    NET.openScreen(code);
    NET.status(code.length === 4 ? 'You are invited to room ' + code + '. Tap JOIN to enter.' : 'That invite link looks broken. Enter the room code.', code.length !== 4);
  }
}

// ---------------------------------------------------------------- main loop
let lastTime = performance.now();
function frame(now) {
  let dt = (now - lastTime) / 1000; lastTime = now;
  dt = Math.min(dt, 0.05);
  if (NET.mode === 'guest') guestUpdate(dt);
  else if (G.state === 'playing') update(dt);
  P = ME;
  try { NET.tick(dt); } catch (e) { console.warn(e); }
  render(dt);
  updateHud();
  Audio_.tick(G.state, ME.hp / ME.maxHp, G.enemies.some(e => e.type === 'boss'));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// debug/testing hook
window.ElementalSurvivor = {
  G, P, SPELLS, PASSIVES, audio: Audio_, net: NET,
  get me() { return ME; },
  get state() { return G.state; },
  giveXp: v => gainXp(v),
  startWave: n => { G.time = (n - 1) * WAVE_LEN; },
  spawn: (type, x, y) => spawnEnemy(type, { x, y }),
};
const _hurt = hurtPlayer;
})();
