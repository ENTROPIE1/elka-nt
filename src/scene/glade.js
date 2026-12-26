import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { withSnow, snowUniforms, NOISE } from './snow.js';
import { leafTwigGeometry, blossomTwigGeometry, grassTuftGeometry, flowerGeometry } from './foliage.js';

const TAU = Math.PI * 2;
const { lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);

function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const waves = Math.sin(x * 0.31 + 1.3) * Math.cos(z * 0.27) + 0.5 * Math.sin(x * 0.73 - z * 0.51);
  return smoothstep(r, 3, 16) * waves * 0.3 + smoothstep(r, 12, 34) * 1.5 + Math.sin(x * 1.3) * Math.sin(z * 1.1) * 0.025;
}

// Кусты: x, z, размер. Место перед ёлкой справа свободно для конвертов (акт 4).
const BUSHES = [[-5.2, 6.6, 0.9], [5.6, 6.3, 0.95], [-7.4, 3.4, 1.15], [7.6, 2.4, 1.2], [-8.6, -1.4, 1.2], [8.9, -2.2, 1.1],
  [-4.4, -4.6, 1.05], [4.5, -5, 1.1], [-6.6, -6.8, 1.3], [7, -7.4, 1.3], [-1.6, -8.4, 1.2], [2.2, -9.2, 1.25], [-10.4, 2.6, 1.3], [10.8, 1.4, 1.3]];
const LOG = [-6.4, -2.6];

// Сугробы: x, z, радиус, высота. Наметает у кустов, бревна и по краю поляны.
const DRIFTS = (() => {
  const rng = random(314);
  const list = BUSHES.map(([x, z, s]) => [x + 0.2, z - 0.1, 0.9 * s, 0.13 * s]);
  list.push([LOG[0], LOG[1] - 0.9, 1.5, 0.3], [-3.5, 7.3, 1.1, 0.34], [4, 7.4, 1.2, 0.36], [-3.3, 2.6, 0.9, 0.3], [3.6, 2.2, 1, 0.34], [5.9, 4.3, 1.1, 0.42], [-6.3, 5, 1, 0.4], [-3, -3.6, 1.2, 0.45], [3.4, -6.6, 1.5, 0.6], [0, 0, 1.1, 0.14]);
  list.push([-5.6, 1.5, 1.3, 0.24], [-4.2, 0.2, 1.2, 0.2], [6.6, -1.5, 1.6, 0.26], [4.6, 3.5, 0.8, 0.16]);
  for (let i = 0; i < 90; i += 1) {
    const a = rng() * TAU;
    const r = 6.2 + 16 * rng();
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.abs(x) < 3.2 && z > 0) continue;
    if (BUSHES.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 2) || Math.hypot(LOG[0] - x, LOG[1] - z) < 2.5) continue;
    list.push([x, z, lerp(0.8, 1.9, rng()), lerp(0.3, 0.75, rng())]);
  }
  return list;
})();
function driftHeight(x, z) {
  let h = 0;
  for (const [dx, dz, r, k] of DRIFTS) {
    const ex = (x - dx) / (r * 1.35);
    const ez = (z - dz) / r;
    const d = ex * ex + ez * ez;
    if (d < 6) h += k * Math.exp(-d * 1.3);
  }
  // волны от ветра
  return h + smoothstep(Math.hypot(x, z), 3, 7) * 0.035 * Math.sin(x * 1.1 + z * 2.6 + Math.sin(x * 0.7) * 1.4);
}

// Породы: длина ствола, толщина, откуда начинаются ветви, их наклон, длина и число
const OAK = { trunk: [5.2, 6.6], thick: [0.24, 0.32], from: 0.28, spread: 1.15, reach: 1.15, kids: [8, 5, 4, 3] };
const MAPLE = { trunk: [6.5, 8], thick: [0.17, 0.23], from: 0.34, spread: 0.85, reach: 1, kids: [9, 5, 4, 3] };
const BIRCH = { trunk: [9.5, 12], thick: [0.12, 0.16], from: 0.42, spread: 0.6, reach: 0.55, kids: [15, 5, 4, 3] };
const SAPLING = { trunk: [3, 4.6], thick: [0.045, 0.07], from: 0.25, spread: 0.7, reach: 0.75, kids: [8, 4, 3, 0], depth: 3 };
// Кусты: раскидистый, прутья вверх, низкий густой, редкий с дугами
const SHRUBS = [
  { stems: 13, lean: [0.15, 0.85], len: [0.75, 1.3], thick: 0.026, kids: [8, 5, 4, 3], spread: 0.85 },
  { stems: 24, lean: [0.03, 0.3], len: [1.2, 2.1], thick: 0.018, kids: [8, 3, 2, 0], spread: 0.45 },
  { stems: 20, lean: [0.5, 1.7], len: [0.4, 0.75], thick: 0.018, kids: [8, 5, 4, 3], spread: 1 },
  { stems: 8, lean: [0.4, 1.1], len: [1.2, 1.9], thick: 0.024, kids: [8, 4, 3, 2], spread: 0.7 },
];

