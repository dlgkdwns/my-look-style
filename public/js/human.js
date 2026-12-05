// MakeHuman 기본 인체(CC0)를 읽어 성별·키·몸무게에 맞게 변형한다. 단위는 m, 발바닥이 y=0.
import { bmiOf } from './data.js';
import { analyse, smooth } from './shell.js';

const DIR = 'assets/human/';
export const BODY_VERTS = 13380; // 이 앞쪽 정점들이 피부, 나머지는 보조 형상

export const DEFAULT_PROFILE = { gender: 'male', height: 175, weight: 68 };
export const EXAMPLE_PROFILES = {
  male: DEFAULT_PROFILE,
  female: { gender: 'female', height: 162, weight: 53 },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

async function get(name) {
  const res = await fetch(DIR + name);
  if (!res.ok) throw new Error(`인체 모델 파일을 읽지 못했습니다: ${name}`);
  return res;
}

let basePromise;
function loadBase() {
  basePromise ??= (async () => {
    const [obj, groups] = await Promise.all([
      get('base.obj').then((r) => r.text()),
      get('basemesh_vertex_groups.json').then((r) => r.json()),
    ]);
    const verts = [];
    const tris = [];
    for (const line of obj.split('\n')) {
      if (line.startsWith('v ')) {
        const p = line.split(/\s+/);
        verts.push(+p[1], +p[2], +p[3]);
      } else if (line.startsWith('f ')) {
        const f = line.trim().split(/\s+/).slice(1).map((s) => parseInt(s, 10) - 1);
        if (f.some((i) => i >= BODY_VERTS)) continue;
        for (let i = 2; i < f.length; i++) tris.push(f[0], f[i - 1], f[i]);
      }
    }
    return { verts: Float32Array.from(verts), tris: Uint32Array.from(tris), groups };
  })();
  basePromise.catch(() => { basePromise = null; });
  return basePromise;
}

const targets = new Map();
function loadTarget(name) {
  if (!targets.has(name)) {
    const p = (async () => {
      const res = await get(`${name}.target.gz`);
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
      const text = await new Response(stream).text();
      const rows = [];
      for (const line of text.split('\n')) {
        if (!line || line[0] === '#') continue;
        const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
        if (Number.isFinite(z)) rows.push(i, x, y, z);
      }
      return rows;
    })();
    p.catch(() => targets.delete(name));
    targets.set(name, p);
  }
  return targets.get(name);
}

async function morph(base, weights) {
  const out = Float32Array.from(base.verts);
  await Promise.all(Object.entries(weights).filter(([, w]) => w > 0.001).map(async ([name, w]) => {
    const rows = await loadTarget(name);
    for (let k = 0; k < rows.length; k += 4) {
      const j = rows[k] * 3;
      out[j] += rows[k + 1] * w;
      out[j + 1] += rows[k + 2] * w;
      out[j + 2] += rows[k + 3] * w;
    }
  }));
  return out;
}

// 체형 특이사항 → 마네킹 변형(MakeHuman 변형 데이터와 그 세기)
// profile.shape에 특이사항 목록을 넘길 때만 쓰인다. (넘기지 않으면 예전과 똑같은 마네킹)
export const FEATURE_TARGETS = {
  wideShoulder: { 'measure-shoulder-dist-incr': 0.7, 'torso-vshape-incr': 0.25 },
  narrowShoulder: { 'measure-shoulder-dist-incr': -0.6, 'measure-shoulder-dist-decr': 0.7, 'torso-vshape-incr': -0.4 },
  bigChest: { 'universal-male-young-maxmuscle-averageweight': 0.6, 'torso-vshape-incr': 0.35 },
  belly: { 'stomach-pregnant-incr': 0.6 },
  bigHip: { 'hip-scale-horiz-incr': 0.55, 'buttocks-volume-incr': 0.6 },
  thickThigh: { 'l-upperleg-fat-incr': 0.8, 'r-upperleg-fat-incr': 0.8 },
  longArm: { 'measure-upperarm-length-incr': 0.6, 'measure-lowerarm-length-incr': 0.6 },
  shortArm: { 'measure-upperarm-length-decr': 0.6, 'measure-lowerarm-length-decr': 0.6 },
  longLeg: { 'upperlegs-height-incr': 0.6, 'lowerlegs-height-incr': 0.6 },
  shortLeg: { 'upperlegs-height-decr': 0.6, 'lowerlegs-height-decr': 0.6 },
  wideFoot: { 'l-foot-scale-horiz-incr': 0.8, 'r-foot-scale-horiz-incr': 0.8 },
};

function targetWeights(p, weightParam) {
  const g = p.gender === 'female' ? 'female' : 'male';
  const heightParam = clamp((p.height - (g === 'male' ? 172 : 161)) / 25, -1, 1);
  const universal = `universal-${g}-young-`;
  const height = `${g}-young-averagemuscle-averageweight-`;
  const weights = baseWeights(p, g, heightParam, universal, height, weightParam);
  for (const feature of p.shape || []) {
    for (const [name, w] of Object.entries(FEATURE_TARGETS[feature] || {})) {
      // 기본값에 더하되, 빼는 쪽(음수)으로 0 아래까지 내려가지는 않게 한다.
      weights[name] = Math.max(0, (weights[name] || 0) + w);
    }
  }
  return weights;
}

function baseWeights(p, g, heightParam, universal, height, weightParam) {
  return {
    [`asian-${g}-young`]: 1,
    [`${height}minheight`]: -heightParam,
    [`${height}maxheight`]: heightParam,
    [`${universal}averagemuscle-minweight`]: -weightParam,
    [`${universal}averagemuscle-maxweight`]: weightParam,
    // 남성: 근육이 있는 넓은 어깨의 역삼각형 / 여성: 좁은 어깨와 넓은 골반의 곡선
    [`${universal}maxmuscle-averageweight`]: g === 'male' ? 0.5 : 0,
    'measure-shoulder-dist-incr': g === 'male' ? 0.6 : 0,
    'measure-shoulder-dist-decr': g === 'female' ? 0.55 : 0,
    'torso-vshape-incr': g === 'male' ? 0.55 : 0,
    'hip-scale-horiz-incr': g === 'female' ? 0.3 : 0,
    'buttocks-volume-incr': g === 'female' ? 0.25 : 0,
  };
}

// 남녀 마네킹의 실루엣 차이를 더한다. [키 대비 높이, 퍼지는 범위, 폭 변화, 앞뒤 변화]
const SILHOUETTE = {
  male: [[0.755, 0.05, 0.035, 0.02], [0.52, 0.045, -0.05, -0.02]],
  female: [[0.625, 0.045, -0.11, -0.08], [0.515, 0.045, 0.025, 0.01]],
};

function silhouette(verts, gender, height) {
  const h = height / 100;
  for (let i = 0; i < verts.length; i += 3) {
    // 몸통에서 먼 팔은 바꾸지 않는다.
    const edge = Math.min(1, Math.max(0, (Math.abs(verts[i]) / h - 0.115) / 0.04));
    const torso = 1 - edge * edge * (3 - 2 * edge);
    if (!torso) continue;
    let sx = 0;
    let sz = 0;
    for (const [at, spread, dx, dz] of SILHOUETTE[gender]) {
      const k = Math.exp(-(((verts[i + 1] / h - at) / spread) ** 2));
      sx += dx * k;
      sz += dz * k;
    }
    verts[i] *= 1 + sx * torso;
    verts[i + 2] *= 1 + sz * torso;
  }
  return verts;
}

// 발바닥을 y=0에 두고 입력한 키에 맞춰 크기를 조절한다.
function normalize(verts, heightCm) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < BODY_VERTS * 3; i += 3) {
    if (verts[i] < lo) lo = verts[i];
    if (verts[i] > hi) hi = verts[i];
  }
  const scale = heightCm / 100 / (hi - lo);
  for (let i = 0; i < verts.length; i += 3) {
    verts[i] *= scale;
    verts[i + 1] = (verts[i + 1] - lo) * scale;
    verts[i + 2] *= scale;
  }
  return verts;
}

