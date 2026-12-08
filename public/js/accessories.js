// 악세사리(모자, 안경, 머플러, 목걸이, 벨트, 시계, 가방) 3D 모양
// 모두 머리와 지금 입은 옷의 표면에 맞춰 놓아 뜨거나 파묻히지 않게 한다.
import * as THREE from 'three';
import { clothMaterial } from './fabric.js';
import { SEG, angleOf, surface, cord, torsoGrid, sampleGrid, smooth, clamp } from './tailor.js';

const mix = (a, b, t) => a + (b - a) * t;

// 열린 면: 같은 길이의 줄들을 잇는다(링처럼 닫지 않는다).
function strip(rows) {
  const g = surface(rows);
  const m = rows[0].length;
  const index = [];
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < m - 1; k++) {
      const a = i * m + k;
      index.push(a, a + m, a + 1, a + 1, a + m, a + m + 1);
    }
  }
  g.setIndex(index);
  g.computeVertexNormals();
  delete g.userData.rings;
  return g;
}

const smoothPath = (points, count) => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
  .getSpacedPoints(count).map((v) => v.toArray());

function tools(ctx) {
  const { body, info, layers, photo, group, paint, plain, adjust } = ctx;
  const h = body.height;
  const add = (g, material) => {
    const m = new THREE.Mesh(g, material);
    group.add(m);
    return m;
  };
  const cloth = (kind, shade = 1) => clothMaterial(photo, kind, shade);
  const solid = (shade, rough = 0.5, metal = 0) => new THREE.MeshStandardMaterial({
    color: photo.fabric.clone().multiplyScalar(shade), roughness: rough, metalness: metal,
    side: THREE.DoubleSide,
  });
  // 사진을 정면에서 본 외곽에 맞춰 입힌다.
  const front = (g, material) => {
    g.computeBoundingBox();
    const b = g.boundingBox;
    paint(g, adjust, (x, y) => [(x - b.min.x) / (b.max.x - b.min.x || 1), (y - b.min.y) / (b.max.y - b.min.y || 1)]);
    return add(g, material);
  };
  const fabric = (g, material) => add(plain(g), material);

  // 지금 입은 옷까지 포함한 몸통 바깥 반지름
  const low = body.joints.pelvis[1] - 0.2 * h;
  const high = body.joints.neck[1] + 0.03 * h;
  const zc = body.joints.chest[2];
  let grid;
  const outer = (angle, y) => {
    grid ??= torsoGrid(body, info, low, high, 100, true);
    const a = ((angle / (Math.PI * 2)) * SEG + SEG * 2) % SEG;
    const i = Math.floor(a);
    let r = mix(sampleGrid(grid, i % SEG, y), sampleGrid(grid, (i + 1) % SEG, y), a - i) + 0.003;
    const worn = layers.outline?.radiusAt(angle, y);
    if (worn) r = Math.max(r, worn - (zc - layers.outline.zc) * Math.sin(angle) + 0.003);
    return r;
  };
  const around = (angle, y, lift = 0) => {
    const r = outer(angle, y) + lift;
    return [Math.cos(angle) * r, y, zc + Math.sin(angle) * r];
  };
  // 가로 위치 x에서의 앞(side=1) 또는 뒤(side=-1) 표면 깊이
  const depthAt = (x, y, side = 1) => {
    let prev = around(0, y);
    for (let k = 1; k <= 48; k++) {
      const next = around((side * Math.PI * k) / 48, y);
      if (next[0] <= x) {
        const t = clamp((prev[0] - x) / (prev[0] - next[0] || 1), 0, 1);
        return mix(prev[2], next[2], t);
      }
      prev = next;
    }
    return prev[2];
  };
  // 몸과 지금 입은 옷에 광선을 쏘아 처음 닿는 거리. 닿지 않으면 miss
  const ray = new THREE.Raycaster();
  let surfaces;
  const hit = (origin, direction, miss) => {
    if (!surfaces) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(body.verts), 3));
      // 잘라 낸 원래 머리에는 닿지 않게 목 아래의 면만 쓴다.
      const below = [];
      for (let i = 0; i < body.tris.length; i += 3) {
        const face = [body.tris[i], body.tris[i + 1], body.tris[i + 2]];
        if (face.every((v) => body.verts[v * 3 + 1] < body.joints.neck[1] + 0.004 * h)) below.push(...face);
      }
      g.setIndex(below);
      surfaces = [new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ...(layers.meshes || [])];
    }
    ray.set(origin, direction);
    return ray.intersectObjects(surfaces, false)[0]?.distance ?? miss;
  };
  const pivotY = body.joints.l.shoulder[1] - 0.07 * h;
  const maxY = body.joints.neck[1] + 0.008 * h;
  return { h, add, cloth, solid, front, fabric, around, depthAt, hit, pivotY, maxY, zc };
}

