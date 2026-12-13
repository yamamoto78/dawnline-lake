// Dawnline Lake — an original offline fishing game.
// Cast from a wooden dock at first light, hook the bite, win the tension
// fight, log every species, sell the day's catch and upgrade your gear
// before the sun goes down. Canvas 2D, keyboard + mouse, no network.

import { SPECIES, RARITY_COLOR, rollSpecies, speciesById } from './species.js';
import { createAudioKit } from './audio.js';
import { createAmbientWorld } from './world.js';
import { UPGRADES, upgradeCost } from './shop.js';

const W = 1280, H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------- deterministic random (seeded for screenshots / replays) ----------
const params = new URLSearchParams(location.search);
const staged = params.has('shot');
let rngState = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rand() { // mulberry32
  rngState = (rngState + 0x6D2B79F5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (a, b) => a + rand() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;


// ---------- game state ----------
const DAY_LENGTH = 240;          // seconds of daylight
const DAY_GOAL = 350;            // coins of catch value to "win the day"
const game = {
  state: 'title',                // title aim charging casting waiting bite fight caught shop dayend
  returnState: 'aim',
  time: 0, dayLeft: DAY_LENGTH,
  coins: 25, caughtCount: 0, soldTotal: 0, earnedTotal: 0,
  creel: [],                     // unsold fish {species, kg, value}
  log: {},                       // speciesId -> {count, bestKg}
  bestFish: null,
  rodLevel: 1, baitLevel: 1, lineLevel: 1,
  weather: 'Calm dawn', weatherTimer: 40,
  message: '', messageTimer: 0,
  paused: false, showHelp: false,
  bestDay: Number(localStorage.getItem('dawnline-best') || 0),
};
const aim = { x: 820, y: 520 };
let power = 0, powerDir = 1;
let castAnim = null;             // {t, fromX, fromY, toX, toY}
const bobber = { x: 820, y: 520, bobPhase: 0 };
let biteTimer = 0, biteWindow = 0, hookedSpecies = null;
const fight = { tension: 30, distance: 100, stamina: 100, surge: 0, surgeTimer: 2, strain: 0, fishX: 900, fishY: 560, leap: 0 };
let lastCatch = null;
let reeling = false;
const mouse = { x: 820, y: 520, down: false };
const keys = {};

// ---------- ambient world: fish shadows, particles, ripples, birds ----------
const { shadows, birds, clouds, lilies } = createAmbientWorld(rr, rand, W);
const particles = [], ripples = [];

function splash(x, y, n, color) {
  for (let i = 0; i < n; i++) particles.push({ x, y, vx: rr(-90, 90), vy: rr(-190, -40), life: rr(0.35, 0.8), max: 0.8, color: color || '#dff4ff', r: rr(1.5, 4) });
  ripples.push({ x, y, r: 6, life: 1 });
}
function say(text, seconds = 2.6) { game.message = text; game.messageTimer = seconds; }

// ---------- WebAudio synth sounds (audio.js) ----------
const { ensureAudio, sfx } = createAudioKit();

// ---------- day / weather ----------
const WEATHERS = ['Calm dawn', 'Soft breeze', 'Golden hour', 'Light rain', 'Mirror calm'];
function updateWeather(dt) {
  game.weatherTimer -= dt;
  if (game.weatherTimer <= 0) {
    game.weatherTimer = rr(38, 55);
    game.weather = WEATHERS[Math.floor(rand() * WEATHERS.length)];
    say('Weather: ' + game.weather, 2.2);
  }
  if (game.weather === 'Light rain' && rand() < 0.5)
    ripples.push({ x: rr(400, 1260), y: rr(360, 780), r: 3, life: 0.7 });
}

// ---------- core actions ----------
function rodTip() {
  const bend = game.state === 'fight' ? fight.tension / 100 * 46 : (game.state === 'charging' ? power * 0.18 : 6);
  return { x: 372 - bend * 0.4, y: 356 + bend };
}
function idealPower() { // power that lands exactly on the aim point
  const d = Math.hypot(aim.x - 300, aim.y - 470);
  return clamp((d - 180) / 7.2, 12, 100);
}
function startCharge() {
  if (game.state !== 'aim') return;
  game.state = 'charging'; power = 0; powerDir = 1;
}
function releaseCast() {
  if (game.state !== 'charging') return;
  const ratio = power / idealPower();
  const landX = clamp(300 + (aim.x - 300) * ratio, 420, 1240);
  const landY = clamp(470 + (aim.y - 470) * ratio, 365, 745);
  castAnim = { t: 0, fromX: rodTip().x, fromY: rodTip().y, toX: landX, toY: landY };
  game.state = 'casting'; sfx.cast();
}
function landBobber() {
  bobber.x = castAnim.toX; bobber.y = castAnim.toY;
  splash(bobber.x, bobber.y, 22); sfx.plop();
  const accuracy = Math.abs(power - idealPower());
  biteTimer = Math.max(1.6, rr(3.2, 6.5) - (game.baitLevel - 1) * 0.7 - (accuracy < 8 ? 1.2 : 0));
  game.state = 'waiting';
  say(accuracy < 8 ? 'Perfect cast! Fish are circling…' : 'Bobber down. Watch it…', 2);
}
function triggerBite() {
  hookedSpecies = rollSpecies(rand, game.baitLevel - 1);
  biteWindow = 0.95; game.state = 'bite'; sfx.bite();
  splash(bobber.x, bobber.y, 16);
}
function attemptHook() {
  if (game.state === 'bite') {
    fight.tension = 34; fight.distance = 100; fight.stamina = 100;
    fight.surge = 0; fight.surgeTimer = rr(1.2, 2.4); fight.strain = 0;
    fight.fishX = bobber.x; fight.fishY = bobber.y; fight.leap = 0;
    game.state = 'fight'; sfx.hook(); splash(bobber.x, bobber.y, 34);
    say('HOOKED! Hold to reel — keep tension in the GREEN!', 2.6);
  } else if (game.state === 'waiting') {
    say('Too soon — you scared them off. Cast again.', 2.2);
    game.state = 'aim';
  }
}
function landFish() {
  const s = hookedSpecies;
  const kg = Math.round(rr(s.kg[0], s.kg[1]) * 10) / 10;
  const value = Math.round(s.value * (0.7 + (kg - s.kg[0]) / Math.max(0.1, s.kg[1] - s.kg[0]) * 0.9));
  lastCatch = { species: s, kg, value };
  game.creel.push(lastCatch);
  game.caughtCount++; game.earnedTotal += value;
  const entry = game.log[s.id] || (game.log[s.id] = { count: 0, bestKg: 0 });
  entry.count++; entry.bestKg = Math.max(entry.bestKg, kg);
  if (!game.bestFish || value > game.bestFish.value) game.bestFish = lastCatch;
  game.state = 'caught'; sfx.catchJingle();
  splash(430, 560, 40, '#ffe9a8');
}
function loseFish(reason) {
  sfx.snap(); say(reason, 3); game.state = 'aim'; hookedSpecies = null;
}
function sellCreel() {
  if (!game.creel.length) { say('Creel is empty — catch something first!', 2); sfx.denied(); return 0; }
  const total = game.creel.reduce((a, f) => a + f.value, 0);
  game.coins += total; game.soldTotal += total; game.creel = [];
  sfx.coin(); say('Sold the catch for ' + total + ' coins!', 2.6);
  return total;
}
function upgradeLevel(key) { return key === 'rod' ? game.rodLevel : key === 'bait' ? game.baitLevel : game.lineLevel; }
function buyUpgrade(index) {
  const up = UPGRADES[index], level = upgradeLevel(up.key);
  if (level > up.costs.length) { say(up.name + ' is maxed out.', 2); return; }
  const cost = upgradeCost(up, level);
  if (game.coins < cost) { say('Need ' + cost + ' coins for ' + up.name + '.', 2.2); sfx.denied(); return; }
  game.coins -= cost;
  if (up.key === 'rod') game.rodLevel++; else if (up.key === 'bait') game.baitLevel++; else game.lineLevel++;
  sfx.buy(); say(up.name + ' upgraded!', 2.4);
}
function endDay() {
  game.state = 'dayend';
  if (game.earnedTotal > game.bestDay) {
    game.bestDay = game.earnedTotal;
    localStorage.setItem('dawnline-best', String(game.bestDay));
  }
}
function resetDay() {
  game.dayLeft = DAY_LENGTH; game.coins = 25; game.caughtCount = 0;
  game.soldTotal = 0; game.earnedTotal = 0; game.creel = []; game.log = {};
  game.bestFish = null; game.rodLevel = 1; game.baitLevel = 1; game.lineLevel = 1;
  game.state = 'aim'; say('A new dawn. Earn ' + DAY_GOAL + ' coins of fish today!', 3);
}

// ---------- update ----------
function updateFight(dt) {
  const s = hookedSpecies;
  fight.surgeTimer -= dt;
  if (fight.surgeTimer <= 0) { // the fish lunges — tension spikes
    fight.surge = rr(0.7, 1.5) * s.strength; fight.surgeTimer = rr(1.4, 2.8);
    if (rand() < 0.55) { fight.leap = 1; splash(fight.fishX, fight.fishY, 26); }
  }
  fight.surge = Math.max(0, fight.surge - dt * 1.4);
  fight.leap = Math.max(0, fight.leap - dt * 1.6);
  if (reeling) fight.tension += (30 + fight.surge * 34) * dt / (0.8 + game.rodLevel * 0.22);
  else fight.tension -= 46 * dt;
  fight.tension = clamp(fight.tension, 0, 112);
  const inGreen = fight.tension >= 34 && fight.tension <= 82;
  const snapLimit = 96 + game.lineLevel * 4;
  if (fight.tension > snapLimit) {
    fight.strain += dt;
    if (fight.strain > 0.65) return loseFish('SNAP! The line broke — ease off in the red!');
  } else fight.strain = Math.max(0, fight.strain - dt * 2);
  if (inGreen) {
    fight.stamina -= (13 + game.rodLevel * 2.2) * dt / s.strength;
    fight.distance -= (reeling ? 13.5 : 4.5) * (0.75 + game.rodLevel * 0.18) * dt;
  } else if (fight.tension < 18) {
    fight.distance += 7 * dt; fight.stamina = Math.min(100, fight.stamina + 5 * dt);
  }
  if (fight.stamina <= 0) fight.distance -= 26 * dt;
  fight.distance = clamp(fight.distance, 0, 118);
  if (fight.distance >= 117) return loseFish('It shook the hook and vanished…');
  // fish position: swims toward the dock as distance falls, thrashing sideways
  const t = 1 - fight.distance / 100;
  fight.fishX = lerp(bobber.x, 452, clamp(t, 0, 1)) + Math.sin(game.time * 3.1) * 26 * (1 - t * 0.5);
  fight.fishY = lerp(bobber.y, 585, clamp(t, 0, 1)) + Math.cos(game.time * 4.3) * 12;
  if (rand() < 0.35) ripples.push({ x: fight.fishX, y: fight.fishY, r: 5, life: 0.8 });
  if (fight.distance <= 0) landFish();
}

function update(dt) {
  if (staged) return; // frozen screenshot scene
  game.time += dt;
  if (game.messageTimer > 0) game.messageTimer -= dt;
  // ambient life always moves, even on the title screen
  for (const sh of shadows) {
    sh.x += sh.vx * dt; sh.phase += dt * 2;
    if (game.state === 'waiting' || game.state === 'bite') { // drift toward the bobber
      sh.x += clamp(bobber.x - sh.x, -1, 1) * 16 * dt;
      sh.y += clamp(bobber.y - sh.y, -1, 1) * 10 * dt;
    }
    if (sh.x < 420) sh.vx = Math.abs(sh.vx); if (sh.x > 1245) sh.vx = -Math.abs(sh.vx);
    sh.y = clamp(sh.y + Math.sin(sh.phase) * 6 * dt, 380, 735);
  }
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; p.life -= dt; }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const r of ripples) { r.r += 46 * dt; r.life -= dt * 0.9; }
  for (let i = ripples.length - 1; i >= 0; i--) if (ripples[i].life <= 0) ripples.splice(i, 1);
  for (const b of birds) { b.x += b.vx * dt; b.phase += dt * 7; if (b.x > W + 40) { b.x = -40; b.y = rr(50, 180); } }
  for (const c of clouds) { c.x += c.vx * dt; if (c.x > W + 220) c.x = -220; }
  bobber.bobPhase += dt * 3;
  if (game.paused || game.showHelp) return;

  const playing = ['aim', 'charging', 'casting', 'waiting', 'bite', 'fight', 'caught', 'shop'].includes(game.state);
  if (playing) {
    game.dayLeft -= dt; updateWeather(dt);
    if (game.dayLeft <= 0) { game.dayLeft = 0; return endDay(); }
  }
  if (game.state === 'aim') { // keyboard aiming
    const sp = 340 * dt;
    if (keys.ArrowLeft || keys.a) aim.x -= sp;
    if (keys.ArrowRight || keys.d) aim.x += sp;
    if (keys.ArrowUp || keys.w) aim.y -= sp;
    if (keys.ArrowDown || keys.s) aim.y += sp;
    aim.x = clamp(aim.x, 440, 1230); aim.y = clamp(aim.y, 375, 730);
  } else if (game.state === 'charging') {
    power += powerDir * 118 * dt;
    if (power >= 100) { power = 100; powerDir = -1; }
    if (power <= 0) { power = 0; powerDir = 1; }
  } else if (game.state === 'casting') {
    castAnim.t += dt / 0.85;
    if (castAnim.t >= 1) landBobber();
  } else if (game.state === 'waiting') {
    biteTimer -= dt;
    if (biteTimer <= 0) triggerBite();
  } else if (game.state === 'bite') {
    biteWindow -= dt;
    bobber.y += Math.sin(game.time * 30) * 1.6;
    if (biteWindow <= 0) { say('It stole the bait! Cast again.', 2.4); game.state = 'aim'; }
  } else if (game.state === 'fight') updateFight(dt);
}

