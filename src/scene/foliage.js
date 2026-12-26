import * as THREE from 'three';

// ---------- deterministic RNG ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function() {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ---------- utils ----------
function degToRad(d) { return d * Math.PI / 180; }

function mergeGeometries(geometries) {
  const merged = geometries[0].clone();
  for (let i = 1; i < geometries.length; i++) {
    const g = geometries[i];
    const attr = {
      position: g.attributes.position,
      normal: g.attributes.normal,
      color: g.attributes.color
    };
    const index = g.index;
    merged.setIndex(merged.index ? Array.from(merged.index.array) : null);
    const baseVertex = merged.attributes.position.count;
    const baseIndex = merged.index ? merged.index.count : 0;
    const newVertexCount = baseVertex + g.attributes.position.count;
    const newIndexCount = baseIndex + (index ? index.count : 0);
    const newPos = new Float32Array(newVertexCount * 3);
    const newNor = new Float32Array(newVertexCount * 3);
    const newCol = new Float32Array(newVertexCount * 3);
    newPos.set(merged.attributes.position.array, 0);
    newNor.set(merged.attributes.normal.array, 0);
    newCol.set(merged.attributes.color.array, 0);
    newPos.set(g.attributes.position.array, baseVertex * 3);
    newNor.set(g.attributes.normal.array, baseVertex * 3);
    newCol.set(g.attributes.color.array, baseVertex * 3);
    merged.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(newNor, 3));
    merged.setAttribute('color', new THREE.BufferAttribute(newCol, 3));
    if (merged.index) {
      const oldIndex = Array.from(merged.index.array);
      const addIndex = index ? Array.from(index.array) : [];
      const newIndex = new Uint32Array(newIndexCount);
      newIndex.set(oldIndex, 0);
      for (let j = 0; j < addIndex.length; j++) newIndex[baseIndex + j] = addIndex[j] + baseVertex;
      merged.setIndex(new THREE.BufferAttribute(newIndex, 1));
    } else if (index) {
      const addIndex = Array.from(index.array);
      const newIndex = new Uint32Array(newIndexCount);
      for (let j = 0; j < addIndex.length; j++) newIndex[j] = addIndex[j] + baseVertex;
      merged.setIndex(new THREE.BufferAttribute(newIndex, 1));
    }
    merged.computeVertexNormals();
  }
  return merged;
}

