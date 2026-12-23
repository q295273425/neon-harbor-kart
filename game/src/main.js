// Neon Harbor Kart — renderer, HUD, input and sound.
// All race rules live in logic.js; this file only draws and listens.
import {
  SEG_LEN, ROAD_W, MAX_SPEED, TOTAL_LAPS, createRace, stepRace, useItem,
  findSegment, computePositions, gradeFor, fmtTime, clamp01, lerp, overlap, driftTier,
} from './logic.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = W; canvas.height = H;

const CAM_H = 1150, CAM_DEPTH = 0.84, DRAW = 170, FOG_DENSITY = 5;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const CENTRIFUGAL_VIS = 1;

let race = createRace();
let mode = 'menu'; // menu | race | paused | done
let keys = {};
let shake = 0, confetti = [], skyShift = 0, sparks = [];
let best = null;
try { best = JSON.parse(localStorage.getItem('neon-harbor-kart-best') || 'null'); } catch (e) { best = null; }

// ------------------------------------------------------------------ audio --
let audio = null, engineOsc = null, engineGain = null, muted = false;
function ensureAudio() {
  if (audio || muted) return;
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator();
    engineOsc.type = 'sawtooth';
    engineGain = audio.createGain();
    engineGain.gain.value = 0;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 900;
    engineOsc.connect(filter).connect(engineGain).connect(audio.destination);
    engineOsc.start();
  } catch (e) { audio = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.05, when = 0) {
  if (!audio || muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.currentTime + when);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + when + dur);
  o.connect(g).connect(audio.destination);
  o.start(audio.currentTime + when); o.stop(audio.currentTime + when + dur + 0.02);
}
const jingle = (notes) => notes.forEach((n, i) => beep(n, 0.16, 'square', 0.045, i * 0.11));

// ---------------------------------------------------------------- helpers --
const polygon = (x1, y1, x2, y2, x3, y3, x4, y4, color) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
};
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = p.world.y - cameraY;
  p.camera.z = p.world.z - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
const fogAlpha = (n) => 1 - Math.exp(-Math.pow(n / DRAW, 2) * FOG_DENSITY * 0.55);

// ------------------------------------------------------------------- sky --
function drawSky(curveShift) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#2b1055');
  g.addColorStop(0.45, '#7597de');
  g.addColorStop(0.75, '#ff9a8b');
  g.addColorStop(1, '#ffd194');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun with neon rings
  const sx = W * 0.72 - curveShift * 14, sy = H * 0.34;
  for (let i = 5; i > 0; i--) {
    ctx.fillStyle = `rgba(255,${140 + i * 18},90,${0.10 + i * 0.03})`;
    ctx.beginPath(); ctx.arc(sx, sy, 46 + i * 17, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(sx, sy, 46, 0, 7); ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 293 + 80 - curveShift * 30) % (W + 240) + W + 240) % (W + 240) - 120;
    const cy = 52 + (i % 4) * 44, s = 0.7 + (i % 3) * 0.35;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 58 * s, 17 * s, 0, 0, 7);
    ctx.ellipse(cx + 34 * s, cy + 5, 42 * s, 13 * s, 0, 0, 7);
    ctx.ellipse(cx - 38 * s, cy + 6, 38 * s, 12 * s, 0, 0, 7);
    ctx.fill();
  }
  // distant harbour skyline + ferris wheel + lighthouse
  ctx.fillStyle = '#3a2a6b';
  const base = H * 0.545;
  for (let i = 0; i < 26; i++) {
    const bx = ((i * 97 - curveShift * 55) % (W + 160) + W + 160) % (W + 160) - 80;
    const bh = 44 + ((i * 53) % 118);
    ctx.fillRect(bx, base - bh, 52, bh);
    ctx.fillStyle = 'rgba(255,230,150,0.9)';
    for (let wy = 0; wy < bh - 12; wy += 15)
      for (let wx = 7; wx < 44; wx += 13)
        if ((i * 7 + wy + wx) % 3) ctx.fillRect(bx + wx, base - bh + 8 + wy, 5, 7);
    ctx.fillStyle = '#3a2a6b';
  }
  const fx = W * 0.16 - curveShift * 70, fy = base - 96;
  ctx.strokeStyle = '#241447'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(fx, fy, 74, 0, 7); ctx.stroke();
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + skyShift * 0.05;
    ctx.beginPath(); ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(a) * 74, fy + Math.sin(a) * 74); ctx.stroke();
    ctx.fillStyle = ['#ff5d8f', '#ffd60a', '#4cc9f0', '#80ed99'][i % 4];
    ctx.beginPath(); ctx.arc(fx + Math.cos(a) * 74, fy + Math.sin(a) * 74, 9, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = '#241447'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx - 42, base); ctx.moveTo(fx, fy); ctx.lineTo(fx + 42, base); ctx.stroke();
  // sea band
  const sea = ctx.createLinearGradient(0, base, 0, H * 0.66);
  sea.addColorStop(0, '#ff9a8b'); sea.addColorStop(1, '#4361ee');
  ctx.fillStyle = sea; ctx.fillRect(0, base, W, H * 0.075);
  // sailboats + harbour cranes silhouetted on the water
  for (let i = 0; i < 5; i++) {
    const bx = ((i * 311 + 90 - curveShift * 42) % (W + 200) + W + 200) % (W + 200) - 100;
    const by = base + 16 + (i % 3) * 11, bs = 0.8 + (i % 3) * 0.35;
    ctx.fillStyle = 'rgba(36,20,71,0.85)';
    ctx.beginPath(); ctx.moveTo(bx - 26 * bs, by); ctx.lineTo(bx + 26 * bs, by);
    ctx.lineTo(bx + 16 * bs, by + 8 * bs); ctx.lineTo(bx - 16 * bs, by + 8 * bs); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.moveTo(bx, by - 2); ctx.lineTo(bx, by - 34 * bs); ctx.lineTo(bx + 20 * bs, by - 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = ['#ff5d8f','#ffd60a','#4cc9f0'][i % 3];
    ctx.beginPath(); ctx.moveTo(bx - 2, by - 2); ctx.lineTo(bx - 2, by - 26 * bs); ctx.lineTo(bx - 16 * bs, by - 2); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,154,139,0.9)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const cx2 = ((i * 479 + 210 - curveShift * 60) % (W + 240) + W + 240) % (W + 240) - 120;
    ctx.beginPath(); ctx.moveTo(cx2, base + 4); ctx.lineTo(cx2, base - 128);
    ctx.lineTo(cx2 + 72, base - 128); ctx.lineTo(cx2 + 72, base - 92); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 40; i++) {
    const wx = (i * 173 + ((skyShift * 40) % 173)) % W;
    ctx.fillRect(wx, base + 6 + (i % 5) * 9, 26, 2);
  }
}