function volume(v, tris) {
  let sum = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    sum += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1])
      - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c])
      + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
  }
  return Math.abs(sum / 6);
}

export function vertexNormals(pos, tris) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

// 연립방정식 풀이(가우스 소거)
function solve(m, r) {
  const n = r.length;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(m[i][c]) > Math.abs(m[pivot][c])) pivot = i;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    [r[c], r[pivot]] = [r[pivot], r[c]];
    for (let i = c + 1; i < n; i++) {
      const f = m[i][c] / m[c][c];
      for (let k = c; k < n; k++) m[i][k] -= f * m[c][k];
      r[i] -= f * r[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = r[i];
    for (let k = i + 1; k < n; k++) sum -= m[i][k] * x[k];
    x[i] = sum / m[i][i];
  }
  return x;
}

// 기본 모델에서 유두는 면이 아주 촘촘한 곳이다. 그 중심을 찾고,
// 주변 피부의 곡면을 이어 붙여 돌기와 테두리가 없는 마네킹 가슴으로 만든다.
function smoothChest(v, tris, neckY, h, female) {
  const sum = new Float32Array(BODY_VERTS);
  const count = new Uint16Array(BODY_VERTS);
  const normal = vertexNormals(v.subarray(0, BODY_VERTS * 3), tris);
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const i = tris[t + k];
      const j = tris[t + ((k + 1) % 3)];
      const d = Math.hypot(v[i * 3] - v[j * 3], v[i * 3 + 1] - v[j * 3 + 1], v[i * 3 + 2] - v[j * 3 + 2]);
      sum[i] += d; count[i]++;
      sum[j] += d; count[j]++;
    }
  }
  const R = (female ? 0.031 : 0.021) * h;

  for (const side of [1, -1]) {
    const chest = [];
    for (let i = 0; i < BODY_VERTS; i++) {
      const x = v[i * 3] * side;
      const y = v[i * 3 + 1];
      if (x > 0.025 * h && x < 0.11 * h && y < neckY - 0.07 * h && y > neckY - 0.2 * h
        && normal[i * 3 + 2] > 0.25 && count[i]) chest.push(i);
    }
    const dense = chest.sort((a, b) => sum[a] / count[a] - sum[b] / count[b]).slice(0, 24);
    const c = [0, 1, 2].map((k) => dense.reduce((t, i) => t + v[i * 3 + k], 0) / dense.length);

    const inner = [];
    const ring = [];
    for (let i = 0; i < BODY_VERTS; i++) {
      const d = Math.hypot(v[i * 3] - c[0], v[i * 3 + 1] - c[1], v[i * 3 + 2] - c[2]);
      if (d < R) inner.push([i, d]);
      else if (d < R * 1.55 && normal[i * 3 + 2] > 0) ring.push(i);
    }
    // 둘레의 평균 방향을 기준으로 한 좌표계
    const unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const w = unit([0, 1, 2].map((k) => ring.reduce((t, i) => t + normal[i * 3 + k], 0)));
    const u = unit(cross([0, 1, 0], w));
    const q = cross(w, u);
    const local = (i) => [u, q, w].map((axis) =>
      axis.reduce((t, x, k) => t + x * (v[i * 3 + k] - c[k]), 0));
    const terms = (x, y) => [1, x / R, y / R, (x * x) / (R * R), (x * y) / (R * R), (y * y) / (R * R)];

    // 둘레 피부에 가장 잘 맞는 2차 곡면
    const m = Array.from({ length: 6 }, () => new Array(6).fill(0));
    const r = new Array(6).fill(0);
    for (const i of ring) {
      const [x, y, z] = local(i);
      const f = terms(x, y);
      for (let a = 0; a < 6; a++) {
        r[a] += f[a] * z;
        for (let b = 0; b < 6; b++) m[a][b] += f[a] * f[b];
      }
    }
    const fit = solve(m, r);

    // 유두 안쪽에는 접힌 면이 있다. 둘레를 고정한 채 평면 좌표를 이웃의 평균으로 옮겨
    // 겹친 면을 펼친 다음, 모든 점을 곡면 위에 올린다.
    const near = new Map(inner.map(([i]) => [i, new Set()]));
    for (let t = 0; t < tris.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        near.get(tris[t + k])?.add(tris[t + ((k + 1) % 3)]).add(tris[t + ((k + 2) % 3)]);
      }
    }
    const flat = new Map();
    const at = (i) => {
      if (!flat.has(i)) flat.set(i, local(i));
      return flat.get(i);
    };
    for (const [i, others] of near) { at(i); others.forEach(at); }
    for (let it = 0; it < 600; it++) {
      for (const [i, others] of near) {
        let x = 0;
        let y = 0;
        for (const j of others) { x += at(j)[0]; y += at(j)[1]; }
        at(i)[0] = x / others.size;
        at(i)[1] = y / others.size;
      }
    }
    for (const [i] of near) {
      const [x, y] = at(i);
      const z = terms(x, y).reduce((t, f, k) => t + f * fit[k], 0);
      for (let k = 0; k < 3; k++) v[i * 3 + k] = c[k] + u[k] * x + q[k] * y + w[k] * z;
    }
    // 이어 붙인 경계를 부드럽게 한다.
    soften(v, tris, c, R * 1.45);
    // 다듬으며 줄어든 여성 가슴의 볼륨을 둥근 곡면으로 되살린다.
    if (female) swell(v, c, w, 0.058 * h, 0.008 * h);
  }
}

