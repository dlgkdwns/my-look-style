// 몸에 딱 붙는 것: 마네킹이 기본으로 입는 속옷과 양말.
// 몸의 면을 필요한 부분만 잘라 살짝 띄워 만든다.
import * as THREE from 'three';
import { vertexNormals } from './human.js';
import { clipMesh, smooth, loft } from './shell.js';
import { SEG, angleOf, hullRadii } from './tailor.js';
import { photoTexture, clothMaterial } from './fabric.js';

// 양말 목 높이 (키 대비). base: 'ankle' 또는 'knee' 관절에서 잰다.
const SOCKS = {
  '덧신': { base: 'ankle', rise: -0.009 },
  '발목 양말': { base: 'ankle', rise: 0.028 },
  '중목 양말': { base: 'ankle', rise: 0.105 },
  '니삭스': { base: 'knee', rise: 0.004 },
};

// 가려지지 않은 삼각형 중 field가 양수가 될 수 있는 부분을 잘게 나눈다.
// rest: 옷의 경계를 정하는 기본 자세의 좌표, pos: 화면에 놓일 자세의 좌표
function patch(rest, posed, normals, hidden, field, reach) {
  const { tris, verts } = rest;
  const pos = [];
  const nor = [];
  const base = []; // 기본 자세 좌표
  const ids = new Map();
  const middle = new Map();
  const add = (key) => {
    let id = ids.get(key);
    if (id === undefined) {
      id = base.length / 3;
      ids.set(key, id);
      for (let c = 0; c < 3; c++) {
        base.push(verts[key * 3 + c]);
        pos.push(posed[key * 3 + c]);
        nor.push(normals[key * 3 + c]);
      }
    }
    return id;
  };
  const between = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    let id = middle.get(key);
    if (id === undefined) {
      id = base.length / 3;
      middle.set(key, id);
      for (let c = 0; c < 3; c++) {
        base.push((base[a * 3 + c] + base[b * 3 + c]) / 2);
        pos.push((pos[a * 3 + c] + pos[b * 3 + c]) / 2);
        nor.push((nor[a * 3 + c] + nor[b * 3 + c]) / 2);
      }
    }
    return id;
  };
  let list = [];
  for (let t = 0; t < tris.length; t += 3) {
    const tri = [tris[t], tris[t + 1], tris[t + 2]];
    if (hidden.some((h) => h(tri[0]) && h(tri[1]) && h(tri[2]))) continue;
    if (!tri.some((i) => field(i, verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]) > -reach)) continue;
    list.push(tri.map(add));
  }
  const original = [...ids.entries()].sort((a, b) => a[1] - b[1]).map(([key]) => key);
  const source = [...original]; // 새 점이 어느 몸 정점에서 왔는지(팔·다리 판정용)
  for (let level = 0; level < 2; level++) {
    list = list.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)];
      for (const [id, from] of [[ab, a], [bc, b], [ca, c]]) source[id] ??= source[from];
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    });
  }
  return { base, pos, nor, source, tris: list.flat() };
}