// ---------------------------------------------------------------- sprites --
function drawKart(x, y, scale, color, opts = {}) {
  const w = 190 * scale, h = 118 * scale;
  if (w < 3) return;
  ctx.save();
  ctx.translate(x, y);
  if (opts.spin) ctx.rotate(Math.sin(opts.spin * 14) * 0.5);
  // neon underglow + shadow
  ctx.fillStyle = color + '55';
  ctx.beginPath(); ctx.ellipse(0, 3, w * 0.62, h * 0.16, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(20,10,40,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 2, w * 0.52, h * 0.12, 0, 0, 7); ctx.fill();
  // rear wheels
  ctx.fillStyle = '#1b1b2e';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(s * w * 0.44, -h * 0.16, w * 0.13, h * 0.24, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8e8f0';
    ctx.beginPath(); ctx.ellipse(s * w * 0.44, -h * 0.16, w * 0.055, h * 0.11, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#1b1b2e';
  }
  // body
  const body = ctx.createLinearGradient(0, -h, 0, 0);
  body.addColorStop(0, color); body.addColorStop(1, shade(color, -42));
  ctx.fillStyle = body;
  roundRect(-w * 0.42, -h * 0.52, w * 0.84, h * 0.42, w * 0.14); ctx.fill();
  ctx.fillStyle = shade(color, -58);
  roundRect(-w * 0.5, -h * 0.34, w * 0.2, h * 0.24, w * 0.07); ctx.fill();
  roundRect(w * 0.3, -h * 0.34, w * 0.2, h * 0.24, w * 0.07); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, -h * 0.3, w * 0.085, 0, 7); ctx.fill();
  ctx.fillStyle = '#241447';
  ctx.font = `900 ${w * 0.11}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(opts.num ?? 7), 0, -h * 0.29);
  // nose / front wing hint
  ctx.fillStyle = shade(color, 26);
  roundRect(-w * 0.34, -h * 0.66, w * 0.68, h * 0.2, w * 0.1); ctx.fill();
  // seat + driver suit
  ctx.fillStyle = '#23233d';
  roundRect(-w * 0.2, -h * 0.78, w * 0.4, h * 0.34, w * 0.09); ctx.fill();
  ctx.fillStyle = '#2b2d5c';
  roundRect(-w * 0.16, -h * 0.8, w * 0.32, h * 0.3, w * 0.08); ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(-w * 0.035, -h * 0.8, w * 0.07, h * 0.3);
  // arms to wheel
  ctx.strokeStyle = '#2b2d5c'; ctx.lineWidth = Math.max(1.5, w * 0.055); ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * w * 0.15, -h * 0.72); ctx.lineTo(s * w * 0.24, -h * 0.58); ctx.stroke();
  }
  // helmet
  const helm = ctx.createRadialGradient(-w * 0.05, -h * 1.02, w * 0.03, 0, -h * 0.94, w * 0.2);
  helm.addColorStop(0, '#ffffff'); helm.addColorStop(0.35, color); helm.addColorStop(1, shade(color, -30));
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(0, -h * 0.94, w * 0.145, 0, 7); ctx.fill();
  // glossy visor band across the helmet
  ctx.fillStyle = 'rgba(18,24,54,0.88)';
  roundRect(-w * 0.13, -h * 1.0, w * 0.26, h * 0.13, w * 0.05); ctx.fill();
  ctx.fillStyle = 'rgba(140,230,255,0.75)';
  roundRect(-w * 0.11, -h * 0.995, w * 0.09, h * 0.045, w * 0.02); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillRect(-w * 0.075, -h * 1.085, w * 0.045, h * 0.26);
  ctx.fillRect(w * 0.03, -h * 1.085, w * 0.045, h * 0.26);
  // spoiler
  ctx.fillStyle = shade(color, -18);
  roundRect(-w * 0.5, -h * 0.72, w, h * 0.09, w * 0.04); ctx.fill();
  ctx.fillRect(-w * 0.06, -h * 0.64, w * 0.12, h * 0.14);
  // exhausts + boost flames
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#9aa0b5';
    ctx.beginPath(); ctx.ellipse(s * w * 0.2, -h * 0.14, w * 0.055, h * 0.055, 0, 0, 7); ctx.fill();
    if (opts.boost) {
      const fl = (0.5 + Math.random() * 0.5) * h * 0.55;
      const fg = ctx.createLinearGradient(0, -h * 0.14, 0, fl);
      fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.4, '#ff8500'); fg.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(s * w * 0.2 - w * 0.05, -h * 0.12);
      ctx.lineTo(s * w * 0.2 + w * 0.05, -h * 0.12);
      ctx.lineTo(s * w * 0.2, fl);
      ctx.closePath(); ctx.fill();
    }
  }
  if (opts.star) {
    ctx.fillStyle = 'rgba(255,214,10,0.95)';
    for (let i = 0; i < 7; i++) {
      const a = performance.now() / 130 + i * 0.9;
      star(Math.cos(a) * w * 0.55, -h * 0.55 + Math.sin(a) * h * 0.4, w * 0.07);
    }
  }
  ctx.restore();
}
function star(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

function drawProp(kind, x, y, scale) {
  const s = scale;
  if (s < 0.004) return;
  ctx.save(); ctx.translate(x, y);
  if (['crate','sign','barrel','buoy','tent','flag'].includes(kind)) ctx.scale(0.42, 0.42);
  if (kind === 'palm') {
    ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = Math.max(1, 900 * s * 0.02); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(1400 * s * 0.06, -5200 * s * 0.09, 2400 * s * 0.1, -7600 * s * 0.1); ctx.stroke();
    const tx = 2400 * s * 0.1, ty = -7600 * s * 0.1;
    ctx.strokeStyle = '#1d9e62'; ctx.lineWidth = Math.max(1, 700 * s * 0.02);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.05 + i * 0.15);
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(a) * 3400 * s * 0.1, ty - Math.sin(a) * 2400 * s * 0.1 - 300 * s,
        tx + Math.cos(a) * 5200 * s * 0.1, ty - Math.sin(a) * 1500 * s * 0.1 + 900 * s);
      ctx.stroke();
    }
    ctx.fillStyle = '#5a3a17';
    ctx.beginPath(); ctx.arc(tx - 120 * s, ty + 90 * s, 95 * s, 0, 7); ctx.arc(tx + 120 * s, ty + 110 * s, 85 * s, 0, 7); ctx.fill();
  } else if (kind === 'lamp') {
    ctx.strokeStyle = '#2b2d5c'; ctx.lineWidth = Math.max(1, 500 * s * 0.02);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -6200 * s * 0.1); ctx.lineTo(900 * s * 0.1, -6200 * s * 0.1); ctx.stroke();
    ctx.fillStyle = '#ffe66d';
    ctx.beginPath(); ctx.arc(1000 * s * 0.1, -6100 * s * 0.1, 170 * s, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,230,109,0.3)';
    ctx.beginPath(); ctx.arc(1000 * s * 0.1, -6100 * s * 0.1, 340 * s, 0, 7); ctx.fill();
  } else if (kind === 'crate') {
    const cols = ['#e63946', '#457b9d', '#2a9d8f', '#f4a261'];
    const c = cols[Math.abs(Math.round(x)) % 4];
    ctx.fillStyle = c; ctx.fillRect(-1500 * s, -1900 * s, 3000 * s, 1900 * s);
    ctx.fillStyle = shade(c, -28); ctx.fillRect(-1500 * s, -950 * s, 3000 * s, 180 * s);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = Math.max(1, 90 * s);
    ctx.strokeRect(-1500 * s, -1900 * s, 3000 * s, 1900 * s);
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 600 * s, -1900 * s); ctx.lineTo(i * 600 * s, 0); ctx.stroke(); }
  } else if (kind === 'sign') {
    ctx.fillStyle = '#3a2a6b'; ctx.fillRect(-90 * s, -2600 * s, 180 * s, 2600 * s);
    const cols = ['#ff5d8f', '#00e5ff', '#ffd60a', '#80ed99'];
    ctx.fillStyle = cols[Math.abs(Math.round(x * 3)) % 4];
    roundRect(-1250 * s, -4200 * s, 2500 * s, 1700 * s, 260 * s); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(6, 950 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(['KART!', 'GO →', '★ BAY', 'NEON'][Math.abs(Math.round(x)) % 4], 0, -3350 * s);
  } else if (kind === 'barrel') {
    ctx.fillStyle = '#4361ee';
    roundRect(-620 * s, -1500 * s, 1240 * s, 1500 * s, 220 * s); ctx.fill();
    ctx.fillStyle = '#ffd60a'; ctx.fillRect(-620 * s, -1050 * s, 1240 * s, 260 * s);
  } else if (kind === 'buoy') {
    ctx.fillStyle = '#ff5964';
    ctx.beginPath(); ctx.moveTo(-700 * s, 0); ctx.lineTo(0, -2100 * s); ctx.lineTo(700 * s, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-430 * s, -1150 * s, 860 * s, 330 * s);
    ctx.fillStyle = '#ffe66d'; ctx.beginPath(); ctx.arc(0, -2250 * s, 260 * s, 0, 7); ctx.fill();
  } else if (kind === 'tent') {
    const cols = ['#ff5d8f', '#ffffff'];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = cols[i % 2];
      ctx.beginPath();
      ctx.moveTo(-1800 * s + i * 600 * s, 0);
      ctx.lineTo(0, -2300 * s);
      ctx.lineTo(-1200 * s + i * 600 * s, 0);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#e63946';
    ctx.beginPath(); ctx.moveTo(0, -2300 * s); ctx.lineTo(650 * s, -2050 * s); ctx.lineTo(0, -1820 * s); ctx.closePath(); ctx.fill();
  } else if (kind === 'flag') {
    ctx.strokeStyle = '#2b2d5c'; ctx.lineWidth = Math.max(1, 420 * s * 0.02);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -3800 * s); ctx.stroke();
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#14142b' : '#ffffff';
      ctx.fillRect(c * 330 * s, -3800 * s + r * 300 * s, 330 * s, 300 * s);
    }
  }
  ctx.restore();
}

function drawItemBox(x, y, scale, t) {
  const s = scale * (1 + Math.sin(t * 5 + x) * 0.08);
  const w = 1500 * s, h = 1500 * s;
  if (w < 3) return;
  const bob = Math.sin(t * 4 + x * 0.01) * 260 * s;
  ctx.save(); ctx.translate(x, y - h * 0.75 + bob);
  ctx.fillStyle = 'rgba(0,229,255,0.28)';
  ctx.beginPath(); ctx.arc(0, 0, w * 0.85, 0, 7); ctx.fill();
  const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  g.addColorStop(0, '#7bf1ff'); g.addColorStop(0.5, '#4361ee'); g.addColorStop(1, '#c77dff');
  ctx.fillStyle = g;
  roundRect(-w / 2, -h / 2, w, h, w * 0.18); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.5, w * 0.05);
  roundRect(-w / 2, -h / 2, w, h, w * 0.18); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${w * 0.72}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, h * 0.04);
  ctx.restore();
}

// ------------------------------------------------------------------- road --
const COLORS = {
  light: { road: '#5b5f7a', grass: '#19b37b', grass2: '#14a06c', rumble: '#ffffff', lane: '#ffe66d' },
  dark: { road: '#53576f', grass: '#15a06e', grass2: '#11875d', rumble: '#e63946', lane: null },
  start: { road: '#5b5f7a', grass: '#19b37b', grass2: '#14a06c', rumble: '#ffffff', lane: '#ffe66d' },
  finish: { road: '#5b5f7a', grass: '#19b37b', grass2: '#14a06c', rumble: '#e63946', lane: '#ffe66d' },
};

function render() {
  const p = race.player;
  const baseSeg = findSegment(race.track, p.z);
  const basePct = (p.z % SEG_LEN) / SEG_LEN;
  const playerSeg = findSegment(race.track, p.z + PLAYER_Z);
  const playerPct = ((p.z + PLAYER_Z) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  const maxY = H;
  let x = 0, dx = -(baseSeg.curve * basePct);
  skyShift += (p.speed / MAX_SPEED) * 0.016 * (1 + Math.abs(baseSeg.curve) * 0.2);

  drawSky(baseSeg.curve);
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

  const segs = race.track.segments, N = segs.length;
  for (let n = 0; n < DRAW; n++) {
    const seg = segs[(baseSeg.index + n) % N];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = fogAlpha(n);
    seg.clip = maxY;
    const camZ = p.z - (seg.looped ? race.track.length : 0);
    project(seg.p1, p.x * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, p.x * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    seg.p1.world.x = 0; seg.p2.world.x = 0;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(seg);
    // maxY tracking via clip on next pass is approximated by screen.y check
    seg.clip = seg.p1.screen.y;
  }
  // paint far-to-near for sprites/karts/boxes
  for (let n = DRAW - 1; n > 0; n--) {
    const seg = segs[(baseSeg.index + n) % N];
    if (seg.p1.camera.z <= CAM_DEPTH) continue;
    const scale = seg.p1.screen.scale;
    const clipY = seg.clip || H;
    for (const spr of seg.sprites) {
      if (spr.kind === 'arch') { drawArch(seg); continue; }
      const sx = seg.p1.screen.x + scale * spr.offset * ROAD_W * W / 2;
      const sy = seg.p1.screen.y;
      if (sy > clipY + 4 && n > 2) continue;
      drawProp(spr.kind, sx, sy, scale * 560);
    }
    if (seg.pad !== null && seg.padCool <= 0) drawPad(seg);
    for (const box of seg.boxes) {
      if (box.taken > 0) continue;
      const sx = seg.p1.screen.x + scale * box.offset * ROAD_W * W / 2;
      drawItemBox(sx, seg.p1.screen.y, scale * 190, race.time + n * 0.05);
    }
    for (const r of race.rivals) {
      const rSeg = findSegment(race.track, r.z);
      if (rSeg.index !== seg.index) continue;
      const pct = (r.z % SEG_LEN) / SEG_LEN;
      const sx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) +
        lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct) * r.x * ROAD_W * W / 2;
      const sy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const sc = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct) * 1650;
      drawKart(sx, sy, sc, r.color, { spin: r.spinT > 0 ? r.spinT : 0, boost: r.boostT > 0, num: race.rivals.indexOf(r) + 1 });
      if (sc > 0.2 && sc < 0.95) {
        ctx.fillStyle = 'rgba(20,16,50,0.75)';
        ctx.font = `700 ${Math.min(19, Math.max(11, sc * 34))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const label = r.name;
        const tw = ctx.measureText(label).width + 14;
        roundRect(sx - tw / 2, sy - sc * 118 - 24, tw, 22, 11); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(label, sx, sy - sc * 118 - 8);
      }
    }
    for (const b of race.bubbles) {
      if (findSegment(race.track, b.z).index !== seg.index) continue;
      const sx = seg.p1.screen.x + scale * b.x * ROAD_W * W / 2;
      const sy = seg.p1.screen.y - scale * 26000;
      const rad = Math.max(4, scale * 15000);
      ctx.fillStyle = 'rgba(160,230,255,0.35)';
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(sx - rad * 0.35, sy - rad * 0.35, rad * 0.22, 0, 7); ctx.fill();
    }
  }

  // player kart, bottom centre, leaning with steering
  const steer = (keys.ArrowLeft || keys.KeyA ? -1 : 0) + (keys.ArrowRight || keys.KeyD ? 1 : 0);
  const bounce = Math.sin(performance.now() / 45) * (p.speed / MAX_SPEED) * 3 * (p.offroad ? 3.2 : 1);
  ctx.save();
  ctx.translate(W / 2, H - 26 + bounce);
  ctx.rotate(steer * 0.045 + (p.spinT > 0 ? Math.sin(p.spinT * 16) * 0.6 : 0));
  ctx.translate(-W / 2, -(H - 26));
  drawKart(W / 2, H - 18 + bounce, 1.38, p.color, {
    boost: p.boostT > 0, star: p.starT > 0, spin: p.spinT > 0 ? p.spinT : 0, num: 8,
  });
  ctx.restore();
  // sparks over the road, under the HUD
  for (const s of sparks) {
    ctx.globalAlpha = Math.max(0, Math.min(1, s.life * 2.4));
    ctx.fillStyle = s.color;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.s, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // slipstream / boost wind streaks rushing past the kart
  if ((p.drafting && p.draftCool <= 0) || p.boostT > 0) {
    ctx.strokeStyle = (p.drafting && p.draftCool <= 0) ? 'rgba(160,240,255,0.75)' : 'rgba(255,200,120,0.55)';
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1;
      const yy = 300 + ((i * 67 + performance.now() / 2.2) % 360);
      const xx = W / 2 + side * (190 + (i * 53) % 330);
      ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx + side * 26, yy + 34 + (i % 4) * 10); ctx.stroke();
    }
  }
  ctx.restore();

  drawConfetti();
  drawHUD();
}