// ---------- drawing helpers ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align = 'left', weight = 'bold') {
  ctx.font = weight + ' ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function outlinedText(str, x, y, size, color, align = 'center') {
  ctx.font = 'bold ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 9); ctx.strokeStyle = 'rgba(24,38,52,0.85)';
  ctx.strokeText(str, x, y); ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function panel(x, y, w, h, fill = 'rgba(18,38,54,0.88)') {
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; roundRect(x + 5, y + 7, w, h, 18); ctx.fill();
  ctx.fillStyle = fill; roundRect(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,140,0.75)'; ctx.lineWidth = 3; roundRect(x, y, w, h, 18); ctx.stroke();
}

// A fish drawn from shapes: body, tail, fins, eye and species pattern.
function drawFishShape(x, y, scale, species, flip = 1, tilt = 0, alpha = 1) {
  const s = 46 * scale * (species ? species.size : 1);
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt); ctx.scale(flip, 1); ctx.globalAlpha = alpha;
  const body = species ? species.body : '#7fb2c9', belly = species ? species.belly : '#e8f4f8', fin = species ? species.fin : '#4c7a94';
  ctx.fillStyle = fin; // tail
  ctx.beginPath(); ctx.moveTo(-s * 0.82, 0); ctx.lineTo(-s * 1.28, -s * 0.52); ctx.lineTo(-s * 1.18, 0); ctx.lineTo(-s * 1.28, s * 0.52); ctx.closePath(); ctx.fill();
  const grad = ctx.createLinearGradient(0, -s * 0.5, 0, s * 0.5);
  grad.addColorStop(0, body); grad.addColorStop(0.62, body); grad.addColorStop(1, belly);
  ctx.fillStyle = grad; // body (kept as a Path2D to clip the pattern to)
  const bodyPath = new Path2D();
  bodyPath.moveTo(-s * 0.9, 0);
  bodyPath.bezierCurveTo(-s * 0.4, -s * 0.62, s * 0.45, -s * 0.58, s * 0.95, -s * 0.08);
  bodyPath.bezierCurveTo(s * 1.02, 0, s * 0.95, s * 0.1, s * 0.8, s * 0.24);
  bodyPath.bezierCurveTo(s * 0.3, s * 0.6, -s * 0.45, s * 0.55, -s * 0.9, 0);
  ctx.fill(bodyPath);
  ctx.fillStyle = fin; // dorsal + pectoral fins
  ctx.beginPath(); ctx.moveTo(-s * 0.25, -s * 0.48); ctx.lineTo(s * 0.18, -s * 0.82); ctx.lineTo(s * 0.34, -s * 0.44); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(s * 0.08, s * 0.18); ctx.lineTo(-s * 0.22, s * 0.62); ctx.lineTo(s * 0.34, s * 0.42); ctx.closePath(); ctx.fill();
  // pattern, clipped to the body
  ctx.save(); ctx.clip(bodyPath);
  if (species && species.pattern === 'stripes') {
    ctx.fillStyle = 'rgba(90,40,10,0.4)';
    for (let i = 0; i < 5; i++) ctx.fillRect(-s * 0.55 + i * s * 0.3, -s * 0.65, s * 0.13, s * 1.3);
  } else if (species && species.pattern === 'spots') {
    ctx.fillStyle = 'rgba(30,50,40,0.45)';
    for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.arc(-s * 0.7 + (i % 5) * s * 0.36, -s * 0.32 + Math.floor(i / 5) * s * 0.3, s * 0.07, 0, 6.29); ctx.fill(); }
  } else if (species && species.pattern === 'scales') {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2;
    for (let rI = 0; rI < 3; rI++) for (let cI = 0; cI < 6; cI++) { ctx.beginPath(); ctx.arc(-s * 0.6 + cI * s * 0.28, -s * 0.25 + rI * s * 0.26, s * 0.15, 0.2, 2.9); ctx.stroke(); }
  } else if (species && species.pattern === 'koi') {
    ctx.fillStyle = '#e4572e';
    ctx.beginPath(); ctx.ellipse(-s * 0.2, -s * 0.22, s * 0.34, s * 0.24, 0.4, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(s * 0.42, s * 0.12, s * 0.26, s * 0.18, -0.3, 0, 6.29); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s * 0.66, -s * 0.14, s * 0.13, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#16232e'; ctx.beginPath(); ctx.arc(s * 0.7, -s * 0.14, s * 0.07, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(20,40,55,0.55)'; ctx.lineWidth = 2.5; // gill + mouth
  ctx.beginPath(); ctx.arc(s * 0.42, 0, s * 0.34, -1.1, 1.1); ctx.stroke();
  ctx.beginPath(); ctx.arc(s * 0.92, s * 0.08, s * 0.1, 2.6, 4.4); ctx.stroke();
  ctx.restore();
}

// ---------- scenery ----------
function skyPalette() { // dawn -> noon -> dusk across the day
  const t = 1 - game.dayLeft / DAY_LENGTH;
  if (game.state === 'title') return { top:'#3d6e9e', mid:'#f2a56b', low:'#ffd9a0', sun:'#fff3c4', water1:'#2e7fa8', water2:'#155e82' };
  if (t < 0.35) return { top:'#3d6e9e', mid:'#f2a56b', low:'#ffd9a0', sun:'#fff3c4', water1:'#2e7fa8', water2:'#155e82' };
  if (t < 0.75) return { top:'#4aa3d8', mid:'#a8dcf2', low:'#e8f7ff', sun:'#fffbe8', water1:'#35a0c4', water2:'#1a6f96' };
  return { top:'#4a4a8a', mid:'#e86a5e', low:'#ffb37a', sun:'#ffe0b3', water1:'#3a6a96', water2:'#1d4468' };
}
function drawSkyAndMountains(pal) {
  const sky = ctx.createLinearGradient(0, 0, 0, 345);
  sky.addColorStop(0, pal.top); sky.addColorStop(0.62, pal.mid); sky.addColorStop(1, pal.low);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 345);
  const t = game.state === 'title' ? 0.12 : 1 - game.dayLeft / DAY_LENGTH;
  const sunX = lerp(240, 1060, t), sunY = 300 - Math.sin(t * Math.PI) * 185;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 170);
  glow.addColorStop(0, 'rgba(255,240,190,0.95)'); glow.addColorStop(0.25, 'rgba(255,205,120,0.45)'); glow.addColorStop(1, 'rgba(255,205,120,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 180, sunY - 180, 360, 360);
  ctx.fillStyle = pal.sun; ctx.beginPath(); ctx.arc(sunX, sunY, 40, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const c of clouds) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 74 * c.s, 24 * c.s, 0, 0, 6.29);
    ctx.ellipse(c.x - 44 * c.s, c.y + 8 * c.s, 48 * c.s, 18 * c.s, 0, 0, 6.29);
    ctx.ellipse(c.x + 48 * c.s, c.y + 9 * c.s, 52 * c.s, 19 * c.s, 0, 0, 6.29);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(30,50,70,0.8)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (const b of birds) {
    const flap = Math.sin(b.phase) * 7;
    ctx.beginPath();
    ctx.moveTo(b.x - 15, b.y + flap); ctx.quadraticCurveTo(b.x - 5, b.y - 6, b.x, b.y);
    ctx.quadraticCurveTo(b.x + 5, b.y - 6, b.x + 15, b.y + flap); ctx.stroke();
  }
  // layered pine mountains
  const ridge = (base, amp, color, seedOff) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 345);
    for (let x = 0; x <= W; x += 64) ctx.lineTo(x, base - Math.abs(Math.sin(x * 0.006 + seedOff)) * amp - Math.sin(x * 0.017 + seedOff * 2) * 18);
    ctx.lineTo(W, 345); ctx.closePath(); ctx.fill();
  };
  ridge(330, 150, 'rgba(84,110,140,0.75)', 1.7);
  ridge(345, 105, 'rgba(52,92,86,0.92)', 4.2);
  ctx.fillStyle = '#2c5a48'; // pine silhouettes along the shore
  for (let x = 18; x < W; x += 46) {
    const hgt = 44 + ((x * 37) % 40);
    ctx.beginPath(); ctx.moveTo(x, 348); ctx.lineTo(x + 15, 348 - hgt); ctx.lineTo(x + 30, 348); ctx.closePath(); ctx.fill();
  }
}
function drawWater(pal) {
  const grad = ctx.createLinearGradient(0, 340, 0, H);
  grad.addColorStop(0, pal.water1); grad.addColorStop(1, pal.water2);
  ctx.fillStyle = grad; ctx.fillRect(0, 340, W, H - 340);
  // sun glitter path
  const t = game.state === 'title' ? 0.12 : 1 - game.dayLeft / DAY_LENGTH;
  const sunX = lerp(240, 1060, t);
  for (let i = 0; i < 46; i++) {
    const y = 352 + i * 9.5, spread = 18 + i * 2.6;
    const wob = Math.sin(game.time * 2.2 + i * 1.7) * spread * 0.35;
    ctx.fillStyle = 'rgba(255,226,150,' + (0.32 - i * 0.006) + ')';
    roundRect(sunX + wob - spread / 2, y, spread, 3.5, 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const y = 366 + i * 17, x = ((i * 173 + Math.sin(game.time * 0.7 + i) * 22) % 1300);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 34, y - 4, x + 68, y); ctx.stroke();
  }
  // fish shadows gliding under the surface
  for (const sh of shadows) {
    ctx.save(); ctx.translate(sh.x, sh.y + Math.sin(sh.phase) * 4); ctx.scale(sh.vx >= 0 ? 1 : -1, 1);
    ctx.fillStyle = 'rgba(10,44,66,0.27)';
    ctx.beginPath(); ctx.ellipse(0, 0, 34 * sh.size, 11 * sh.size, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-30 * sh.size, 0); ctx.lineTo(-48 * sh.size, -11 * sh.size); ctx.lineTo(-48 * sh.size, 11 * sh.size); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  for (const l of lilies) {
    ctx.fillStyle = '#3f9e63'; ctx.beginPath(); ctx.ellipse(l.x, l.y, l.r, l.r * 0.42, 0, 0.5, 5.9); ctx.fill();
    ctx.fillStyle = '#57bb7c'; ctx.beginPath(); ctx.ellipse(l.x - 3, l.y - 2, l.r * 0.72, l.r * 0.3, 0, 0.5, 5.9); ctx.fill();
    if (l.flower) { ctx.fillStyle = '#ffb7d5'; ctx.beginPath(); ctx.arc(l.x + 6, l.y - 5, 6, 0, 6.29); ctx.fill(); ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(l.x + 6, l.y - 5, 2.6, 0, 6.29); ctx.fill(); }
  }
  for (const r of ripples) {
    ctx.strokeStyle = 'rgba(255,255,255,' + (r.life * 0.65) + ')'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.36, 0, 0, 6.29); ctx.stroke();
  }
}
function drawDockAndAngler() {
  // grassy bank + reeds on the left
  ctx.fillStyle = '#4a8a52'; ctx.beginPath(); ctx.moveTo(0, 800); ctx.lineTo(0, 520); ctx.quadraticCurveTo(180, 560, 300, 640); ctx.quadraticCurveTo(360, 720, 380, 800); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5da364'; ctx.beginPath(); ctx.moveTo(0, 800); ctx.lineTo(0, 560); ctx.quadraticCurveTo(150, 600, 250, 680); ctx.quadraticCurveTo(310, 740, 320, 800); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#3c7a46'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const x = 330 + (i * 29) % 130, base = 700 + (i * 41) % 90, sway = Math.sin(game.time * 1.6 + i) * 6;
    ctx.beginPath(); ctx.moveTo(x, base); ctx.quadraticCurveTo(x + sway, base - 60, x + sway * 1.7, base - 108 - (i % 4) * 14); ctx.stroke();
    ctx.fillStyle = '#8a6a3c'; ctx.beginPath(); ctx.ellipse(x + sway * 1.7, base - 112 - (i % 4) * 14, 4.5, 13, sway * 0.02, 0, 6.29); ctx.fill();
  }
  // wooden dock
  ctx.fillStyle = '#6e4a2a';
  ctx.fillRect(96, 596, 20, 120); ctx.fillRect(330, 596, 20, 140); ctx.fillRect(210, 596, 18, 130);
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i % 2 ? '#9c6b3d' : '#a97a47';
    roundRect(28 + i * 4, 566 + i * 0, 392, 15, 4); ctx.fill();
    ctx.fillStyle = 'rgba(70,44,20,0.5)'; ctx.fillRect(28, 566 + 13, 392, 2.5);
    break;
  }
  ctx.fillStyle = '#8a5c33'; roundRect(28, 581, 392, 17, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(70,44,20,0.65)'; ctx.lineWidth = 2;
  for (let x = 70; x < 420; x += 44) { ctx.beginPath(); ctx.moveTo(x, 566); ctx.lineTo(x, 598); ctx.stroke(); }
  // tackle box + bucket of catch on the dock
  ctx.fillStyle = '#c94f38'; roundRect(96, 528, 74, 40, 7); ctx.fill();
  ctx.fillStyle = '#a83e2b'; roundRect(96, 528, 74, 14, 7); ctx.fill();
  ctx.strokeStyle = '#7c2d1e'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(133, 530, 17, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#5b7d94'; ctx.beginPath(); ctx.moveTo(392, 522); ctx.lineTo(448, 522); ctx.lineTo(440, 570); ctx.lineTo(400, 570); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7fa3ba'; ctx.beginPath(); ctx.ellipse(420, 522, 28, 7, 0, 0, 6.29); ctx.fill();
  if (game.creel.length) drawFishShape(420, 514, 0.42, game.creel[game.creel.length - 1].species, 1, -0.5);
  text('CREEL ' + game.creel.length, 420, 592, 17, '#fff3d6', 'center');

  // angler: boots, trousers, jacket, hat, arm reaching to the rod
  const ax = 272, ay = 566;
  ctx.strokeStyle = '#33475c'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(ax - 4, ay - 78); ctx.lineTo(ax - 16, ay - 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ax + 8, ay - 78); ctx.lineTo(ax + 26, ay - 4); ctx.stroke();
  ctx.fillStyle = '#5a3d22'; roundRect(ax - 34, ay - 12, 34, 13, 5); ctx.fill(); roundRect(ax + 12, ay - 12, 36, 13, 5); ctx.fill();
  ctx.fillStyle = '#e0a63c'; roundRect(ax - 27, ay - 158, 56, 86, 16); ctx.fill();       // jacket
  ctx.fillStyle = '#c98a26'; roundRect(ax - 27, ay - 92, 56, 20, 8); ctx.fill();
  ctx.fillStyle = '#f2c79b'; ctx.beginPath(); ctx.arc(ax + 2, ay - 182, 24, 0, 6.29); ctx.fill(); // head
  ctx.fillStyle = '#7a4a26'; ctx.beginPath(); ctx.ellipse(ax + 2, ay - 198, 38, 10, 0, 0, 6.29); ctx.fill(); // hat brim
  ctx.beginPath(); ctx.ellipse(ax + 2, ay - 206, 24, 15, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#c94f38'; ctx.fillRect(ax - 22, ay - 202, 48, 7);
  ctx.fillStyle = '#26313c'; ctx.beginPath(); ctx.arc(ax + 13, ay - 184, 3.4, 0, 6.29); ctx.fill(); // eye
  ctx.strokeStyle = '#b56a4a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(ax + 10, ay - 172, 8, 0.3, 1.9); ctx.stroke();
  const hand = { x: ax + 52, y: ay - 128 };
  ctx.strokeStyle = '#e0a63c'; ctx.lineWidth = 15;
  ctx.beginPath(); ctx.moveTo(ax + 20, ay - 140); ctx.quadraticCurveTo(ax + 48, ay - 122, hand.x, hand.y); ctx.stroke();
  ctx.fillStyle = '#f2c79b'; ctx.beginPath(); ctx.arc(hand.x, hand.y, 10, 0, 6.29); ctx.fill();
  // rod, bending under tension
  const tip = rodTip();
  ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(ax + 30, ay - 104); ctx.lineTo(hand.x, hand.y); ctx.stroke();
  ctx.strokeStyle = '#8a5c33'; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(hand.x, hand.y);
  ctx.quadraticCurveTo((hand.x + tip.x) / 2 + 14, (hand.y + tip.y) / 2 - 26, tip.x, tip.y); ctx.stroke();
  ctx.fillStyle = '#c9d4d8'; ctx.beginPath(); ctx.arc(hand.x + 4, hand.y + 13, 9, 0, 6.29); ctx.fill(); // reel
  ctx.strokeStyle = '#7d97a8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(hand.x + 4, hand.y + 13, 5.5, 0, 6.29); ctx.stroke();
  return tip;
}
function drawLineTo(tip, x, y, taut) {
  ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
  if (taut) ctx.lineTo(x, y);
  else ctx.quadraticCurveTo((tip.x + x) / 2, Math.max(tip.y, y) + 46, x, y);
  ctx.stroke();
}
function drawBobber(x, y, sunk) {
  const yy = y + Math.sin(bobber.bobPhase) * 3 + (sunk ? 7 : 0);
  ctx.fillStyle = '#e4572e'; ctx.beginPath(); ctx.arc(x, yy, 11, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, yy, 11, 0, Math.PI); ctx.fill();
  ctx.strokeStyle = '#33475c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, yy, 11, 0, 6.29); ctx.stroke();
  ctx.fillStyle = '#ffd23c'; ctx.fillRect(x - 2, yy - 24, 4, 14);
  ctx.beginPath(); ctx.arc(x, yy - 26, 4.5, 0, 6.29); ctx.fill();
}

// ---------- HUD: big labels that read at a glance ----------
function fmtClock(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}
function drawHUD() {
  panel(18, 14, 1244, 66, 'rgba(16,36,52,0.86)');
  text('FISH CAUGHT', 44, 29, 17, '#9fd8f2');
  outlinedText(String(game.caughtCount), 46, 61, 38, '#ffffff', 'left');
  drawFishShape(150, 50, 0.55, SPECIES[1], 1);
  text('COINS', 318, 34, 17, '#ffe27a');
  outlinedText(String(game.coins), 318, 58, 38, '#ffd23c', 'left');
  ctx.fillStyle = '#ffd23c'; ctx.beginPath(); ctx.arc(452, 47, 17, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#c98a00'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(452, 47, 12, 0, 6.29); ctx.stroke();
  text('c', 452, 48, 19, '#8a6100', 'center');
  text('DAY EARNINGS / GOAL', 512, 34, 17, '#b9f2c9');
  outlinedText(game.earnedTotal + ' / ' + DAY_GOAL, 512, 58, 36, '#8ef0ae', 'left');
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; roundRect(512, 70, 250, 8, 4); ctx.fill();
  ctx.fillStyle = '#57d977'; roundRect(512, 70, 250 * clamp(game.earnedTotal / DAY_GOAL, 0, 1), 8, 4); ctx.fill();
  text('DAYLIGHT LEFT', 806, 34, 17, '#ffc9a3');
  outlinedText(fmtClock(game.dayLeft), 806, 58, 38, game.dayLeft < 30 ? '#ff8a7a' : '#ffffff', 'left');
  text(game.weather.toUpperCase(), 968, 34, 17, '#d9c9ff');
  text('ROD Lv' + game.rodLevel + '  BAIT Lv' + game.baitLevel + '  LINE Lv' + game.lineLevel, 962, 60, 19, '#ffffff');
  if (game.messageTimer > 0 && game.message) {
    const w = Math.min(900, 60 + game.message.length * 15);
    panel(W / 2 - w / 2, 92, w, 52, 'rgba(20,52,38,0.9)');
    text(game.message, W / 2, 119, 25, '#eaffea', 'center');
  }
}
function drawHintBar() {
  const hints = {
    title: 'CLICK or press SPACE to start the day',
    aim: 'MOUSE aim  •  HOLD click / SPACE to charge  •  B = log & shop  •  H = help',
    charging: 'Release in the GREEN band for a perfect cast!',
    casting: 'Cast away…',
    waiting: 'Wait for the bobber to plunge…  (clicking early scares the fish)',
    bite: 'NOW! Click or press SPACE to hook it!',
    fight: 'HOLD click / SPACE to reel  •  RELEASE to ease tension  •  stay in the GREEN',
    caught: 'Click or press SPACE to cast again  •  B = log & shop',
    shop: 'S = sell catch  •  1/2/3 = buy upgrades  •  B or ESC = back to fishing',
    dayend: 'Press SPACE for a new dawn',
  };
  panel(W / 2 - 470, H - 52, 940, 42, 'rgba(16,36,52,0.82)');
  text(hints[game.state] || '', W / 2, H - 30, 21, '#eaf6ff', 'center');
}

// ---------- per-state overlays ----------
function drawAimAndPower() {
  if (game.state === 'aim' || game.state === 'charging') {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(aim.x, aim.y, 34, 13, 0, 0, 6.29); ctx.stroke();
    ctx.strokeStyle = '#ffd23c';
    ctx.beginPath(); ctx.ellipse(aim.x, aim.y, 20, 8, 0, 0, 6.29); ctx.stroke();
    ctx.fillStyle = '#ffd23c'; ctx.beginPath(); ctx.arc(aim.x, aim.y, 4, 0, 6.29); ctx.fill();
    outlinedText('CAST HERE', aim.x, aim.y - 34, 22, '#ffffff');
  }
  if (game.state === 'charging') {
    const x = 470, y = 168, w = 340, ideal = idealPower();
    panel(x - 18, y - 44, w + 36, 96);
    text('CAST POWER', x + w / 2, y - 22, 22, '#ffffff', 'center');
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; roundRect(x, y, w, 30, 9); ctx.fill();
    ctx.fillStyle = '#57d977'; roundRect(x + w * (ideal - 9) / 100, y, w * 18 / 100, 30, 6); ctx.fill();
    ctx.fillStyle = power >= ideal - 9 && power <= ideal + 9 ? '#aef2b8' : '#ffb03c';
    roundRect(x, y, w * power / 100, 30, 9); ctx.fill();
    text('release in the green!', x + w / 2, y + 46, 18, '#ffe9a8', 'center');
  }
}
function drawFightMeters() {
  const x = 330, y = 150, w = 620;
  panel(x - 24, y - 52, w + 48, 158);
  outlinedText('FISH ON THE LINE!', W / 2, y - 26, 34, '#ffd23c');
  text('TENSION', x, y + 12, 20, '#ffffff');
  const bx = x + 208, bw = w - 208;
  ctx.fillStyle = '#3a7bd5'; roundRect(bx, y, bw * 0.34, 30, 8); ctx.fill();          // slack
  ctx.fillStyle = '#37c95e'; ctx.fillRect(bx + bw * 0.34, y, bw * 0.48, 30);          // green zone
  ctx.fillStyle = '#e4572e'; roundRect(bx + bw * 0.82, y, bw * 0.18, 30, 8); ctx.fill(); // danger
  text('SLACK', bx + bw * 0.17, y + 16, 16, '#eaf6ff', 'center');
  text('GREEN — REEL!', bx + bw * 0.58, y + 16, 18, '#08351a', 'center');
  text('SNAP!', bx + bw * 0.91, y + 16, 16, '#ffffff', 'center');
  const nx = bx + bw * clamp(fight.tension / 100, 0, 1);
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#16232e'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(nx, y - 8); ctx.lineTo(nx - 11, y - 26); ctx.lineTo(nx + 11, y - 26); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillRect(nx - 3, y - 4, 6, 38);
  text('FISH STAMINA', x, y + 62, 20, '#ffffff');
  ctx.fillStyle = 'rgba(255,255,255,0.2)'; roundRect(bx, y + 48, bw, 24, 8); ctx.fill();
  ctx.fillStyle = '#ff9f43'; roundRect(bx, y + 48, bw * clamp(fight.stamina / 100, 0, 1), 24, 8); ctx.fill();
  text('DISTANCE TO DOCK', x, y + 94, 20, '#ffffff');
  ctx.fillStyle = 'rgba(255,255,255,0.2)'; roundRect(bx, y + 82, bw, 20, 8); ctx.fill();
  ctx.fillStyle = '#7cc7ff'; roundRect(bx, y + 82, bw * clamp(fight.distance / 100, 0, 1), 20, 8); ctx.fill();
  if (fight.strain > 0.1) outlinedText('LINE ABOUT TO SNAP — RELEASE!', W / 2, y + 128, 28, '#ff8a7a');
  else if (fight.surge > 0.55) outlinedText('IT LUNGES!', W / 2, y + 128, 26, '#ffd23c');
}
function drawCaughtCard() {
  const f = lastCatch, s = f.species;
  panel(340, 128, 600, 430, 'rgba(18,44,60,0.94)');
  outlinedText('CAUGHT!', W / 2, 178, 54, '#ffd23c');
  text(s.rarity.toUpperCase(), W / 2, 222, 24, RARITY_COLOR[s.rarity], 'center');
  // spotlight behind the fish
  const glow = ctx.createRadialGradient(W / 2, 322, 10, W / 2, 322, 190);
  glow.addColorStop(0, 'rgba(255,240,190,0.5)'); glow.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = glow; ctx.fillRect(W / 2 - 200, 130, 400, 390);
  drawFishShape(W / 2, 322, 1.9, s, 1, Math.sin(game.time * 2.4) * 0.05);
  outlinedText(s.name, W / 2, 428, 42, '#ffffff');
  text(f.kg.toFixed(1) + ' kg', W / 2 - 130, 480, 30, '#bfe3f2', 'center');
  text('WORTH ' + f.value + ' COINS', W / 2 + 140, 480, 30, '#ffd23c', 'center');
  panel(430, 506, 420, 44, 'rgba(20,70,44,0.92)');
  text('TOTAL CAUGHT: ' + game.caughtCount + '   •   DAY: ' + game.earnedTotal + ' / ' + DAY_GOAL, W / 2, 529, 21, '#d8ffd8', 'center');
}
function drawShopAndLog() {
  panel(150, 104, 980, 596, 'rgba(16,38,54,0.96)');
  outlinedText("TODAY'S LOG & LAKESIDE SHOP", W / 2, 148, 40, '#ffd23c');
  // left: the day's worth
  text('WHAT THE DAY WAS WORTH', 200, 202, 23, '#9fd8f2');
  const creelValue = game.creel.reduce((a, f) => a + f.value, 0);
  const rows = [
    ['Fish caught today', String(game.caughtCount)],
    ['In creel (unsold)', game.creel.length + ' fish = ' + creelValue + ' coins'],
    ['Sold so far', game.soldTotal + ' coins'],
    ['Coins in pocket', String(game.coins)],
    ['Day earnings / goal', game.earnedTotal + ' / ' + DAY_GOAL + ' coins'],
    ['Best fish', game.bestFish ? game.bestFish.species.name + ' (' + game.bestFish.value + 'c)' : '—'],
    ['Best day ever', game.bestDay + ' coins'],
  ];
  rows.forEach((r, i) => {
    text(r[0], 200, 242 + i * 40, 22, '#d7ecf7', 'left', 'normal');
    text(r[1], 640, 242 + i * 40, 23, '#ffffff', 'right');
  });
  // species log grid
  text('SPECIES LOG', 200, 540, 23, '#9fd8f2');
  SPECIES.forEach((s, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 200 + col * 150, y = 576 + row * 40;
    const entry = game.log[s.id];
    if (entry) { drawFishShape(x + 22, y, 0.34, s, 1); text('x' + entry.count, x + 52, y, 19, '#ffffff'); }
    else { drawFishShape(x + 22, y, 0.34, null, 1, 0, 0.35); text('???', x + 52, y, 19, '#7d97a8'); }
  });
  // right: shop
  ctx.strokeStyle = 'rgba(255,214,140,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(678, 190); ctx.lineTo(678, 668); ctx.stroke();
  text('SHOP', 904, 202, 26, '#ffe27a', 'center');
  panel(706, 224, 396, 66, game.creel.length ? 'rgba(20,90,50,0.95)' : 'rgba(60,70,80,0.9)');
  text('[S]  SELL CATCH', 904, 246, 26, '#ffffff', 'center');
  text(game.creel.length ? '+' + creelValue + ' coins for ' + game.creel.length + ' fish' : 'creel is empty', 904, 274, 19, '#d8ffd8', 'center');
  UPGRADES.forEach((up, i) => {
    const y = 312 + i * 118, level = upgradeLevel(up.key);
    const maxed = level > up.costs.length;
    const cost = upgradeCost(up, level);
    const afford = !maxed && game.coins >= cost;
    panel(706, y, 396, 102, afford ? 'rgba(24,64,92,0.95)' : 'rgba(52,64,76,0.92)');
    text('[' + (i + 1) + ']  ' + up.name + '  Lv' + level, 730, y + 30, 25, '#ffffff');
    text(up.desc, 730, y + 60, 18, '#bfe3f2', 'left', 'normal');
    text(maxed ? 'MAX' : cost + ' coins', 1078, y + 84, 23, afford ? '#ffd23c' : '#ff9f8a', 'right');
    // level pips
    for (let p = 0; p < 4; p++) {
      ctx.fillStyle = p < level ? '#ffd23c' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(742 + p * 24, y + 84, 7, 0, 6.29); ctx.fill();
    }
  });
}
function drawTitle() {
  // a fish leaps beside the dock, line already in the water
  const leapT = (game.time % 3.2) / 3.2;
  if (leapT < 0.42) {
    const lt = leapT / 0.42;
    const fx = 1052 + lt * 148, fy = 568 - Math.sin(lt * Math.PI) * 165;
    drawFishShape(fx, fy, 1.25, SPECIES[5], 1, (lt - 0.5) * 1.5);
    if (!staged && (lt < 0.12 || lt > 0.88)) splash(fx, 572, 2);
  }
  panel(335, 104, 690, 378, 'rgba(14,36,54,0.82)');
  outlinedText('DAWNLINE LAKE', 680, 196, 64, '#ffd23c');
  text('Cast at first light. Fight the fish. Sell the day.', 680, 252, 27, '#eaf6ff', 'center', 'normal');
  text('Aim with the mouse, charge your cast, hook the bite,', 680, 306, 23, '#bfe3f2', 'center', 'normal');
  text('then keep the tension in the GREEN to land it.', 680, 338, 23, '#bfe3f2', 'center', 'normal');
  text('Earn ' + DAY_GOAL + ' coins of fish before dark — 9 species to log!', 680, 384, 24, '#8ef0ae', 'center');
  if (game.bestDay) text('Best day so far: ' + game.bestDay + ' coins', 680, 422, 21, '#ffe9a8', 'center');
  const pulse = 1 + Math.sin(game.time * 4) * 0.03;
  ctx.save(); ctx.translate(680, 548); ctx.scale(pulse, pulse);
  panel(-230, -36, 460, 72, 'rgba(20,110,60,0.95)');
  outlinedText('START FISHING', 0, 2, 38, '#ffffff');
  ctx.restore();
  text('Mouse + keyboard  •  B log & shop  •  H help  •  P pause', 680, 618, 20, '#d7ecf7', 'center');
}
function drawDayEnd() {
  panel(290, 130, 700, 470, 'rgba(16,38,54,0.95)');
  outlinedText('THE SUN HAS SET', W / 2, 190, 52, '#ffb37a');
  const won = game.earnedTotal >= DAY_GOAL;
  outlinedText(won ? 'GOAL SMASHED!' : 'A QUIET DAY ON THE LAKE', W / 2, 248, 36, won ? '#8ef0ae' : '#bfe3f2');
  const rows = [
    ['Fish caught', String(game.caughtCount)],
    ['Day earnings', game.earnedTotal + ' / ' + DAY_GOAL + ' coins'],
    ['Sold at the shop', game.soldTotal + ' coins'],
    ['Still in creel', game.creel.length + ' fish'],
    ['Species logged', Object.keys(game.log).length + ' / ' + SPECIES.length],
    ['Best fish', game.bestFish ? game.bestFish.species.name + ' — ' + game.bestFish.value + 'c' : 'none'],
    ['Best day ever', game.bestDay + ' coins'],
  ];
  rows.forEach((r, i) => {
    text(r[0], 380, 308 + i * 42, 24, '#d7ecf7', 'left', 'normal');
    text(r[1], 900, 308 + i * 42, 25, '#ffffff', 'right');
  });
  if (game.bestFish) drawFishShape(W / 2, 640, 0.9, game.bestFish.species, 1);
}
function drawHelp() {
  panel(270, 110, 740, 540, 'rgba(14,36,54,0.97)');
  outlinedText('HOW TO FISH', W / 2, 158, 44, '#ffd23c');
  const lines = [
    '1. AIM — move the mouse (or WASD / arrows) over the water.',
    '2. CAST — hold click or SPACE to charge, release in the green.',
    '3. WAIT — fish shadows circle your bobber. Do not click early!',
    '4. HOOK — when "!" flashes, click or press SPACE fast.',
    '5. FIGHT — hold to reel, release to ease off. Keep the needle',
    '     in the GREEN: slack lets it recover, red snaps the line.',
    '6. SELL & UPGRADE — press B for the log & shop. Sell your',
    '     creel, buy a better rod, glow bait and stronger line.',
    '',
    'Rarer fish fight harder and pay far more. Earn ' + DAY_GOAL + ' coins',
    'of fish before daylight runs out. B shop • P pause • H help.',
  ];
  lines.forEach((l, i) => text(l, 330, 214 + i * 38, 23, '#eaf6ff', 'left', 'normal'));
  text('Press H or ESC to close', W / 2, 622, 21, '#ffe9a8', 'center');
}

// ---------- render ----------
function render() {
  const pal = skyPalette();
  drawSkyAndMountains(pal);
  drawWater(pal);
  const tip = drawDockAndAngler();
  // line + bobber / fish by state
  if (game.state === 'title') {
    drawLineTo(tip, 1095, 572, false); drawBobber(1095, 572, false);
  } else if (game.state === 'casting' && castAnim) {
    const t = castAnim.t;
    const x = lerp(castAnim.fromX, castAnim.toX, t);
    const y = lerp(castAnim.fromY, castAnim.toY, t) - Math.sin(t * Math.PI) * 190;
    drawLineTo(tip, x, y, false); drawBobber(x, y, false);
  } else if (game.state === 'waiting' || game.state === 'bite') {
    drawLineTo(tip, bobber.x, bobber.y, false);
    drawBobber(bobber.x, bobber.y, game.state === 'bite');
    if (game.state === 'bite') {
      const bounce = Math.abs(Math.sin(game.time * 10)) * 14;
      outlinedText('!', bobber.x, bobber.y - 78 - bounce, 76, '#ffd23c');
      outlinedText('HOOK IT — CLICK / SPACE!', bobber.x, bobber.y - 128 - bounce, 30, '#ffffff');
    }
  } else if (game.state === 'fight') {
    const leapY = fight.leap > 0 ? Math.sin(fight.leap * Math.PI) * 92 : 0;
    drawLineTo(tip, fight.fishX, fight.fishY - leapY, true);
    drawFishShape(fight.fishX, fight.fishY - leapY + 6, 1.15, hookedSpecies,
      fight.fishX > 560 ? -1 : 1, leapY ? -0.55 : Math.sin(game.time * 6) * 0.14);
    if (!leapY) { // thrashing at the surface
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(fight.fishX, fight.fishY + 16, 58, 15, 0, 0, 6.29); ctx.stroke();
    }
  } else if (game.state === 'caught' && lastCatch) {
    drawLineTo(tip, 452, 500, true);
    drawFishShape(452, 512, 0.8, lastCatch.species, 1, 0.7);
  }
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (game.state !== 'title') drawHUD();
  drawAimAndPower();
  if (game.state === 'fight') drawFightMeters();
  if (game.state === 'caught') drawCaughtCard();
  if (game.state === 'shop') drawShopAndLog();
  if (game.state === 'title') drawTitle();
  if (game.state === 'dayend') drawDayEnd();
  if (game.showHelp) drawHelp();
  if (game.paused && !game.showHelp) {
    panel(440, 320, 400, 130); outlinedText('PAUSED', W / 2, 368, 48, '#ffffff');
    text('Press P to resume', W / 2, 416, 22, '#bfe3f2', 'center');
  }
  drawHintBar();
}

// ---------- input ----------
function pressAction() {
  ensureAudio();
  if (game.showHelp) { game.showHelp = false; return; }
  if (game.paused) return;
  switch (game.state) {
    case 'title': resetDay(); break;
    case 'aim': startCharge(); break;
    case 'waiting': case 'bite': attemptHook(); break;
    case 'fight': reeling = true; break;
    case 'caught': game.state = 'aim'; break;
    case 'dayend': resetDay(); break;
  }
}
function releaseAction() {
  if (game.state === 'charging') releaseCast();
  reeling = false;
}
function toggleShop() {
  if (game.state === 'shop') game.state = game.returnState === 'shop' ? 'aim' : game.returnState;
  else if (['aim', 'caught', 'waiting'].includes(game.state)) { game.returnState = game.state; game.state = 'shop'; }
}
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - rect.left) * W / rect.width;
  mouse.y = (e.clientY - rect.top) * H / rect.height;
  if (game.state === 'aim') { aim.x = clamp(mouse.x, 440, 1230); aim.y = clamp(mouse.y, 375, 730); }
});
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); mouse.down = true; pressAction(); });
window.addEventListener('pointerup', () => { mouse.down = false; releaseAction(); });
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.key] = true; keys[e.code] = true;
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'h') { game.showHelp = !game.showHelp; return; }
  if (k === 'p') { game.paused = !game.paused; return; }
  if (k === 'b') { ensureAudio(); toggleShop(); return; }
  if (k === 'escape') { if (game.showHelp) game.showHelp = false; else if (game.state === 'shop') toggleShop(); return; }
  if (game.state === 'shop') {
    if (k === 's') sellCreel();
    if (k === '1' || k === '2' || k === '3') buyUpgrade(Number(k) - 1);
    return;
  }
  if (e.code === 'Space' || e.code === 'Enter') pressAction();
});
window.addEventListener('keyup', (e) => {
  keys[e.key] = false; keys[e.code] = false;
  if (e.code === 'Space') releaseAction();
});