// ───────── 모자 ─────────
// 머리를 감싸는 모자 몸통. rim(angle): 각도별 아래 끝 높이
function crown(head, rim, pad, rise, { flat = false, slouch = 0, dent = 0 } = {}) {
  const STEPS = 26;
  const rings = Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = i / STEPS;
    return Array.from({ length: SEG }, (__, j) => {
      const a = angleOf(j);
      const low = rim(a);
      const y = mix(low, head.top + rise, t);
      const follow = Math.min(y, mix(low, head.top - 0.012, t));
      const [x, , z] = head.point(a, follow, pad);
      // 위로 갈수록 둥글게 오므린다.
      const base = head.point(a, low, pad);
      const dome = flat ? 1 - 0.16 * t - 0.84 * smooth(0.86, 1, t) : Math.sqrt(Math.max(0, 1 - t ** 2.6));
      const cx = Math.abs(base[0]) * dome;
      const cz = (base[2] - head.cz) * dome;
      const keep = flat ? dome : 1;
      const px = Math.sign(x) * Math.max(Math.abs(x) * (flat ? keep : Math.min(1, dome * 1.25)), cx);
      const dz = (z - head.cz) * (flat ? keep : Math.min(1, dome * 1.25));
      const pz = head.cz + (Math.abs(dz) > Math.abs(cz) ? dz : cz);
      const sink = dent * smooth(0.9, 1, t) * Math.abs(Math.sin(a)) ** 0.3;
      return [px, y - sink, pz - slouch * t * t];
    });
  });
  rings[STEPS] = rings[STEPS].map(() => [0, head.top + rise - dent, head.cz - slouch]);
  return surface(rings);
}

function cap(ctx, t) {
  const { head, grow } = ctx;
  const h = t.h;
  const pad = 0.005 + 0.003 * grow;
  const rim = (a) => head.top - h * (0.047 + 0.014 * Math.max(0, -Math.sin(a)));
  const g = crown(head, rim, pad, 0.014 * h);
  t.front(g, t.cloth('weave'));
  const rings = g.userData.rings;
  const seam = t.cloth('weave', 0.65);
  for (const j of [6, 18, 30, 42, 54, 66]) t.fabric(cord(rings.map((r) => r[j]), 0.0009, false, 5), seam);
  t.fabric(cord(rings[0], 0.0028), t.cloth('weave', 0.8));

  // 챙: 앞으로 뻗으며 양옆이 아래로 휜다. 위·아래 두 겹으로 두께를 준다.
  const SPAN = 1.05;
  const visor = (drop) => Array.from({ length: 9 }, (_, i) => {
    const s = i / 8;
    return Array.from({ length: 29 }, (__, k) => {
      const q = k / 14 - 1;
      const a = Math.PI / 2 - q * SPAN;
      const [x, , z] = head.point(a, rim(a), pad);
      const reach = 0.068 * grow * Math.sqrt(Math.max(0, 1 - q ** 4)) * s;
      return [x * (1 + 0.1 * s), rim(a) + 0.002 - drop - 0.012 * s * s - 0.017 * s * q * q, z + reach];
    });
  });
  const upper = visor(0);
  t.front(strip(upper), t.cloth('weave', 0.92));
  t.fabric(strip(visor(0.0045)), t.cloth('weave', 0.6));
  t.fabric(cord([...upper.map((r) => r[0]), ...upper[8].slice(1), ...upper.map((r) => r[28]).reverse()], 0.0026, false), t.cloth('weave', 0.8));
  for (const s of [3, 5, 7]) t.fabric(cord(upper[s].map(([x, y, z]) => [x, y + 0.0008, z]), 0.0006, false, 4), seam);
  const button = t.add(new THREE.SphereGeometry(0.007, 14, 10), t.solid(0.75, 0.8));
  button.position.set(0, head.top + 0.014 * h + 0.001, head.cz);
  button.scale.y = 0.55;
}

function beanie(ctx, t) {
  const { head, grow } = ctx;
  const h = t.h;
  const pad = 0.005 + 0.003 * grow;
  const rim = (a) => head.top - h * (0.05 + 0.014 * Math.max(0, -Math.sin(a)));
  const g = crown(head, rim, pad, 0.026 * h, { slouch: 0.016 * grow });
  t.front(g, t.cloth('knit'));
  // 접어 올린 밑단
  const fold = g.userData.rings.slice(0, 8).map((r) => r.map(([x, y, z]) => [x * 1.065, y, head.cz + (z - head.cz) * 1.055]));
  const rib = t.cloth('rib', 0.9);
  t.fabric(surface(fold), rib);
  t.fabric(cord(fold[0], 0.0036), rib);
  t.fabric(cord(fold[7], 0.003), rib);
}

function fedora(ctx, t) {
  const { head, grow } = ctx;
  const h = t.h;
  const pad = 0.008 + 0.004 * grow;
  const rim = (a) => head.top - h * (0.037 + 0.004 * Math.max(0, -Math.sin(a)));
  const g = crown(head, rim, pad, 0.034 * h, { flat: true, dent: 0.014 });
  t.front(g, t.cloth('wool'));
  // 앞은 살짝 내리고 뒤는 올라간 챙
  const brim = (drop) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((s) => Array.from({ length: SEG }, (_, j) => {
    const a = angleOf(j);
    const [x, , z] = head.point(a, rim(a), pad);
    const reach = 0.052 * grow * s;
    const curl = 0.01 * s * s * Math.cos(a) ** 2 - 0.009 * s * Math.max(0, Math.sin(a));
    return [x + Math.cos(a) * reach, rim(a) + curl - drop, z + Math.sin(a) * reach];
  }));
  const upper = brim(0);
  t.fabric(surface(upper), t.cloth('wool', 0.95));
  t.fabric(surface(brim(0.004)), t.cloth('wool', 0.7));
  t.fabric(cord(upper[5], 0.0028), t.cloth('wool', 0.75));
  const band = g.userData.rings.slice(0, 7).map((r) => r.map(([x, y, z]) => [x * 1.025, y, head.cz + (z - head.cz) * 1.025]));
  t.fabric(surface(band), t.solid(0.3, 0.75));
}