// 중심 주변을 direction 쪽으로 완만하게 부풀린다.
function swell(v, center, direction, radius, amount) {
  for (let i = 0; i < BODY_VERTS; i++) {
    const d = Math.hypot(v[i * 3] - center[0], v[i * 3 + 1] - center[1], v[i * 3 + 2] - center[2]);
    if (d >= radius) continue;
    const weight = (1 - (d / radius) ** 2) ** 2;
    for (let k = 0; k < 3; k++) v[i * 3 + k] += direction[k] * amount * weight;
  }
}

// 중심에서 radius 안의 피부를 가장자리로 갈수록 약하게 편다.
function soften(v, tris, center, radius) {
  const near = new Map();
  for (let i = 0; i < BODY_VERTS; i++) {
    const d = Math.hypot(v[i * 3] - center[0], v[i * 3 + 1] - center[1], v[i * 3 + 2] - center[2]);
    if (d < radius) near.set(i, new Set());
  }
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      near.get(tris[t + k])?.add(tris[t + ((k + 1) % 3)]).add(tris[t + ((k + 2) % 3)]);
    }
  }
  // 경계에 접힌 선이 남지 않도록 몇 번만 편다.
  for (let it = 0; it < 10; it++) {
    const amount = 0.5;
    for (const [i, others] of near) {
      const d = Math.hypot(v[i * 3] - center[0], v[i * 3 + 1] - center[1], v[i * 3 + 2] - center[2]);
      const weight = Math.min(1, Math.max(0, (1 - d / radius) * 2.5));
      for (let k = 0; k < 3; k++) {
        let total = 0;
        for (const j of others) total += v[j * 3 + k];
        v[i * 3 + k] += (total / others.size - v[i * 3 + k]) * amount * weight;
      }
    }
  }
}

