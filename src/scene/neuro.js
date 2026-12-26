import * as THREE from 'three';

const TAU = Math.PI * 2;
const { damp, lerp } = THREE.MathUtils;

const UP = new THREE.Vector3(0, 1, 0);
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** Ворсинка: изогнутая лента вдоль +Y, корень темнее кончика. */
function hairGeometry() {
  const pos = [];
  const col = [];
  const idx = [];
  const rows = 4;
  for (let i = 0; i <= rows; i += 1) {
    const t = i / rows;
    const w = 0.5 * (1 - t * t * 0.92);
    const bend = t * t * 0.3;
    const c = lerp(0.28, 1.25, t);
    pos.push(-w, t, bend, w, t, bend);
    col.push(c, c, c, c, c, c);
    if (i < rows) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Нейронка: светящийся пушистый зверёк с ручками и ножками. action: 'idle' | 'wave' | 'think' | 'cast'. */
export class Neuro {
  constructor(scene) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    scene.add(this.root);
    this.target = new THREE.Vector3();
    this.action = 'idle';

    this.glow = { value: 1 };
    this.time = { value: 0 };
    this.skin = new THREE.MeshStandardMaterial({ color: 0x1b8f9c, roughness: 0.8, emissive: 0x0a7f92, emissiveIntensity: 0.4 });
    this.fur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
    this.fur.onBeforeCompile = (s) => {
      s.uniforms.uGlow = this.glow;
      s.uniforms.uTime = this.time;
      s.vertexShader = `uniform float uTime;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        float furT = position.y * position.y;
        vec3 root = instanceMatrix[3].xyz;
        transformed.z += furT * .22 * sin(uTime * 2.1 + root.x * 7. + root.y * 9.);
        transformed.x += furT * .9 * sin(uTime * 1.6 + root.y * 8. + root.z * 6.);`);
      s.fragmentShader = `uniform float uGlow;\n${s.fragmentShader}`
        // светим по направлению ворсинки, а не по стороне ленты
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 1.8);
          totalEmissiveRadiance += diffuseColor.rgb * (.22 + 1.5 * rim) * uGlow;`);
    };
    this.hair = hairGeometry();

    // круглое тельце, чуть шире книзу
    const R = 0.33;
    const shape = (d) => new THREE.Vector3(d.x * R * (1.06 - 0.1 * d.y), d.y * R * 0.98, d.z * R * (1.03 - 0.1 * d.y));
    const ball = new THREE.SphereGeometry(1, 40, 30);
    const bp = ball.attributes.position;
    for (let i = 0; i < bp.count; i += 1) { const v = shape(new THREE.Vector3().fromBufferAttribute(bp, i)); bp.setXYZ(i, v.x, v.y, v.z); }
    ball.computeVertexNormals();
    const core = new THREE.Mesh(ball, this.skin);
    this.body.add(core);

    const deep = new THREE.Color(0x11a6b8);
    const mint = new THREE.Color(0x7ff5dc);
    const lilac = new THREE.Color(0xb39bff);
    const pink = new THREE.Color(0xff8fb4);
    const face = [[-0.135, 0.045, 0.095], [0.135, 0.045, 0.095], [0, -0.06, 0.06]];
    const cheeks = [[-0.215, -0.065], [0.215, -0.065]];
    this.body.add(this._furry(15000, (d, i) => {
      const p = shape(d);
      const c = deep.clone().lerp(mint, THREE.MathUtils.smoothstep(d.y, -0.7, 0.55)).lerp(lilac, THREE.MathUtils.smoothstep(d.y, 0.55, 1) * 0.75);
      let len = lerp(0.085, 0.15, hash(i + 3));
      const dir = d.clone().addScaledVector(UP, -0.55 * (1 - Math.abs(d.y)));
      if (d.z > 0) {
        for (const [x, y, rad] of face) len *= lerp(0.22, 1, THREE.MathUtils.smoothstep(Math.hypot(p.x - x, p.y - y), rad * 0.75, rad * 1.7));
        for (const [x, y] of cheeks) c.lerp(pink, 0.85 * (1 - THREE.MathUtils.smoothstep(Math.hypot(p.x - x, p.y - y), 0.02, 0.07)));
      }
      if (d.y > 0.9) { // хохолок
        const k = (d.y - 0.9) / 0.1;
        len = lerp(len, lerp(0.2, 0.34, hash(i + 9)), k);
        dir.set(d.x * 1.1 + 0.28, 1, d.z * 1.1 + 0.1);
      }
      return { p, dir, len, c };
    }));

    const black = new THREE.MeshPhysicalMaterial({ color: 0x05070c, roughness: 0.08, clearcoat: 1 });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.eyes = [-1, 1].map((k) => {
      const eye = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.076, 24, 18), black);
      ball.scale.set(0.85, 1.2, 0.5);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), white);
      shine.position.set(0.018, 0.034, 0.03);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), white);
      dot.position.set(-0.02, -0.026, 0.033);
      eye.add(ball, shine, dot);
      eye.position.set(k * 0.135, 0.045, 0.335);
      eye.rotation.y = k * 0.35;
      this.body.add(eye);
      return eye;
    });
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.0085, 8, 20, Math.PI), black);
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.05, 0.378);
    this.body.add(smile);

    const limb = (len, r, end) => {
      const g = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), this.skin);
      arm.position.y = -len / 2;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(end, 16, 12), this.skin);
      hand.position.y = -len - 0.02;
      const paw = mint.clone().lerp(lilac, 0.35);
      g.add(arm, hand, this._furry(1500, (d, i) => ({ p: d.clone().multiplyScalar(end).setY(d.y * end - len - 0.02), dir: d.clone().addScaledVector(UP, -0.3), len: lerp(0.035, 0.06, hash(i)), c: paw })),
        this._furry(900, (d, i) => ({ p: new THREE.Vector3(d.x * r, -len * hash(i + 5), d.z * r), dir: new THREE.Vector3(d.x, -0.7, d.z), len: 0.05, c: deep.clone().lerp(mint, 0.5) })));
      this.body.add(g);
      return g;
    };
    this.arms = [-1, 1].map((k) => { const a = limb(0.17, 0.034, 0.056); a.position.set(k * 0.34, -0.06, 0.06); return a; });
    this.legs = [-1, 1].map((k) => { const l = limb(0.09, 0.036, 0.058); l.position.set(k * 0.13, -0.3, 0.03); return l; });

    this.lamp = new THREE.PointLight(0x4fe6ea, 5, 7, 1.7);
    this.root.add(this.lamp);

    // нейросеть вокруг: точки и связи между близкими
    this.count = 30;
    this.nodes = Array.from({ length: this.count }, (_, i) => ({ a: i * 2.39996, y: ((i * 0.618) % 1) * 1.5 - 0.7, r: 0.62 + ((i * 0.377) % 1) * 0.42, v: 0.12 + ((i * 0.713) % 1) * 0.2, p: new THREE.Vector3() }));
    this.dotGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, '#fff'); grad.addColorStop(0.3, '#fffb'); grad.addColorStop(1, '#fff0');
    x.fillStyle = grad;
    x.fillRect(0, 0, 64, 64);
    const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.dots = new THREE.Points(this.dotGeo, new THREE.PointsMaterial({ ...glow, map: new THREE.CanvasTexture(c), size: 0.075, color: new THREE.Color(0.8, 2.4, 2.5) }));
    const max = this.count * this.count;
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    this.lineGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    this.lines = new THREE.LineSegments(this.lineGeo, new THREE.LineBasicMaterial({ ...glow, vertexColors: true }));
    this.dots.frustumCulled = this.lines.frustumCulled = false;
    this.root.add(this.dots, this.lines);

    const n = 90;
    const dust = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => hash(i + 40)), 3));
    this.dust = new THREE.Points(dust, new THREE.ShaderMaterial({ ...glow, uniforms: { uTime: this.time, uGlow: this.glow },
      vertexShader: `uniform float uTime; varying float vA; varying float vK; void main(){
        float life = fract(position.x * 7. + uTime * (.12 + .15 * position.y));
        float a = position.y * 40. + uTime * .5; float r = .32 + .3 * position.z;
        vec4 mv = modelViewMatrix * vec4(cos(a) * r, .25 - life * 1.15, sin(a) * r, 1.);
        vK = position.z; vA = smoothstep(0., .15, life) * (1. - life) * (.55 + .45 * sin(uTime * 9. + position.x * 60.));
        gl_PointSize = (14. + 26. * position.x) / -mv.z * 1.6; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uGlow; varying float vA; varying float vK; void main(){
        vec2 p = abs(gl_PointCoord - .5) * 2.; float star = max(0., 1. - length(p)) * .5 + max(0., .05 / (p.x * p.y * 14. + .05) - .16) * max(0., 1. - max(p.x, p.y));
        gl_FragColor = vec4(mix(vec3(.6, 2., 2.), vec3(2., 1.5, .8), step(.6, vK)), star * vA * (.5 + uGlow)); }`,
    }));
    this.dust.frustumCulled = false;
    this.root.add(this.dust);
  }

  /** Мех: count ворсинок на сфере направлений, place(d, i) задаёт корень, наклон, длину и цвет. */
  _furry(count, place) {
    const mesh = new THREE.InstancedMesh(this.hair, this.fur, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const spin = new THREE.Quaternion();
    const d = new THREE.Vector3();
    for (let i = 0; i < count; i += 1) {
      const y = 1 - (2 * (i + 0.5)) / count;
      const ring = Math.sqrt(1 - y * y);
      d.set(Math.cos(i * 2.39996) * ring, y, Math.sin(i * 2.39996) * ring);
      const { p, dir, len, c } = place(d, i);
      // соседние ворсинки собираются в прядки
      dir.normalize();
      dir.x += Math.sin(p.y * 31 + p.z * 23) * 0.16 + (hash(i) - 0.5) * 0.3;
      dir.y += Math.sin(p.x * 29 + p.z * 27) * 0.16;
      dir.z += Math.sin(p.x * 25 + p.y * 33) * 0.16 + (hash(i + 0.5) - 0.5) * 0.3;
      q.setFromUnitVectors(UP, dir.normalize()).multiply(spin.setFromAxisAngle(UP, hash(i + 7) * TAU));
      m.compose(p, q, new THREE.Vector3(0.0085, len, len));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.clone().multiplyScalar(lerp(0.75, 1.15, hash(i + 11))));
    }
    mesh.frustumCulled = false;
    return mesh;
  }

  /** night 0..1: днём сияние слабее, чтобы не пересвечивать. */
  update(t, dt, camera, night = 1) {
    this.time.value = t;
    this.skin.emissiveIntensity = lerp(0.1, 0.4, night);
    this.glow.value = lerp(0.12, 1, night);
    this.lamp.intensity = lerp(1, 5, night);
    for (const k of ['x', 'y', 'z']) this.root.position[k] = damp(this.root.position[k], this.target[k], 2.2, dt);
    const drift = this.target.x - this.root.position.x;
    this.body.position.y = Math.sin(t * 1.7) * 0.07;
    this.body.rotation.set(0, Math.atan2(camera.position.x - this.root.position.x, camera.position.z - this.root.position.z) * 0.85, Math.sin(t * 0.9) * 0.05 - drift * 0.25);
    const breathe = Math.sin(t * 2.3) * 0.015;
    this.body.scale.set(1 - breathe, 1 + breathe, 1 - breathe);

    const phase = t % 4.3;
    const blink = phase < 0.16 ? Math.abs(phase / 0.08 - 1) : 1;
    this.eyes.forEach((e) => { e.scale.y = Math.max(0.08, blink); });

    // углы ручек: [левая, правая] от «вниз»
    const pose = { idle: [-0.55 + Math.sin(t * 1.7) * 0.12, 0.55 - Math.sin(t * 1.7) * 0.12], wave: [-0.6, 2.45 + Math.sin(t * 9) * 0.35],
      think: [-0.5, 2.75], cast: [-2.2 + Math.sin(t * 7) * 0.4, 2.2 + Math.cos(t * 7) * 0.4] }[this.action];
    this.arms.forEach((a, i) => { a.rotation.z = damp(a.rotation.z, pose[i], 9, dt); });
    this.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * 1.7 + i * 1.2) * 0.25; l.rotation.z = (i ? 1 : -1) * 0.12; });

    const dp = this.dotGeo.attributes.position;
    this.nodes.forEach((n, i) => {
      n.p.set(Math.cos(n.a + t * n.v) * n.r, n.y + Math.sin(t * 0.8 + i) * 0.09, Math.sin(n.a + t * n.v) * n.r);
      dp.setXYZ(i, n.p.x, n.p.y, n.p.z);
    });
    dp.needsUpdate = true;
    const lp = this.lineGeo.attributes.position;
    const lc = this.lineGeo.attributes.color;
    let v = 0;
    for (let i = 0; i < this.count; i += 1) {
      for (let j = i + 1; j < this.count; j += 1) {
        const d = this.nodes[i].p.distanceTo(this.nodes[j].p);
        if (d > 0.66) continue;
        const k = (1 - d / 0.66) * (0.6 + 0.4 * Math.sin(t * 2 + i + j));
        for (const n of [this.nodes[i], this.nodes[j]]) {
          lp.setXYZ(v, n.p.x, n.p.y, n.p.z);
          lc.setXYZ(v, 0.3 * k, 1.2 * k, 1.3 * k);
          v += 1;
        }
      }
    }
    this.lineGeo.setDrawRange(0, v);
    lp.needsUpdate = lc.needsUpdate = true;
  }
}