/** Голое дерево или куст (если у породы есть stems): рекурсивные ветви. */
function bareTree(seed, kind, tips = []) {
  const rng = random(seed);
  const parts = [];
  const grow = (from, dir, len, radius, depth) => {
    const pts = [from.clone()];
    const d = dir.clone();
    const p = from.clone();
    const segs = depth === 0 ? 7 : 4;
    for (let i = 0; i < segs; i += 1) {
      d.add(new THREE.Vector3(rng() - 0.5, (rng() - 0.35) * 0.6, rng() - 0.5).multiplyScalar(depth === 0 ? 0.13 : 0.38)).normalize();
      p.addScaledVector(d, len / segs);
      pts.push(p.clone());
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const sides = [8, 6, 4, 3, 3][depth];
    const g = new THREE.TubeGeometry(curve, segs, 1, sides);
    const pos = g.attributes.position;
    for (let i = 0; i <= segs; i += 1) {
      const c = curve.getPointAt(i / segs);
      const flare = depth === 0 ? 1 + 0.7 * Math.pow(1 - i / segs, 7) : 1;
      const r = radius * lerp(1, 0.35, i / segs) * flare;
      for (let k = 0; k <= sides; k += 1) {
        const n = i * (sides + 1) + k;
        pos.setXYZ(n, c.x + (pos.getX(n) - c.x) * r, c.y + (pos.getY(n) - c.y) * r, c.z + (pos.getZ(n) - c.z) * r);
      }
    }
    parts.push(g);
    if (!kind.stems && depth >= 2) {
      // опорные точки для листвы: вдоль ветвей 2–4 уровней, по всей кроне
      for (const t of depth === 2 ? [0.55, 0.85, 1] : depth === 3 ? [0.6, 1] : [1]) tips.push(curve.getPointAt(t));
    }
    if (depth >= (kind.stems ? 3 : kind.depth ?? 4)) { if (kind.stems) tips.push(pts.at(-1)); return; }
    const kids = kind.kids[depth];
    for (let i = 0; i < kids; i += 1) {
      const t = depth === 0 ? lerp(kind.from, 1, (i + rng() * 0.6) / kids) : lerp(0.3, 1, (i + rng()) / kids);
      const tan = curve.getTangentAt(Math.min(t, 1));
      const a = i * 2.39996 + rng();
      const out = new THREE.Vector3(Math.cos(a), 0.25, Math.sin(a));
      grow(curve.getPointAt(Math.min(t, 1)), tan.multiplyScalar(lerp(0.75, 1, t)).addScaledVector(out, kind.spread).normalize(),
        len * lerp(0.42, 0.62, rng()) * (depth === 0 ? lerp(1, 0.5, t) * kind.reach : 1), radius * lerp(0.36, 0.5, rng()), depth + 1);
    }
  };
  if (kind.stems) {
    for (let i = 0; i < kind.stems; i += 1) {
      const a = i * 2.39996 + rng() * 0.6;
      const lean = lerp(...kind.lean, rng());
      grow(new THREE.Vector3(Math.cos(a) * 0.14 * rng(), -0.1, Math.sin(a) * 0.14 * rng()), new THREE.Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), lerp(...kind.len, rng()), kind.thick, 1);
    }
  } else grow(new THREE.Vector3(0, -0.3, 0), UP, lerp(...kind.trunk, rng()), lerp(...kind.thick, rng()), 0);
  return mergeGeometries(parts);
}