function createStem(length, radius, color, segments = 3, radialSegments = 3) {
  const geom = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const half = radialSegments;
  for (let i = 0; i <= segments; i++) {
    const y = (i / segments) * length;
    const r = radius * (1 - i / segments * 0.3);
    for (let j = 0; j < radialSegments; j++) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      positions.push(x, y, z);
      normals.push(Math.cos(angle), 0, Math.sin(angle));
      colors.push(color[0], color[1], color[2]);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * radialSegments + j;
      const b = i * radialSegments + (j + 1) % radialSegments;
      const c = (i + 1) * radialSegments + j;
      const d = (i + 1) * radialSegments + (j + 1) % radialSegments;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  geom.setIndex(indices);
  return geom;
}

function createLeaf(length, width, bendAngle, color) {
  const geom = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const segments = 3;
  const halfWidth = width / 2;
  const tipY = length;
  const baseY = 0;
  const bend = bendAngle || 0;
  // central vein at x=0, z varies with bend (bend upward around X axis)
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = t * length;
    const r = halfWidth * Math.sin(t * Math.PI); // leaf shape
    const z = Math.sin(t * Math.PI * 0.5) * bend * 0.2; // slight curl along midrib
    const nx = 0, ny = 0, nz = 1;
    positions.push(0, y, z);
    normals.push(nx, ny, nz);
    colors.push(color[0], color[1], color[2]);
  }
  // left side
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const y = t * length;
    const r = halfWidth * Math.sin(t * Math.PI);
    const z = Math.sin(t * Math.PI * 0.5) * bend * 0.2;
    positions.push(-r, y, z);
    normals.push(0, 0, 1);
    colors.push(color[0], color[1], color[2]);
  }
  // right side
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const y = t * length;
    const r = halfWidth * Math.sin(t * Math.PI);
    const z = Math.sin(t * Math.PI * 0.5) * bend * 0.2;
    positions.push(r, y, z);
    normals.push(0, 0, 1);
    colors.push(color[0], color[1], color[2]);
  }
  // indices: central vein to sides, plus bottom cap
  const centerStart = 0;
  const leftStart = segments + 1;
  const rightStart = segments + 1 + segments;
  for (let i = 0; i < segments; i++) {
    const c0 = centerStart + i;
    const c1 = centerStart + i + 1;
    const l0 = leftStart + i;
    const l1 = leftStart + i + 1;
    const r0 = rightStart + i;
    const r1 = rightStart + i + 1;
    indices.push(c0, l0, c1);
    indices.push(l0, l1, c1);
    indices.push(c0, c1, r0);
    indices.push(r0, c1, r1);
  }
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function createPetal(length, width, color, segments = 3) {
  const geom = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const tipY = length;
  const baseY = 0;
  const halfWidth = width / 2;
  // central row
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = t * length;
    const r = halfWidth * Math.sin(t * Math.PI);
    positions.push(0, y, 0);
    normals.push(0, 0, 1);
    colors.push(color[0], color[1], color[2]);
  }
  const leftStart = segments + 1;
  const rightStart = segments + 1 + segments;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = t * length;
    const r = halfWidth * Math.sin(t * Math.PI);
    positions.push(-r, y, 0);
    normals.push(0, 0, 1);
    colors.push(color[0], color[1], color[2]);
    positions.push(r, y, 0);
    normals.push(0, 0, 1);
    colors.push(color[0], color[1], color[2]);
  }
  for (let i = 0; i < segments; i++) {
    const c0 = i;
    const c1 = i + 1;
    const l0 = leftStart + i;
    const l1 = leftStart + i + 1;
    const r0 = rightStart + i;
    const r1 = rightStart + i + 1;
    indices.push(c0, l0, c1);
    indices.push(l0, l1, c1);
    indices.push(c0, c1, r0);
    indices.push(r0, c1, r1);
  }
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function createFlowerHead(petalColor, centerColor, petalCount = 5, petalLength = 0.035, petalWidth = 0.02) {
  const geoms = [];
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const p = createPetal(petalLength, petalWidth, petalColor, 3);
    p.rotateZ(Math.PI / 2);
    p.rotateY(angle);
    p.translate(Math.sin(angle) * 0.01, 0, Math.cos(angle) * 0.01);
    geoms.push(p);
  }
  // center disc
  const cd = new THREE.SphereGeometry(0.008, 6, 4);
  cd.translate(0, 0.005, 0);
  cd.deleteAttribute('uv');
  cd.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cd.attributes.position.count * 3), 3));
  for (let i = 0; i < cd.attributes.position.count; i++) {
    cd.attributes.color.setXYZ(i, centerColor[0], centerColor[1], centerColor[2]);
  }
  geoms.push(cd);
  const merged = mergeGeometries(geoms);
  merged.computeVertexNormals();
  return merged;
}

function createLeafWithTransform(leafGeom, position, quaternion) {
  const g = leafGeom.clone();
  g.applyQuaternion(quaternion);
  g.translate(position[0], position[1], position[2]);
  return g;
}

// ---------- 1. leafTwigGeometry ----------
export function leafTwigGeometry(seed = 1) {
  const random = mulberry32(seed);
  const stemLength = 0.6 + random() * 0.3; // 0.6..0.9
  const stemRadius = 0.015;
  const stemColor = [0.25, 0.16, 0.1];
  const stemGeom = createStem(stemLength, stemRadius, stemColor, 5, 3);
  
  const leafCount = 5 + Math.floor(random() * 5); // 5..9
  const geometries = [stemGeom];
  
  for (let i = 0; i < leafCount; i++) {
    const t = 0.25 + (i / (leafCount - 1)) * 0.65; // along upper 2/3
    const yPos = t * stemLength;
    const leafLength = 0.07 + random() * 0.05; // 0.07..0.12
    const leafWidth = leafLength * 0.6;
    const bend = (random() - 0.5) * 0.6;
    const gray = 0.8 + random() * 0.2;
    const leafColors = [gray, gray, gray];
    const leaf = createLeaf(leafLength, leafWidth, bend, leafColors);
    
    // attach to stem with random orientation
    const angle = random() * Math.PI * 2;
    const tilt = (random() - 0.5) * 1.2; // droop or up
    const droop = 0.3 + random() * 0.4;
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(tilt, angle, droop * (random() - 0.5))
    );
    const pos = [
      Math.sin(angle) * stemRadius,
      yPos,
      Math.cos(angle) * stemRadius
    ];
    geometries.push(createLeafWithTransform(leaf, pos, quat));
  }
  
  const merged = mergeGeometries(geometries);
  merged.computeVertexNormals();
  return merged;
}

