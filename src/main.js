import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Fir } from './scene/fir.js';
import './style.css';

const canvas = document.querySelector('#scene');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 100);
scene.add(camera);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.enablePan = false;
controls.enableZoom = false;
controls.minPolarAngle = 0.85;
controls.maxPolarAngle = 1.53;

// ------------------------------------------------------------------ light

const hemi = new THREE.HemisphereLight(0xbdd4ff, 0x2a2148, 0.9);
scene.add(hemi);

const moonLight = new THREE.DirectionalLight(0xd6e4ff, 1.9);
moonLight.position.set(-6, 10, 7);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
moonLight.shadow.camera.left = -7;
moonLight.shadow.camera.right = 7;
moonLight.shadow.camera.top = 9;
moonLight.shadow.camera.bottom = -3;
moonLight.shadow.camera.near = 0.5;
moonLight.shadow.camera.far = 30;
moonLight.shadow.bias = -0.0004;
moonLight.shadow.normalBias = 0.025;
moonLight.shadow.radius = 4;
scene.add(moonLight);

const rimLight = new THREE.DirectionalLight(0x86adff, 0.75);
rimLight.position.set(6, 5, -8);
scene.add(rimLight);

const warmFill = new THREE.DirectionalLight(0xffcf9c, 0.35);
warmFill.position.set(5, 2.5, 6);
scene.add(warmFill);

// ----------------------------------------------------------------- ground

const snowMat = new THREE.MeshStandardMaterial({
  color: 0xbfd3f2,
  roughness: 0.94,
  metalness: 0,
});
const snow = new THREE.Mesh(new THREE.CircleGeometry(5.5, 72), snowMat);
snow.rotation.x = -Math.PI / 2;
snow.receiveShadow = true;
scene.add(snow);

// ------------------------------------------------------------------- tree

// Только дерево: без шаров, гирлянды, звезды и подарков.
const tree = new Fir(scene);

// ---------------------------------------------------------------- timeline

// Пример роста: росток → молодая ёлочка → взрослое дерево.
// Цикл автоматически повторяется. ?p=0.6 показывает выбранную стадию статично.
const params = new URLSearchParams(window.location.search);
let manual = params.has('p');
const pFromUrl = Number(params.get('p'));
let manualP = manual && Number.isFinite(pFromUrl) ? THREE.MathUtils.clamp(pFromUrl, 0, 1) : 0.035;

const START_P = 0.035;
const HOLD_START = 0.8; // секунд: стоим на ростке
const GROW_END = 21.0; // секунд: дерево выросло
const CYCLE = 25.0; // секунд: пауза на взрослом дереве и повтор

let timelineAnchor = performance.now();
if (params.has('t')) timelineAnchor -= Number(params.get('t')) * 1000;

const easeInOutSine = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);

function growthAt(timelineSeconds) {
  if (timelineSeconds < HOLD_START) return START_P;
  if (timelineSeconds >= GROW_END) return 1;
  const x = (timelineSeconds - HOLD_START) / (GROW_END - HOLD_START);
  return START_P + (1 - START_P) * easeInOutSine(x);
}

// ----------------------------------------------------------------- camera

const camState = { targetY: 3, dist: 13.6 };

function cameraGoal(p) {
  const aspect = window.innerWidth / window.innerHeight;
  const fit = aspect < 0.95 ? Math.min(1.9, 0.92 / aspect) : 1;
  const pc = THREE.MathUtils.clamp(p, 0, 1);
  return {
    y: 0.42 + 2.63 * Math.pow(pc, 0.9),
    dist: (4.9 + 8.7 * Math.pow(pc, 0.7)) * fit,
  };
}

function snapCamera(p) {
  const goal = cameraGoal(p);
  const offset = new THREE.Vector3().setFromSphericalCoords(goal.dist, 1.433, 0.38);
  controls.target.set(0, goal.y, 0);
  camera.position.copy(controls.target).add(offset);
  camState.targetY = goal.y;
  camState.dist = goal.dist;
  controls.update();
}

const _newTarget = new THREE.Vector3();
const _shift = new THREE.Vector3();
const _offset = new THREE.Vector3();