// ───────── 안경 ─────────
function eyewear(ctx, t, dark) {
  const { head, grow, photo } = ctx;
  const y = head.chin + (head.top - head.chin) * 0.555;
  const rx = head.half * (dark ? 0.43 : 0.38) * grow;
  const ry = rx * (dark ? 0.7 : 0.68);
  const cx = head.half * (dark ? 0.47 : 0.43);
  // 얼굴 곡면보다 조금 앞의 완만하게 휜 면
  const faceZ = (x, at) => {
    const edge = head.point(0, at, 0)[0];
    const [, , frontZ] = head.point(Math.PI / 2, at, 0);
    const center = head.point(Math.PI / 2, at, 0)[2] - head.point(0, at, 0)[2];
    return frontZ - center * (1 - Math.sqrt(Math.max(0.05, 1 - (x / (edge || 1)) ** 2)));
  };
  const bridgeZ = faceZ(0, y) + 0.009;
  const lensZ = (x) => Math.max(bridgeZ - 2.6 * x * x, faceZ(x, y) + 0.005);

  const frame = dark ? t.solid(0.3, 0.25, 0.55)
    : new THREE.MeshStandardMaterial({ color: photo.fabric.clone().multiplyScalar(0.55), roughness: 0.28, metalness: 0.75 });
  const lens = new THREE.MeshPhysicalMaterial(dark
    ? { color: photo.fabric.clone().multiplyScalar(0.18), roughness: 0.04, metalness: 0.65, clearcoat: 1, transparent: true, opacity: 0.93, side: THREE.DoubleSide }
    : { color: 0xdfeaf2, roughness: 0.03, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const thick = dark ? 0.0023 : 0.0016;

  for (const side of [-1, 1]) {
    const shape = (scale) => Array.from({ length: 48 }, (_, k) => {
      const a = (k / 48) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const e = dark ? 0.72 : 0.8;
      // 선글라스는 아래 바깥쪽이 둥글게 처진 모양
      const sag = dark && s < 0 ? 1 + 0.12 * Math.max(0, c * side) : 1;
      const x = side * cx + rx * scale * Math.sign(c) * Math.abs(c) ** e;
      const py = y + ry * scale * sag * Math.sign(s) * Math.abs(s) ** e;
      return [x, py, lensZ(x)];
    });
    const rings = [1, 0.7, 0.4, 0.001].map((s) => shape(s));
    t.add(surface(rings), lens);
    t.add(cord(shape(1), thick), frame);
    // 다리: 렌즈 바깥에서 머리 옆을 따라 귀 뒤로 내려간다.
    const hingeX = side * (cx + rx);
    const sideAngle = side > 0 ? 0 : Math.PI;
    const toward = (turn, dy) => head.point(sideAngle - side * turn, y + dy, 0.0045);
    t.add(cord(smoothPath([
      [hingeX, y + ry * 0.35, lensZ(hingeX)],
      toward(-0.45, ry * 0.4), toward(0, ry * 0.3), toward(0.3, ry * 0.1), toward(0.5, -0.026),
    ], 28), thick * 0.9, false, 6), frame);
    if (!dark) {
      const pad = t.add(new THREE.SphereGeometry(0.0022, 8, 6), frame);
      pad.position.set(side * (cx - rx * 0.92), y - ry * 0.25, lensZ(cx - rx) - 0.003);
    }
  }
  const inner = cx - rx * 0.96;
  const bridge = (lift) => smoothPath([[-inner, y + ry * 0.35, lensZ(inner)], [0, y + ry * (0.35 + lift), bridgeZ + 0.001],
    [inner, y + ry * 0.35, lensZ(inner)]], 16);
  t.add(cord(bridge(0.25), thick * 0.9, false, 6), frame);
  if (dark) t.add(cord(bridge(0.62), thick * 0.8, false, 6), frame);
}

// ───────── 목 ─────────
function muffler(ctx, t) {
  const { body, head, grow } = ctx;
  const h = t.h;
  const neckY = body.joints.neck[1];
  const knit = t.cloth('knit');
  const neck = head.half * head.shape.neck;
  const [, , neckZ] = [0, 0, body.joints.head[2] * 0.4 + body.joints.neck[2] * 0.6];
  // 목에 두 번 감은 도톰한 고리
  const loop = (y, wide, deep, thick, tilt, phase) => {
    const points = Array.from({ length: 36 }, (_, i) => {
      const a = (i / 36) * Math.PI * 2;
      const wobble = 1 + 0.045 * Math.sin(a * 3 + phase);
      return [Math.cos(a) * wide * wobble, y - tilt * Math.max(0, Math.sin(a)) + 0.004 * Math.sin(a * 5 + phase),
        neckZ + Math.sin(a) * deep * wobble];
    });
    t.fabric(cord(points, thick, true, 16), knit);
  };
  const thick = 0.025 * grow;
  loop(neckY - 0.004 * h, neck + thick * 1.05, neck + thick * 1.15, thick, 0.018 * h, 0);
  loop(neckY + 0.014 * h, neck + thick * 0.85, neck + thick * 0.95, thick * 0.9, 0.012 * h, 2);

  // 앞으로 늘어뜨린 두 자락
  const knotY = neckY - 0.026 * h;
  for (const [side, length, forward] of [[-1, 0.23, 0.012], [1, 0.29, 0.024]]) {
    const width = 0.062 * grow;
    const sheet = (back) => Array.from({ length: 30 }, (_, i) => {
      const s = i / 29;
      const y = knotY - length * h * s;
      const center = side * (0.018 + 0.026 * smooth(0, 0.6, s));
      const w = width * (0.6 + 0.4 * smooth(0, 0.35, s));
      return Array.from({ length: 11 }, (__, k) => {
        const q = k / 5 - 1;
        const x = center + (q * w) / 2;
        const fold = 0.0042 * Math.sin(q * 5 + side) * (1 - 0.4 * s) + 0.0025 * Math.sin(s * 11 + q * 2);
        const rest = t.depthAt(x, y) + forward + fold - back;
        // 고리에서 부드럽게 흘러내린다.
        const from = neckZ + neck + thick * 1.35;
        return [x, y, mix(Math.max(from, rest), rest, smooth(0, 0.3, s))];
      });
    });
    const face = sheet(0);
    const rear = sheet(0.007);
    t.front(strip(face.slice().reverse()), knit);
    t.fabric(strip(rear), t.cloth('knit', 0.78));
    for (const k of [0, 10]) t.fabric(cord(face.map((r, i) => r[k].map((v, a) => (v + rear[i][k][a]) / 2)), 0.0045, false), knit);
    const end = face[29];
    for (let k = 0; k < 11; k++) {
      const [x, y, z] = end[k];
      t.fabric(cord([[x, y + 0.002, z - 0.003], [x + 0.001, y - 0.016, z - 0.002], [x + 0.0025 * Math.sin(k), y - 0.032, z - 0.004]], 0.0019, false, 5), knit);
    }
  }
}

function necklace(ctx, t) {
  const { body, head, grow, photo } = ctx;
  const h = t.h;
  const neckY = body.joints.neck[1];
  const metal = new THREE.MeshStandardMaterial({
    color: photo.fabric.clone().lerp(new THREE.Color(0xffd98a), 0.45), metalness: 0.92, roughness: 0.22,
  });
  const neck = head.half * head.shape.neck + 0.006;
  const low = neckY - 0.095 * h * grow;
  // 목 뒤에서 옆을 지나 가슴 앞으로 V자 모양으로 늘어진다.
  const half = [-1, 1].map((side) => {
    const onChest = (x, y) => [side * x, y, t.depthAt(side * x, y) + 0.003];
    return [
      [0, neckY + 0.012 * h, body.joints.neck[2] - neck],
      [side * neck * 0.82, neckY + 0.008 * h, body.joints.neck[2] - neck * 0.5],
      [side * neck * 1.06, neckY + 0.002 * h, body.joints.neck[2] + neck * 0.25],
      onChest(neck * 0.9, neckY - 0.022 * h),
      onChest(neck * 0.7, mix(neckY - 0.022 * h, low, 0.45)),
      onChest(neck * 0.38, mix(neckY - 0.022 * h, low, 0.82)),
      [0, low, t.depthAt(0, low) + 0.004],
    ];
  });
  const loop = smoothPath([...half[0], ...half[1].slice(1, -1).reverse()], 90);
  t.add(cord(loop, 0.0017, false, 6), metal);
  // 사슬 마디의 반짝임
  const bead = new THREE.SphereGeometry(0.0025, 8, 6);
  loop.forEach((p, i) => { if (i % 2 === 0) t.add(bead, metal).position.set(...p); });
  const z = t.depthAt(0, low - 0.014) + 0.006;
  const ring = t.add(new THREE.TorusGeometry(0.0055, 0.0015, 8, 20), metal);
  ring.position.set(0, low - 0.004, z);
  const pendant = t.add(new THREE.SphereGeometry(0.0095 * grow, 24, 16), metal);
  pendant.scale.set(0.9, 1.2, 0.4);
  pendant.position.set(0, low - 0.019, z);
}

// 넥타이: 셔츠 깃 아래의 매듭에서 가슴 앞 가운데로 내려와 허리띠 바로 위에서 뾰족하게 끝난다.
// 겉옷보다 먼저 만들어, 셔츠 위·겉옷 안에 놓인다.
function tie(ctx, t) {
  const { body, grow } = ctx;
  const h = t.h;
  const top = body.joints.neck[1] - 0.006 * h;
  const knot = top - 0.02 * h;
  const end = body.joints.waist[1] - 0.02 * h;
  const tip = end - 0.022 * h;
  const wide = 0.021 * h * grow; // 가장 넓은 곳의 반폭
  // 높이마다 반폭: 매듭은 역사다리꼴, 그 아래로 서서히 넓어졌다가 끝에서 뾰족해진다.
  const halfAt = (y) => {
    if (y >= knot) return mix(0.009, 0.014, (y - knot) / (top - knot)) * h * grow;
    if (y >= end) return mix(wide, 0.0085 * h * grow, ((y - end) / (knot - end)) ** 0.8);
    return wide * clamp((y - tip) / (end - tip), 0, 1);
  };
  const rows = Array.from({ length: 41 }, (_, i) => {
    const y = top + (tip - top) * (i / 40);
    const half = halfAt(y);
    // 매듭은 도톰하게, 몸판은 셔츠에 얇게 붙는다.
    const lift = 0.0035 + (y >= knot ? 0.006 * Math.sin((Math.PI * (y - knot)) / (top - knot)) : 0);
    return [-1, -0.5, 0, 0.5, 1].map((q) => {
      const x = q * half;
      return [x, y, t.depthAt(x, y) + lift + 0.0012 * (1 - q * q)];
    });
  });
  t.fabric(strip(rows), t.cloth('weave'));
  // 매듭 아래의 조임 선
  t.add(cord(rows[Math.round(40 * ((top - knot) / (top - tip)))].map(([x, y, z]) => [x, y, z + 0.0006]), 0.0007, false, 5), t.solid(0.7, 0.6));
}

// ───────── 허리·손목 ─────────
function belt(ctx, t) {
  const { body, grow } = ctx;
  const y = body.joints.waist[1] - 0.012 * t.h;
  const half = 0.0105 * t.h * grow;
  const ringAt = (dy, lift) => Array.from({ length: SEG }, (_, j) => t.around(angleOf(j), y + dy, lift));
  const rings = [-1, -0.5, 0, 0.5, 1].map((k) => ringAt(half * k, 0.0045));
  const leather = new THREE.MeshPhysicalMaterial({
    color: ctx.photo.fabric, roughness: 0.42, clearcoat: 0.35, side: THREE.DoubleSide,
  });
  t.add(surface(rings), leather);
  for (const [ring, k] of [[rings[0], -1], [rings[4], 1]]) {
    t.add(cord(ring, 0.0017), leather);
    t.add(cord(ringAt(half * k * 0.65, 0.0056), 0.0005, true, 4), t.solid(1.5, 0.7));
  }
  // 바지 벨트 고리
  for (const a of [0.55, Math.PI - 0.55, 0, Math.PI, -1.15, -Math.PI + 1.15]) {
    t.fabric(cord([-1.45, -0.7, 0, 0.7, 1.45].map((k) => t.around(a, y + half * k, 0.008)), 0.0036, false, 6), t.cloth('denim', 0.75));
  }
  const metal = new THREE.MeshStandardMaterial({ color: 0xcdc8bb, metalness: 0.9, roughness: 0.25 });
  const [, , z] = t.around(Math.PI / 2, y, 0.0095);
  const w = half * 1.55;
  const tall = half * 1.2;
  const frame = [[-w, tall], [0, tall * 1.06], [w, tall], [w * 1.08, 0], [w, -tall], [0, -tall * 1.06], [-w, -tall], [-w * 1.08, 0]];
  t.add(cord(frame.map(([px, py]) => [px, y + py, z]), 0.003), metal);
  t.add(cord([[-w, y, z + 0.002], [w * 0.35, y, z + 0.004]], 0.0018, false), metal);
}

function watch(ctx, t) {
  const { body, grow, photo } = ctx;
  const W = new THREE.Vector3(...body.joints.l.wrist);
  const E = new THREE.Vector3(...body.joints.l.elbow);
  const axis = E.clone().sub(W).normalize();
  const center = W.clone().addScaledVector(axis, 0.012 * t.h);
  const e1 = new THREE.Vector3(1, 0, 0.45).normalize();
  e1.addScaledVector(axis, -e1.dot(axis)).normalize();
  const e2 = axis.clone().cross(e1).normalize();
  // 손목 단면을 재서 타원 모양으로 두른다.
  let wide = 0.016;
  let thin = 0.016;
  const p = new THREE.Vector3();
  for (let i = 0; i < body.verts.length / 3; i++) {
    if (ctx.info.arm[i] !== 1) continue;
    p.fromArray(body.verts, i * 3).sub(center);
    if (Math.abs(p.dot(axis)) > 0.008 || p.length() > 0.06) continue;
    wide = Math.max(wide, Math.abs(p.dot(e1)));
    thin = Math.max(thin, Math.abs(p.dot(e2)));
  }
  const sleeve = ctx.layers.longSleeve ? 0.013 : 0.0025;
  const a1 = clamp(wide, 0.016, 0.04) + sleeve;
  const a2 = clamp(thin, 0.016, 0.04) + sleeve;
  const band = (offset) => Array.from({ length: 40 }, (_, k) => {
    const a = (k / 40) * Math.PI * 2;
    return center.clone().addScaledVector(axis, offset)
      .addScaledVector(e1, Math.cos(a) * a1).addScaledVector(e2, Math.sin(a) * a2).toArray();
  });
  const leather = new THREE.MeshPhysicalMaterial({ color: photo.fabric, roughness: 0.45, clearcoat: 0.3, side: THREE.DoubleSide });
  const half = 0.0085 * grow;
  t.add(surface([band(-half), band(0).map((q) => new THREE.Vector3(...q).toArray()), band(half)]), leather);
  for (const o of [-half, half]) t.add(cord(band(o), 0.0014), leather);

  const metal = new THREE.MeshStandardMaterial({ color: 0xd8d4ca, metalness: 0.95, roughness: 0.18 });
  const face = new THREE.Group();
  face.position.copy(center).addScaledVector(e1, a1 + 0.003);
  const up = axis.clone().addScaledVector(e1, -axis.dot(e1)).normalize();
  face.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(e1), up, e1));
  ctx.group.add(face);
  const part = (geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    face.add(m);
    return m;
  };
  const r = 0.0185 * grow;
  part(new THREE.CylinderGeometry(r, r, 0.007, 32), metal).rotation.x = Math.PI / 2;
  part(new THREE.TorusGeometry(r * 0.92, 0.0018, 10, 36), metal, 0, 0, 0.004);
  part(new THREE.CircleGeometry(r * 0.88, 32), new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: 0.12 }), 0, 0, 0.0042);
  const ink = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4 });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    part(new THREE.BoxGeometry(0.0008, 0.0026, 0.0004), ink, Math.sin(a) * r * 0.72, Math.cos(a) * r * 0.72, 0.0046).rotation.z = -a;
  }
  for (const [a, length, width] of [[-1.05, 0.48, 0.0016], [1.0, 0.66, 0.0011]]) {
    part(new THREE.BoxGeometry(width, r * length, 0.0005), ink, (Math.sin(a) * r * length) / 2, (Math.cos(a) * r * length) / 2, 0.005).rotation.z = -a;
  }
  part(new THREE.CylinderGeometry(0.0025, 0.0025, 0.006, 10), metal, r + 0.002, 0, 0).rotation.z = Math.PI / 2;
}