export class Glade {
  constructor(scene) {
    this.scene = scene;
    this.uTime = { value: 0 };
    this.foliage = [];
    this.lastSeasonM = -1;
    this.sky = {
      uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uNight: { value: 1 }, uTime: this.uTime };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(150, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.sky,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform vec3 uTop, uLow; uniform float uNight, uTime; varying vec3 vD; ${NOISE}
        // слой звёзд: у каждой свои место, яркость, цвет и ритм мерцания
        vec3 stars(vec3 d, float scale, float amount, float size){
          vec3 g = d * scale, id = floor(g); float s = h31(id + 3.);
          if (s < 1. - amount) return vec3(0.);
          vec3 at = vec3(h31(id + 11.), h31(id + 23.), h31(id + 37.)) * .5 + .25;
          float mag = h31(id + 51.); mag = .12 + pow(mag, 5.) * 1.6;
          float tw = 1. - .55 * h31(id + 5.) * (.5 + .5 * sin(uTime * (1. + 4. * h31(id + 71.)) + s * 6e4));
          vec3 tint = mix(vec3(.65, .8, 1.35), vec3(1.35, 1., .7), smoothstep(.25, .85, h31(id + 91.)));
          return tint * mag * tw * smoothstep(size, 0., length(fract(g) - at)); }
        void main(){ vec3 d = normalize(vD);
          vec3 c = mix(uLow, uTop, smoothstep(.07, .62, d.y));
          if (uNight > .01) {
            float up = smoothstep(.1, .34, d.y) * uNight;
            float cloud = n3(d * 5. + 4.) * .6 + n3(d * 13.) * .4;
            float band = smoothstep(.42, 0., abs(dot(d, normalize(vec3(.62, -.52, .3))) + .1)) * smoothstep(.25, .75, cloud);
            c += up * band * mix(vec3(.018, .03, .075), vec3(.06, .04, .085), n3(d * 7. + 9.));
            c += up * (stars(d, 300., .02 + .09 * band, .34) * .9 + stars(d, 150., .012, .24) * 1.5 + stars(d, 60., .006, .13) * 3.5);
            vec3 md = normalize(vec3(.47, .37, -.8)); float ma = acos(clamp(dot(d, md), -1., 1.));
            float disc = smoothstep(.0335, .032, ma);
            float sea = .72 + .4 * n3((d - md) * 90. + 3.);
            c = mix(c, vec3(.92, .9, .82) * sea, disc * uNight);
            c += uNight * (vec3(.16, .2, .3) * exp(-ma * 16.) + vec3(.03, .05, .1) * exp(-ma * 4.)) * (1. - disc);
          }
          gl_FragColor = vec4(c, 1.); }`,
    }));
    scene.add(dome);

    const g = new THREE.PlaneGeometry(120, 120, 480, 480).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 1) p.setY(i, groundHeight(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    // сугробы вырастают вместе со снегом: вторая высота и вторая нормаль
    const bare = g.attributes.normal.clone();
    const drift = new Float32Array(p.count);
    for (let i = 0; i < p.count; i += 1) { drift[i] = driftHeight(p.getX(i), p.getZ(i)); p.setY(i, p.getY(i) + drift[i] * 1.9); }
    g.computeVertexNormals();
    g.setAttribute('aSnowNormal', g.attributes.normal);
    g.setAttribute('normal', bare);
    for (let i = 0; i < p.count; i += 1) p.setY(i, p.getY(i) - drift[i] * 1.9);
    g.setAttribute('aDrift', new THREE.BufferAttribute(drift, 1));
    this.groundMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    this.groundMat.onBeforeCompile = (s) => {
      s.uniforms.uSnow = snowUniforms.uSnow;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSnow; attribute float aDrift; attribute vec3 aSnowNormal; varying vec3 vW;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, aSnowNormal, uSnow));')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += aDrift * uSnow; vW = transformed;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uSnow; varying vec3 vW;\n${NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= snowGrain(vW) * (.78 + .3 * n3(vW * .33) + .14 * n3(vW * 1.3));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += uSnow * snowGlint(vW, cameraPosition);`);
    };
    const ground = new THREE.Mesh(g, this.groundMat);
    ground.receiveShadow = true;
    scene.add(ground);

