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

// ---------------------------------------------------------------- audio
const Audio_ = {
  ctx: null, muted: false, master: null, noiseBuf: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  },
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.5; try { localStorage.setItem('es_muted', m ? '1' : '0'); } catch (e) {} },
  tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, vol = 0.3, filterType = 'lowpass', f0 = 2000, f1 = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = filterType;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t); s.stop(t + dur + 0.05);
  },
  last: {},
  throttle(key, ms) { const n = performance.now(); if (this.last[key] && n - this.last[key] < ms) return false; this.last[key] = n; return true; },
  sfx(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'fireball': if (this.throttle('fb', 90)) { this.noise(0.25, 0.25, 'bandpass', 900, 300); this.tone(220, 0.2, 'sawtooth', 0.08, 90); } break;
      case 'explode': if (this.throttle('ex', 80)) { this.noise(0.4, 0.4, 'lowpass', 1400, 120); this.tone(90, 0.3, 'sine', 0.25, 40); } break;
      case 'meteor': this.noise(0.6, 0.5, 'lowpass', 3000, 80); this.tone(70, 0.5, 'sine', 0.35, 30); break;
      case 'frost': if (this.throttle('fr', 90)) this.tone(1400, 0.15, 'triangle', 0.12, 2600); break;
      case 'freeze': if (this.throttle('fz', 150)) this.noise(0.15, 0.12, 'highpass', 4000); break;
      case 'blizzard': this.noise(0.8, 0.3, 'highpass', 1500, 6000); this.tone(500, 0.6, 'sine', 0.1, 1200); break;
      case 'chain': if (this.throttle('ch', 80)) { this.noise(0.18, 0.25, 'highpass', 2500); this.tone(1800, 0.12, 'square', 0.05, 300); } break;
      case 'thunder': if (this.throttle('th', 100)) { this.noise(0.5, 0.45, 'lowpass', 5000, 200); this.tone(120, 0.4, 'sawtooth', 0.08, 40); } break;
      case 'gale': this.noise(0.45, 0.35, 'bandpass', 400, 2500); break;
      case 'orb': if (this.throttle('or', 120)) this.tone(700, 0.06, 'sine', 0.08, 500); break;
      case 'hit': if (this.throttle('hi', 60)) this.tone(rand(180, 260), 0.06, 'square', 0.05, 90); break;
      case 'gem': if (this.throttle('ge', 50)) this.tone(rand(900, 1300), 0.08, 'sine', 0.08, 1800); break;
      case 'heal': this.tone(520, 0.15, 'sine', 0.2, 780); this.tone(780, 0.2, 'sine', 0.15, 1040, 0.1); break;
      case 'hurt': this.tone(160, 0.2, 'sawtooth', 0.18, 70); this.noise(0.12, 0.15, 'lowpass', 800); break;
      case 'dash': this.noise(0.25, 0.25, 'bandpass', 800, 3000); this.tone(600, 0.2, 'sine', 0.1, 1400); break;
      case 'levelup': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.22, null, i * 0.09)); break;
      case 'choose': this.tone(880, 0.12, 'triangle', 0.2, 1320); break;
      case 'boss': [110, 110].forEach((f, i) => { this.tone(f, 0.45, 'sawtooth', 0.25, 70, i * 0.5); this.tone(f * 1.5, 0.45, 'square', 0.08, 90, i * 0.5); }); break;
      case 'wave': this.tone(330, 0.25, 'triangle', 0.15, 440); this.tone(440, 0.3, 'triangle', 0.15, 660, 0.15); break;
      case 'shoot': if (this.throttle('sh', 120)) this.tone(500, 0.1, 'triangle', 0.06, 250); break;
      case 'gameover': [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.2, null, i * 0.22)); break;
    }
  }
};
try { Audio_.muted = localStorage.getItem('es_muted') === '1'; } catch (e) {}
const unlockAudio = () => Audio_.init();
['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, unlockAudio, { passive: true }));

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

// ---------------------------------------------------------------- floor pattern
let floorPattern = null;
function makeFloor() {
  const T = 64, N = 4;
  const c = document.createElement('canvas'); c.width = c.height = T * N;
  const g = c.getContext('2d');
  g.fillStyle = '#16121f'; g.fillRect(0, 0, T * N, T * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 20 + ((x * 7 + y * 13) % 5) * 2;
    g.fillStyle = 'rgb(' + (v + 4) + ',' + v + ',' + (v + 10) + ')';
    g.fillRect(x * T + 2, y * T + 2, T - 4, T - 4);
    g.strokeStyle = 'rgba(120,100,180,0.07)'; g.lineWidth = 1;
    g.strokeRect(x * T + 2.5, y * T + 2.5, T - 5, T - 5);
    // cracks
    if ((x + y * 3) % 4 === 0) {
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.beginPath();
      g.moveTo(x * T + 10, y * T + 20); g.lineTo(x * T + 26, y * T + 34); g.lineTo(x * T + 22, y * T + 50); g.stroke();
    }
  }
  // faint rune circle
  g.strokeStyle = 'rgba(150,110,255,0.09)'; g.lineWidth = 2;
  g.beginPath(); g.arc(T * 2, T * 2, T * 1.3, 0, TAU); g.stroke();
  g.beginPath(); g.arc(T * 2, T * 2, T * 1.1, 0, TAU); g.stroke();
  g.font = '16px serif'; g.fillStyle = 'rgba(160,120,255,0.11)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊ';
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU;
    g.save(); g.translate(T * 2 + Math.cos(a) * T * 1.2, T * 2 + Math.sin(a) * T * 1.2); g.rotate(a + Math.PI / 2);
    g.fillText(runes[i], 0, 0); g.restore();
  }
  floorPattern = ctx.createPattern(c, 'repeat');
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
  orbsAngle: 0, dashCd: 0, dashT: 0, dashDir: { x: 1, y: 0 }, best: { wave: 0, kills: 0 },
};
try { G.best.wave = +localStorage.getItem('es_best_wave') || 0; G.best.kills = +localStorage.getItem('es_best_kills') || 0; } catch (e) {}