// ───────── 가방 ─────────
// 모서리가 둥근 상자
function pouch(center, width, height, depth, taper = 0.1) {
  const rings = Array.from({ length: 26 }, (_, i) => {
    const t = i / 25;
    const v = t * 2 - 1;
    const round = i === 0 || i === 25 ? 0.001 : Math.max(0.3, (1 - Math.abs(v) ** 8) ** 0.3);
    const narrow = 1 - taper * t;
    return Array.from({ length: SEG }, (__, j) => {
      const a = angleOf(j);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const crease = 1 - 0.035 * Math.max(0, Math.sin(v * 5 + c * 2)) * Math.abs(s);
      return [
        center[0] + Math.sign(c) * Math.abs(c) ** 0.3 * (width / 2) * narrow * round,
        center[1] + v * (height / 2),
        center[2] + Math.sign(s) * Math.abs(s) ** 0.55 * (depth / 2) * round * crease,
      ];
    });
  });
  return surface(rings);
}

// 가방의 앞면 위에 놓이는 선
const onFace = (center, width, depth, points, side = 1) => points.map(([u, y]) => [
  center[0] + u * width * 0.5, center[1] + y, center[2] + side * (depth * 0.5 + 0.0015),
]);

const COLUMNS = [-1, -0.5, 0, 0.5, 1]; // 끈의 폭 방향 위치