    this._forest();
    this._undergrowth();
    this._mist();
    this._snowfall();
    this.ready = this._props();
  }

  _forest() {
    const rng = random(2026);
    const bark = withSnow(new THREE.MeshStandardMaterial({ roughness: 0.95 }), { scale: 2.5, bias: -0.1 });
    const birch = withSnow(new THREE.MeshStandardMaterial({ roughness: 0.8 }), { scale: 2.5, bias: -0.15,
      pattern: 'diffuseColor.rgb *= mix(.12, 1., smoothstep(.34, .46, n3(vSnowP * vec3(3., 11., 3.)))) * mix(.35, 1., smoothstep(0., 1.6, vSnowP.y));' });
    // [порода, материал, цвет коры, доля, осенняя палитра, цветёт ли весной]
    const kinds = [[OAK, bark, 0x44383a, 3, [0xd99a1e, 0xc46a18], 0], [OAK, bark, 0x4d4544, 2, [0xe0b020, 0xd0a018], 0], [MAPLE, bark, 0x514650, 3, [0xc8281e, 0xe0561a], 0],
      [MAPLE, bark, 0x3f3a44, 3, [0xe0561a, 0xc8281e], 0], [MAPLE, bark, 0x5a4a44, 2, [0xd43a1e, 0xe8a020], 1],
      [BIRCH, birch, 0xd8d4d2, 2, [0xf0c81e, 0xe8b018], 1], [BIRCH, birch, 0xc9c6cc, 2, [0xf5d430, 0xe0c020], 1], [SAPLING, bark, 0x5c4a46, 5, [0xe8781a, 0xd99a1e], 0], [SAPLING, bark, 0x4b4350, 5, [0xc8281e, 0xe0561a], 1]]
      .map(([kind, mat, color, weight, palette, blossom], i) => ({ kind, mat, color, weight, palette, blossom, i, spots: [] }));
    const bag = kinds.flatMap((k) => Array(k.weight).fill(k));
    const placed = [];
    const put = (k, x, z, s) => { placed.push([x, z, k.kind === SAPLING ? 1.1 : 2.1]); k.spots.push([x, z, s]); };
    // крупные деревья обрамляют кадр, за ними редеющий лес
    put(kinds[2], -8.2, 1.5, 1);
    put(kinds[0], 9.2, 0, 1.05);
    put(kinds[5], -10.6, -4.5, 1);
    put(kinds[3], 10.8, -5.8, 1.15);
    put(kinds[6], 7.2, -8.6, 0.95);
    put(kinds[7], -6.8, -5.2, 1);
    for (let tries = 0; placed.length < 230 && tries < 9000; tries += 1) {
      const a = rng() * TAU;
      const r = 11 + 27 * Math.pow(rng(), 0.75);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (z > 4 && Math.abs(x) < 6) continue; // место для камеры
      const k = bag[Math.floor(rng() * bag.length)];
      const own = k.kind === SAPLING ? 1.1 : 2.1;
      if (placed.some(([px, pz, d]) => Math.hypot(px - x, pz - z) < Math.min(d, own) + 0.2)) continue;
      put(k, x, z, lerp(0.6, 1.4, rng()));
    }
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    for (const { kind, mat, color, palette, blossom, i: k, spots } of kinds) {
      const tips = [];
      const mesh = new THREE.InstancedMesh(bareTree(11 + k * 7, kind, tips), mat, spots.length);
      spots.forEach(([x, z, s], i) => {
        o.position.set(x, groundHeight(x, z), z);
        o.rotation.set((rng() - 0.5) * 0.12, rng() * TAU, (rng() - 0.5) * 0.12);
        o.scale.set(s * lerp(0.85, 1.15, rng()), s * lerp(0.85, 1.25, rng()), s * lerp(0.85, 1.15, rng()));
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        mesh.setColorAt(i, c.set(color).multiplyScalar(lerp(0.75, 1.2, rng())));
      });
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      if (!kind.stems) this._addFoliage(kind, k, tips, spots, palette, blossom);
    }
  }

  /** Листья и цветы на ветках: экземпляры на концах веток каждого дерева. */
  _addFoliage(kind, k, tips, spots, palette, blossom) {
    if (!tips.length) return;
    const rng = random(9000 + k);
    const pick = (n) => { const a = tips.map((_, i) => i); for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, Math.min(n, a.length)); };
    const make = (order, geo, size, seed, mode, pal) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), spots.length * order.length);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      const base = new Float32Array(spots.length * order.length * 16);
      const info = [];
      const o = new THREE.Object3D();
      const treeM = new THREE.Matrix4();
      const local = new THREE.Matrix4();
      const quat = new THREE.Quaternion();
      const e = new THREE.Euler();
      const v = new THREE.Vector3();
      let n = 0;
      spots.forEach(([x, z, s]) => {
        const r = random(seed + n * 13 + spots.length);
        o.position.set(x, groundHeight(x, z), z);
        o.rotation.set((r() - 0.5) * 0.12, r() * TAU, (r() - 0.5) * 0.12);
        o.scale.set(s * lerp(0.85, 1.15, r()), s * lerp(0.85, 1.25, r()), s * lerp(0.85, 1.15, r()));
        o.updateMatrix();
        treeM.copy(o.matrix);
        for (const ti of order) {
          e.set((r() - 0.5) * 1.2, r() * TAU, (r() - 0.5) * 1.2);
          quat.setFromEuler(e);
          const sc = size * lerp(0.8, 1.35, r());
          local.compose(tips[ti], quat, v.set(sc, sc, sc));
          local.premultiply(treeM);
          local.toArray(base, n * 16);
          mesh.setMatrixAt(n, local);
          info.push({ pal: r(), bright: lerp(0.75, 1.15, r()), vary: r() });
          n += 1;
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh);
      this.foliage.push({ mesh, base, info, count: n, mode, palette: pal ? pal.map((h) => new THREE.Color(h)) : null, scaled: 0 });
    };
    const leafTwigs = kind === SAPLING ? 16 : 46;
    make(pick(leafTwigs), leafTwigGeometry(3 + k), kind === SAPLING ? 1.5 : 2.1, k * 100, 'leaf', palette);
    if (blossom) make(pick(kind === SAPLING ? 8 : 30), blossomTwigGeometry(40 + k), 1.7, k * 100 + 50, 'blossom', null);
  }

  /** Сезон листвы и травы по месяцу (5 — май … 12 — декабрь). */
  updateFoliage(m) {
    if (Math.abs(m - this.lastSeasonM) < 0.004) return;
    this.lastSeasonM = m;
    const { smoothstep, lerp } = THREE.MathUtils;
    const amount = 1 - smoothstep(m, 10.55, 11.25);
    const autumn = Math.exp(-Math.pow((m - 10.15) / 0.62, 2));
    const fresh = 1 - smoothstep(m, 5.3, 6.5);
    const blossom = 1 - smoothstep(m, 5.45, 6.05);
    const green = new THREE.Color();
    const freshC = new THREE.Color(0.42, 0.68, 0.16);
    const c = new THREE.Color();
    for (const f of this.foliage) {
      const a = f.mode === 'blossom' ? blossom : amount;
      f.mesh.visible = a > 0.004;
      if (!f.mesh.visible) continue;
      if (Math.abs(a - f.scaled) > 0.004) {
        f.scaled = a;
        const arr = f.mesh.instanceMatrix.array;
        arr.set(f.base);
        for (let i = 0; i < f.count; i += 1) {
          const o = i * 16;
          for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) arr[o + j] *= a;
        }
        f.mesh.instanceMatrix.needsUpdate = true;
      }
      for (let i = 0; i < f.count; i += 1) {
        const inf = f.info[i];
        if (f.mode === 'blossom') c.setRGB(1, lerp(0.6, 0.95, inf.vary), lerp(0.68, 0.95, inf.vary));
        else {
          green.setRGB(0.12, 0.34, 0.1).lerp(freshC, fresh);
          const p = f.palette[Math.min(f.palette.length - 1, Math.floor(inf.pal * f.palette.length))];
          c.copy(green).lerp(p, autumn * lerp(0.75, 1, inf.vary)).multiplyScalar(inf.bright);
        }
        f.mesh.setColorAt(i, c);
      }
      f.mesh.instanceColor.needsUpdate = true;
    }
    this._updateGrass(m);
    this._updateFlowers(m);
  }

  _updateGrass(m) {
    if (!this.grass) return;
    const { lerp, clamp } = THREE.MathUtils;
    const stops = [[5, [0.3, 0.58, 0.16], 0.6], [6.3, [0.17, 0.4, 0.11], 1], [8.5, [0.19, 0.38, 0.1], 1], [9.6, [0.75, 0.6, 0.28], 0.95], [11, [0.55, 0.46, 0.3], 0.7], [12, [0.5, 0.42, 0.32], 0.62]];
    let i = stops.findIndex((s) => s[0] >= m);
    if (i < 1) i = 1;
    const a = stops[i - 1];
    const b = stops[i];
    const k = clamp((m - a[0]) / (b[0] - a[0]), 0, 1);
    const h = lerp(a[2], b[2], k);
    const c = new THREE.Color(lerp(a[1][0], b[1][0], k), lerp(a[1][1], b[1][1], k), lerp(a[1][2], b[1][2], k));
    const arr = this.grass.mesh.instanceMatrix.array;
    for (let n = 0; n < this.grass.count; n += 1) {
      const inf = this.grass.info[n];
      const o = n * 16;
      arr.set(this.grass.base.subarray(o, o + 16), o);
      const s = h * inf.size;
      for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) arr[o + j] *= s;
      this.grass.mesh.setColorAt(n, c.clone().multiplyScalar(inf.bright));
    }
    this.grass.mesh.instanceMatrix.needsUpdate = true;
    this.grass.mesh.instanceColor.needsUpdate = true;
  }

  _updateFlowers(m) {
    if (!this.flowers) return;
    const { smoothstep } = THREE.MathUtils;
    const stops = [[5, 1], [6, 0.5], [7, 0.3], [8, 0.2], [9, 0.08], [9.7, 0]];
    let a = 0;
    if (m <= stops[0][0]) a = 1;
    else if (m < stops.at(-1)[0]) { const i = stops.findIndex((s) => s[0] >= m); const p = stops[i - 1], q = stops[i]; a = p[1] + ((q[1] - p[1]) * (m - p[0])) / (q[0] - p[0]); }
    const mesh = this.flowers.mesh;
    mesh.visible = a > 0.004;
    if (!mesh.visible) return;
    const arr = mesh.instanceMatrix.array;
    for (let n = 0; n < this.flowers.count; n += 1) {
      const o = n * 16;
      arr.set(this.flowers.base.subarray(o, o + 16), o);
      for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) arr[o + j] *= a;
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Кусты с ягодами и сухая трава, торчащая из снега. */
  _undergrowth() {
    const rng = random(77);
    const o = new THREE.Object3D();
    const twig = withSnow(new THREE.MeshStandardMaterial({ roughness: 0.9 }), { scale: 9, bias: 0.05 });
    const berryMat = withSnow(new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0x2a0204, emissiveIntensity: 0.5 }), { scale: 20, bias: -0.35 });
    const berry = new THREE.SphereGeometry(0.026, 8, 6);
    const twigs = [[0x5d3f35, 0x4a3438], [0x7a4a30, 0x8a3b2c], [0x4e4238, 0x5b4c3c], [0x574a52, 0x6a5142]];
    const near = BUSHES.map(([x, z, s], i) => ({ x, z, s: s * lerp(0.7, 1.15, rng()), k: [0, 1, 2, 3, 0, 2, 1, 3, 2, 0, 3, 1, 1, 2][i], berry: [0, 7, 9].includes(i) }));
    const far = [];
    while (far.length < 170) {
      const a = rng() * TAU;
      const r = 10.5 + 25 * Math.pow(rng(), 0.8);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (z > 3 && Math.abs(x) < 6) continue;
      far.push({ x, z, s: lerp(0.55, 1.7, rng()), k: Math.floor(rng() * 4), berry: false });
    }
    const all = [...near, ...far];
    const c = new THREE.Color();
    const m = new THREE.Matrix4();
    SHRUBS.forEach((kind, k) => {
      for (let v = 0; v < 2; v += 1) { // по два разных куста каждого вида
        const tips = [];
        const list = all.filter((b, i) => b.k === k && i % 2 === v);
        const mesh = new THREE.InstancedMesh(bareTree(300 + k * 9 + v, kind, tips), twig, list.length);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        const berries = [];
        list.forEach(({ x, z, s, berry: has }, i) => {
          o.position.set(x, groundHeight(x, z), z);
          o.rotation.set((rng() - 0.5) * 0.25, rng() * TAU, (rng() - 0.5) * 0.25);
          o.scale.set(s * lerp(0.8, 1.3, rng()), s * lerp(0.75, 1.25, rng()), s * lerp(0.8, 1.3, rng()));
          o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
          mesh.setColorAt(i, c.set(twigs[k][i % 2]).multiplyScalar(lerp(0.7, 1.3, rng())));
          if (!has) return;
          for (const t of tips) {
            if (rng() > 0.2) continue;
            const n = 1 + Math.floor(rng() * 3); // ягоды кистями по 1–3
            for (let j = 0; j < n; j += 1) berries.push(new THREE.Vector3(t.x + (rng() - 0.5) * 0.05, t.y - 0.02 - j * 0.03, t.z + (rng() - 0.5) * 0.05).applyMatrix4(o.matrix));
          }
        });
        this.scene.add(mesh);
        if (!berries.length) continue;
        const dots = new THREE.InstancedMesh(berry, berryMat, berries.length);
        berries.forEach((p, i) => {
          dots.setMatrixAt(i, m.makeScale(...Array(3).fill(lerp(0.65, 1.15, rng()))).setPosition(p));
          dots.setColorAt(i, c.setHSL(lerp(0.975, 1.02, rng()) % 1, 0.8, lerp(0.22, 0.42, rng())));
        });
        dots.frustumCulled = false;
        this.scene.add(dots);
      }
    });

    // Трава: пучки, которые меняют цвет и высоту по сезону
    const spots = [];
    while (spots.length < 300) {
      const a = rng() * TAU;
      const r = 2.2 + 12.5 * rng();
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(x) < 2.4 && z > 0) continue;
      spots.push([x, z]);
    }
    const per = 10;
    const count = spots.length * per;
    const grass = new THREE.InstancedMesh(grassTuftGeometry(5), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), count);
    grass.frustumCulled = false;
    grass.castShadow = true;
    const base = new Float32Array(count * 16);
    const info = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    let n = 0;
    for (const [x, z] of spots) {
      for (let j = 0; j < per; j += 1) {
        const px = x + (rng() - 0.5) * 0.5;
        const pz = z + (rng() - 0.5) * 0.5;
        o.position.set(px, groundHeight(px, pz) - 0.02, pz);
        o.rotation.set((rng() - 0.5) * 0.35, rng() * TAU, (rng() - 0.5) * 0.35);
        o.scale.setScalar(1);
        o.updateMatrix();
        o.matrix.toArray(base, n * 16);
        grass.setMatrixAt(n, o.matrix);
        info.push({ size: lerp(0.26, 0.55, rng()), bright: lerp(0.8, 1.15, rng()) });
        n += 1;
      }
    }
    grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(grass);
    this.grass = { mesh: grass, base, info, count };

    // Цветы: в мае всё в цвету, летом редеют, к осени исчезают
    const fl = [];
    while (fl.length < 560) {
      const a = rng() * TAU;
      const r = 0.5 + 11.5 * Math.sqrt(rng());
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(x) < 2.2 && z > 1.5) continue;
      fl.push([x, z]);
    }
    const flowerCols = [0xffffff, 0xfff3b0, 0xff9ec4, 0xffc2da, 0xc9a8ff, 0x9fd0ff, 0xffe066, 0xffffff];
    const flowers = new THREE.InstancedMesh(flowerGeometry(0xffffff, 0xfff0a0), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x221a10, emissiveIntensity: 0.25 }), fl.length);
    flowers.frustumCulled = false;
    const fbase = new Float32Array(fl.length * 16);
    fl.forEach(([x, z], i) => {
      o.position.set(x, groundHeight(x, z) + 0.03, z);
      o.rotation.set((rng() - 0.5) * 0.5, rng() * TAU, (rng() - 0.5) * 0.5);
      const s = lerp(0.9, 1.9, rng());
      o.scale.setScalar(s);
      o.updateMatrix();
      o.matrix.toArray(fbase, i * 16);
      flowers.setMatrixAt(i, o.matrix);
      flowers.setColorAt(i, c.set(flowerCols[Math.floor(rng() * flowerCols.length)]));
    });
    flowers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(flowers);
    this.flowers = { mesh: flowers, base: fbase, count: fl.length };
  }

  /** Слои тумана между деревьями: чем дальше, тем плотнее. Прячут край земли. */
  _mist() {
    this.mist = { uTime: this.uTime, uColor: { value: new THREE.Color() }, uAmount: { value: 1 } };
    [[15, 3.2, 0.3], [20, 4.5, 0.42], [26, 6, 0.6], [33, 8, 0.9]].forEach(([r, h, a], i) => {
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h + 2, 96, 1, true).translate(0, h / 2 - 1, 0), new THREE.ShaderMaterial({
        side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false,
        uniforms: { ...this.mist, uTall: { value: h }, uDense: { value: a }, uSeed: { value: i * 17 } },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform vec3 uColor; uniform float uTime, uAmount, uTall, uDense, uSeed; varying vec3 vP; ${NOISE}
          void main(){ vec3 q = vP * vec3(.16, .3, .16) + vec3(uTime * .05, uSeed, uTime * .03);
            float n = n3(q) * .65 + n3(q * 2.7) * .35;
            float top = 1. - smoothstep(0., 1., vP.y / uTall + (n - .5) * .9);
            gl_FragColor = vec4(uColor, top * mix(.55, 1., n) * uDense * uAmount); }`,
      }));
      wall.renderOrder = 5 - i;
      this.scene.add(wall);
    });
  }

  _snowfall() {
    const n = 3500;
    const rng = random(5);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, rng), 3));
    this.fall = { uTime: this.uTime, uAmount: { value: 1 }, uH: { value: 1 }, uDir: { value: 1 } };
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.fall,
      vertexShader: `uniform float uTime, uH, uDir; varying float vA; void main(){
        vec3 r = position; float sp = .5 + fract(r.x * 91.) * .6;
        vec3 p = vec3(r.x * 26. - 13., mod(r.y * 12. - uTime * sp * uDir, 12.), r.z * 26. - 11.);
        p.x += sin(uTime * .6 + r.z * 40.) * .35; p.z += cos(uTime * .5 + r.x * 40.) * .3;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_PointSize = clamp(uH * (.016 + .034 * pow(fract(r.z * 57.), 2.)) / -mv.z, 1.5, uH * .011);
        vA = (.45 + .55 * fract(r.y * 31.)) * smoothstep(1.2, 4., -mv.z) * smoothstep(12., 10., p.y); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uAmount; varying float vA; void main(){
        float d = length(gl_PointCoord - .5); gl_FragColor = vec4(.85, .92, 1.05, smoothstep(.5, 0., d) * .8 * vA * uAmount); }`,
    }));
    pts.frustumCulled = false;
    this.scene.add(pts);

    // Листья: во время перемотки кружатся вверх вместе со снегом, видны только осенью
    this.leaves = { uTime: this.uTime, uAmount: { value: 0 }, uH: this.fall.uH, uDir: this.fall.uDir };
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 700 * 3 }, rng), 3));
    const leafPts = new THREE.Points(lg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.leaves,
      vertexShader: `uniform float uTime, uH, uDir; varying float vA; varying float vK; void main(){
        vec3 r = position; float sp = .6 + fract(r.x * 71.) * .9;
        vec3 p = vec3(r.x * 22. - 11., mod(r.y * 10. - uTime * sp * uDir, 10.), r.z * 22. - 11.);
        p.x += sin(uTime * 1.1 + r.z * 50.) * .6; p.z += cos(uTime * .9 + r.x * 50.) * .5;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_PointSize = clamp(uH * (.03 + .03 * fract(r.z * 57.)) / -mv.z, 2., uH * .02);
        vK = fract(r.x * 37.); vA = smoothstep(1.2, 3., -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uAmount; varying float vA; varying float vK; void main(){
        vec2 q = gl_PointCoord - .5; q = mat2(.8, -.6, .6, .8) * q; q.x *= 1.8;
        float d = length(q) / .5; vec3 c = mix(vec3(1., .45, .1), vec3(.85, .12, .06), step(.5, vK)); c = mix(c, vec3(.98, .75, .12), step(.8, vK));
        gl_FragColor = vec4(c, smoothstep(1., .75, d) * .95 * vA * uAmount); }`,
    }));
    leafPts.frustumCulled = false;
    this.scene.add(leafPts);
  }

  /** Стоковые модели Poly Haven (CC0). Если не загрузились, сцена работает без них. */
  async _props() {
    const loader = new GLTFLoader();
    const place = async (name, list) => {
      const { scene: model } = await loader.loadAsync(`/models/${name}/model.gltf`);
      model.traverse((m) => {
        if (!m.isMesh) return;
        m.castShadow = m.receiveShadow = true;
        m.material.aoMapIntensity = 0.35;
        withSnow(m.material, { scale: 2.6, bias: -0.08, skirt: 0.55 });
      });
      for (const [x, z, s, r, dy = 0] of list) {
        const c = model.clone();
        c.position.set(x, groundHeight(x, z) + dy, z);
        c.rotation.y = r;
        c.scale.setScalar(s);
        this.scene.add(c);
      }
    };
    const done = await Promise.allSettled([
      place('tree_stump_01', [[4.6, 3.2, 1.3, 0.6, -0.05]]),
      place('rock_moss_set_01', [[-5.6, 0.4, 1, 0.4, -0.08], [6.8, -3, 1.3, 2.4, -0.1]]),
      place('dry_branches_medium_01', [[-3.7, 5.4, 1.2, 1.1, 0.06], [4.2, 5, 1.1, 2.7, 0.05], [-4.8, 1.9, 1.3, 4.2, 0.05], [5.4, -1.2, 1.4, 0.3, 0.08], [2.9, -3.8, 1.2, 5.1, 0.05]]),
      place('dead_tree_trunk', [[LOG[0], LOG[1], 1, 0.5, 0.05]]),
      place('tree_stump_02', [[8.4, 4.4, 1.1, 2, -0.03], [-9.2, 5, 1.2, 0.4, -0.03]]),
    ]);
    done.filter((d) => d.status === 'rejected').forEach((d) => console.warn('Модель не загрузилась:', d.reason));
  }
}
