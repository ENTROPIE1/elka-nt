import * as THREE from 'three';
import { GrowTree, TREE_HEIGHT, appendTube } from '../tree.js';
import { withSnow } from './snow.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const WHORLS = 27;
export const firSnow = { value: 0 };

/** Радиус кроны на доле высоты u. */
export const crownRadius = (u) => 2.65 * Math.pow(1 - u, 0.9) + 0.06;

function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Веточка с настоящими иголками вдоль +Y, длина 1. Повторяет веточку из Blender-версии. */
function sprigGeometry() {
  const rng = random(7);
  const pos = [];
  const nor = [];
  const col = [];
  const idx = [];
  const v = (p, n, c) => { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(...c); return pos.length / 3 - 1; };
  const bark = [0.09, 0.045, 0.02];
  for (let k = 0; k < 3; k += 1) {
    const at = (a, r, y) => v(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), bark);
    const a = (k / 3) * TAU;
    const b = ((k + 1) / 3) * TAU;
    const [p, q, r, s] = [at(a, 0.02, -0.12), at(b, 0.02, -0.12), at(a, 0.005, 1), at(b, 0.005, 1)];
    idx.push(p, r, q, q, r, s);
  }
  const needle = (y, phi, beta, len, width) => {
    const radial = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
    const side = new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi));
    const d = radial.clone().multiplyScalar(Math.sin(beta)).addScaledVector(UP, Math.cos(beta));
    const n = radial.clone().addScaledVector(UP, 0.25).normalize();
    const base = new THREE.Vector3(0, y, 0);
    const mid = base.clone().addScaledVector(d, len * 0.35);
    const tint = lerp(0.8, 1.25, rng());
    const c = (r, g, b) => [r * tint, g * tint, b * tint];
    const i0 = v(base, n, c(0.012, 0.06, 0.026));
    v(mid.clone().addScaledVector(side, -width / 2), n, c(0.035, 0.18, 0.06));
    v(base.clone().addScaledVector(d, len), n, c(0.16, 0.5, 0.15));
    v(mid.addScaledVector(side, width / 2), n, c(0.03, 0.15, 0.055));
    idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  };
  for (let i = 0; i < 42; i += 1) {
    const t = 0.02 + (0.95 * (i + 0.5)) / 42;
    needle(t, i * 2.39996 + (rng() - 0.5) * 0.4, lerp(1.2, 0.75, t) + (rng() - 0.5) * 0.24, 0.34 * (1 - 0.3 * t) * lerp(0.82, 1.12, rng()), 0.045);
  }
  for (let i = 0; i < 8; i += 1) needle(lerp(0.88, 0.98, rng()), i * 3.1, lerp(0.2, 0.7, rng()), lerp(0.18, 0.28, rng()), 0.042);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Пышная ель: на любой стадии роста это маленькая копия взрослой, а не голый ствол. */