const P = {
  x: 0, y: 0, r: 16, hp: 100, maxHp: 100, level: 1, xp: 0, xpNext: 8,
  vx: 0, vy: 0, facing: 1, hurtT: 0, invuln: 0, walk: 0, moving: false,
  spells: {}, passives: {}, timers: {},
};

function xpForLevel(l) { return Math.floor(6 + l * 3.2 + Math.pow(l, 1.55) * 1.2); }

function resetGame() {
  Object.assign(G, {
    time: 0, wave: 1, kills: 0, spawnTimer: 0.5, shake: 0, shakeMag: 0, banner: 'WAVE 1', bannerT: 2.2, bossAlive: false, bossWaveSpawned: 0,
    pendingLevels: 0, cards: [], flash: 0, hurtFlash: 0, levelFlash: 0,
    enemies: [], projs: [], eprojs: [], gems: [], pickups: [], parts: [], texts: [], fx: [], meteors: [], zones: [],
    orbsAngle: 0, dashCd: 0, dashT: 0,
  });
  Object.assign(P, { x: 0, y: 0, hp: 100, maxHp: 100, level: 1, xp: 0, xpNext: xpForLevel(1), vx: 0, vy: 0, facing: 1, hurtT: 0, invuln: 1, walk: 0 });
  P.spells = { fireball: 1 }; P.passives = {}; P.timers = { fireball: 0.3 };
  joy.active = false;
}

// ---------------------------------------------------------------- derived stats
const pSpeed = () => 190 * (1 + 0.08 * (P.passives.boots || 0));
const pCdMul = () => Math.pow(0.93, P.passives.haste || 0);
const pDmgMul = () => 1 + 0.12 * (P.passives.mastery || 0);
const pPickup = () => 95 * (1 + 0.30 * (P.passives.magnet || 0));

// ---------------------------------------------------------------- particles / text / fx
function burst(x, y, color, n, speed = 120, life = 0.5, size = 3) {
  if (G.parts.length > 700) n = Math.min(n, 3);
  for (let i = 0; i < n; i++) {
    const a = rand(TAU), s = rand(speed * 0.3, speed);
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(life * 0.5, life), max: life, color, size: rand(size * 0.6, size * 1.4), drag: 3 });
  }
}
function floatText(x, y, text, color = '#fff', size = 14, crit = false) {
  if (G.texts.length > 120) G.texts.shift();
  G.texts.push({ x: x + rand(-8, 8), y, text, color, size, life: crit ? 0.9 : 0.7, max: crit ? 0.9 : 0.7, vy: -55, crit });
}
function ring(x, y, r0, r1, color, life = 0.4, width = 4) { G.fx.push({ type: 'ring', x, y, r0, r1, color, life, max: life, width }); }
function shake(mag, dur = 0.25) { G.shakeMag = Math.max(G.shakeMag, mag); G.shake = Math.max(G.shake, dur); }