function drawPad(seg) {
  const x1 = seg.p1.screen.x, y1 = seg.p1.screen.y, w1 = seg.p1.screen.w;
  const x2 = seg.p2.screen.x, y2 = seg.p2.screen.y, w2 = seg.p2.screen.w;
  // boost pad: glowing chevrons on the racing line
  const pulse = 0.75 + Math.sin(performance.now() / 160 + seg.index) * 0.25;
  for (let i = 0; i < 3; i++) {
    const t1 = i / 3, t2 = t1 + 0.24;
    const cx1 = lerp(x1, x2, t1) + lerp(w1, w2, t1) * seg.pad;
    const cx2 = lerp(x1, x2, t2) + lerp(w1, w2, t2) * seg.pad;
    // chevrons stretch over ~3 segment bands so the pad reads at speed
    const cy1 = lerp(y1, y2, t1), cy2 = y1 - (y1 - y2) * (1.6 + t2 * 2.2);
    const pw1 = lerp(w1, w2, t1) * 0.3, pw2 = lerp(w1, w2, t2) * 0.3;
    ctx.fillStyle = i === 1 ? `rgba(255,214,10,${pulse})` : `rgba(255,133,0,${pulse})`;
    ctx.beginPath();
    ctx.moveTo(cx1 - pw1, cy1);
    ctx.lineTo(cx2, cy2);
    ctx.lineTo(cx1 + pw1, cy1);
    ctx.lineTo(cx1 + pw1 * 0.55, cy1);
    ctx.lineTo(cx2, cy2 + (cy1 - cy2) * 0.45);
    ctx.lineTo(cx1 - pw1 * 0.55, cy1);
    ctx.closePath(); ctx.fill();
  }
}