export class Fir extends GrowTree {
  _buildBranchData() {
    const rng = random(0x51ab);
    let turn = 0;
    for (let i = 0; i < WHORLS; i += 1) {
      const f = i / (WHORLS - 1);
      const count = Math.round(lerp(8.4, 4, f));
      turn += 2.39996;
      for (let j = 0; j < count; j += 1) {
        const u = clamp(0.055 + 0.915 * Math.pow(f, 0.92) + (rng() - 0.5) * 0.028, 0.05, 0.975);
        const az = turn + ((j + (rng() - 0.5) * 0.5) * TAU) / count;
        const len = crownRadius(u) * lerp(0.82, 1.1, rng());
        const radial = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
        const perp = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az));
        const bend = (rng() - 0.5) * 0.25 * len;
        const baseY = u * TREE_HEIGHT;
        const at = (r, up, k) => {
          const p = radial.clone().multiplyScalar(len * r).addScaledVector(perp, bend * k);
          p.y = Math.max(0.12, baseY + len * up);
          return p;
        };
        this.branches.push({ u, baseY, az, len, s: 0, phase: rng() * TAU, pace: lerp(0.72, 1.05, rng()),
          p0: new THREE.Vector3(0, baseY, 0), p1: at(0.3, lerp(0.02, 0.24, u), 0.2),
          p2: at(0.68, lerp(-0.2, 0.36, u), 0.6), p3: at(1, lerp(-0.12, 0.62, u), 1) });
      }
    }
  }

  _updateBranchGrowth(h) {
    for (const b of this.branches) {
      const k = clamp((h - b.u) / (1 - b.u), 0, 1);
      b.s = Math.pow(k, b.pace);
    }
  }

  // Каждая ветка — уменьшенная копия взрослой: дерево и хвоя сжаты к одной точке
  // внутри ствола, поэтому они не отрываются друг от друга ни на одной стадии.
  _rebuildWood(h) {
    const positions = [];
    const indices = [];
    const top = Math.max(0.02, TREE_HEIGHT * h);
    const baseR = lerp(0.008, 0.17, h);
    const pts = [];
    const radii = [];
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      pts.push(new THREE.Vector3(0, top * t, 0));
      radii.push(baseR * (0.06 + 0.94 * (1 - t)) * (1 + 0.35 * Math.pow(1 - t, 12)));
    }
    appendTube(positions, indices, pts, radii, 10);
    const curve = new THREE.CubicBezierCurve3();
    for (const b of this.branches) {
      if (b.s < 0.01) continue;
      curve.v0 = b.p0; curve.v1 = b.p1; curve.v2 = b.p2; curve.v3 = b.p3;
      const r0 = Math.min(0.012 + 0.012 * b.len, baseR * 0.5) * lerp(0.35, 1, b.s);
      const line = [];
      const rr = [];
      for (let i = 0; i <= 8; i += 1) {
        line.push(curve.getPoint((i / 8) * 0.97).sub(b.p0).multiplyScalar(b.s).add(b.p0));
        rr.push(r0 * (1 - 0.85 * (i / 8)));
      }
      appendTube(positions, indices, line, rr, 5, b.phase);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    this.wood.geometry.dispose();
    this.wood.geometry = geo;
  }

  _initNeedles() {
    this.woodMat.color.set(0x5a3a28);
    withSnow(this.woodMat, { uniform: firSnow });
    const rng = random(0xf1f);
    this.sprigs = [];
    const curve = new THREE.CubicBezierCurve3();
    const T = new THREE.Vector3();
    const put = (branchIndex, t, pos, dir, size, shade) => {
      const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
      quat.multiply(new THREE.Quaternion().setFromAxisAngle(UP, rng() * TAU));
      const tone = lerp(0.35, 1.2, clamp(shade, 0, 1)) * lerp(0.85, 1.15, rng());
      this.sprigs.push({ branchIndex, t: Math.min(t, 0.97), pos: pos.clone(), quat, size,
        color: new THREE.Color(tone * lerp(0.85, 1.12, rng()), tone, tone * lerp(0.85, 1.1, rng())) });
    };
    this.branches.forEach((b, bi) => {
      curve.v0 = b.p0; curve.v1 = b.p1; curve.v2 = b.p2; curve.v3 = b.p3;
      const nodes = Math.max(3, Math.round(b.len / 0.125));
      for (let n = 0; n < nodes; n += 1) {
        const t = 0.1 + (0.88 * (n + 0.3 + rng() * 0.4)) / nodes;
        const p = curve.getPoint(t);
        curve.getTangent(t, T);
        const S = new THREE.Vector3().crossVectors(T, UP).normalize();
        const N = new THREE.Vector3().crossVectors(S, T).normalize();
        put(bi, t, p, T.clone().addScaledVector(N, 0.55).addScaledVector(S, (rng() - 0.5) * 0.9), lerp(0.24, 0.34, rng()), t);
        for (const sign of [-1, 1]) {
          // боковой побег: цепочка веточек, короче к концу ветви
          const reach = (0.1 + 0.38 * b.len * (1 - t) * Math.min(1, t * 4)) * lerp(0.75, 1.15, rng());
          const dir = T.clone().multiplyScalar(0.75).addScaledVector(S, sign * lerp(0.7, 0.95, rng())).addScaledVector(N, lerp(-0.18, 0.14, rng())).normalize();
          const q = p.clone();
          for (let r = 0; r <= reach; r += 0.21) {
            put(bi, t + r * 0.2, q, dir, lerp(0.27, 0.36, rng()), t * 0.55 + (r / b.len) * 1.3 + 0.08);
            q.addScaledVector(dir, 0.21);
            dir.y -= 0.05;
            dir.addScaledVector(T, 0.12).normalize();
          }
        }
      }
      curve.getTangent(1, T);
      put(bi, 0.96, curve.getPoint(0.97), T, 0.36, 1);
    });
    // хвоя прямо на стволе, чтобы он не просвечивал
    for (let i = 0; i < 260; i += 1) {
      const u = lerp(0.03, 0.985, i / 259);
      const az = i * 2.39996;
      this.sprigs.push({ trunk: u, pos: new THREE.Vector3(0, u * TREE_HEIGHT, 0), size: lerp(0.42, 0.24, u),
        quat: new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(Math.cos(az), lerp(0.1, 0.9, u), Math.sin(az)).normalize()),
        color: new THREE.Color().setScalar(lerp(0.4, 0.95, u)) });
    }
    this.leaderStart = this.sprigs.length;
    // макушка: центральный побег и 14 боковых, их положение считает _updateTuft
    for (let i = 0; i < 15; i += 1) this.sprigs.push({ leader: true, quat: new THREE.Quaternion(), color: new THREE.Color(1.15, 1.2, 1.05) });
    this.needleMat = withSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide }), { uniform: firSnow, scale: 3.5 });
    this.needles = new THREE.InstancedMesh(sprigGeometry(), this.needleMat, this.sprigs.length);
    this.needles.frustumCulled = false;
    this.needles.castShadow = true;
    this.needles.receiveShadow = true;
    this.sprigs.forEach((s, i) => this.needles.setColorAt(i, s.color));
    this.treeGroup.add(this.needles);
  }

  _updateNeedles(p) {
    if (Math.abs(p - this.lastNeedleP) < 1e-5) return;
    this.lastNeedleP = p;
    const h = this.hfrac;
    const young = lerp(0.22, 1, smoothstep(h, 0, 0.5)); // у ростка веточки мельче
    const pos = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    this.sprigs.forEach((sp, i) => {
      if (sp.leader) return;
      let g;
      pos.copy(sp.pos);
      if (sp.trunk) g = smoothstep(h, sp.trunk, sp.trunk + 0.05) * young;
      else {
        const b = this.branches[sp.branchIndex];
        pos.sub(b.p0).multiplyScalar(b.s).add(b.p0);
        g = smoothstep(b.s, 0, 0.06) * lerp(0.2, 1, Math.pow(b.s, 0.7));
      }
      m.compose(pos, sp.quat, scale.setScalar(Math.max(1e-4, sp.size * g)));
      this.needles.setMatrixAt(i, m);
    });
    this.needles.instanceMatrix.needsUpdate = true;
  }

  // Макушка живая: пока ёлка растёт, побеги раскрываются из почки, расходятся
  // в стороны и уступают место новым; верхушка всё время слегка качается.
  _updateTuft(time) {
    const h = this.hfrac;
    const size = smoothstep(h, 0.004, 0.03) * lerp(0.22, 1, smoothstep(h, 0, 0.5));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const pos = new THREE.Vector3(0, this.trunkH - 0.03, 0);
    const lean = new THREE.Vector3(Math.sin(time * 1.3) * 0.07 + Math.sin(h * 70) * 0.12, 1, Math.cos(time * 1.05) * 0.06 + Math.cos(h * 57) * 0.12).normalize();
    const cycle = h * 16;
    for (let i = 0; i < 15; i += 1) {
      let grow = 0.36 + 0.09 * Math.sin(cycle * TAU);
      const d = lean.clone();
      if (i > 0) {
        const k = i - 1;
        const age = cycle + k / 14;
        const f = age - Math.floor(age);
        const az = k * 2.39996 + Math.floor(age) * 1.9;
        const open = lerp(0.15, 1.35, f);
        d.multiplyScalar(Math.cos(open)).add(new THREE.Vector3(Math.cos(az), 0, Math.sin(az)).multiplyScalar(Math.sin(open))).normalize();
        d.x += Math.sin(time * 1.6 + k) * 0.03;
        d.normalize();
        grow = 0.32 * smoothstep(f, 0, 0.35) * (1 - smoothstep(f, 0.75, 1));
      }
      pos.y = this.trunkH - 0.03 - (i ? 0.1 * size * ((cycle + (i - 1) / 14) % 1) : 0);
      m.compose(pos, q.setFromUnitVectors(UP, d), scale.setScalar(Math.max(1e-4, grow * size)));
      this.needles.setMatrixAt(this.leaderStart + i, m);
    }
    this.needles.instanceMatrix.needsUpdate = true;
  }
  _initSprout() {}
  _updateSprout() {}
}