// ---------------------------------------------------------------- spawning
function waveScale() {
  const w = G.wave;
  return { hp: 1 + (w - 1) * 0.24 + Math.pow(Math.max(0, w - 10), 1.25) * 0.03, spd: 1 + Math.min(0.5, (w - 1) * 0.02), dmg: 1 + (w - 1) * 0.07 };
}
function spawnPos(minD) {
  const a = rand(TAU);
  const d = Math.max(minD || 0, Math.hypot(W, H) / (2 * SCALE) + 60) + rand(0, 80);
  return { x: P.x + Math.cos(a) * d, y: P.y + Math.sin(a) * d };
}
function spawnEnemy(type, pos) {
  const d = ENEMIES[type], s = waveScale();
  pos = pos || spawnPos();
  const bossTier = Math.floor(G.wave / 5);
  let hp = d.hp * s.hp;
  if (type === 'boss') hp = d.hp * (0.6 + bossTier * 0.75) * (1 + (G.wave - 1) * 0.08);
  const e = {
    type, x: pos.x, y: pos.y, r: d.r, hp, maxHp: hp, spd: d.spd * s.spd * rand(0.92, 1.08), dmg: d.dmg * s.dmg,
    xp: d.xp, flash: 0, kx: 0, ky: 0, slow: 0, slowT: 0, frozen: 0, burn: 0, burnT: 0, burnTick: 0,
    t: rand(TAU), shootT: rand(1.2, 2.4), atkT: 3, phase: 0, dead: false, orbCd: 0, bossTier, summonT: 6, facing: 1, kbRes: type === 'golem' ? 0.25 : type === 'boss' ? 0.05 : 1,
  };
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
    const b = spawnEnemy('boss');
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
  const interval = Math.max(0.09, 0.85 / (1 + (w - 1) * 0.22));
  const cap = Math.min(260, 40 + w * 14);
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
  Audio_.sfx('hit');
  if (e.hp <= 0) killEnemy(e);
}
function killEnemy(e) {
  if (e.dead) return;
  e.dead = true;
  G.kills++;
  const d = ENEMIES[e.type];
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
      Audio_.sfx('blizzard');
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
      Audio_.sfx('chain');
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
        burst(t.x, t.y, '#fff08a', 10, 200, 0.4, 3);
      }
      Audio_.sfx('thunder');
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
      const cd = SPELLS[id].stats(P.spells[id]).cd * pCdMul();
      P.timers[id] = cast ? cd : 0.15;
      P.timers[id + '_max'] = cd;
    }
  }
  // arcane orbs
  if (P.spells.orbs) {
    const s = SPELLS.orbs.stats(P.spells.orbs);
    G.orbsAngle += dt * 2.6;
    for (let i = 0; i < s.count; i++) {
      const a = G.orbsAngle + i / s.count * TAU;
      const ox = P.x + Math.cos(a) * s.radius, oy = P.y + Math.sin(a) * s.radius * 0.9;
      if (Math.random() < dt * 20) G.parts.push({ x: ox, y: oy, vx: rand(-20, 20), vy: rand(-20, 20), life: 0.35, max: 0.35, color: '#c9a6ff', size: 2.5, drag: 2 });
      for (const e of G.enemies) {
        if (e.dead || e.orbCd > 0) continue;
        if (dist2(ox, oy, e.x, e.y) < (14 + e.r) * (14 + e.r)) {
          e.orbCd = s.tick;
          const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy) || 1;
          damageEnemy(e, s.dmg * pDmgMul(), { color: '#d9bfff', knock: 120, kx: dx / d, ky: dy / d });
          burst(ox, oy, '#c9a6ff', 5, 120, 0.3, 2.5);
          Audio_.sfx('orb');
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
  Audio_.sfx('explode');
  shake(2.5, 0.12);
}

function updateProjectiles(dt) {
  for (const p of G.projs) {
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
          burst(p.x, p.y, '#bfefff', 4, 100, 0.3, 2);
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
      Audio_.sfx('meteor');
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
function hurtPlayer(dmg) {
  if (P.invuln > 0 || G.dashT > 0 || G.state !== 'playing') return;
  P.hp -= dmg;
  P.invuln = 0.55;
  P.hurtT = 0.25;
  G.hurtFlash = 0.35;
  shake(6, 0.2);
  Audio_.sfx('hurt');
  floatText(P.x, P.y - 30, '-' + Math.round(dmg), '#ff5c7a', 16);
  if (P.hp <= 0) { P.hp = 0; gameOver(); }
}

function updateEnemies(dt) {
  for (let ei = 0; ei < G.enemies.length; ei++) {
    const e = G.enemies[ei];
    if (e.dead) continue;
    e.t += dt;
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

    const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy) || 1;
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
        Audio_.sfx('shoot');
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
          G.fx.push({ type: 'slamWarn', x: P.x, y: P.y, r: 150, life: 1.0, max: 1.0, dmg: e.dmg * 1.1 });
        } else { // charge
          e.chargeT = 0.9; e.cx = nx; e.cy = ny;
          ring(e.x, e.y, e.r, e.r + 30, '#ffd060', 0.4, 4);
        }
        Audio_.sfx('boss');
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
    if (dist2(e.x, e.y, P.x, P.y) < (e.r + P.r - 2) * (e.r + P.r - 2)) hurtPlayer(e.dmg);

    // despawn far away (recycle)
    if (d > 2200 && e.type !== 'boss') { e.dead = true; e.recycled = true; }
  }
  G.enemies = G.enemies.filter(e => !e.dead);

  // enemy projectiles
  for (const p of G.eprojs) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'void' && Math.random() < 0.5) G.parts.push({ x: p.x, y: p.y, vx: 0, vy: 0, life: 0.3, max: 0.3, color: '#b050ff', size: 3, drag: 1 });
    if (dist2(p.x, p.y, P.x, P.y) < (p.r + P.r - 2) * (p.r + P.r - 2)) { hurtPlayer(p.dmg); p.dead = true; burst(p.x, p.y, p.kind === 'void' ? '#b050ff' : '#e8e0c0', 5, 100, 0.3, 2); }
    if (p.life <= 0) p.dead = true;
  }
  G.eprojs = G.eprojs.filter(p => !p.dead);
}