// 보조 형상(관절 표시)의 중심
function center(verts, ranges) {
  const idx = ranges.flatMap((r) => Array.from({ length: r[1] - r[0] + 1 }, (_, k) => r[0] + k));
  const c = [0, 0, 0];
  for (const i of idx) for (let a = 0; a < 3; a++) c[a] += verts[i * 3 + a] / idx.length;
  return c;
}

// 매장 마네킹처럼 여성의 어깨선을 올리고 어깨 너비를 조금 넓힌다.
// 팔은 모양 그대로 어깨와 함께 옮기고, 몸통은 목 옆에서 어깨 끝으로 갈수록 크게 옮긴다.
function squareShoulders(body) {
  const { verts, joints } = body;
  const h = body.height;
  const { arm } = analyse(body);
  const shoulder = joints.l.shoulder;
  const WIDEN = 0.015 * h;
  const RAISE = 0.016 * h;
  const bottom = joints.chest[1] - 0.04 * h;
  const full = shoulder[1] - 0.02 * h;
  for (let i = 0; i < verts.length / 3; i++) {
    const x = verts[i * 3];
    const y = verts[i * 3 + 1];
    // 목과 머리는 그대로 두어야 목선이 벌어지지 않는다.
    const neck = 1 - smooth(joints.neck[1] - 0.025 * h, joints.neck[1] + 0.005 * h, y);
    const upper = arm[i] ? 1 : smooth(bottom, full, y) * neck;
    const wide = arm[i] ? 1 : smooth(0.045 * h, shoulder[0] + 0.01 * h, Math.abs(x));
    const high = arm[i] ? 1 : smooth(0.042 * h, shoulder[0] + 0.012 * h, Math.abs(x));
    verts[i * 3] = x + Math.sign(x) * WIDEN * wide * upper;
    verts[i * 3 + 1] = y + RAISE * high * upper;
  }
  for (const side of [joints.l, joints.r]) {
    for (const name of ['shoulder', 'elbow', 'wrist']) {
      const [x, y, z] = side[name];
      side[name] = [x + Math.sign(x) * WIDEN, y + RAISE, z];
    }
  }
}