// 조각에서 field가 양수인 부분만 남기고, 몸에서 lift만큼 띄운 면을 만든다.
function layer(p, field, lift) {
  const values = new Float32Array(p.base.length / 3);
  for (let i = 0; i < values.length; i++) {
    values[i] = field(p.source[i], p.base[i * 3], p.base[i * 3 + 1], p.base[i * 3 + 2]);
  }
  const m = clipMesh({ verts: p.pos, normals: p.nor, tris: p.tris }, values);
  for (let i = 0; i < m.pos.length; i += 3) {
    const l = Math.hypot(m.nor[i], m.nor[i + 1], m.nor[i + 2]) || 1;
    for (let c = 0; c < 3; c++) m.pos[i + c] += (m.nor[i + c] / l) * lift;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
  g.setIndex(m.index);
  return g;
}

// 기본 속옷: 남성은 드로즈, 여성은 브라와 팬티. hidden: 다른 옷에 가려지는 몸 판정
export function underwear(rest, info, posed, hidden) {
  const { height: h, joints: j, female } = rest;
  const normals = vertexNormals(posed, rest.tris);
  const waist = j.pelvis[1] + (female ? 0.032 : 0.036) * h;
  const crotch = j.pelvis[1] - 0.053 * h;
  const bottoms = (i, x, y) => {
    if (info.arm[i]) return -1;
    // 여성 팬티는 옆으로 갈수록 다리 선이 올라간다.
    const low = female ? crotch - 0.006 * h + 0.062 * h * smooth(0.012 * h, 0.09 * h, Math.abs(x)) : crotch - 0.032 * h;
    return Math.min(waist - y, y - low);
  };
  const bust = j.chest[1] + 0.072 * h;
  const bra = (i, x, y, z) => {
    if (info.arm[i]) return -1;
    const side = Math.abs(x) / h;
    const front = smooth(-0.005 * h, 0.03 * h, z);
    // 앞은 가운데가 살짝 파이고, 뒤는 낮은 띠로 두른다.
    const cup = bust + (0.006 + 0.018 * smooth(0.004, 0.05, side) - 0.014 * smooth(0.065, 0.092, side)) * h;
    const top = (bust - 0.012 * h) * (1 - front) + cup * front;
    const band = Math.min(y - (bust - 0.046 * h), top - y);
    const strap = Math.min(0.0055 * h - Math.abs(Math.abs(x) - 0.058 * h), y - (top - 0.012 * h), j.neck[1] + 0.01 * h - y);
    return Math.max(band, strap);
  };

  const cloth = new THREE.MeshStandardMaterial({ color: female ? 0x9b8f92 : 0x4b4f57, roughness: 0.82, side: THREE.DoubleSide });
  const trim = new THREE.MeshStandardMaterial({ color: female ? 0x7f7376 : 0x2c2f35, roughness: 0.7, side: THREE.DoubleSide });
  const parts = [bottoms, ...(female ? [bra] : [])];
  return parts.flatMap((field) => {
    const p = patch(rest, posed, normals, hidden, field, 0.02 * h);
    // 허리와 가슴 아래의 밴드
    const edge = field === bottoms ? waist : bust - 0.046 * h;
    const bandOf = (i, x, y, z) => Math.min(field(i, x, y, z), 0.011 * h - Math.abs(y - edge));
    return [new THREE.Mesh(layer(p, field, 0.0016), cloth), new THREE.Mesh(layer(p, bandOf, 0.0024), trim)];
  });
}

// 천 재질이 쓰는 좌표를 붙인다. across(x, z): 골지 무늬의 가로 위치
function dress(g, shade = 1, across = () => 0) {
  const p = g.attributes.position;
  const tile = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) tile.set([across(p.getX(i), p.getZ(i)), p.getY(i)], i * 2);
  g.setAttribute('tile', new THREE.BufferAttribute(tile, 2));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  g.setAttribute('front', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(shade), 3));
  return g;
}

// 발뒤꿈치와 발목의 잔 굴곡을 고르게 편다.
function smoothFeet(p, below) {
  const near = new Map();
  const link = (a, b) => {
    if (!near.has(a)) near.set(a, new Set());
    near.get(a).add(b);
  };
  for (let t = 0; t < p.tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = p.tris[t + k];
      const b = p.tris[t + ((k + 1) % 3)];
      link(a, b);
      link(b, a);
    }
  }
  const feet = [...near.keys()].filter((i) => p.base[i * 3 + 1] < below);
  for (let pass = 0; pass < 10; pass++) {
    const next = feet.map((i) => [0, 1, 2].map((c) => {
      let sum = 0;
      for (const n of near.get(i)) sum += p.pos[n * 3 + c];
      return sum / near.get(i).size;
    }));
    feet.forEach((i, k) => next[k].forEach((v, c) => { p.pos[i * 3 + c] = v; }));
  }
}