// ---------- 2. blossomTwigGeometry ----------
export function blossomTwigGeometry(seed = 1) {
  const random = mulberry32(seed);
  const stemLength = 0.6 + random() * 0.3;
  const stemRadius = 0.015;
  const stemColor = [0.25, 0.16, 0.1];
  const stemGeom = createStem(stemLength, stemRadius, stemColor, 5, 3);
  
  const leafCount = 2 + Math.floor(random() * 3); // 2..4
  const geometries = [stemGeom];
  
  // small leaves
  for (let i = 0; i < leafCount; i++) {
    const t = 0.2 + (i / (leafCount - 1)) * 0.5;
    const yPos = t * stemLength;
    const leafLength = 0.05 + random() * 0.04;
    const leafWidth = leafLength * 0.55;
    const gray = 0.7 + random() * 0.2;
    const leaf = createLeaf(leafLength, leafWidth, (random() - 0.5) * 0.4, [gray, gray, gray]);
    const angle = random() * Math.PI * 2;
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5), angle, 0.3 + random() * 0.4));
    const pos = [Math.sin(angle) * stemRadius, yPos, Math.cos(angle) * stemRadius];
    geometries.push(createLeafWithTransform(leaf, pos, quat));
  }
  
  // flower clusters: 2 clusters along stem
  const clusters = [
    { yRatio: 0.3, count: 3 + Math.floor(random() * 2) },
    { yRatio: 0.7, count: 3 + Math.floor(random() * 3) }
  ];
  const totalFlowers = clusters.reduce((sum, c) => sum + Math.max(4, Math.min(6, c.count)), 0);
  // ensure total between 6 and 10
  let currentFlowerCount = 0;
  for (const cluster of clusters) {
    const baseY = cluster.yRatio * stemLength;
    for (let f = 0; f < cluster.count; f++) {
      if (currentFlowerCount >= 10) break;
      const angle = random() * Math.PI * 2;
      const offset = 0.02 + random() * 0.03;
      const pos = [
        Math.sin(angle) * (stemRadius + offset),
        baseY + (random() - 0.5) * 0.06,
        Math.cos(angle) * (stemRadius + offset)
      ];
      const flowerGeom = createFlowerHead([1, 1, 1], [1, 0.8, 0.25], 5, 0.025 + random() * 0.015, 0.015 + random() * 0.008);
      flowerGeom.rotateX((random() - 0.2) * 0.8);
      flowerGeom.rotateY(random() * Math.PI * 2);
      flowerGeom.translate(pos[0], pos[1], pos[2]);
      geometries.push(flowerGeom);
      currentFlowerCount++;
    }
  }
  // fill remaining flowers randomly if needed
  while (currentFlowerCount < 6) {
    const t = 0.2 + random() * 0.7;
    const yPos = t * stemLength;
    const angle = random() * Math.PI * 2;
    const offset = 0.02 + random() * 0.03;
    const pos = [Math.sin(angle) * (stemRadius + offset), yPos, Math.cos(angle) * (stemRadius + offset)];
    const flowerGeom = createFlowerHead([1, 1, 1], [1, 0.8, 0.25], 5, 0.025 + random() * 0.015, 0.015 + random() * 0.008);
    flowerGeom.rotateX((random() - 0.2) * 0.8);
    flowerGeom.rotateY(random() * Math.PI * 2);
    flowerGeom.translate(pos[0], pos[1], pos[2]);
    geometries.push(flowerGeom);
    currentFlowerCount++;
  }
  
  const merged = mergeGeometries(geometries);
  merged.computeVertexNormals();
  return merged;
}