// 점들을 따라가는 끈의 줄들
function pathRows(t, points, width) {
  const path = smoothPath(points, 48).map((p) => new THREE.Vector3(...p));
  return path.map((p, i) => {
    const dir = path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(i - 1, 0)]).normalize();
    const outward = new THREE.Vector3(p.x * 0.35, 0, p.z - t.zc).normalize();
    const side = dir.clone().cross(outward).normalize();
    // 어느 방향으로 가든 열의 순서가 같게(몸의 +x 쪽이 마지막) 한다.
    if (side.x < 0) side.negate();
    return COLUMNS.map((k) =>
      p.clone().addScaledVector(side, (k * width) / 2).addScaledVector(outward, 0.0022 * (1 - k * k)).toArray());
  });
}

// 어깨를 앞에서 뒤로 넘는 끈의 줄들. 몸과 입은 옷의 표면에 광선을 쏘아 그 위에 얹는다.
// at(s): 0~1에서의 가로 위치, from·to: 각도(0 앞, 90 위, 180 뒤)
function overShoulder(t, at, width, from, to) {
  const STEPS = 30;
  const R = 0.5;
  const grid = Array.from({ length: STEPS + 1 }, (_, i) => {
    const s = i / STEPS;
    const angle = THREE.MathUtils.degToRad(from + (to - from) * s);
    const out = new THREE.Vector3(0, Math.sin(angle), Math.cos(angle));
    return COLUMNS.map((k) => {
      const x = at(s) + (k * width) / 2;
      const origin = new THREE.Vector3(x, t.pivotY, t.zc).addScaledVector(out, R);
      let r = R - t.hit(origin, out.clone().negate(), R - 0.04);
      // 끈을 어깨 바깥쪽으로 옮겼으므로 높이 제한 없이 옷 표면을 따라 넘긴다. (두툼한 어깨 속에 파묻히지 않게)
      return { x, out, r };
    });
  });
  // 옷깃이나 주름에 걸려 끈이 울퉁불퉁해지지 않게 팽팽하게 편다.
  for (let pass = 0; pass < 3; pass++) {
    for (let k = 0; k < COLUMNS.length; k++) {
      const r = grid.map((row) => row[k].r);
      for (let i = 1; i < STEPS; i++) grid[i][k].r = Math.max(r[i], (r[i - 1] + r[i + 1]) / 2);
    }
  }
  return grid.map((row) => row.map(({ x, out, r }, k) =>
    [x, t.pivotY + out.y * (r + 0.0035 + 0.0015 * (1 - COLUMNS[k] ** 2)), t.zc + out.z * (r + 0.0035 + 0.0015 * (1 - COLUMNS[k] ** 2))]));
}