// 발가락 부분: 발가락 모양이 드러나지 않게 단면을 둘러싼 하나의 둥근 앞코로 만든다.
// points: 한쪽 발의 점들 [x, y, z], from: 앞코가 시작되는 z
function toeShape(points, from, h) {
  const tip = Math.max(...points.map((q) => q[2]));
  const back = from - 0.022 * h; // 발등 속에서 시작해 겹치게 하여 턱이 지지 않게 한다.
  const round = tip - 0.022 * h; // 여기부터 둥글게 닫는다.
  // 앞코의 시작과 끝 두 단면만 재고 그 사이는 곧게 이어 마디가 생기지 않게 한다.
  const section = (z) => {
    let near = [];
    for (let band = 0.011 * h; near.length < 12; band *= 1.4) near = points.filter((q) => Math.abs(q[2] - z) < band);
    const xs = near.map((q) => q[0]);
    const ys = near.map((q) => q[1]);
    const center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    return {
      center,
      size: [(Math.max(...xs) - Math.min(...xs)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2],
      hull: hullRadii(near.flatMap((q) => [q[0] - center[0], q[1] - center[1]])),
    };
  };
  const first = section(back);
  const last = section(round);
  // 끝 단면은 모서리가 둥근 납작한 타원이다.
  const oval = Float64Array.from({ length: SEG }, (_, j) => {
    const c = Math.abs(Math.cos(angleOf(j)) / last.size[0]);
    const v = Math.abs(Math.sin(angleOf(j)) / last.size[1]);
    return (c ** 2.5 + v ** 2.5) ** -0.4;
  });
  // t 위치(0: 시작, 1: 둥글게 닫기 직전)의 중심과 각도별 반지름
  const at = (t) => {
    const k = smooth(0, 0.85, t);
    const center = first.center.map((v, i) => v + (last.center[i] - v) * t);
    return { center, radius: (j) => first.hull[j] + (oval[j] - first.hull[j]) * k };
  };
  return { at, back, round, tip };
}

function toeCap({ at, back, round, tip }, from, lift) {
  const ring = (t, z, scale) => {
    const { center, radius } = at(t);
    return Array.from({ length: SEG }, (_, j) => {
      const r = (radius(j) + lift) * scale;
      return [center[0] + Math.cos(angleOf(j)) * r, center[1] + Math.sin(angleOf(j)) * r, z];
    });
  };
  const rings = Array.from({ length: 27 }, (_, s) => {
    const z = back + ((round - back) * s) / 26;
    // 속에서 시작해 이음 자리에서는 아주 살짝 바깥을 덮어, 발등 면의 끝이 드러나지 않게 한다.
    const scale = 0.96 + 0.075 * smooth(from - 0.024, from - 0.012, z) - 0.035 * smooth(from + 0.002, from + 0.016, z);
    return ring(s / 26, z, scale);
  });
  const length = tip + lift - round;
  for (let k = 1; k <= 12; k++) {
    const t = k / 12;
    rings.push(ring(1, round + length * Math.sin((t * Math.PI) / 2), Math.max(0.02, Math.cos((t * Math.PI) / 2) ** 0.8)));
  }
  const m = loft(rings);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(m.pos), 3));
  g.setIndex(m.index);
  g.computeVertexNormals();
  // 이어지는 자리는 발등 쪽과 같은 방향의 음영을 써서 이음선이 보이지 않게 한다.
  const normal = g.attributes.normal;
  for (let s = 0; s < 27; s++) {
    const z = back + ((round - back) * s) / 26;
    const w = 1 - smooth(from, from + 0.016, z);
    for (let j = 0; j < SEG && w > 0; j++) {
      const i = s * SEG + j;
      const n = [normal.getX(i), normal.getY(i), normal.getZ(i)];
      // 면이 감긴 방향에 맞춰 법선의 안팎을 정한다.
      const side = Math.sign(n[0] * Math.cos(angleOf(j)) + n[1] * Math.sin(angleOf(j))) || 1;
      const out = [side * Math.cos(angleOf(j)), side * Math.sin(angleOf(j)), 0];
      normal.setXYZ(i, ...n.map((v, c) => v + (out[c] - v) * w));
    }
  }
  return g;
}

// 발등의 끝자락을 앞코 모양에 맞춰, 두 면이 턱 없이 이어지게 한다.
function joinToe(p, shape, sign, from, h, ankle) {
  for (let i = 0; i < p.base.length / 3; i++) {
    const [x, y, z] = [p.base[i * 3], p.base[i * 3 + 1], p.base[i * 3 + 2]];
    if (x * sign <= 0 || y >= ankle || z < from - 0.024 * h) continue;
    const w = smooth(from - 0.024 * h, from - 0.003 * h, z);
    const px = p.pos[i * 3];
    const py = p.pos[i * 3 + 1];
    const t = Math.min(1, Math.max(0, (p.pos[i * 3 + 2] - shape.back) / (shape.round - shape.back)));
    const { center, radius } = shape.at(t);
    const angle = Math.atan2(py - center[1], px - center[0]);
    const a = ((angle / (Math.PI * 2)) * SEG + SEG) % SEG;
    const k = Math.floor(a);
    const r = radius(k % SEG) * (1 - a + k) + radius((k + 1) % SEG) * (a - k);
    const to = [center[0] + Math.cos(angle) * r, center[1] + Math.sin(angle) * r];
    p.pos[i * 3] = px + (to[0] - px) * w;
    p.pos[i * 3 + 1] = py + (to[1] - py) * w;
    const out = [Math.cos(angle), Math.sin(angle), 0];
    for (let c = 0; c < 3; c++) p.nor[i * 3 + c] += (out[c] - p.nor[i * 3 + c]) * w;
  }
}

const photos = new WeakMap();