// ---------------------------------------------------------------- pickups & xp
function gainXp(v) {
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
  const pr = pPickup();
  for (const g of G.gems) {
    g.t += dt * 4;
    const d = Math.hypot(P.x - g.x, P.y - g.y);
    if (d < pr) g.pull = true;
    if (g.pull) {
      const sp = 260 + (pr - Math.min(d, pr)) * 4 + 300;
      g.x += (P.x - g.x) / (d || 1) * sp * dt; g.y += (P.y - g.y) / (d || 1) * sp * dt;
    }
    if (d < P.r + 10) { g.dead = true; gainXp(g.v); Audio_.sfx('gem'); burst(g.x, g.y, '#b08cff', 3, 60, 0.25, 2); }
  }
  G.gems = G.gems.filter(g => !g.dead);
  for (const p of G.pickups) {
    p.t += dt;
    const d = Math.hypot(P.x - p.x, P.y - p.y);
    if (d < pr * 0.8) { p.x += (P.x - p.x) / (d || 1) * 220 * dt; p.y += (P.y - p.y) / (d || 1) * 220 * dt; }
    if (d < P.r + 14) {
      p.dead = true;
      if (p.type === 'heal') { const h = p.big ? P.maxHp * 0.5 : 30; P.hp = Math.min(P.maxHp, P.hp + h); floatText(P.x, P.y - 34, '+' + Math.round(h) + ' HP', '#6dff8a', 16); Audio_.sfx('heal'); burst(P.x, P.y, '#6dff8a', 14, 120, 0.5, 3); }
      else { for (const g of G.gems) g.pull = true; floatText(P.x, P.y - 34, 'MAGNET!', '#8fd0ff', 16); Audio_.sfx('heal'); ring(P.x, P.y, 10, 400, '#8fd0ff', 0.6, 3); }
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
function tryDash() {
  if (G.state !== 'playing' || G.dashCd > 0) return;
  const m = moveVector();
  if (m.l > 0.1) G.dashDir = { x: m.x / (Math.hypot(m.x, m.y) || 1), y: m.y / (Math.hypot(m.x, m.y) || 1) };
  else G.dashDir = { x: P.facing, y: 0 };
  G.dashT = 0.18; G.dashCd = 3.0;
  P.invuln = Math.max(P.invuln, 0.3);
  Audio_.sfx('dash');
  ring(P.x, P.y, 8, 50, '#c9a6ff', 0.3, 3);
}
function updatePlayer(dt) {
  const m = moveVector();
  const sp = pSpeed();
  if (G.dashT > 0) {
    G.dashT -= dt;
    P.x += G.dashDir.x * 820 * dt; P.y += G.dashDir.y * 820 * dt;
    G.parts.push({ x: P.x + rand(-6, 6), y: P.y + rand(-10, 14), vx: rand(-10, 10), vy: rand(-10, 10), life: 0.35, max: 0.35, color: '#b98cff', size: 6, drag: 1 });
  } else {
    P.x += m.x * sp * dt; P.y += m.y * sp * dt;
  }
  P.moving = m.l > 0.05;
  if (P.moving) { P.walk += dt * 10; if (Math.abs(m.x) > 0.1) P.facing = m.x < 0 ? -1 : 1; }
  if (G.dashCd > 0) G.dashCd -= dt;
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
      if (f.follow) { f.x = P.x; f.y = P.y; }
      const r = lerp(f.r0, f.r1, prog);
      for (const e of G.enemies) {
        if (e.dead || f.hit.has(e)) continue;
        if (dist2(f.x, f.y, e.x, e.y) < (r + e.r) * (r + e.r)) {
          f.hit.add(e);
          damageEnemy(e, f.dmg, { color: '#a8e8ff', freeze: f.freeze, slow: 0.5, slowT: 3 });
        }
      }
      if (Math.random() < 0.9) { const a = rand(TAU); G.parts.push({ x: f.x + Math.cos(a) * r, y: f.y + Math.sin(a) * r, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 - 20, life: 0.5, max: 0.5, color: '#dff6ff', size: 2.5, drag: 1 }); }
    } else if (f.type === 'slamWarn' && f.life <= 0 && !f.done) {
      f.done = true;
      ring(f.x, f.y, 10, f.r, '#ff4060', 0.4, 8);
      G.fx.push({ type: 'blast', x: f.x, y: f.y, r1: f.r, life: 0.35, max: 0.35, color: '#ff4060' });
      burst(f.x, f.y, '#ff4060', 30, 300, 0.6, 5);
      shake(12, 0.35);
      Audio_.sfx('meteor');
      if (dist2(f.x, f.y, P.x, P.y) < f.r * f.r) hurtPlayer(f.dmg);
    }
  }
  G.fx = G.fx.filter(f => f.life > 0);
  if (G.shake > 0) { G.shake -= dt; if (G.shake <= 0) G.shakeMag = 0; }
  if (G.flash > 0) G.flash -= dt;
  if (G.hurtFlash > 0) G.hurtFlash -= dt;
  if (G.bannerT > 0) G.bannerT -= dt;
}

// ---------------------------------------------------------------- update
function update(dt) {
  G.time += dt;
  updateSpawning(dt);
  updatePlayer(dt);
  updateSpells(dt);
  updateProjectiles(dt);
  updateEnemies(dt);
  updatePickups(dt);
  updateFx(dt);
}

// ---------------------------------------------------------------- rendering
let camX = 0, camY = 0;
function drawFloor() {
  if (!floorPattern) makeFloor();
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(SCALE, SCALE);
  ctx.translate(-camX, -camY);
  const vw = W / SCALE, vh = H / SCALE;
  ctx.fillStyle = floorPattern;
  ctx.fillRect(camX - vw / 2 - 4, camY - vh / 2 - 4, vw + 8, vh + 8);
  // ambient rune glows scattered in world
  const gx0 = Math.floor((camX - vw / 2) / 512), gx1 = Math.ceil((camX + vw / 2) / 512);
  const gy0 = Math.floor((camY - vh / 2) / 512), gy1 = Math.ceil((camY + vh / 2) / 512);
  ctx.globalCompositeOperation = 'lighter';
  for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
    const h = Math.abs(Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453) % 1;
    if (h < 0.45) continue;
    const x = gx * 512 + h * 300, y = gy * 512 + ((h * 7) % 1) * 300;
    drawGlow(x, y, 90, h > 0.75 ? '#6a3cff' : '#2a6cff', 0.12 + 0.04 * Math.sin(G.time * 1.5 + h * 10));
  }
  ctx.globalCompositeOperation = 'source-over';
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

function drawWizard() {
  const x = P.x, y = P.y;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(0, 18, 16, 6, 0, 0, TAU); ctx.fill();
  // aura
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(0, 0, 46 + Math.sin(G.time * 4) * 4, G.dashT > 0 ? '#ffffff' : '#7a4cff', 0.45);
  ctx.globalCompositeOperation = 'source-over';
  if (P.invuln > 0 && Math.floor(G.time * 20) % 2 === 0 && G.state === 'playing') ctx.globalAlpha = 0.55;
  ctx.scale(P.facing, 1);
  const bob = P.moving ? Math.sin(P.walk) * 1.5 : Math.sin(G.time * 2) * 1;
  ctx.translate(0, bob);
  // robe
  const robe = ctx.createLinearGradient(0, -6, 0, 20);
  robe.addColorStop(0, '#5a3cc8'); robe.addColorStop(1, '#251460');
  ctx.fillStyle = P.hurtT > 0 ? '#ff8090' : robe;
  ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(7, -6); ctx.lineTo(14, 19); ctx.quadraticCurveTo(0, 23, -14, 19); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d8b04a'; ctx.fillRect(-13.2, 16, 26.4, 3); // gold hem
  ctx.fillStyle = '#3a2488'; ctx.fillRect(-2, -4, 4, 22); // front seam
  // belt
  ctx.fillStyle = '#d8b04a'; ctx.fillRect(-8, 3, 16, 2.5);
  // arms
  ctx.fillStyle = '#4a30a8'; ctx.beginPath(); ctx.ellipse(8, 0, 5, 3.5, 0.4, 0, TAU); ctx.fill();
  // head
  ctx.fillStyle = '#f1c9a5'; ctx.beginPath(); ctx.arc(1, -12, 7, 0, TAU); ctx.fill();
  // beard
  ctx.fillStyle = '#e8e8f0'; ctx.beginPath(); ctx.moveTo(-4, -10); ctx.quadraticCurveTo(1, 4, 7, -9); ctx.quadraticCurveTo(2, -6, -4, -10); ctx.fill();
  ctx.fillStyle = '#20203a'; ctx.beginPath(); ctx.arc(4, -13, 1.2, 0, TAU); ctx.fill();
  // hat
  ctx.fillStyle = '#3a2488'; ctx.beginPath(); ctx.ellipse(0, -17, 14, 4, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#4a30a8'; ctx.beginPath(); ctx.moveTo(-8, -18); ctx.quadraticCurveTo(-4, -30, 3, -40); ctx.quadraticCurveTo(4, -30, 9, -18); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d8b04a'; ctx.fillRect(-8.5, -20.5, 17, 3);
  ctx.fillStyle = '#ffe9a0'; ctx.beginPath(); ctx.arc(1, -27, 1.6, 0, TAU); ctx.fill();
  // staff
  ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(14, 18); ctx.lineTo(20, -26); ctx.stroke();
  ctx.restore();
  // staff orb (not mirrored by alpha issues)
  const sx = x + P.facing * 20.5, sy = y - 30 + bob;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(sx, sy, 20, '#ffb060', 0.9);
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
  if (P.spells.orbs && G.state !== 'title') {
    const s = SPELLS.orbs.stats(P.spells.orbs);
    for (let i = 0; i < s.count; i++) {
      const a = G.orbsAngle + i / s.count * TAU;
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
    ctx.font = 'bold ' + t.size + 'px "Trebuchet MS", sans-serif';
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
  ctx.font = 'bold ' + Math.round(clamp(W / 16, 30, 56)) + 'px "Trebuchet MS", sans-serif';
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(G.banner, W / 2, y);
  ctx.fillStyle = G.bannerBoss ? '#ff5c7a' : '#ffd86b'; ctx.fillText(G.banner, W / 2, y);
  if (G.bannerSub) { ctx.font = 'italic ' + Math.round(clamp(W / 40, 14, 20)) + 'px "Trebuchet MS", sans-serif'; ctx.fillStyle = '#e6d6ff'; ctx.fillText(G.bannerSub, W / 2, y + 38); }
  ctx.globalAlpha = 1;
}

function drawBossBar() {
  const b = G.enemies.find(e => e.type === 'boss');
  if (!b) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const w = Math.min(440, W * 0.7), x = (W - w) / 2, y = H - (H > W ? 150 : 96);
  ctx.fillStyle = 'rgba(0,0,0,0.65)'; rr(ctx, x - 3, y - 3, w + 6, 18, 6); ctx.fill();
  ctx.fillStyle = '#5a0a1a'; ctx.fillRect(x, y, w, 12);
  const grd = ctx.createLinearGradient(x, 0, x + w, 0); grd.addColorStop(0, '#ff3050'); grd.addColorStop(1, '#ff8060');
  ctx.fillStyle = grd; ctx.fillRect(x, y, w * clamp(b.hp / b.maxHp, 0, 1), 12);
  ctx.font = 'bold 13px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(b.name || 'Boss', W / 2, y - 5);
  ctx.fillStyle = '#ffb0c0'; ctx.fillText(b.name || 'Boss', W / 2, y - 5);
}

let titleT = 0;
function render(dt) {
  camX = P.x; camY = P.y;
  if (G.state === 'title') { titleT += dt; camX = Math.cos(titleT * 0.1) * 200; camY = Math.sin(titleT * 0.1) * 200; }
  let sx = 0, sy = 0;
  if (G.shake > 0) { const m = G.shakeMag * clamp(G.shake / 0.2, 0, 1); sx = rand(-m, m); sy = rand(-m, m); }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#0b0714'; ctx.fillRect(0, 0, W, H);
  drawFloor();
  worldTransform(sx, sy);
  if (G.state !== 'title') {
    drawFxUnder();
    for (const g of G.gems) drawGem(g);
    for (const p of G.pickups) drawPickup(p);
    // draw order: enemies sorted by y for slight depth
    const list = G.enemies.slice().sort((a, b) => a.y - b.y);
    for (const e of list) drawEnemy(e);
    drawWizard();
    drawProjectiles();
    drawFxOver();
    drawTexts();
  } else {
    // title ambience particles
    if (Math.random() < 0.5) G.parts.push({ x: camX + rand(-W, W) / 2, y: camY + rand(-H, H) / 2, vx: rand(-10, 10), vy: rand(-30, -10), life: 2, max: 2, color: pick(['#b98cff', '#ff9a50', '#6fd6ff']), size: 2.5, drag: 0.2 });
    updateFx(dt);
    drawFxOver();
  }
  // vignette
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(5,2,12,0.7)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (G.hurtFlash > 0) { ctx.fillStyle = 'rgba(255,30,60,' + (G.hurtFlash * 0.8) + ')'; ctx.fillRect(0, 0, W, H); }
  if (G.flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (G.flash * 1.2) + ')'; ctx.fillRect(0, 0, W, H); }
  if (G.state !== 'title') {
    // low hp pulse
    if (P.hp / P.maxHp < 0.3 && G.state !== 'gameover') { ctx.fillStyle = 'rgba(255,0,40,' + (0.12 + 0.08 * Math.sin(G.time * 6)) + ')'; ctx.fillRect(0, 0, W, H); }
    drawBanner();
    drawBossBar();
    drawJoystick();
  }
}

// ---------------------------------------------------------------- HUD
const hud = { last: '' };
function updateHud() {
  if (G.state === 'title') return;
  $('hpbar').style.width = clamp(P.hp / P.maxHp * 100, 0, 100) + '%';
  $('hptext').textContent = Math.ceil(P.hp) + ' / ' + P.maxHp;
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
  $('dashCd').style.height = clamp(G.dashCd / 3 * 100, 0, 100) + '%';
  dbtn.style.opacity = G.dashCd > 0 ? '0.6' : '';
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
  ring(P.x, P.y, 10, 120, '#ffe9a0', 0.6, 4);
  G.levelOpenedAt = performance.now();
  $('cards').querySelectorAll('.card').forEach(btn => {
    btn.addEventListener('click', ev => { ev.stopPropagation(); chooseCard(+btn.dataset.i); });
  });
}
function chooseCard(i) {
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
  for (const s of ['title', 'levelup', 'pause', 'gameover']) $(s).classList.toggle('hidden', s !== id);
}
function startGame() {
  Audio_.init();
  resetGame();
  G.state = 'playing';
  showOnly(null);
  $('hud').classList.remove('hidden');
  $('dashBtn').classList.remove('hidden');
  hud.last = '';
  lastTime = performance.now();
}
function togglePause() {
  if (G.state === 'playing') {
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
  G.state = 'title'; showOnly('title');
  $('hud').classList.add('hidden'); $('dashBtn').classList.add('hidden');
  updateBestLine();
}
function gameOver() {
  if (G.state === 'gameover') return;
  G.state = 'gameover';
  joy.active = false;
  Audio_.sfx('gameover');
  shake(14, 0.5);
  burst(P.x, P.y, '#b98cff', 50, 260, 1, 4);
  const newBest = G.wave > G.best.wave || (G.wave === G.best.wave && G.kills > G.best.kills);
  G.best.wave = Math.max(G.best.wave, G.wave);
  G.best.kills = Math.max(G.best.kills, G.kills);
  try { localStorage.setItem('es_best_wave', G.best.wave); localStorage.setItem('es_best_kills', G.best.kills); } catch (e) {}
  $('goStats').innerHTML =
    '<span>Wave</span><span>' + G.wave + '</span>' +
    '<span>Level</span><span>' + P.level + '</span>' +
    '<span>Kills</span><span>' + G.kills + '</span>' +
    '<span>Time</span><span>' + fmtTime(G.time) + '</span>' +
    '<span>Best Wave</span><span class="bestv">' + G.best.wave + (newBest ? ' ★ NEW' : '') + '</span>';
  setTimeout(() => { if (G.state === 'gameover') showOnly('gameover'); }, 700);
}
function updateBestLine() { $('bestLine').textContent = 'Best Wave: ' + G.best.wave + ' · Best Kills: ' + G.best.kills; }
updateBestLine();

function updateMuteBtn() { $('muteBtn').textContent = Audio_.muted ? '🔇' : '🔊'; }
updateMuteBtn();

// ---------------------------------------------------------------- input
window.addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (G.state === 'levelup') {
    const map = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };
    if (e.code in map) chooseCard(map[e.code]);
    return;
  }
  if (e.code === 'Space') {
    if (G.state === 'title') startGame();
    else if (G.state === 'gameover' && !$('gameover').classList.contains('hidden')) startGame();
    else tryDash();
  }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'Enter' && G.state === 'title') startGame();
  if (e.code === 'KeyM') { Audio_.setMuted(!Audio_.muted); updateMuteBtn(); }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (G.state === 'playing') togglePause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'playing') togglePause(); });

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
$('againBtn').addEventListener('click', startGame);
$('menuBtn').addEventListener('click', toTitle);
$('quitBtn').addEventListener('click', toTitle);
$('resumeBtn').addEventListener('click', togglePause);
$('pauseBtn').addEventListener('click', e => { e.stopPropagation(); togglePause(); });
$('muteBtn').addEventListener('click', e => { e.stopPropagation(); Audio_.init(); Audio_.setMuted(!Audio_.muted); updateMuteBtn(); });
$('dashBtn').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); tryDash(); });

// ---------------------------------------------------------------- main loop
let lastTime = performance.now();
function frame(now) {
  let dt = (now - lastTime) / 1000; lastTime = now;
  dt = Math.min(dt, 0.05);
  if (G.state === 'playing') update(dt);
  render(dt);
  updateHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// debug/testing hook
window.ElementalSurvivor = {
  G, P, SPELLS, PASSIVES,
  get state() { return G.state; },
  giveXp: v => gainXp(v),
  startWave: n => { G.time = (n - 1) * WAVE_LEN; },
  spawn: (type, x, y) => spawnEnemy(type, { x, y }),
};
const _hurt = hurtPlayer;
})();