// ---------- 3. grassTuftGeometry ----------
export function grassTuftGeometry(seed = 1) {
  const random = mulberry32(seed);
  const bladeCount = 8 + Math.floor(random() * 5); // 8..12
  const segments = 3;
  const geometries = [];
  
  for (let b = 0; b < bladeCount; b++) {
    const height = 0.9 + random() * 0.2; // around 1
    const baseWidth = 0.025 + random() * 0.015;
    const baseX = (random() - 0.5) * 0.1;
    const baseZ = (random() - 0.5) * 0.1;
    const leanAngle = (random() - 0.5) * 1.0;
    const twistAngle = random() * Math.PI * 2;
    
    const positions = [];
    const normals = [];
    const colors = [];
    const indices = [];
    
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const y = t * height;
      const width = baseWidth * (1 - t * 0.85);
      const bend = Math.sin(t * 1.2) * 0.08 + (random() - 0.5) * 0.05;
      // local blade direction with bend and lean
      const xOff = baseX + Math.sin(t * twistAngle) * width * 0.5 + bend;
      const zOff = baseZ + Math.cos(t * twistAngle) * width * 0.5 + bend * 0.4;
      positions.push(xOff, y, zOff);
      normals.push(0, 1, 0);
      const gray = 0.45 + t * 0.55;
      colors.push(gray, gray, gray);
    }
    // second side line (edge)
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const y = t * height;
      const width = baseWidth * (1 - t * 0.85);
      const bend = Math.sin(t * 1.2) * 0.08 + (random() - 0.5) * 0.05;
      const xOff = baseX - Math.sin(t * twistAngle) * width * 0.5 + bend;
      const zOff = baseZ - Math.cos(t * twistAngle) * width * 0.5 + bend * 0.4;
      positions.push(xOff, y, zOff);
      normals.push(0, 1, 0);
      const gray = 0.45 + t * 0.55;
      colors.push(gray, gray, gray);
    }
    const rowSize = segments + 1;
    for (let i = 0; i < segments; i++) {
      const a = i;
      const b = i + 1;
      const c = rowSize + i;
      const d = rowSize + i + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
    geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    geometries.push(geom);
  }
  
  const merged = mergeGeometries(geometries);
  merged.computeVertexNormals();
  return merged;
}

// ---------- 4. flowerGeometry ----------
export function flowerGeometry(petalHex = 0xffffff, centerHex = 0xffd54a) {
  const petalColor = [
    ((petalHex >> 16) & 255) / 255,
    ((petalHex >> 8) & 255) / 255,
    (petalHex & 255) / 255
  ];
  const centerColor = [
    ((centerHex >> 16) & 255) / 255,
    ((centerHex >> 8) & 255) / 255,
    (centerHex & 255) / 255
  ];
  const petalCount = 5;
  const petalLength = 0.035;
  const petalWidth = 0.02;
  
  const geoms = [];
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const p = createPetal(petalLength, petalWidth, petalColor, 3);
    p.rotateZ(Math.PI / 2);
    p.rotateY(angle);
    p.translate(Math.sin(angle) * 0.005, 0, Math.cos(angle) * 0.005);
    geoms.push(p);
  }
  const centerGeom = new THREE.SphereGeometry(0.008, 6, 4);
  centerGeom.translate(0, 0.005, 0);
  const colArr = new Float32Array(centerGeom.attributes.position.count * 3);
  for (let i = 0; i < centerGeom.attributes.position.count; i++) {
    colArr[i*3] = centerColor[0];
    colArr[i*3+1] = centerColor[1];
    colArr[i*3+2] = centerColor[2];
  }
  centerGeom.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  geoms.push(centerGeom);
  
  const merged = mergeGeometries(geoms);
  merged.computeVertexNormals();
  return merged;
}

// Комментарии:
// leafTwigGeometry — веточка лиственного дерева: коричневый трёхгранный стебель 0.6–0.9 м,
// 5–9 листьев-карточек с лёгким сгибом, grayscale 0.8–1.0, прикреплены поочерёдно.
// blossomTwigGeometry — весенняя веточка: стебель, 2–4 маленьких листа и 6–10 цветков с белыми лепестками и жёлтой серединкой.
// grassTuftGeometry — пучок травы высотой 1, 8–12 изогнутых травинок по 3 сегмента, grayscale от корня 0.45 к кончику 1.0.
// flowerGeometry — одиночный цветок диаметром ~0.07 м, 5 лепестков смотрят вверх, серединка заданного цвета.