// 두 줄 사이를 곧게 잇는다.
const bridgeRows = (a, b, count = 10) => Array.from({ length: count + 1 }, (_, i) =>
  a.map((p, k) => p.map((v, c) => mix(v, b[k][c], i / count))));

function ribbon(t, rows, material) {
  t.fabric(strip(rows), material);
  for (const k of [0, 4]) t.fabric(cord(rows.map((r) => r[k]), 0.0012, false, 5), material);
}

const leatherOf = (ctx, shade = 1) => new THREE.MeshPhysicalMaterial({
  color: ctx.photo.fabric.clone().multiplyScalar(shade), roughness: 0.5, clearcoat: 0.25, side: THREE.DoubleSide,
});
const brass = () => new THREE.MeshStandardMaterial({ color: 0xc7ae74, metalness: 0.95, roughness: 0.25 });

function crossbag(ctx, t) {
  const { body, grow } = ctx;
  const j = body.joints;
  const h = t.h;
  const hipY = j.pelvis[1] - 0.012 * h;
  const width = 0.135 * h * grow;
  const height = width * 0.68;
  const depth = width * 0.3;
  const x = Math.max(0.07, t.around(0.7, hipY)[0]);
  const z = Math.max(t.depthAt(x, hipY), t.depthAt(x - width * 0.35, hipY)) + depth * 0.5 + 0.004;
  const center = [x, hipY, z];
  t.front(pouch(center, width, height, depth, 0.07), t.cloth('weave'));
  // 덮개와 잠금 장식
  const flap = onFace(center, width, depth, [[-0.9, height * 0.42], [-0.86, height * 0.1], [-0.5, height * 0.02], [0, 0],
    [0.5, height * 0.02], [0.86, height * 0.1], [0.9, height * 0.42]]);
  t.fabric(cord(smoothPath(flap, 40), 0.0024, false, 6), t.cloth('weave', 0.65));
  const clasp = t.add(new THREE.BoxGeometry(0.022, 0.014, 0.006), brass());
  clasp.position.set(x, hipY, z + depth * 0.5 + 0.002);
  // 끈이 목·옷깃 옆이 아니라 어깨 위를 넘어가도록 바깥쪽으로 옮긴다.
  const sx = -Math.abs(j.r.shoulder[0]) * 0.7;
  const ends = [[x - width * 0.42, hipY + height * 0.46], [x + width * 0.36, hipY + height * 0.42]];
  const wide = 0.019;
  const crest = overShoulder(t, () => sx, wide, 20, 160);
  // 어깨에서 가방까지는 앞뒤 표면을 비스듬히 가로질러 내려간다.
  const strapSide = (side, end, start) => {
    const [, y0, z0] = start;
    const points = Array.from({ length: 6 }, (_, i) => {
      const s = (i + 1) / 7;
      const px = mix(sx, end[0], s);
      const py = mix(y0, end[1], s);
      return [px, py, t.depthAt(px, py, side) + side * 0.006];
    });
    return [[sx, y0, z0], ...points];
  };
  const front = pathRows(t, [...strapSide(1, ends[0], crest[0][2]), [ends[0][0], ends[0][1], z + depth * 0.2]], wide);
  const rear = pathRows(t, [...strapSide(-1, ends[1], crest[crest.length - 1][2]), [ends[1][0], ends[1][1], z - depth * 0.45]], wide);
  const strap = leatherOf(ctx, 0.75);
  ribbon(t, [...front.reverse().slice(0, -1), ...crest, ...rear.slice(1)], strap);
  for (const [ex, ey] of ends) {
    const ring = t.add(new THREE.TorusGeometry(0.0085, 0.0022, 8, 18), brass());
    ring.position.set(ex, ey, z + depth * 0.2);
  }
}