/** Гирлянда и звезда: light 0..1 зажигает, огни бегут снизу вверх. */
export class TreeLights {
  constructor(parent) {
    this.bulbs = 190;
    this.wrap = 0;
    this.light = 0;
    const turns = 7;
    const rng = random(99);
    this.spots = Array.from({ length: this.bulbs }, (_, i) => {
      const f = i / (this.bulbs - 1);
      const u = lerp(0.07, 0.93, 1 - Math.pow(1 - f, 1.45));
      const a = f * turns * TAU;
      const r = crownRadius(u) * 0.93 + 0.05;
      return { p: new THREE.Vector3(Math.cos(a) * r, u * TREE_HEIGHT + crownRadius(u) * lerp(-0.1, 0.45, u) + (rng() - 0.5) * 0.06, Math.sin(a) * r), f, k: rng() * TAU };
    });
    const wire = new THREE.CatmullRomCurve3(this.spots.map((s) => s.p));
    this.wire = new THREE.Mesh(new THREE.TubeGeometry(wire, 900, 0.009, 4), new THREE.MeshStandardMaterial({ color: 0x0c2a1a, roughness: 0.7 }));
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.036, 10, 8), new THREE.MeshBasicMaterial(), this.bulbs);
    this.mesh.frustumCulled = false;
    this.lamps = [0.16, 0.42, 0.66].map((u, i) => {
      const l = new THREE.PointLight(0xff9a45, 0, 8, 1.4);
      l.position.set(i % 2 ? -1.4 : 1.4, u * TREE_HEIGHT + 0.5, crownRadius(u) + 1.5);
      return l;
    });

    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * TAU + Math.PI / 2;
      const r = i % 2 ? 0.19 : 0.42;
      shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.05, bevelSegments: 3 });
    geo.translate(0, 0, -0.025);
    this.starMat = new THREE.MeshStandardMaterial({ color: 0xffc65c, metalness: 0.85, roughness: 0.28, emissive: 0xffa531, emissiveIntensity: 0 });
    this.star = new THREE.Mesh(geo, this.starMat);
    this.star.position.y = TREE_HEIGHT + 0.52;
    this.star.castShadow = true;
    this.starLamp = new THREE.PointLight(0xffc878, 0, 9, 1.5);
    this.starLamp.position.set(0, TREE_HEIGHT + 0.5, 0.8);
    parent.add(this.wire, this.mesh, this.star, this.starLamp, ...this.lamps);
  }

  update(time, wrap, light, star) {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    this.wire.visible = this.mesh.visible = wrap > 0;
    this.wire.geometry.setDrawRange(0, Math.floor(900 * wrap) * 24);
    this.spots.forEach((s, i) => {
      m.makeScale(1, 1, 1).setPosition(s.p);
      if (s.f > wrap) m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, m);
      const on = smoothstep(light * 1.2, s.f, s.f + 0.2) * (0.8 + 0.2 * Math.sin(time * 2 + s.k));
      this.mesh.setColorAt(i, c.setRGB(0.25 + 5 * on, 0.2 + 2.5 * on, 0.13 + 0.7 * on));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.lamps.forEach((l) => { l.intensity = light * 3.2; });
    this.star.visible = star;
    this.starMat.emissiveIntensity = light * 0.75;
    this.starLamp.intensity = star ? light * 3 : 0;
  }
}