// 양말. 반환: { meshes, hide(양말 안에 가려지는 몸 판정) }
export async function socks({ item, art }, rest, info, posed, hidden) {
  const { height: h, joints: j, verts } = rest;
  const spec = SOCKS[item.kind] || SOCKS['중목 양말'];
  const length = item.adjust?.length ?? 1;
  const ankle = j.l.ankle[1];
  const top = Math.max(ankle - 0.012 * h, j.l[spec.base][1] + spec.rise * h + (length - 1) * 0.12 * h);
  if (!photos.has(art)) photos.set(art, await photoTexture(art));
  const photo = photos.get(art);
  const LIFT = 0.0027;
  const toeFrom = j.l.toe[2] - 0.056 * h; // 이 앞쪽은 따로 만든 앞코로 덮는다.
  const field = (i, x, y, z) => {
    if (info.arm[i]) return -1;
    return y < ankle ? Math.min(top - y, toeFrom - z) : top - y;
  };
  const p = patch(rest, posed, vertexNormals(posed, rest.tris), hidden, field, 0.02 * h);
  smoothFeet(p, ankle - 0.006 * h);
  // 발목에 살짝 잡히는 가로 주름
  for (let i = 0; i < p.base.length / 3; i++) {
    const y = p.base[i * 3 + 1];
    const fold = 0.0008 * Math.sin((y / h) * 520) * Math.exp(-(((y - ankle - 0.022 * h) / (0.017 * h)) ** 2));
    for (let c = 0; c < 3; c++) p.pos[i * 3 + c] += p.nor[i * 3 + c] * fold;
  }
  // 양쪽 발의 앞코 모양. 마네킹 자세에서 발이 앞뒤로 옮겨진 만큼 시작 위치도 옮긴다.
  const toes = [1, -1].map((sign) => {
    const points = [];
    let sample = -1;
    for (let i = 0; i < verts.length / 3; i++) {
      if (info.arm[i] || verts[i * 3] * sign <= 0 || verts[i * 3 + 1] > ankle) continue;
      if (verts[i * 3 + 2] < toeFrom - 0.03 * h) continue;
      points.push([posed[i * 3], posed[i * 3 + 1], posed[i * 3 + 2]]);
      if (sample < 0 || verts[i * 3 + 2] > verts[sample * 3 + 2]) sample = i;
    }
    const from = toeFrom + posed[sample * 3 + 2] - verts[sample * 3 + 2];
    const shape = toeShape(points, from, h);
    joinToe(p, shape, sign, toeFrom, h, ankle);
    return { shape, from, sample };
  });

  const ribFrom = ankle + 0.008 * h;
  const leg = (i, x, y, z) => Math.min(field(i, x, y, z), y - ribFrom);
  const foot = (i, x, y, z) => Math.min(field(i, x, y, z), ribFrom - y);
  const cuffFrom = Math.max(top - 0.017 * h, ankle - 0.022 * h);
  const cuff = (i, x, y, z) => Math.min(field(i, x, y, z), y - cuffFrom);

  // 골지는 다리 둘레를 따라 세로로 흐른다.
  const axis = [posed, null];
  const centers = {};
  for (const sign of [1, -1]) {
    let sum = [0, 0];
    let count = 0;
    for (let i = 0; i < verts.length / 3; i++) {
      if (info.arm[i] || verts[i * 3] * sign <= 0 || Math.abs(verts[i * 3 + 1] - ankle - 0.07 * h) > 0.015 * h) continue;
      sum = [sum[0] + axis[0][i * 3], sum[1] + axis[0][i * 3 + 2]];
      count++;
    }
    centers[sign] = sum.map((v) => v / count);
  }
  const around = (x, z) => {
    const [cx, cz] = centers[x >= 0 ? 1 : -1];
    return Math.abs(Math.atan2(x - cx, z - cz)) * 0.045;
  };

  const ribbed = clothMaterial(photo, 'rib');
  const plainKnit = clothMaterial(photo, 'jersey');
  const meshes = [];
  if (item.kind !== '덧신') { // 덧신은 골지 목이 없다.
    meshes.push(
      new THREE.Mesh(dress(layer(p, leg, LIFT), 1, around), ribbed),
      new THREE.Mesh(dress(layer(p, foot, LIFT)), plainKnit),
      new THREE.Mesh(dress(layer(p, cuff, LIFT + 0.0011), 0.93, around), ribbed),
    );
  } else {
    meshes.push(new THREE.Mesh(dress(layer(p, field, LIFT)), plainKnit));
  }

  for (const { shape, from, sample } of toes) {
    // 신발 속에 들어간 앞코는 만들지 않는다.
    if (hidden.some((covers) => covers(sample))) continue;
    meshes.push(new THREE.Mesh(dress(toeCap(shape, from, LIFT)), plainKnit));
  }

  return {
    meshes,
    hide: (i) => !info.arm[i] && verts[i * 3 + 1] < top - 0.006 * h,
  };
}