function tote(ctx, t) {
  const { body, grow } = ctx;
  const [wx, wy, wz] = body.joints.l.wrist;
  const h = t.h;
  const width = 0.17 * h * grow;
  const height = width * 0.8;
  const depth = width * 0.34;
  const hand = [wx + 0.004, wy - 0.058 * h, wz + 0.018];
  const center = [wx + width * 0.17, hand[1] - 0.062 * h - height / 2, wz + 0.012];
  t.front(pouch(center, width, height, depth, 0.15), t.cloth('weave'));
  const top = center[1] + height * 0.47;
  t.fabric(cord(smoothPath([[-0.8, height * 0.46], [0, height * 0.44], [0.8, height * 0.46]]
    .map(([u, y]) => [center[0] + u * width * 0.43, center[1] + y, center[2] + depth * 0.42]), 20), 0.0028, false), t.cloth('weave', 0.65));
  for (const u of [-0.5, 0.5]) {
    t.fabric(cord(onFace(center, width * 0.86, depth * 0.94, [[u, height * 0.42], [u * 1.08, 0], [u * 1.14, -height * 0.4]]), 0.0016, false, 5), t.cloth('weave', 0.65));
  }
  const strap = leatherOf(ctx, 0.7);
  for (const z of [-1, 1]) {
    const at = (u) => [center[0] + u * width * 0.24, top, center[2] + z * depth * 0.34];
    t.add(cord(smoothPath([at(-1), [mix(at(-1)[0], hand[0], 0.7), hand[1] - 0.018, wz + z * 0.018],
      [hand[0], hand[1], hand[2] + z * 0.007], [mix(at(1)[0], hand[0], 0.7), hand[1] - 0.018, wz + z * 0.018], at(1)], 40), 0.0055, false, 8), strap);
    for (const u of [-1, 1]) {
      const rivet = t.add(new THREE.SphereGeometry(0.0055, 10, 8), brass());
      rivet.position.set(...at(u));
    }
  }
}