export async function buildBody(profile) {
  const p = profile || DEFAULT_PROFILE;
  const base = await loadBase();
  const tall = clamp(p.height, 130, 210);
  const gender = p.gender === 'female' ? 'female' : 'male';
  const make = async (w) =>
    silhouette(normalize(await morph(base, targetWeights(p, w)), tall), gender, tall);

  // 몸의 부피(≈몸무게)가 입력값과 같아지는 체중 변형값을 찾는다.
  // 기본 모델의 부피 오차를 없애기 위해 평균 체형(BMI 기준)과의 비율로 비교한다.
  const refBmi = p.gender === 'female' ? 20.8 : 22.2;
  const average = await make(0);
  const target = volume(average, base.tris) * (bmiOf(p) / refBmi);
  let lo = -1;
  let hi = 1.6;
  let verts = average;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    verts = await make(mid);
    if (volume(verts, base.tris) < target) lo = mid; else hi = mid;
  }

  const joint = (name) => center(verts, base.groups[`joint-${name}`]);
  smoothChest(verts, base.tris, joint('neck')[1], tall / 100, gender === 'female');
  const side = (s) => ({
    shoulder: joint(`${s}-shoulder`),
    elbow: joint(`${s}-elbow`),
    wrist: joint(`${s}-hand`),
    knee: joint(`${s}-knee`),
    ankle: joint(`${s}-ankle`),
    toe: joint(`${s}-foot-2`),
  });

  const body = {
    verts: verts.subarray(0, BODY_VERTS * 3),
    tris: base.tris,
    height: clamp(p.height, 130, 210) / 100,
    female: p.gender === 'female',
    joints: {
      neck: joint('neck'),
      head: joint('head'),
      pelvis: joint('pelvis'),
      waist: joint('spine-3'),
      chest: joint('spine-2'),
      l: side('l'),
      r: side('r'),
    },
  };
  if (body.female) squareShoulders(body);
  body.normals = vertexNormals(body.verts, base.tris);
  return body;
}
