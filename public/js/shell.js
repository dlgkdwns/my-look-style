// 인체에서 팔을 구분하고, 표면을 자르거나 면을 만드는 기하 계산

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

// 점 p를 꺾은선에 투영: 선을 따라간 거리, 축에서의 거리, 가장 가까운 축 위의 점
export function project(p, line) {
  let best = null;
  let start = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const d = sub(line[i + 1], a);
    const l = len(d);
    let t = dot(sub(p, a), d) / (l * l);
    t = clamp(t, i === 0 ? -0.6 : 0, i === line.length - 2 ? 1.8 : 1);
    const q = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
    const dist = len(sub(p, q));
    if (!best || dist < best.dist) best = { along: start + t * l, dist, q };
    start += l;
  }
  return best;
}

// 정점마다 팔인지, 팔이라면 어깨에서 얼마나 떨어졌는지 계산한다.
export function analyse(body) {
  const { verts, joints } = body;
  const n = verts.length / 3;
  const h = body.height;
  const arm = new Int8Array(n); // 0 몸통·다리, 1 왼팔, -1 오른팔
  const along = new Float32Array(n);
  const lines = {};
  for (const [key, sign] of [['l', 1], ['r', -1]]) {
    const j = joints[key];
    lines[sign] = [j.shoulder, j.elbow, j.wrist];
  }
  for (let i = 0; i < n; i++) {
    const p = [verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]];
    const sign = p[0] >= 0 ? 1 : -1;
    const line = lines[sign];
    const hit = project(p, line);
    const shoulder = line[0];
    const out = (Math.abs(p[0]) - Math.abs(shoulder[0]));
    // 팔 축 가까이에 있고 어깨 관절보다 바깥(또는 충분히 아래)인 점
    const radius = hit.along < 0.12 * h ? 0.042 * h : 0.05 * h;
    const beyond = hit.along > 0.13 * h && hit.dist < 0.085 * h;
    if ((hit.along > 0.012 * h && hit.dist < radius && out > -0.012 * h) || (beyond && out > 0)) {
      arm[i] = sign;
    }
    along[i] = hit.along;
  }
  return { arm, along, lines };
}

// field > 0 인 부분만 남기며 삼각형을 정확히 잘라 낸다.
export function clipMesh(body, field) {
  const { verts, normals, tris } = body;
  const pos = [];
  const nor = [];
  const src = []; // 원본 정점 번호(팔·다리 판정용)
  const index = [];
  const from = []; // 새 정점이 놓인 위치: [원본 정점 a, b, 비율]
  const cache = new Map();

  const push = (a, b, t) => {
    for (let k = 0; k < 3; k++) {
      pos.push(verts[a * 3 + k] + (verts[b * 3 + k] - verts[a * 3 + k]) * t);
      nor.push(normals[a * 3 + k] + (normals[b * 3 + k] - normals[a * 3 + k]) * t);
    }
    src.push(t < 0.5 ? a : b);
    from.push([a, b, t]);
    return src.length - 1;
  };
  const keep = (a) => {
    let id = cache.get(a);
    if (id === undefined) { id = push(a, a, 0); cache.set(a, id); }
    return id;
  };
  const cut = (a, b) => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const key = BigInt(lo) * 100000n + BigInt(hi);
    let id = cache.get(key);
    if (id === undefined) {
      id = push(lo, hi, field[lo] / (field[lo] - field[hi]));
      cache.set(key, id);
    }
    return id;
  };

  for (let t = 0; t < tris.length; t += 3) {
    const tri = [tris[t], tris[t + 1], tris[t + 2]];
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      if (field[a] > 0) poly.push(keep(a));
      if ((field[a] > 0) !== (field[b] > 0)) poly.push(cut(a, b));
    }
    for (let k = 2; k < poly.length; k++) index.push(poly[0], poly[k - 1], poly[k]);
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), src, from, index };
}

// 격자(링의 묶음)를 삼각형 면으로 만든다. rings[i][j] = [x, y, z]
export function loft(rings, closed = true) {
  const m = rings[0].length;
  const pos = rings.flat(2);
  const index = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < (closed ? m : m - 1); j++) {
      const a = i * m + j;
      const b = i * m + ((j + 1) % m);
      index.push(a, a + m, b, b, a + m, b + m);
    }
  }
  return { pos: Float32Array.from(pos), index };
}