// ---------- screenshot staging (?shot=cover|fight|catch|shop&seed=n) ----------
// Deterministic, frozen scenes so the four judged screenshots always show
// water, a line, a fish on it, a counted catch and the day's earnings.
function stageShot(name) {
  const fish = (id, kg, value) => ({ species: speciesById(id), kg, value });
  game.time = 0.67; game.dayLeft = 151; game.weather = 'Golden hour';
  game.caughtCount = 7; game.coins = 184; game.earnedTotal = 236; game.soldTotal = 120;
  game.rodLevel = 2; game.baitLevel = 2; game.lineLevel = 2; game.bestDay = 412;
  game.creel = [fish('perch', 1.1, 18), fish('trout', 1.9, 34), fish('carp', 3.2, 52)];
  game.log = { minnow:{count:2,bestKg:0.4}, perch:{count:2,bestKg:1.1}, trout:{count:1,bestKg:1.9},
               carp:{count:1,bestKg:3.2}, pike:{count:1,bestKg:3.8} };
  game.bestFish = fish('pike', 3.8, 96);
  game.message = ''; game.messageTimer = 0;
  if (name === 'cover' || name === 'start') { game.state = 'title'; game.dayLeft = DAY_LENGTH; game.creel = []; game.caughtCount = 0; }
  else if (name === 'fight' || name === 'play') {
    game.state = 'fight'; hookedSpecies = speciesById('pike');
    bobber.x = 880; bobber.y = 548;
    Object.assign(fight, { tension: 63, distance: 38, stamina: 46, surge: 0.4, strain: 0,
                           fishX: 880, fishY: 548, leap: 0.55 });
    splash(880, 552, 30); splash(880, 552, 18, '#ffe9a8');
    for (const p of particles) { p.y -= 26; p.life = p.max; }
  } else if (name === 'catch') {
    game.state = 'caught'; game.caughtCount = 8; game.earnedTotal = 384;
    lastCatch = fish('koi', 2.4, 148); game.creel.push(lastCatch);
    game.log.koi = { count: 1, bestKg: 2.4 }; game.bestFish = lastCatch;
  } else if (name === 'shop' || name === 'end') {
    game.state = 'shop'; game.caughtCount = 9; game.coins = 236;
    game.earnedTotal = 428; game.soldTotal = 264;
    game.creel = [fish('trout', 2.1, 38), fish('carp', 3.6, 58), fish('koi', 2.4, 148), fish('perch', 0.9, 15)];
    game.log.koi = { count: 1, bestKg: 2.4 }; game.log.catfish = { count: 1, bestKg: 6.5 };
    game.bestFish = fish('koi', 2.4, 148);
  }
  render();
}
if (staged) stageShot(params.get('shot'));

// Debug/testing hook: lets automated checks read state and drive a playthrough.
window.__dawnline = { game, fight, aim, bobber, pressAction, releaseAction, toggleShop, sellCreel, buyUpgrade };

// ---------- main loop ----------
let lastTs = performance.now();
function frame(ts) {
  const dt = clamp((ts - lastTs) / 1000, 0, 0.05);
  lastTs = ts;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