function updateCamera(p, dt, snap = false) {
  const goal = cameraGoal(p);
  if (snap) {
    camState.targetY = goal.y;
    camState.dist = goal.dist;
  } else {
    camState.targetY = THREE.MathUtils.damp(camState.targetY, goal.y, 2.6, dt);
    camState.dist = THREE.MathUtils.damp(camState.dist, goal.dist, 2.6, dt);
  }
  _newTarget.set(0, camState.targetY, 0);
  // Move the orbit center, keeping the camera's current viewing direction.
  _shift.copy(_newTarget).sub(controls.target);
  camera.position.add(_shift);
  controls.target.copy(_newTarget);
  _offset.copy(camera.position).sub(controls.target).setLength(camState.dist);
  camera.position.copy(controls.target).add(_offset);
  controls.update();
}

// ------------------------------------------------------------------ frame

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

let currentP = manual ? manualP : START_P;
let currentTimeline = 0;
let currentTime = 0;
const started = performance.now();
let lastNow = started;
snapCamera(currentP);

// ---------------------------------------------------------- debug controls

const slider = document.querySelector('#growth');
const valueOut = document.querySelector('#growthOut');
const autoBtn = document.querySelector('#autoBtn');

function updateSliderUI(p) {
  const pct = THREE.MathUtils.clamp(p, 0, 1) * 100;
  const text = `${pct.toFixed(1).replace('.', ',')}%`;
  if (valueOut.textContent !== text) valueOut.textContent = text;
  slider.style.setProperty('--fill', `${pct.toFixed(1)}%`);
  if (Math.abs(Number(slider.value) - pct) > 0.051) {
    slider.value = String(Math.round(pct * 10) / 10);
  }
}

function syncModeUI() {
  autoBtn.textContent = manual ? 'Авто ▶' : 'Пауза';
  autoBtn.setAttribute(
    'aria-label',
    manual ? 'Запустить автоматический рост' : 'Приостановить автоматический рост',
  );
}

function pauseAuto() {
  if (manual) return;
  manual = true;
  manualP = currentP;
  syncModeUI();
}

function resumeAuto(fromP) {
  const p0 = Number.isFinite(fromP) ? THREE.MathUtils.clamp(fromP, 0, 1) : currentP;
  manual = false;
  let t = 0;
  if (p0 >= 1) {
    t = GROW_END;
  } else if (p0 > START_P) {
    const ratio = THREE.MathUtils.clamp((p0 - START_P) / (1 - START_P), 0, 1);
    const x = Math.acos(THREE.MathUtils.clamp(1 - 2 * ratio, -1, 1)) / Math.PI;
    t = HOLD_START + x * (GROW_END - HOLD_START);
  }
  timelineAnchor = performance.now() - t * 1000;
  syncModeUI();
}

slider.addEventListener('pointerdown', () => pauseAuto());
slider.addEventListener('input', () => {
  manual = true;
  manualP = THREE.MathUtils.clamp(Number(slider.value) / 100, 0, 1);
  currentP = manualP;
  updateSliderUI(manualP);
  syncModeUI();
  updateCamera(manualP, 0, true);
});

autoBtn.addEventListener('click', () => {
  if (manual) resumeAuto(manualP);
  else pauseAuto();
});

updateSliderUI(currentP);
syncModeUI();

// ------------------------------------------------------------------- loop

function frame(now) {
  const dt = Math.min((now - lastNow) / 1000, 0.25);
  lastNow = now;
  currentTime = (now - started) / 1000;

  if (manual) {
    currentP = manualP;
  } else {
    currentTimeline = (((now - timelineAnchor) / 1000) % CYCLE + CYCLE) % CYCLE;
    currentP = growthAt(currentTimeline);
  }

  updateSliderUI(currentP);
  updateCamera(currentP, dt, false);
  tree.update(currentP, currentTime, 0);
  renderer.render(scene, camera);
  window.__frameCount = (window.__frameCount || 0) + 1;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__preview = {
  tree,
  scene,
  camera,
  renderer,
  controls,
  get p() {
    return currentP;
  },
  get timeline() {
    return currentTimeline;
  },
  get mode() {
    return manual ? 'manual' : 'auto';
  },
  timing: { START_P, HOLD_START, GROW_END, CYCLE },
  setTimeline(seconds) {
    manual = false;
    timelineAnchor = performance.now() - seconds * 1000;
    syncModeUI();
  },
  setProgress(p) {
    manual = true;
    manualP = THREE.MathUtils.clamp(p, 0, 1);
    currentP = manualP;
    updateSliderUI(manualP);
    syncModeUI();
    updateCamera(manualP, 0, true);
    tree.update(manualP, currentTime, 0);
  },
};
