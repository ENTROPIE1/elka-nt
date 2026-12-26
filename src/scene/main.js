import * as THREE from 'three';
import '@fontsource/nunito/600.css';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Fir, TreeLights, firSnow } from './fir.js';
import { Glade } from './glade.js';
import { Neuro } from './neuro.js';
import { snowUniforms, SNOW_COLOR } from './snow.js';
import { buildSteps } from '../show/steps.js';
import { channel, send, loadShow, loadStep } from '../show/link.js';

const stub = document.querySelector('#stub');
const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('#stage'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
const hemi = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight(); // солнце днём, луна ночью
sun.position.set(-7, 11, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -7, far: 34 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
const rim = new THREE.DirectionalLight(0x7fa8ff);
rim.position.set(7, 6, -9);
scene.add(hemi, sun, rim);
scene.fog = new THREE.Fog(0, 12, 40);
const glade = new Glade(scene);
const fir = new Fir(scene);
const lights = new TreeLights(fir.treeGroup);
const neuro = new Neuro(scene);
neuro.root.position.set(-2.5, 2.2, 5.6);

// ---------------------------------------------------------------- зерно, росток, надписи
const counterEl = document.querySelector('#counter');
const captionEl = document.querySelector('#caption');
const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const REWIND = 32; // секунд на перемотку декабрь → май
const rewind = { active: false, t: 0, p: 0 };
let captionLeft = 0; // сколько секунд ещё держать подпись; 0 — держать постоянно
let seedT = -1;
const FALL = 4.2;
const LAND = 1.5;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.22, 'rgba(255,228,160,.85)');
  g.addColorStop(0.55, 'rgba(255,180,90,.28)');
  g.addColorStop(1, 'rgba(255,150,60,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const glowTex = glowTexture();
const seed = new THREE.Group();
const seedCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.9, 0.8) }));
const seedGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd58a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
seedGlow.scale.setScalar(1.5);
const seedLight = new THREE.PointLight(0xffc070, 0, 9, 1.6);
seed.add(seedCore, seedGlow, seedLight);
seed.visible = false;
scene.add(seed);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
ring.position.y = 0.08;
ring.visible = false;
scene.add(ring);
const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd890, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
spark.scale.setScalar(0.7);
spark.visible = false;
scene.add(spark);

function showCaption(text, hold) {
  captionEl.textContent = text;
  captionEl.style.opacity = 1;
  captionLeft = hold;
}
function hideCaption() {
  captionEl.style.opacity = 0;
  captionLeft = 0;
}
function startRewind() {
  rewind.active = true;
  rewind.t = 0;
  rewind.p = 0;
  now.month = 12;
  now.snow = 1;
  counterEl.textContent = 'Декабрь 2026';
  counterEl.style.opacity = 0;
  hideCaption();
}

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.55, 1);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(bloom);
composer.addPass(new OutputPass());

