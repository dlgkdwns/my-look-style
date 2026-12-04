// 옷의 형태를 만드는 재단 계산.
// 몸 표면을 그대로 따라가지 않고, 높이별 단면의 볼록한 외곽을 이어 천이 늘어지는 모양을 만든다.
import * as THREE from 'three';
import { smooth } from './shell.js';

const TAU = Math.PI * 2;
export const SEG = 72; // 한 바퀴를 나누는 칸 수 (0: 오른쪽 +x, 1/4: 앞 +z)
export const angleOf = (j) => (TAU * j) / SEG;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 점들의 볼록 외곽을 중심에서 각 방향으로 잰 반지름 (points: [x, y, x, y, …])
export function hullRadii(points) {
  const support = new Float64Array(SEG);
  for (let i = 0; i < points.length; i += 2) {
    for (let j = 0; j < SEG; j++) {
      const a = angleOf(j);
      const d = points[i] * Math.cos(a) + points[i + 1] * Math.sin(a);
      if (d > support[j]) support[j] = d;
    }
  }
  const reach = SEG / 4 - 1;
  return Float64Array.from({ length: SEG }, (_, j) => {
    let r = Infinity;
    for (let k = -reach; k <= reach; k++) {
      r = Math.min(r, support[(j + k + SEG) % SEG] / Math.cos(angleOf(k)));
    }
    return r;
  });
}

// 위아래로 이어지는 값에서 오목한 곳을 팽팽한 천처럼 직선으로 잇는다.
export function taut(values, from = 0, to = values.length - 1) {
  const hull = [];
  for (let i = from; i <= to; i++) {
    while (hull.length > 1) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      if ((values[b] - values[a]) * (i - a) <= (values[i] - values[a]) * (b - a)) hull.pop();
      else break;
    }
    hull.push(i);
  }
  for (let h = 0; h < hull.length - 1; h++) {
    const a = hull[h];
    const b = hull[h + 1];
    for (let i = a + 1; i < b; i++) values[i] = values[a] + ((values[b] - values[a]) * (i - a)) / (b - a);
  }
}

// 격자(행 × 각도)의 값을 부드럽게 한다. 각도 방향은 한 바퀴로 이어진다.
export function blur(grid, rowPasses, anglePasses) {
  const rows = grid.length;
  for (let p = 0; p < anglePasses; p++) {
    for (let i = 0; i < rows; i++) {
      const r = Float64Array.from(grid[i]);
      for (let j = 0; j < SEG; j++) grid[i][j] = (r[(j + SEG - 1) % SEG] + 2 * r[j] + r[(j + 1) % SEG]) / 4;
    }
  }
  for (let p = 0; p < rowPasses; p++) {
    const prev = grid.map((r) => Float64Array.from(r));
    for (let i = 1; i < rows - 1; i++) {
      for (let j = 0; j < SEG; j++) grid[i][j] = (prev[i - 1][j] + 2 * prev[i][j] + prev[i + 1][j]) / 4;
    }
  }
}

// 잔잔하고 불규칙한 주름 (-1 ~ 1)
export function folds(a, y, seed = 0) {
  return 0.5 * Math.sin(a * 5 + y * 23 + seed)
    + 0.3 * Math.sin(a * 9 - y * 41 + seed * 2.7)
    + 0.2 * Math.sin(a * 2 + y * 67 + seed * 5.1);
}