function drawSegment(seg) {
  const c = COLORS[seg.color] || COLORS.light;
  const x1 = seg.p1.screen.x, y1 = seg.p1.screen.y, w1 = seg.p1.screen.w;
  const x2 = seg.p2.screen.x, y2 = seg.p2.screen.y, w2 = seg.p2.screen.w;
  // grass / harbour apron with mow stripes
  ctx.fillStyle = c.grass; ctx.fillRect(0, y2, W, y1 - y2);
  ctx.fillStyle = c.grass2;
  ctx.fillRect(0, y2, W * 0.16, y1 - y2);
  ctx.fillRect(W * 0.84, y2, W * 0.16, y1 - y2);
  const r1 = w1 / 7, r2 = w2 / 7;
  polygon(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
  polygon(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
  polygon(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);
  if (c.lane) {
    const lw1 = Math.max(1, w1 * 0.018), lw2 = Math.max(1, w2 * 0.018);
    for (const f of [-1 / 3, 1 / 3]) {
      polygon(x1 + w1 * f - lw1, y1, x1 + w1 * f + lw1, y1,
        x2 + w2 * f + lw2, y2, x2 + w2 * f - lw2, y2, c.lane);
    }
  }
  if (seg.color === 'start' || seg.color === 'finish') {
    // chequered start/finish band
    const cols = 12;
    for (let i = 0; i < cols; i++) {
      const f1 = -1 + (2 * i) / cols, f2 = -1 + (2 * (i + 1)) / cols;
      ctx.fillStyle = (i + seg.index) % 2 ? '#14142b' : '#ffffff';
      polygon(x1 + w1 * f1, y1, x1 + w1 * f2, y1, x2 + w2 * f2, y2, x2 + w2 * f1, y2, ctx.fillStyle);
    }
  }
  if (seg.fog > 0.01) {
    ctx.fillStyle = `rgba(255,170,150,${seg.fog * 0.55})`;
    ctx.fillRect(0, y2, W, y1 - y2);
  }
}

function drawArch(seg) {
  const scale = seg.p1.screen.scale;
  const cx = seg.p1.screen.x, cy = seg.p1.screen.y, w = seg.p1.screen.w;
  const hgt = scale * 540000;
  if (hgt < 8 || hgt > 300 || w < 10) return; // passing under: don't fill the screen
  ctx.fillStyle = '#3a2a6b';
  ctx.fillRect(cx - w - 14 * scale * 60, cy - hgt, Math.max(2, w * 0.045), hgt);
  ctx.fillRect(cx + w, cy - hgt, Math.max(2, w * 0.045), hgt);
  const bannerH = Math.max(6, hgt * 0.16);
  const g = ctx.createLinearGradient(cx - w, 0, cx + w, 0);
  g.addColorStop(0, '#ff5d8f'); g.addColorStop(0.5, '#ffd60a'); g.addColorStop(1, '#00e5ff');
  ctx.fillStyle = g;
  roundRect(cx - w - 10, cy - hgt, w * 2 + 20, bannerH, bannerH * 0.3); ctx.fill();
  if (bannerH > 11) {
    ctx.fillStyle = '#241447';
    ctx.font = `900 ${bannerH * 0.62}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('NEON HARBOR', cx, cy - hgt + bannerH * 0.54);
  }
  // bunting
  for (let i = 0; i < 14; i++) {
    const f = i / 13, bx = cx - w + f * w * 2;
    const by = cy - hgt + bannerH + Math.sin(f * Math.PI) * bannerH * 0.5;
    ctx.fillStyle = ['#ff5d8f', '#ffd60a', '#4cc9f0', '#80ed99'][i % 4];
    ctx.beginPath();
    ctx.moveTo(bx - bannerH * 0.22, by);
    ctx.lineTo(bx + bannerH * 0.22, by);
    ctx.lineTo(bx, by + bannerH * 0.55);
    ctx.closePath(); ctx.fill();
  }
}

// -------------------------------------------------------------------- HUD --
function panel(x, y, w, h, r = 16) {
  ctx.fillStyle = 'rgba(24,16,54,0.72)';
  roundRect(x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5;
  roundRect(x, y, w, h, r); ctx.stroke();
}
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');

function drawHUD() {
  const p = race.player;
  // position + lap
  panel(24, 22, 218, 108);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffd60a';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.fillText(ordinal(race.position || 8), 42, 84);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillText(`LAP ${Math.min(p.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 44, 116);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('of 8 karts', 150, 116);
  // live standings tower
  if (mode !== 'menu') {
    const tower = computePositions(race);
    panel(24, 142, 168, 8 * 27 + 14, 14);
    tower.forEach((r, i) => {
      const y = 142 + 24 + i * 27;
      if (r.isPlayer) {
        ctx.fillStyle = 'rgba(0,229,255,0.30)';
        roundRect(32, y - 17, 152, 24, 8); ctx.fill();
      }
      ctx.fillStyle = r.color;
      ctx.beginPath(); ctx.arc(52, y - 5, 8, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = (r.isPlayer ? '800' : '600') + ' 17px system-ui, sans-serif';
      ctx.fillText(`${i + 1}  ${r.name}`, 68, y);
    });
  }
  // drift charge bar under the player kart
  if (p.drifting || p.driftCharge > 0) {
    const tier = driftTier(p.driftCharge);
    const bw = 260, bx = W / 2 - bw / 2, by = H - 252;
    ctx.fillStyle = 'rgba(24,16,54,0.72)';
    roundRect(bx - 8, by - 26, bw + 16, 44, 12); ctx.fill();
    ctx.fillStyle = tier === 2 ? '#ff8500' : tier === 1 ? '#4cc9f0' : '#ffffff';
    ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(tier === 2 ? 'SUPER MINI-TURBO READY!' : tier === 1 ? 'MINI-TURBO READY!' : 'DRIFTING…', W / 2, by - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    roundRect(bx, by, bw, 10, 5); ctx.fill();
    ctx.fillStyle = tier === 2 ? '#ff8500' : tier === 1 ? '#4cc9f0' : '#bde0fe';
    roundRect(bx, by, bw * clamp01(p.driftCharge / 1.6), 10, 5); ctx.fill();
    ctx.textAlign = 'left';
  }
  // times
  panel(W - 252, 22, 228, 108);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px ui-monospace, monospace';
  ctx.fillText(fmtTime(race.time), W - 232, 62);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText('LAST  ' + (p.lastLap ? fmtTime(p.lastLap) : '--:--.-'), W - 232, 90);
  ctx.fillText('BEST  ' + (p.bestLap ? fmtTime(p.bestLap) : '--:--.-'), W - 232, 114);
  // speed
  const kmh = Math.round((p.speed / MAX_SPEED) * 148);
  panel(W - 252, H - 118, 228, 96);
  ctx.fillStyle = p.boostT > 0 ? '#ff8500' : '#ffffff';
  ctx.font = '900 52px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(kmh), W - 110, H - 52);
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText('km/h', W - 44, H - 52);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  roundRect(W - 232, H - 40, 188, 10, 5); ctx.fill();
  ctx.fillStyle = p.boostT > 0 ? '#ff8500' : '#00e5ff';
  roundRect(W - 232, H - 40, 188 * clamp01(p.speed / (MAX_SPEED * 1.32)), 10, 5); ctx.fill();
  ctx.textAlign = 'left';
  // item slot
  panel(24, H - 118, 150, 96);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText('ITEM  [SPACE]', 40, H - 92);
  if (p.item) drawItemIcon(p.item, 99, H - 58, 26);
  else {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
    roundRect(72, H - 82, 54, 54, 12); ctx.stroke(); ctx.setLineDash([]);
  }
  if (p.starT > 0 || p.boostT > 0) {
    ctx.fillStyle = '#ffd60a'; ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText(p.starT > 0 ? '★ STAR POWER' : 'BOOST!', 40, H - 30);
  }
  if (p.drafting && p.draftCool <= 0) {
    panel(W / 2 - 130, H - 232, 260, 34, 17);
    ctx.fillStyle = '#a0f0ff'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SLIPSTREAM CHARGING…', W / 2, H - 209);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; roundRect(W / 2 - 110, H - 204, 220, 5, 3); ctx.fill();
    ctx.fillStyle = '#00e5ff'; roundRect(W / 2 - 110, H - 204, 220 * clamp01(p.draftT / 0.8), 5, 3); ctx.fill();
    ctx.textAlign = 'left';
  }
  // progress strip with every racer
  const px = 300, pw = W - 600, py = 40;
  panel(px - 14, py - 18, pw + 28, 52, 14);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(px, py + 8); ctx.lineTo(px + pw, py + 8); ctx.stroke();
  for (let l = 1; l < TOTAL_LAPS; l++) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(px + pw * l / TOTAL_LAPS - 1, py, 2, 16);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('🏁', px + pw + 2, py + 13);
  const sorted = [...race.racers].sort((a, b) => (b.place || 9) - (a.place || 9));
  for (const r of sorted) {
    const prog = clamp01(((r.lap - 1) + r.z / race.track.length) / TOTAL_LAPS);
    const dx = px + prog * pw;
    ctx.fillStyle = r.color;
    ctx.beginPath(); ctx.arc(dx, py + 8, r.isPlayer ? 10 : 7, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r.isPlayer ? 3 : 1.5; ctx.stroke();
  }
  ctx.textAlign = 'left';
  // centre message / countdown
  if (race.state === 'countdown' && mode !== 'menu') {
    const n = Math.min(3, Math.ceil(race.countT));
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < 4 - n ? '#ff3355' : 'rgba(40,30,70,0.85)';
      ctx.beginPath(); ctx.arc(W / 2 - 70 + i * 70, 168, 27, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 12;
    ctx.fillText(n > 0 ? String(n) : 'GO!', W / 2, 268);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
  } else if (race.messageT > 0 && race.message) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd60a';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10;
    ctx.fillText(race.message, W / 2, 190);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
  }
  if (mode === 'menu') drawMenu();
  if (mode === 'paused') overlayText('PAUSED', 'P to resume · R restart');
  if (mode === 'done') drawResults();
}

function drawItemIcon(item, x, y, r) {
  ctx.save(); ctx.translate(x, y);
  if (item === 'boost') {
    ctx.fillStyle = '#ff8500';
    ctx.beginPath();
    ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.85, -r * 0.1, r * 0.4, r * 0.75);
    ctx.lineTo(r * 0.12, r * 0.45); ctx.lineTo(0, r); ctx.lineTo(-r * 0.12, r * 0.45);
    ctx.lineTo(-r * 0.4, r * 0.75); ctx.quadraticCurveTo(-r * 0.85, -r * 0.1, 0, -r);
    ctx.fill();
    ctx.fillStyle = '#ffd60a';
    ctx.beginPath(); ctx.ellipse(0, r * 0.25, r * 0.3, r * 0.5, 0, 0, 7); ctx.fill();
  } else if (item === 'star') {
    ctx.fillStyle = '#ffd60a'; star(0, 0, r);
    ctx.strokeStyle = '#ff8500'; ctx.lineWidth = 3; star(0, 0, r); ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(160,230,255,0.4)';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.9, 0, 7); ctx.fill();
    ctx.strokeStyle = '#bde0fe'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(-r * 0.32, -r * 0.32, r * 0.2, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function overlayText(title, sub) {
  ctx.fillStyle = 'rgba(18,10,42,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 72px system-ui, sans-serif';
  ctx.fillText(title, W / 2, H / 2 - 10);
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText(sub, W / 2, H / 2 + 42);
  ctx.textAlign = 'left';
}

function drawMenu() {
  ctx.fillStyle = 'rgba(18,10,42,0.42)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 96px system-ui, sans-serif';
  ctx.shadowColor = 'rgba(255,93,143,0.8)'; ctx.shadowBlur = 26;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('NEON HARBOR', W / 2, 196);
  ctx.shadowColor = 'rgba(0,229,255,0.9)';
  ctx.fillStyle = '#7bf1ff';
  ctx.fillText('KART', W / 2, 292);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 25px system-ui, sans-serif';
  ctx.fillText('3 laps · 8 karts · item boxes · one harbour sunset', W / 2, 344);
  ctx.font = '500 21px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText('↑ / W accelerate    ↓ / S brake    ← → steer    SPACE use item', W / 2, 388);
  ctx.fillText('Hold SHIFT while steering to drift — release for a mini-turbo!', W / 2, 414);
  ctx.fillText('Tuck in behind a rival to charge a slipstream burst!', W / 2, 440);
  ctx.fillText('Grab ? boxes and boost pads: BOOST, BUBBLE, STAR. Cross first!', W / 2, 466);
  const pulse = 1 + Math.sin(performance.now() / 280) * 0.03;
  ctx.save(); ctx.translate(W / 2, 532); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#ff5d8f';
  roundRect(-190, -38, 380, 76, 38); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('▶  START RACE', 0, 12);
  ctx.restore();
  if (best) {
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillStyle = '#ffd60a';
    ctx.fillText(`Best: ${ordinal(best.place)} · ${fmtTime(best.time)} · grade ${best.grade}`, W / 2, 592);
  }
  ctx.textAlign = 'left';
}

function drawResults() {
  const p = race.player;
  ctx.fillStyle = 'rgba(18,10,42,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = race.position === 1 ? '#ffd60a' : '#ffffff';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14;
  ctx.fillText(race.position === 1 ? '🏆 YOU WIN!' : 'FINISH ' + ordinal(race.position), W / 2, 210);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 30px system-ui, sans-serif';
  ctx.fillText(`Time ${fmtTime(p.finishTime)}   ·   Best lap ${fmtTime(p.bestLap)}   ·   Grade ${gradeFor(race.position, p.finishTime)}`, W / 2, 272);
  const sorted = computePositions(race);
  sorted.forEach((r, i) => {
    const y = 330 + i * 40;
    ctx.fillStyle = r.isPlayer ? 'rgba(0,229,255,0.28)' : 'rgba(255,255,255,0.10)';
    roundRect(W / 2 - 250, y - 28, 500, 36, 10); ctx.fill();
    ctx.fillStyle = r.color;
    ctx.beginPath(); ctx.arc(W / 2 - 210, y - 10, 11, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = (r.isPlayer ? '800' : '600') + ' 22px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}.  ${r.name}`, W / 2 - 185, y - 2);
    ctx.textAlign = 'right';
    ctx.fillText(r.finished ? fmtTime(r.finishTime) : 'lap ' + r.lap, W / 2 + 225, y - 2);
    ctx.textAlign = 'center';
  });
  ctx.fillStyle = '#7bf1ff';
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillText('Press ENTER to race again', W / 2, 686);
  ctx.textAlign = 'left';
}

function drawConfetti() {
  for (const c of confetti) {
    ctx.save();
    ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2);
    ctx.restore();
  }
}
function burstConfetti() {
  const cols = ['#ff5d8f', '#ffd60a', '#00e5ff', '#80ed99', '#c77dff', '#ff9770'];
  for (let i = 0; i < 220; i++) {
    confetti.push({
      x: Math.random() * W, y: -30 - Math.random() * 320,
      vx: (Math.random() - 0.5) * 90, vy: 130 + Math.random() * 190,
      rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 9,
      s: 8 + Math.random() * 11, color: cols[i % cols.length],
    });
  }
}

// ------------------------------------------------------------------- loop --
let last = performance.now(), prevItem = null, prevState = race.state, prevLap = 1;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (mode === 'race') {
    const input = {
      left: !!(keys.ArrowLeft || keys.KeyA),
      right: !!(keys.ArrowRight || keys.KeyD),
      up: !!(keys.ArrowUp || keys.KeyW),
      down: !!(keys.ArrowDown || keys.KeyS),
      drift: !!(keys.ShiftLeft || keys.ShiftRight || keys.KeyX),
    };
    // sub-step for stable physics at low frame rates
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < steps; i++) stepRace(race, input, dt / steps);
    const p = race.player;
    if (prevState === 'countdown' && race.state === 'racing') jingle([660, 880, 1320]);
    if (p.item && p.item !== prevItem) jingle([880, 1174, 1568]);
    if (p.lap !== prevLap && race.state === 'racing') {
      jingle([784, 988, 1175]);
      race.message = p.lap >= TOTAL_LAPS ? 'FINAL LAP!' : 'LAP ' + p.lap;
      race.messageT = 1.6;
    }
    prevItem = p.item; prevState = race.state; prevLap = p.lap;
    shake = p.offroad && p.speed > MAX_SPEED * 0.25 ? 5 : Math.max(0, shake - dt * 22);
    if (engineGain && !muted) {
      engineOsc.frequency.value = 55 + (p.speed / MAX_SPEED) * 165 + (p.boostT > 0 ? 36 : 0);
      engineGain.gain.value = race.state === 'racing' ? 0.028 + (p.speed / MAX_SPEED) * 0.03 : 0.012;
    }
    if (race.state === 'finished' && mode === 'race') {
      mode = 'done';
      burstConfetti();
      jingle(race.position === 1 ? [523, 659, 784, 1046, 1318] : [523, 659, 784]);
      const grade = gradeFor(race.position, p.finishTime);
      if (!best || race.position < best.place || (race.position === best.place && p.finishTime < best.time)) {
        best = { place: race.position, time: p.finishTime, grade };
        try { localStorage.setItem('neon-harbor-kart-best', JSON.stringify(best)); } catch (e) { /* private mode */ }
      }
    }
  }
  for (const c of confetti) {
    c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    if (c.y > H + 30) c.y = -30;
  }
  // drift sparks + boost exhaust particles around the player kart
  const pp = race.player;
  if (mode === 'race' && pp.drifting) {
    const tier = driftTier(pp.driftCharge);
    for (let i = 0; i < 4; i++) sparks.push({
      x: W / 2 + (Math.random() - 0.5) * 210, y: H - 34 + Math.random() * 16,
      vx: -pp.drifting * (60 + Math.random() * 160), vy: -(30 + Math.random() * 110),
      life: 0.45, color: tier === 2 ? '#ff8500' : tier === 1 ? '#4cc9f0' : '#e8f6ff',
      s: 3 + Math.random() * 5,
    });
  }
  if (mode === 'race' && pp.boostT > 0) {
    for (let i = 0; i < 3; i++) sparks.push({
      x: W / 2 + (Math.random() - 0.5) * 90, y: H - 26,
      vx: (Math.random() - 0.5) * 60, vy: 160 + Math.random() * 200,
      life: 0.35, color: ['#ffd60a', '#ff8500', '#7bf1ff'][i % 3], s: 4 + Math.random() * 6,
    });
  }
  sparks = sparks.filter((s) => (s.life -= dt) > 0);
  for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 260 * dt; }
  render();
}

function startRace() {
  race = createRace();
  computePositions(race);
  mode = 'race';
  prevItem = null; prevState = race.state; prevLap = 1;
  confetti = [];
  ensureAudio();
  if (audio && audio.state === 'suspended') audio.resume();
}

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'Enter' && (mode === 'menu' || mode === 'done')) startRace();
  if (e.code === 'Space' && mode === 'race') {
    const used = useItem(race);
    if (used === 'boost') jingle([440, 660, 990]);
    if (used === 'star') jingle([784, 988, 1175, 1568]);
    if (used === 'bubble') beep(520, 0.2, 'sine', 0.06);
  }
  if (e.code === 'KeyP') {
    if (mode === 'race') { mode = 'paused'; if (engineGain) engineGain.gain.value = 0; }
    else if (mode === 'paused') mode = 'race';
  }
  if (e.code === 'KeyR' && mode !== 'menu') startRace();
  if (e.code === 'KeyM') {
    muted = !muted;
    if (engineGain) engineGain.gain.value = 0;
  }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  if (mode === 'menu' || mode === 'done') { startRace(); return; }
  const r = canvas.getBoundingClientRect();
  const fx = (e.clientX - r.left) / r.width;
  keys[fx < 0.4 ? 'ArrowLeft' : fx > 0.6 ? 'ArrowRight' : 'ArrowUp'] = true;
});
addEventListener('pointerup', () => {
  keys.ArrowLeft = keys.ArrowRight = keys.ArrowUp = false;
});

// ------------------------------------------------------- screenshot stage --
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  mode = 'race';
  const p = race.player;
  const drive = (seconds, steerFn) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      const seg = findSegment(race.track, p.z + SEG_LEN * 10);
      const target = Math.max(-0.7, Math.min(0.7, -seg.curve * 0.13));
      const input = { up: true, down: false, left: p.x > target + 0.05, right: p.x < target - 0.05 };
      if (steerFn) steerFn(input, t);
      stepRace(race, input, 1 / 60);
    }
  };
  if (shot === 'grid') {
    race.countT = 2.4; // two red lights lit, full grid ahead
    computePositions(race);
  } else if (shot === 'race') {
    race.state = 'racing'; race.countT = 0;
    // mid-pack on lap 2, drifting with a super mini-turbo charged,
    // boost pad on the line ahead, rivals spread around the player
    const padSeg = race.track.padRows[0];
    p.lap = 2; p.z = (padSeg - 17) * SEG_LEN; p.x = -0.15;
    p.speed = MAX_SPEED * 0.94; p.item = 'bubble';
    p.drifting = 1; p.driftCharge = 1.85; p.wasDrifting = true;
    p.drafting = true; p.draftT = 0.62;
    const ahead = [9, 22, 33], behind = [-14, -24, -36, -50];
    race.rivals.forEach((r, i) => {
      r.lap = 2; r.speed = MAX_SPEED * 0.88;
      if (i < ahead.length) { r.z = p.z + SEG_LEN * ahead[i]; r.x = [-0.5, 0.42, -0.1][i]; }
      else { r.z = p.z + SEG_LEN * behind[i - 3]; r.x = [0.5, -0.45, 0.15, -0.2][i - 3]; }
      if (i === 0) r.boostT = 1.2; // rival ahead firing its own boost
    });
    for (let i = 0; i < 46; i++) sparks.push({
      x: W / 2 + (Math.random() - 0.5) * 240, y: H - 40 + Math.random() * 26,
      vx: 0, vy: 0, life: 0.4, color: i % 3 ? '#ff8500' : '#ffd60a', s: 2 + Math.random() * 3.5,
    });
    race.time = 96.4; p.lastLap = 58.9; p.bestLap = 58.9;
    race.message = ''; race.messageT = 0;
    computePositions(race);
  } else if (shot === 'item') {
    race.state = 'racing'; race.countT = 0;
    // approaching an item-box row with star power lit, bubble away
    const rowSeg = race.track.boxRows[1];
    p.z = (rowSeg - 26) * SEG_LEN; p.x = 0; p.speed = MAX_SPEED * 0.86; p.lap = 2;
    const ahead = [12, 20, 30, 42], behind = [-16, -28, -44];
    race.rivals.forEach((r, i) => {
      r.lap = 2; r.speed = MAX_SPEED * 0.8;
      if (i < ahead.length) { r.z = p.z + SEG_LEN * ahead[i]; r.x = [-0.55, 0.5, -0.2, 0.25][i]; }
      else { r.z = p.z + SEG_LEN * behind[i - 4]; r.x = [0.45, -0.4, 0.1][i - 4]; }
    });
    p.item = 'star'; useItem(race);
    p.item = 'bubble'; useItem(race); if (race.bubbles[0]) race.bubbles[0].z += SEG_LEN * 7;
    p.item = 'boost';
    race.time = 74.3; p.lastLap = 71.2; p.bestLap = 71.2;
    computePositions(race);
  } else if (shot === 'finish') {
    race.state = 'racing'; race.countT = 0;
    p.lap = TOTAL_LAPS; p.z = race.track.length - SEG_LEN * 26;
    p.speed = MAX_SPEED * 0.92; p.boostT = 1.6; p.x = 0.1;
    race.rivals.forEach((r, i) => {
      r.speed = MAX_SPEED * 0.8;
      if (i < 2) {
        // lapped traffic ahead on the home straight, player still P1
        r.lap = TOTAL_LAPS - 1;
        r.z = race.track.length - SEG_LEN * (10 - i * 6);
        r.x = i === 0 ? -0.58 : 0.55;
      } else {
        r.lap = TOTAL_LAPS;
        r.z = race.track.length - SEG_LEN * (48 + i * 17);
        r.x = [-0.5, 0.45, -0.2, 0.6, -0.6][i - 2];
      }
    });
    race.time = 214.6; p.lastLap = 69.8; p.bestLap = 69.8;
    race.message = 'FINISH LINE!'; race.messageT = 2;
    computePositions(race);
    burstConfetti();
    for (const c of confetti) c.y = Math.random() * H * 0.75;
  }
  render();
} else {
  computePositions(race);
  requestAnimationFrame(frame);
}