// Настроение по месяцам: небо сверху и у горизонта, земля, свет, сила света, ночь, снег
const MOOD = [
  { m: 5, top: 0x5aa9e0, low: 0xffe2bd, soil: 0x567f3c, sun: 0xffe3b8, power: 2.6, fill: 1.1, night: 0, snow: 0 },
  { m: 7, top: 0x2f86d6, low: 0xbfe4f7, soil: 0x4a7a3a, sun: 0xfff3d8, power: 3.2, fill: 1.2, night: 0, snow: 0 },
  { m: 10, top: 0x5b5f95, low: 0xffa95e, soil: 0x8a6a35, sun: 0xffa860, power: 2.6, fill: 0.8, night: 0, snow: 0 },
  { m: 11, top: 0x1d2850, low: 0x7a7391, soil: 0x7d7466, sun: 0xc6cbe8, power: 1.3, fill: 0.6, night: 0.5, snow: 0.35 },
  { m: 12, top: 0x050a20, low: 0x1c3a68, soil: SNOW_COLOR, sun: 0xa9c4ff, power: 1.25, fill: 0.42, night: 1, snow: 1 },
].map((o) => ({ ...o, top: new THREE.Color(o.top), low: new THREE.Color(o.low), soil: new THREE.Color(o.soil), sun: new THREE.Color(o.sun) }));
function paintSeason(month) {
  let i = MOOD.findIndex((s) => s.m >= month);
  if (i < 1) i = 1;
  const a = MOOD[i - 1];
  const b = MOOD[i];
  const k = THREE.MathUtils.clamp((month - a.m) / (b.m - a.m), 0, 1);
  const mix = (key) => THREE.MathUtils.lerp(a[key], b[key], k);
  glade.sky.uTop.value.lerpColors(a.top, b.top, k);
  glade.sky.uLow.value.lerpColors(a.low, b.low, k);
  glade.sky.uNight.value = mix('night');
  scene.fog.color.copy(glade.sky.uLow.value);
  glade.mist.uColor.value.copy(glade.sky.uLow.value);
  glade.mist.uAmount.value = 0.55 + 0.45 * mix('night');
  glade.groundMat.color.lerpColors(a.soil, b.soil, k);
  sun.color.lerpColors(a.sun, b.sun, k);
  sun.intensity = mix('power');
  hemi.color.copy(glade.sky.uLow.value).lerp(new THREE.Color(0xffffff), 0.35);
  hemi.groundColor.copy(glade.groundMat.color).multiplyScalar(0.5);
  hemi.intensity = mix('fill') * 1.6;
  rim.intensity = mix('night') * 1.5;
  scene.environmentIntensity = mix('fill') * 0.3;
  snowUniforms.uSnow.value = mix('snow');
  glade.fall.uAmount.value = THREE.MathUtils.smoothstep(month, 11, 12);
}

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  glade.fall.uH.value = innerHeight * renderer.getPixelRatio();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let steps;
let index = 0;
let look = 0;
const now = { month: 12, growth: 0, look: 0, snow: 0, wrap: 0, light: 0, zoom: 0 };
const goal = (s) => ({ month: s.month, growth: s.growth, snow: s.snow, wrap: +s.garland, light: +s.lit, zoom: +!!s.zoom });
const PACE = { month: 1.1, growth: 1.6, snow: 0.7, wrap: 0.8, light: 0.9, zoom: 1.6 };

function apply(i, instant) {
  const wasRewind = steps[index].state.rewind;
  index = i;
  const { state, label } = steps[i];
  if (instant) Object.assign(now, goal(state));
  if (state.rewind) {
    if (!wasRewind || instant) startRewind();
  } else if (wasRewind || instant) {
    rewind.active = false;
    rewind.p = 0;
    counterEl.style.opacity = 0;
  }
  if (state.caption) showCaption(state.caption, 0);
  else if (!state.rewind) hideCaption();
  seedT = state.seed && state.growth === 0 ? 0 : -1;
  const notes = [label];
  if (state.focus) notes.push('в центре: ' + [state.focus.kind, state.focus.id].filter(Boolean).join(' '));
  if (state.hung.length) notes.push(`на ёлке: ${state.hung.length}`);
  stub.textContent = notes.join('\n'); // подпись-заглушка, уйдёт по мере готовности актов
}

let frames = 0;
let fps = 0;
const gl = renderer.getContext();
const gpuInfo = gl.getExtension('WEBGL_debug_renderer_info');
const gpu = gpuInfo ? gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL) : '';
const report = () => send('scene', { step: steps[index].id, fps, gpu, hidden: document.hidden });