function backpack(ctx, t) {
  const { body, grow } = ctx;
  const j = body.joints;
  const h = t.h;
  const y = j.chest[1] + 0.02 * h;
  const height = 0.23 * h * grow;
  const width = height * 0.74;
  const depth = height * 0.36;
  let back = 0;
  for (let i = 0; i <= 8; i++) back = Math.min(back, t.depthAt(0.05, y + (i / 8 - 0.5) * height, -1) - t.zc);
  const center = [0, y, t.zc + back - depth * 0.48];
  const main = pouch(center, width, height, depth, 0.2);
  t.fabric(main, t.cloth('nylon'));
  const pocketZ = center[2] - depth * 0.44;
  t.front(pouch([0, y - height * 0.19, pocketZ], width * 0.74, height * 0.44, depth * 0.34, 0.06), t.cloth('nylon', 0.92));
  const zip = (cy, w, cz) => t.add(cord([[-w, cy - 0.006, cz], [-w * 0.5, cy + 0.002, cz - 0.002], [0, cy + 0.004, cz - 0.003],
    [w * 0.5, cy + 0.002, cz - 0.002], [w, cy - 0.006, cz]], 0.0018, false, 6), t.solid(0.3, 0.4, 0.4));
  zip(y - height * 0.05, width * 0.27, pocketZ - depth * 0.17);
  zip(y + height * 0.27, width * 0.3, center[2] - depth * 0.48);
  t.fabric(cord([[-0.025, y + height * 0.49, center[2]], [-0.012, y + height * 0.56, center[2]],
    [0.012, y + height * 0.56, center[2]], [0.025, y + height * 0.49, center[2]]], 0.0045, false), t.cloth('nylon', 0.7));

  const strap = t.cloth('nylon', 0.78);
  const wide = 0.03;
  for (const side of [-1, 1]) {
    const x = side * Math.abs(j.l.shoulder[0]) * 0.55;
    const armpit = j.l.shoulder[1] - 0.085 * h;
    // 가슴 아래(앞)에서 어깨를 넘어 등으로
    const crest = overShoulder(t, (s) => x * (1 + 0.1 * (1 - smooth(0, 0.45, s))), wide, -32, 150);
    const top = [side * width * 0.28, y + height * 0.43, center[2] + depth * 0.36];
    const back = COLUMNS.map((k) => [top[0] + (k * wide) / 2, top[1], top[2]]);
    const [sx, sy] = crest[0][2];
    const under = pathRows(t, [
      crest[0][2],
      [sx * 1.25, sy - 0.04 * h, t.depthAt(sx * 1.25, sy - 0.04 * h, 1) + 0.005],
      [side * Math.abs(t.around(0, armpit - 0.11 * h)[0]) * 1.01, armpit - 0.11 * h, t.zc],
      [side * width * 0.42, y - height * 0.42, center[2] + depth * 0.34],
    ], wide);
    ribbon(t, [...under.reverse().slice(0, -1), ...crest, ...bridgeRows(crest[crest.length - 1], back).slice(1)], strap);
  }
}

const MAKERS = {
  '볼캡': cap, '비니': beanie, '페도라': fedora,
  '안경': (ctx, t) => eyewear(ctx, t, false), '선글라스': (ctx, t) => eyewear(ctx, t, true),
  '머플러': muffler, '목걸이': necklace, '넥타이': tie, '벨트': belt, '손목시계': watch,
  '크로스백': crossbag, '토트백': tote, '백팩': backpack,
};

export function buildAccessory(kind, ctx) {
  (MAKERS[kind] || cap)(ctx, tools(ctx));
}