// 링(점의 한 바퀴)들을 아래에서 위 순서로 이어 면을 만든다. shade: 골이 진 곳의 밝기
export function surface(rings, shades) {
  const m = rings[0].length;
  const pos = new Float32Array(rings.length * m * 3);
  const color = new Float32Array(rings.length * m * 3).fill(1);
  const index = [];
  rings.forEach((ring, i) => {
    ring.forEach((p, j) => {
      pos.set(p, (i * m + j) * 3);
      if (shades) color.fill(shades[i][j], (i * m + j) * 3, (i * m + j) * 3 + 3);
    });
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * m + j;
      const b = i * m + ((j + 1) % m);
      index.push(a, a + m, b, b, a + m, b + m);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.userData.rings = rings;
  return g;
}

// 점들을 따라가는 둥근 끈 (밑단의 두께, 시보리, 봉제선)
export function cord(points, radius, closed = true, sides = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  const g = new THREE.TubeGeometry(curve, points.length * 2, radius, sides, closed);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return g;
}

// 링을 중심 쪽으로(음수) 또는 바깥으로 조금 옮긴 복사본
export function offsetRing(ring, amount) {
  const c = [0, 1, 2].map((k) => ring.reduce((t, p) => t + p[k], 0) / ring.length);
  return ring.map((p) => {
    const d = Math.hypot(p[0] - c[0], p[2] - c[2]) || 1;
    return [p[0] + ((p[0] - c[0]) / d) * amount, p[1], p[2] + ((p[2] - c[2]) / d) * amount];
  });
}

// 몸통(팔 제외, 어깨 부근은 포함) 단면의 반지름 격자
export function torsoGrid(body, info, fromY, toY, rows, includeShoulder) {
  const { verts, height: h, joints } = body;
  const step = (toY - fromY) / (rows - 1);
  const band = Math.max(step, 0.012);
  const zc = joints.chest[2];
  const buckets = Array.from({ length: rows }, () => []);
  for (let i = 0; i < verts.length / 3; i++) {
    if (info.arm[i] && !(includeShoulder && info.along[i] < 0.06 * h)) continue;
    const y = verts[i * 3 + 1];
    // 어깨 부분의 팔은 겨드랑이 위에서만 몸통에 포함한다.
    if (info.arm[i] && y < joints.l.shoulder[1] - 0.028 * h) continue;
    const first = Math.max(0, Math.ceil((y - band - fromY) / step));
    const last = Math.min(rows - 1, Math.floor((y + band - fromY) / step));
    for (let r = first; r <= last; r++) buckets[r].push(verts[i * 3], verts[i * 3 + 2] - zc);
  }
  const grid = buckets.map((b) => (b.length ? hullRadii(b) : null));
  for (let r = 0; r < rows; r++) {
    if (grid[r]) continue;
    let near = 1;
    while (!grid[r - near] && !grid[r + near]) near++;
    grid[r] = Float64Array.from(grid[r - near] || grid[r + near]);
  }
  return { grid, zc, fromY, step, rows };
}

export function sampleGrid({ grid, fromY, step, rows }, j, y) {
  const r = clamp((y - fromY) / step, 0, rows - 1.001);
  const i = Math.floor(r);
  const t = r - i;
  return grid[i][j] * (1 - t) + grid[i + 1][j] * t;
}

// 팔·다리처럼 긴 부분을 감싸는 통. path: 위→아래 순서의 관절 좌표
export function limbTube({ points, path, from, to, rings, radius, seed, bunch }) {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.35);
  const total = curve.getLength();
  const frames = [];
  const x = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < rings; i++) {
    const s = from + ((to - from) * i) / (rings - 1);
    const t = clamp(s / total, 0, 1);
    const tangent = curve.getTangentAt(t);
    const center = curve.getPointAt(t).addScaledVector(tangent, s - t * total);
    const up = tangent.clone().negate();
    const e1 = x.clone().addScaledVector(up, -x.dot(up)).normalize();
    const e2 = e1.clone().cross(up).normalize();
    frames.push({ s, center, up, e1, e2 });
  }
  // 칸마다 몸의 단면을 모아 반지름을 잰다.
  const slices = frames.map(() => []);
  const spacing = (to - from) / (rings - 1);
  const d = new THREE.Vector3();
  for (let k = 0; k < points.length; k += 3) {
    for (let i = 0; i < rings; i++) {
      const f = frames[i];
      d.set(points[k], points[k + 1], points[k + 2]).sub(f.center);
      if (Math.abs(d.dot(f.up)) > Math.max(spacing, 0.014)) continue;
      const u = d.dot(f.e1);
      const v = d.dot(f.e2);
      if (u * u + v * v < 0.03) slices[i].push(u, v);
    }
  }
  const body = slices.map((s) => (s.length > 6 ? hullRadii(s) : new Float64Array(SEG)));
  const grid = frames.map((f, i) => Float64Array.from({ length: SEG }, (_, j) => radius(body[i][j], f.s, j)));
  for (let j = 0; j < SEG; j++) {
    const column = grid.map((r) => r[j]);
    taut(column);
    column.forEach((v, i) => { grid[i][j] = v; });
  }
  blur(grid, 3, 4);

  const out = [];
  const shades = [];
  for (let i = rings - 1; i >= 0; i--) { // 아래에서 위로
    const f = frames[i];
    const ring = [];
    const shade = [];
    for (let j = 0; j < SEG; j++) {
      const a = angleOf(j);
      // 팔꿈치와 소맷부리에 둘레를 따라 잡히는 완만한 주름
      const wrinkle = bunch(f.s, a) * (0.65 * Math.sin(f.s * 105 + 2.2 * Math.sin(a + seed))
        + 0.35 * Math.sin(f.s * 58 - 2 * a + seed));
      const r = grid[i][j] + wrinkle;
      const p = f.center.clone()
        .addScaledVector(f.e1, Math.cos(a) * r)
        .addScaledVector(f.e2, Math.sin(a) * r);
      ring.push([p.x, p.y, p.z]);
      shade.push(clamp(0.98 + wrinkle * 6, 0.93, 1.03));
    }
    out.push(ring);
    shades.push(shade);
  }
  return { geometry: surface(out, shades), rings: out };
}

export { smooth, clamp };
