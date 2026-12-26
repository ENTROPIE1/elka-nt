import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export const TREE_HEIGHT = 6.15;
const TREE_RADIUS = 2.55;
const WHORL_COUNT = 18;

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const t = clamp(x, 0, 1);
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bezierPoint(branch, t, out) {
  const u = 1 - t;
  const a = u * u * u;
  const c = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return out
    .copy(branch.p0)
    .multiplyScalar(a)
    .addScaledVector(branch.p1, c)
    .addScaledVector(branch.p2, d)
    .addScaledVector(branch.p3, e);
}

function bezierTangent(branch, t, out) {
  const u = 1 - t;
  const a = 3 * u * u;
  const c = 6 * u * t;
  const d = 3 * t * t;
  return out
    .set(
      a * (branch.p1.x - branch.p0.x) + c * (branch.p2.x - branch.p1.x) + d * (branch.p3.x - branch.p2.x),
      a * (branch.p1.y - branch.p0.y) + c * (branch.p2.y - branch.p1.y) + d * (branch.p3.y - branch.p2.y),
      a * (branch.p1.z - branch.p0.z) + c * (branch.p2.z - branch.p1.z) + d * (branch.p3.z - branch.p2.z),
    )
    .normalize();
}

export function appendTube(positions, indices, points, radii, sides, phase = 0) {
  const n = points.length;
  if (n < 2) return;
  const base = positions.length / 3;
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const ref = new THREE.Vector3();

  for (let i = 0; i < n; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    tangent.subVectors(next, prev);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, 1, 0);
    tangent.normalize();
    ref.copy(Math.abs(tangent.y) > 0.92 ? X_AXIS : UP);
    side.crossVectors(tangent, ref).normalize();
    up.crossVectors(side, tangent).normalize();
    for (let k = 0; k < sides; k += 1) {
      const a = (k / sides) * TAU + phase;
      const cx = Math.cos(a);
      const sy = Math.sin(a);
      positions.push(
        points[i].x + (side.x * cx + up.x * sy) * radii[i],
        points[i].y + (side.y * cx + up.y * sy) * radii[i],
        points[i].z + (side.z * cx + up.z * sy) * radii[i],
      );
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      const a = base + i * sides + k;
      const b = base + i * sides + ((k + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      indices.push(a, c, b, b, c, d);
    }
  }
}

/**
 * The whole tree — wood, individual needles, baubles, garland, star and gifts —
 * is generated procedurally. Growth is driven by one number: p from 0 to 1.
 */
export class GrowTree {
  constructor(scene, { glowTexture, decorated = false, gifts = false } = {}) {
    this.scene = scene;
    this.glowTexture = glowTexture;
    this.decorated = decorated;
    this.withGifts = gifts;

    this.treeGroup = new THREE.Group();
    this.treeGroup.position.y = 0.02;
    scene.add(this.treeGroup);

    this.giftGroup = new THREE.Group();
    scene.add(this.giftGroup);

    this.rng = mulberry32(0xe10a2026);
    this.whorls = [];
    this.branches = [];
    this.sprigs = [];
    this.ornaments = [];
    this.ornamentMaterials = [];
    this.bulbData = [];
    this.gifts = [];
    this.lastWoodH = -1;
    this.lastNeedleP = -1;
    this.hfrac = 0;
    this.trunkH = 0;

    this._buildBranchData();
    this._initWood();
    this._initNeedles();
    this._initSprout();
    if (decorated) {
      this._initOrnaments();
      this._initGarland();
      this._initStar();
    }
    if (gifts) this._initGifts();

    this.update(0, 0, 0);
  }

  // ---------------------------------------------------------------- branches

  _buildBranchData() {
    const rng = this.rng;
    let whorlOffset = rng() * TAU;
    for (let i = 0; i < WHORL_COUNT; i += 1) {
      const f = i / (WHORL_COUNT - 1);
      let u = 0.105 + (0.962 - 0.105) * Math.pow(f, 0.94);
      if (i > 1 && i < WHORL_COUNT - 1) u += (rng() - 0.5) * 0.012;
      const count = Math.max(4, Math.round(lerp(7.3, 4.1, f)));
      whorlOffset += 2.39996;
      const whorl = { u, branches: [] };
      this.whorls.push(whorl);

      for (let j = 0; j < count; j += 1) {
        const az = whorlOffset + (j * TAU) / count + (rng() - 0.5) * 0.32;
        const baseLen = TREE_RADIUS * Math.pow(1 - u, 0.93);
        const len = baseLen * (0.82 + rng() * 0.3);
        const side = (rng() - 0.5) * 0.22;
        const baseY = u * TREE_HEIGHT;
        const radial = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
        const perp = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az));
        const p0 = new THREE.Vector3(0, baseY, 0);
        const p1 = p0
          .clone()
          .addScaledVector(radial, len * 0.3)
          .addScaledVector(UP, len * (0.12 + 0.04 * u))
          .addScaledVector(perp, len * side * 0.25);
        const p2 = p0
          .clone()
          .addScaledVector(radial, len * 0.68)
          .addScaledVector(UP, len * lerp(-0.22, 0.02, u))
          .addScaledVector(perp, len * side * 0.65);
        const p3 = p0
          .clone()
          .addScaledVector(radial, len)
          .addScaledVector(UP, len * (0.06 + 0.1 * u))
          .addScaledVector(perp, len * side);

        const branch = { whorl: i, u, baseY, az, len, p0, p1, p2, p3, s: 0, phase: rng() * TAU };
        this.branches.push(branch);
        whorl.branches.push(branch);
      }
    }

    // Индивидуальный темп роста для каждой ветки (отдельный генератор,
    // чтобы не менять итоговую форму дерева). Быстрые ветки успевают
    // распуститься раньше, медленные тянутся до самого конца.
    const timingRng = mulberry32(0x7a3e1a9d);
    for (const b of this.branches) {
      const span = 1 - b.u;
      const speed = lerp(0.64, 1.0, timingRng());
      const delay = timingRng() * (1 - speed) * span;
      b.growStart = b.u + delay;
      b.growEnd = Math.min(1, b.growStart + speed * span);
    }
  }

  _updateBranchGrowth(hfrac) {
    for (const b of this.branches) {
      // Ветка выходит из ствола, когда он дорастает до её яруса, затем
      // тянется со своим темпом: одна быстрее, другая медленнее.
      // К концу роста все ветки успевают дорасти до полной длины.
      const k = clamp((hfrac - b.growStart) / (b.growEnd - b.growStart), 0, 1);
      b.s = k * k * (3 - 2 * k);
    }
  }

  // -------------------------------------------------------------------- wood

  _initWood() {
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x714832,
      roughness: 0.86,
      metalness: 0,
      flatShading: true,
    });
    this.wood = new THREE.Mesh(new THREE.BufferGeometry(), this.woodMat);
    this.wood.castShadow = true;
    this.wood.receiveShadow = true;
    this.wood.frustumCulled = false;
    this.treeGroup.add(this.wood);
  }

  _rebuildWood(hfrac) {
    const positions = [];
    const indices = [];
    const top = Math.max(0.02, TREE_HEIGHT * hfrac);
    const trunkSegs = Math.max(3, Math.round(22 * clamp(hfrac * 1.35, 0.15, 1)));
    const baseR = lerp(0.012, 0.2, Math.pow(hfrac, 0.85));
    const trunkPts = [];
    const trunkRadii = [];
    for (let i = 0; i <= trunkSegs; i += 1) {
      const t = i / trunkSegs;
      trunkPts.push(new THREE.Vector3(0, 0.02 + (top - 0.02) * t, 0));
      const flare = 1 + 0.16 * Math.pow(1 - t, 5);
      trunkRadii.push(baseR * (0.22 + 0.78 * Math.pow(1 - t, 1.05)) * flare);
    }
    appendTube(positions, indices, trunkPts, trunkRadii, 10, 0.3);

    const tmp = new THREE.Vector3();
    for (let bi = 0; bi < this.branches.length; bi += 1) {
      const b = this.branches[bi];
      if (b.s < 0.012) continue;
      const segs = Math.max(2, Math.round(3 + 6 * b.s));
      const pts = [];
      const radii = [];
      const r0 = (0.03 + 0.0145 * b.len) * (0.42 + 0.58 * b.s);
      for (let i = 0; i <= segs; i += 1) {
        const q = i / segs;
        const t = q * b.s;
        const pt = bezierPoint(b, t, new THREE.Vector3());
        if (i === 0) pt.y = b.baseY; // start inside the trunk
        pts.push(pt);
        radii.push(r0 * (0.22 + 0.78 * Math.pow(1 - q, 0.8)));
      }
      appendTube(positions, indices, pts, radii, 5, b.phase);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.wood.geometry.dispose();
    this.wood.geometry = geo;
  }

  // ----------------------------------------------------------------- needles

  _needleColor(shade, out) {
    // deep emerald under the boughs → fresh spring green at the tips
    const stops = [
      [0.0, 0x0a5038],
      [0.3, 0x0f6b45],
      [0.58, 0x178850],
      [0.8, 0x2ba560],
      [1.0, 0x65cc71],
    ];
    const s = clamp(shade, 0, 1);
    for (let i = 0; i < stops.length - 1; i += 1) {
      const a = stops[i];
      const b = stops[i + 1];
      if (s <= b[0]) {
        const t = (s - a[0]) / (b[0] - a[0]);
        out.setHex(a[1]).lerp(tmpColor.setHex(b[1]), t);
        return out;
      }
    }
    return out.setHex(stops[stops.length - 1][1]);
  }

  _addSprig(list, rng, { t, pos, tangent, side, up, branchIndex, forceDir = null, sizeBoost = 1 }) {
    const dir = new THREE.Vector3();
    if (forceDir) {
      dir.copy(forceDir);
    } else {
      const sign = rng() < 0.5 ? -1 : 1;
      const high = rng() < 0.52;
      dir
        .copy(tangent)
        .multiplyScalar(0.48 + rng() * 0.16)
        .addScaledVector(side, sign * (0.76 + rng() * 0.2))
        .addScaledVector(up, high ? 0.2 + rng() * 0.3 : -(0.04 + rng() * 0.2));
    }
    dir.normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU));
    const len = (0.23 + rng() * 0.12 + (1 - t) * 0.075) * sizeBoost;
    const width = len * (0.085 + rng() * 0.02);
    const shade = clamp(0.16 + t * 0.7 + (rng() - 0.5) * 0.5, 0, 1);
    const color = new THREE.Color();
    this._needleColor(shade, color);
    list.push({ t, pos: pos.clone(), quat, len, width, color, branchIndex });
  }

  _initNeedles() {
    const rng = this.rng;
    const sprigs = [];
    const T = new THREE.Vector3();
    const S = new THREE.Vector3();
    const U = new THREE.Vector3();
    const P = new THREE.Vector3();

    for (let bi = 0; bi < this.branches.length; bi += 1) {
      const b = this.branches[bi];
      const steps = Math.max(5, Math.round(b.len / 0.06));
      const tStart = 0.055;
      const tEnd = 0.975;
      for (let k = 0; k < steps; k += 1) {
        const t = clamp(tStart + ((k + 0.5) / steps) * (tEnd - tStart) + (rng() - 0.5) * 0.013, 0.02, 0.99);
        bezierPoint(b, t, P);
        bezierTangent(b, t, T);
        S.crossVectors(T, UP);
        if (S.lengthSq() < 1e-6) S.set(1, 0, 0);
        S.normalize();
        U.crossVectors(S, T).normalize();
        // two pairs per node: both sides, slightly up and slightly down
        for (let row = 0; row < 4; row += 1) {
          const sign = row % 2 === 0 ? -1 : 1;
          const high = row < 2;
          const dir = new THREE.Vector3()
            .copy(T)
            .multiplyScalar(0.46 + rng() * 0.14)
            .addScaledVector(S, sign * (0.8 + rng() * 0.18))
            .addScaledVector(U, high ? 0.22 + rng() * 0.24 : -(0.05 + rng() * 0.18));
          const localT = clamp(t + (rng() - 0.5) * 0.012, 0.02, 0.992);
          bezierPoint(b, localT, P);
          // preserve the point position for the jittered t
          const sprigPos = P.clone();
          // temporary tangent-based frame is fine: _addSprig re-normalizes the direction
          const dirN = dir.clone();
          const len = (0.23 + rng() * 0.12 + (1 - localT) * 0.075) * (0.93 + rng() * 0.16);
          const width = len * (0.085 + rng() * 0.02);
          const shade = clamp(0.15 + localT * 0.7 + (rng() - 0.5) * 0.5, 0, 1);
          const color = new THREE.Color();
          this._needleColor(shade, color);
          const quat = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dirN.normalize());
          quat.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU));
          sprigs.push({ t: localT, pos: sprigPos, quat, len, width, color, branchIndex: bi });
        }
      }

      // the fluffy terminal rosette
      const tipT = 0.982;
      bezierPoint(b, tipT, P);
      bezierTangent(b, tipT, T);
      S.crossVectors(T, UP);
      if (S.lengthSq() < 1e-6) S.set(1, 0, 0);
      S.normalize();
      U.crossVectors(S, T).normalize();
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * TAU + rng() * 0.4;
        const dir = new THREE.Vector3()
          .copy(T)
          .multiplyScalar(1.0)
          .addScaledVector(S, Math.cos(a) * (0.42 + rng() * 0.26))
          .addScaledVector(U, Math.sin(a) * (0.42 + rng() * 0.26));
        this._addSprig(sprigs, rng, {
          t: tipT,
          pos: P,
          tangent: T,
          side: S,
          up: U,
          branchIndex: bi,
          forceDir: dir,
          sizeBoost: 1.06,
        });
      }
    }
    this.sprigs = sprigs;
    this.rngS = rng();

    const geo = new THREE.ConeGeometry(1, 1, 4, 1, true);
    geo.translate(0, 0.5, 0);
    this.needleGeo = geo;
    this.needleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0,
      flatShading: true,
      side: THREE.DoubleSide,
      emissive: 0x072618,
      emissiveIntensity: 0.28,
    });
    this.needles = new THREE.InstancedMesh(geo, this.needleMat, sprigs.length);
    this.needles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.needles.frustumCulled = false;
    this.needles.castShadow = true;
    this.needles.receiveShadow = false;
    for (let i = 0; i < sprigs.length; i += 1) this.needles.setColorAt(i, sprigs[i].color);
    this.needles.instanceColor.needsUpdate = true;
    this.treeGroup.add(this.needles);

    // Little crown of needles on the leader — it follows the trunk tip as it grows.
    this.tuft = [];
    for (let i = 0; i < 30; i += 1) {
      const az = rng() * TAU;
      const out = 0.3 + rng() * 0.62;
      const up = 0.6 + rng() * 0.55;
      const dir = new THREE.Vector3(Math.cos(az) * out, up, Math.sin(az) * out).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
      quat.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU));
      const len = 0.29 + rng() * 0.13;
      const color = new THREE.Color();
      this._needleColor(0.55 + rng() * 0.43, color);
      this.tuft.push({
        az,
        rad: 0.008 + rng() * 0.045,
        dy: -0.04 + rng() * 0.045,
        quat,
        len,
        width: len * 0.088,
        color,
      });
    }
    this.tuftMesh = new THREE.InstancedMesh(geo, this.needleMat, this.tuft.length);
    this.tuftMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tuftMesh.frustumCulled = false;
    this.tuftMesh.castShadow = true;
    for (let i = 0; i < this.tuft.length; i += 1) this.tuftMesh.setColorAt(i, this.tuft[i].color);
    this.tuftMesh.instanceColor.needsUpdate = true;
    this.treeGroup.add(this.tuftMesh);

    // Молодые хвоинки на растущей верхушке (лидере).
    // Они раскрываются по мере того, как ствол проходит их высоту,
    // поэтому верхушка не выглядит голым прутом между ярусами ветвей.
    this.leaderNeedles = [];
    const leaderRows = 34;
    for (let i = 0; i < leaderRows; i += 1) {
      const u = lerp(0.04, 0.992, i / (leaderRows - 1));
      const howMany = 5;
      for (let k = 0; k < howMany; k += 1) {
        const az = i * 2.39996 + (k * TAU) / howMany + (rng() - 0.5) * 0.45;
        const out = 0.72 + rng() * 0.38;
        const up = 0.1 + rng() * 0.38;
        const dir = new THREE.Vector3(Math.cos(az) * out, up, Math.sin(az) * out).normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
        quat.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU));
        const len = (0.15 + rng() * 0.1) * (0.85 + 0.3 * (1 - u));
        const color = new THREE.Color();
        this._needleColor(0.3 + rng() * 0.52, color);
        this.leaderNeedles.push({
          u,
          pos: new THREE.Vector3(0, u * TREE_HEIGHT, 0),
          quat,
          len,
          width: len * 0.1,
          color,
        });
      }
    }
    this.leaderMesh = new THREE.InstancedMesh(geo, this.needleMat, this.leaderNeedles.length);
    this.leaderMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.leaderMesh.frustumCulled = false;
    this.leaderMesh.castShadow = true;
    for (let i = 0; i < this.leaderNeedles.length; i += 1) {
      this.leaderMesh.setColorAt(i, this.leaderNeedles[i].color);
    }
    this.leaderMesh.instanceColor.needsUpdate = true;
    this.treeGroup.add(this.leaderMesh);
  }

  _updateNeedles(p) {
    if (Math.abs(p - this.lastNeedleP) < 1e-5) return;
    this.lastNeedleP = p;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (let i = 0; i < this.sprigs.length; i += 1) {
      const sp = this.sprigs[i];
      const s = this.branches[sp.branchIndex].s;
      const delta = Math.min(0.11, Math.max(0.012, 1 - sp.t));
      let g = clamp((s - sp.t) / delta, 0, 1);
      g = g * g * (3 - 2 * g);
      if (g <= 0.0005) {
        scale.set(0.0001, 0.0001, 0.0001);
        pos.set(0, 0, 0);
      } else {
        pos.copy(sp.pos);
        scale.set(sp.width * g, sp.len * g, sp.width * g);
      }
      m.compose(pos, sp.quat, scale);
      this.needles.setMatrixAt(i, m);
    }
    this.needles.instanceMatrix.needsUpdate = true;

    const lm = new THREE.Matrix4();
    const ls = new THREE.Vector3();
    const hfrac = this.hfrac;
    for (let i = 0; i < this.leaderNeedles.length; i += 1) {
      const n = this.leaderNeedles[i];
      const g = smooth(n.u, n.u + 0.05, hfrac);
      if (g <= 0.0005) {
        ls.set(0.0001, 0.0001, 0.0001);
      } else {
        ls.set(n.width * g, n.len * g, n.width * g);
      }
      lm.compose(n.pos, n.quat, ls);
      this.leaderMesh.setMatrixAt(i, lm);
    }
    this.leaderMesh.instanceMatrix.needsUpdate = true;
  }

  _updateTuft(time) {
    const top = this.trunkH;
    const g = smooth(0.012, 0.095, this.hfrac);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (let i = 0; i < this.tuft.length; i += 1) {
      const t = this.tuft[i];
      const breeze = Math.sin(time * 1.15 + t.az * 2) * 0.004 * g;
      pos.set(Math.cos(t.az) * t.rad + breeze, top + t.dy, Math.sin(t.az) * t.rad - breeze * 0.5);
      if (g <= 0.0005) scale.set(0.0001, 0.0001, 0.0001);
      else scale.set(t.width * g, t.len * g, t.width * g);
      m.compose(pos, t.quat, scale);
      this.tuftMesh.setMatrixAt(i, m);
    }
    this.tuftMesh.instanceMatrix.needsUpdate = true;
    this.tuftMesh.visible = g > 0.0005;
  }

  // ------------------------------------------------------------------ sprout

  _initSprout() {
    this.sproutGroup = new THREE.Group();
    const geo = new THREE.SphereGeometry(1, 12, 10);
    geo.scale(0.07, 0.185, 0.03);
    geo.translate(0, 0.155, 0);
    this.sproutLeafGeo = geo;
    this.sproutMat = new THREE.MeshStandardMaterial({
      color: 0x83d65a,
      roughness: 0.55,
      emissive: 0x1d3a12,
      emissiveIntensity: 0.55,
    });
    this.sproutLeaves = [];
    for (let i = 0; i < 2; i += 1) {
      const leaf = new THREE.Mesh(geo, this.sproutMat);
      leaf.castShadow = true;
      leaf.scale.setScalar(1);
      this.sproutGroup.add(leaf);
      this.sproutLeaves.push(leaf);
    }
    this.treeGroup.add(this.sproutGroup);
  }

  _updateSprout(time) {
    const show = smooth(0.006, 0.03, this.hfrac) * (1 - smooth(0.07, 0.19, this.hfrac));
    this.sproutGroup.visible = show > 0.001;
    if (!this.sproutGroup.visible) return;
    this.sproutGroup.position.set(0, this.trunkH - 0.015, 0);
    for (let i = 0; i < 2; i += 1) {
      const leaf = this.sproutLeaves[i];
      const sign = i === 0 ? -1 : 1;
      const sway = Math.sin(time * 1.7 + i * 1.3) * 0.06;
      leaf.rotation.set(0, sign * 0.4, sign * (0.86 + sway));
      leaf.scale.setScalar(show);
    }
  }

  // --------------------------------------------------------------- ornaments

  _initOrnaments() {
    const rng = this.rng;
    const colors = [0xff5c6c, 0xffc24b, 0xff96b9, 0x62d9c8, 0x8cb8ff, 0xfff1d6];
    const materials = colors.map((c) => {
      const mat = new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.24,
        metalness: 0.08,
        emissive: c,
        emissiveIntensity: 0.12,
      });
      mat.userData.baseEmissive = 0.12;
      return mat;
    });
    this.ornamentMaterials = materials;
    const geo = new THREE.SphereGeometry(1, 16, 12);
    const capGeo = new THREE.CylinderGeometry(0.25, 0.3, 0.3, 8);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xffcf6a,
      roughness: 0.3,
      metalness: 0.35,
      emissive: 0x704410,
      emissiveIntensity: 0.25,
    });

    const picks = [];
    for (let wi = 1; wi < 16; wi += 1) {
      const whorl = this.whorls[wi];
      const candidates = whorl.branches.filter((b) => b.len > 0.42);
      if (!candidates.length) continue;
      const howMany = wi < 10 ? 2 : 1;
      for (let n = 0; n < howMany && candidates.length; n += 1) {
        const idx = Math.floor(rng() * candidates.length);
        const b = candidates.splice(idx, 1)[0];
        const t = 0.78 + rng() * 0.15;
        const pos = bezierPoint(b, t, new THREE.Vector3());
        const radial = new THREE.Vector3(b.p3.x, 0, b.p3.z).normalize();
        pos.addScaledVector(radial, 0.09);
        pos.y -= 0.105;
        picks.push({ pos, radius: 0.105 + rng() * 0.05, colorIdx: Math.floor(rng() * colors.length) });
      }
    }
    picks.sort((a, b) => a.pos.y - b.pos.y);
    const n = picks.length;
    for (let i = 0; i < n; i += 1) {
      const pick = picks[i];
      const mesh = new THREE.Mesh(geo, materials[pick.colorIdx]);
      mesh.position.copy(pick.pos);
      mesh.castShadow = true;
      mesh.scale.setScalar(0.0001);
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 0.93;
      mesh.add(cap);
      this.treeGroup.add(mesh);
      this.ornaments.push({
        mesh,
        radius: pick.radius,
        threshold: lerp(0.8, 0.972, n > 1 ? i / (n - 1) : 0),
        phase: rng() * TAU,
      });
    }
  }

  _updateOrnaments(p, time, lit) {
    for (let i = 0; i < this.ornaments.length; i += 1) {
      const o = this.ornaments[i];
      const a = smooth(o.threshold, o.threshold + 0.024, p);
      if (a <= 0.0005) {
        o.mesh.visible = false;
        continue;
      }
      o.mesh.visible = true;
      const wobble = 1 + Math.sin(time * 1.4 + o.phase) * 0.018 * a;
      o.mesh.scale.setScalar(Math.max(0.0001, o.radius * easeOutBack(a) * wobble));
      o.mesh.rotation.y = Math.sin(time * 0.7 + o.phase) * 0.16 * lit;
      o.mesh.rotation.z = Math.sin(time * 1.2 + o.phase) * 0.05;
    }
    for (const mat of this.ornamentMaterials) {
      mat.emissiveIntensity = 0.1 + lit * (0.18 + 0.04 * Math.sin(time * 2.3));
    }
  }

  // --------------------------------------------------------------- garland

  _initGarland() {
    const rng = mulberry32(0x6a41a4d);
    const N = 118;
    const warm = new THREE.Color(0xffd993);
    const amber = new THREE.Color(0xffb45e);
    const coral = new THREE.Color(0xff8b7c);
    const mint = new THREE.Color(0x84e6d1);

    const geo = new THREE.SphereGeometry(0.058, 8, 6);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.bulbs = new THREE.InstancedMesh(geo, mat, N);
    this.bulbs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bulbs.frustumCulled = false;
    this.bulbs.renderOrder = 3;
    this.treeGroup.add(this.bulbs);

    const posAttr = new Float32Array(N * 3);
    const colAttr = new Float32Array(N * 3);
    for (let i = 0; i < N; i += 1) {
      const v = i / (N - 1);
      const u = lerp(0.17, 0.955, v);
      const radius = TREE_RADIUS * Math.pow(1 - u, 0.93) * 0.97 + 0.075;
      const angle = 0.6 + v * TAU * 7.6;
      const pos = new THREE.Vector3(Math.cos(angle) * radius, u * TREE_HEIGHT - 0.02, Math.sin(angle) * radius);
      let base;
      if (i % 11 === 0) base = coral;
      else if (i % 17 === 0) base = mint;
      else if (i % 5 === 0) base = amber;
      else base = warm;
      this.bulbData.push({
        pos,
        base: base.clone(),
        phase: rng() * TAU,
        threshold: lerp(0.805, 0.982, v),
      });
      posAttr[i * 3] = pos.x;
      posAttr[i * 3 + 1] = pos.y;
      posAttr[i * 3 + 2] = pos.z;
      this.bulbs.setColorAt(i, base);
    }
    this.bulbs.instanceColor.needsUpdate = true;
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(posAttr, 3));
    hg.setAttribute('color', new THREE.BufferAttribute(colAttr, 3));
    this.haloMat = new THREE.PointsMaterial({
      size: 0.54,
      map: this.glowTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.halos = new THREE.Points(hg, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 5;
    this.treeGroup.add(this.halos);
  }

  _updateGarland(p, time, lit) {
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const col = new THREE.Color();
    const haloCol = this.halos.geometry.attributes.color;
    const haloArr = haloCol.array;
    let anyVisible = false;
    for (let i = 0; i < this.bulbData.length; i += 1) {
      const b = this.bulbData[i];
      const a = smooth(b.threshold, b.threshold + 0.022, p);
      if (a <= 0.0005) {
        scale.set(0.0001, 0.0001, 0.0001);
        pos.set(0, 0, 0);
        m.compose(pos, IDENTITY_Q, scale);
        this.bulbs.setMatrixAt(i, m);
        haloArr[i * 3] = 0;
        haloArr[i * 3 + 1] = 0;
        haloArr[i * 3 + 2] = 0;
        continue;
      }
      anyVisible = true;
      const twinkle = 0.5 + 0.5 * Math.sin(time * (2.4 + (b.phase % 1.5)) + b.phase);
      const pulse = lit > 0.001 ? 1 + 0.13 * lit * twinkle : 1;
      const sc = a * pulse;
      m.compose(b.pos, IDENTITY_Q, scale.set(sc, sc, sc));
      this.bulbs.setMatrixAt(i, m);
      const bright = 0.28 + (0.75 + 0.85 * twinkle) * lit;
      col.copy(b.base).multiplyScalar(bright);
      this.bulbs.setColorAt(i, col);
      const glow = lit * (0.42 + 0.58 * twinkle) * a;
      haloArr[i * 3] = b.base.r * glow;
      haloArr[i * 3 + 1] = b.base.g * glow;
      haloArr[i * 3 + 2] = b.base.b * glow;
    }
    this.bulbs.instanceMatrix.needsUpdate = true;
    this.bulbs.instanceColor.needsUpdate = true;
    haloCol.needsUpdate = true;
    this.halos.visible = anyVisible && lit > 0.002;
    this.haloMat.opacity = clamp(lit, 0, 1);
    this.bulbs.visible = anyVisible;
  }

  // -------------------------------------------------------------------- star

  _initStar() {
    const shape = new THREE.Shape();
    const spikes = 5;
    const outer = 0.36;
    const inner = 0.168;
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (spikes * 2)) * TAU + Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 2,
      curveSegments: 1,
    });
    geo.translate(0, 0, -0.055);
    this.starMat = new THREE.MeshStandardMaterial({
      color: 0xffc54c,
      roughness: 0.27,
      metalness: 0.22,
      emissive: 0xffa52e,
      emissiveIntensity: 0.42,
    });
    this.starGroup = new THREE.Group();
    this.starGroup.position.set(0, TREE_HEIGHT + 0.4, 0);
    this.starMesh = new THREE.Mesh(geo, this.starMat);
    this.starMesh.castShadow = true;
    this.starGroup.add(this.starMesh);
    this.starGlowMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: 0xffc867,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.starGlow = new THREE.Sprite(this.starGlowMat);
    this.starGlow.scale.set(1.8, 1.8, 1);
    this.starGlow.renderOrder = 6;
    this.starGroup.add(this.starGlow);
    this.starGroup.scale.setScalar(0.0001);
    this.starGroup.visible = false;
    this.treeGroup.add(this.starGroup);

    this.starLight = new THREE.PointLight(0xffc46b, 0, 17, 2);
    this.starLight.position.set(0, 0.1, 0.4);
    this.starGroup.add(this.starLight);

    this.warmLight = new THREE.PointLight(0xffa55b, 0, 13, 2);
    this.warmLight.position.set(0.4, 2.9, 1.0);
    this.treeGroup.add(this.warmLight);
  }

  _updateStar(p, time, lit) {
    const a = smooth(0.95, 0.994, p);
    this.starGroup.visible = a > 0.0005;
    if (!this.starGroup.visible) {
      this.starLight.intensity = 0;
      this.warmLight.intensity = 0;
      return;
    }
    const sc = Math.max(0.0001, easeOutBack(a) * (1 + Math.sin(time * 2.1) * 0.035 * lit));
    this.starGroup.scale.setScalar(sc);
    this.starGroup.rotation.y = Math.sin(time * 0.65) * 0.3 * lit;
    this.starGroup.rotation.z = Math.sin(time * 1.15) * 0.055 + Math.sin(time * 1.7) * 0.02 * lit;
    this.starMat.emissiveIntensity = 0.38 + lit * (0.68 + Math.sin(time * 3.2) * 0.08);
    const glowScale = 1.8 + lit * 1.9 + Math.sin(time * 2.6) * 0.12;
    this.starGlow.scale.set(glowScale, glowScale, 1);
    this.starGlowMat.opacity = 0.3 + lit * 0.42;
    this.starLight.intensity = lit * (9 + 1.8 * Math.sin(time * 3.1));
    this.warmLight.intensity = lit * (2.4 + 0.5 * Math.sin(time * 2.4 + 1));
  }

  // ------------------------------------------------------------------- gifts

  _initGifts() {
    const rng = mulberry32(0x61f72026);
    const defs = [
      { x: -1.42, z: 1.12, w: 0.7, h: 0.54, d: 0.58, color: 0xe95666, ribbon: 0xffe3a6, rot: 0.18, threshold: 0.905 },
      { x: -0.63, z: 1.62, w: 0.42, h: 0.38, d: 0.42, color: 0x2fb9ac, ribbon: 0xffe3a6, rot: -0.24, threshold: 0.935 },
      { x: 1.12, z: 1.42, w: 0.58, h: 0.46, d: 0.52, color: 0x7664d9, ribbon: 0xffcc6d, rot: -0.16, threshold: 0.96 },
    ];
    for (const def of defs) {
      const wrap = new THREE.Group();
      wrap.position.set(def.x, 0.11, def.z);
      wrap.rotation.y = def.rot;
      const bodyMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.58, metalness: 0 });
      const ribbonMat = new THREE.MeshStandardMaterial({
        color: def.ribbon,
        roughness: 0.34,
        metalness: 0.18,
        emissive: def.ribbon,
        emissiveIntensity: 0.08,
      });
      const bodyGeo = new RoundedBoxGeometry(def.w, def.h, def.d, 3, 0.07);
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = def.h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      wrap.add(body);

      const band1 = new THREE.Mesh(new THREE.BoxGeometry(def.w * 0.18, def.h + 0.02, def.d + 0.03), ribbonMat);
      band1.position.y = def.h / 2;
      band1.castShadow = true;
      wrap.add(band1);
      const band2 = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.03, def.h + 0.02, def.d * 0.18), ribbonMat);
      band2.position.y = def.h / 2;
      band2.castShadow = true;
      wrap.add(band2);

      const loopGeo = new THREE.TorusGeometry(0.085, 0.033, 8, 18);
      for (const s of [-1, 1]) {
        const loop = new THREE.Mesh(loopGeo, ribbonMat);
        loop.position.set(s * 0.075, def.h + 0.06, 0);
        loop.rotation.set(0.22, 0, s * 0.7);
        loop.scale.set(1.2, 0.8, 1);
        loop.castShadow = true;
        wrap.add(loop);
      }
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), ribbonMat);
      knot.position.set(0, def.h + 0.055, 0);
      knot.castShadow = true;
      wrap.add(knot);

      wrap.scale.setScalar(0.0001);
      wrap.visible = false;
      this.giftGroup.add(wrap);
      this.gifts.push({ group: wrap, threshold: def.threshold, phase: rng() * TAU });
    }
  }

  _updateGifts(p) {
    for (const gift of this.gifts) {
      const a = smooth(gift.threshold, gift.threshold + 0.028, p);
      gift.group.visible = a > 0.0005;
      if (gift.group.visible) gift.group.scale.setScalar(Math.max(0.0001, easeOutBack(a)));
    }
  }

  // ------------------------------------------------------------------ update

  /**
   * @param {number} p     growth 0..1
   * @param {number} time  seconds
   * @param {number} lit   0..1 — how much the holiday lights are glowing
   */
  update(p, time, lit) {
    const pc = clamp(p, 0, 1);
    const hfrac = Math.pow(pc, 0.85);
    this.p = pc;
    this.hfrac = hfrac;
    this.trunkH = TREE_HEIGHT * hfrac;
    this._updateBranchGrowth(hfrac);
    if (Math.abs(hfrac - this.lastWoodH) > 0.00035 || this.lastWoodH < 0) {
      this.lastWoodH = hfrac;
      this._rebuildWood(hfrac);
    }
    this._updateNeedles(pc);
    this._updateTuft(time);
    this._updateSprout(time);
    if (this.decorated) {
      this._updateOrnaments(pc, time, lit);
      this._updateGarland(pc, time, lit);
      this._updateStar(pc, time, lit);
    }
    if (this.withGifts) this._updateGifts(pc);

    const sway = pc > 0.001 ? Math.sin(time * 0.55) * 0.0045 * smooth(0.02, 0.3, hfrac) : 0;
    this.treeGroup.rotation.z = sway;
    this.treeGroup.rotation.x = sway * 0.35;
  }
}

const IDENTITY_Q = new THREE.Quaternion();
const tmpColor = new THREE.Color();