let last = performance.now();
function frame(t) {
  const dt = Math.min((t - last) / 1000, 0.1);
  last = t;
  frames += 1;
  const { state } = steps[index];
  const to = goal(state);
  for (const k in PACE) if (k !== 'month') now[k] = THREE.MathUtils.damp(now[k], to[k], PACE[k], dt);
  now.look = THREE.MathUtils.damp(now.look, look, 5, dt);
  const time = t / 1000;
  if (rewind.active) {
    rewind.t += dt;
    rewind.p = Math.min(1, rewind.t / REWIND);
    const p = rewind.p;
    now.month = 12 - 7 * (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const text = `${MONTH_NAMES[Math.max(5, Math.min(12, Math.round(now.month))) - 1]} 2026`;
    if (counterEl.textContent !== text) counterEl.textContent = text;
    counterEl.style.opacity = String(Math.min(1, p * 12) * Math.min(1, (1 - p) * 14));
    if (p >= 1) {
      rewind.active = false;
      counterEl.style.opacity = 0;
      showCaption('Май 2026', 5);
    }
  } else {
    now.month = THREE.MathUtils.damp(now.month, to.month, PACE.month, dt);
  }
  if (captionLeft > 0) {
    captionLeft -= dt;
    if (captionLeft <= 0) captionEl.style.opacity = 0;
  }
  paintSeason(now.month);
  glade.updateFoliage(now.month);
  glade.fall.uDir.value = rewind.active ? -1 : 1;
  if (rewind.active) glade.fall.uAmount.value = 1;
  glade.leaves.uAmount.value = rewind.active ? Math.min(1, Math.exp(-Math.pow((now.month - 10.15) / 0.62, 2)) * 1.3) : 0;
  glade.uTime.value = time;
  firSnow.value = now.snow;
  fir.update(now.growth, time, 0);
  lights.update(time, now.wrap > 0.98 ? 1 : now.wrap, now.light, state.hung.includes('tool:multitool'));
  const g = Math.pow(now.growth, 0.7);
  const lift = Math.sin(Math.PI * rewind.p); // камера поднимается над поляной и опускается обратно
  const z = now.zoom;
  camera.position.set(Math.sin(time * 0.23) * 0.06, 1.5 + g * 0.2 - 0.4 * z + Math.sin(time * 0.7) * 0.015 + lift * 4.5, (5.2 + g * 6) * (1 - 0.42 * z) + lift * 2.5);
  camera.lookAt(0, THREE.MathUtils.lerp(0.55 + g * 2.55, 0.3, z) + now.look * 1.5 * (1 - 0.5 * z) + lift * 0.3, 0);

  // зерно падает в центр поляны и уходит в землю
  if (seedT >= 0) {
    seedT += dt;
    if (seedT < FALL) {
      const p = seedT / FALL;
      seed.visible = true;
      ring.visible = false;
      seed.position.set(Math.sin(seedT * 1.9) * 0.28 * (1 - p), 0.25 + 8.5 * (1 - p) * (1 - p), Math.cos(seedT * 1.3) * 0.1 * (1 - p));
      seed.scale.setScalar(0.9 + 0.12 * Math.sin(seedT * 10));
      seedCore.rotation.set(seedT * 1.5, seedT * 2.1, 0);
      seedGlow.material.opacity = 0.85 + 0.15 * Math.sin(seedT * 12);
      seedLight.intensity = 7 + 2 * Math.sin(seedT * 12);
    } else {
      const q = seedT - FALL;
      seed.position.y = 0.25 - q * 0.35;
      seed.scale.setScalar(Math.max(0.0001, 1 - q / 0.5));
      seed.visible = q < 0.55;
      seedLight.intensity = Math.max(0, 7 * (1 - q / 0.7));
      ring.visible = q < LAND;
      const k = Math.min(1, q / LAND);
      ring.scale.setScalar(0.25 + k * 3.6);
      ring.material.opacity = Math.pow(1 - k, 2) * 0.95;
      if (q > LAND + 0.05) { seedT = -1; ring.visible = false; seed.visible = false; }
    }
  } else {
    seed.visible = false;
    ring.visible = false;
  }
  // тёплая искорка внутри ростка
  const sp = state.place !== 'forest' ? THREE.MathUtils.smoothstep(now.growth, 0.008, 0.02) * (1 - THREE.MathUtils.smoothstep(now.growth, 0.06, 0.16)) : 0;
  spark.visible = sp > 0.01;
  if (spark.visible) {
    spark.position.set(0, Math.max(0.08, 6.15 * Math.pow(now.growth, 0.85) * 0.5), 0.05);
    spark.scale.setScalar((0.55 + 0.1 * Math.sin(time * 5)) * (0.5 + 0.5 * sp));
    spark.material.opacity = sp;
  }
  neuro.root.visible = state.place !== 'forest' && !state.rewind;
  neuro.target.set(THREE.MathUtils.lerp(-1.25 - g * 1.45, -2.5, z), THREE.MathUtils.lerp(1.35 + g * 0.8, 2.1, z), THREE.MathUtils.lerp(0.9 + g * 4.5, -2.2, z));
  neuro.action = state.lit ? 'wave' : 'idle';
  neuro.update(time, dt, camera, glade.sky.uNight.value);
  bloom.strength = 0.16 + 0.24 * glade.sky.uNight.value;
  composer.render(dt);
  requestAnimationFrame(frame);
}

try {
  steps = buildSteps(await loadShow());
  channel.onmessage = ({ data }) => {
    if (data.type === 'go') {
      const i = steps.findIndex((s) => s.id === data.step);
      if (i < 0) return location.reload(); // данные изменились: перечитать список шагов
      if (i !== index) apply(i, false);
      report();
    }
    if (data.type === 'look') look = data.y;
  };
  apply(loadStep(steps), true);
  setInterval(() => { fps = frames; frames = 0; report(); }, 1000);
  requestAnimationFrame(frame);
} catch (e) {
  stub.textContent = `Сцена не запустилась: ${e.message}`;
  throw e;
}
window.__scene = { now, renderer, ready: glade.ready, rewind, glade, get step() { return steps?.[index].id; }, get index() { return index; } };
