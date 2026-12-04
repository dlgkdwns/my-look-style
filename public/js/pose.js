// 옷과 몸은 팔을 벌린 기본 자세에서 만든 뒤, 매장 마네킹처럼 팔을 내리고 다리를 모은다.
import * as THREE from 'three';
import { smooth } from './shell.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 어깨 주변에서 팔을 따라 움직이는 정도(0~1)를 부드럽게 퍼뜨린다.
function armWeights(body, info) {
  const { verts, tris, height: h, joints } = body;
  const n = verts.length / 3;
  const weight = new Float32Array(n);
  const free = [];
  for (let i = 0; i < n; i++) {
    const s = joints[verts[i * 3] >= 0 ? 'l' : 'r'].shoulder;
    const d = Math.hypot(verts[i * 3] - s[0], verts[i * 3 + 1] - s[1], verts[i * 3 + 2] - s[2]);
    const arm = info.arm[i] !== 0;
    weight[i] = arm ? 1 : 0;
    if (d < 0.085 * h && !(arm && info.along[i] > 0.1 * h)) free.push(i);
  }
  const near = new Map(free.map((i) => [i, new Set()]));
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      near.get(tris[t + k])?.add(tris[t + ((k + 1) % 3)]).add(tris[t + ((k + 2) % 3)]);
    }
  }
  for (let it = 0; it < 60; it++) {
    for (const [i, others] of near) {
      let sum = 0;
      for (const j of others) sum += weight[j];
      weight[i] = sum / others.size;
    }
  }
  return weight;
}

export function createPose(body, info) {
  const { verts, joints, height: h } = body;
  const w1 = armWeights(body, info);
  const identity = new THREE.Quaternion();

  // 팔이 몸통(엉덩이)에 닿지 않는 각도를 몸 너비로 정한다.
  let hipX = 0;
  for (let i = 0; i < verts.length / 3; i++) {
    const y = verts[i * 3 + 1];
    if (!info.arm[i] && y > joints.pelvis[1] - 0.08 * h && y < joints.waist[1]) {
      hipX = Math.max(hipX, Math.abs(verts[i * 3]));
    }
  }

  const arms = {};
  for (const [key, sign] of [['l', 1], ['r', -1]]) {
    const S = new THREE.Vector3(...joints[key].shoulder);
    const E = new THREE.Vector3(...joints[key].elbow);
    const W = new THREE.Vector3(...joints[key].wrist);
    const length = S.distanceTo(E) + E.distanceTo(W);
    const out = clamp((hipX + 0.045 * h - Math.abs(S.x)) / length, Math.sin(0.12), Math.sin(0.5));
    const down = new THREE.Vector3(sign * out, -Math.sqrt(1 - out * out), 0).normalize();
    const q1 = new THREE.Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), down);
    const elbow = E.clone().sub(S).applyQuaternion(q1).add(S);
    const forearm = W.clone().sub(E).applyQuaternion(q1).normalize();
    const target = down.clone().add(new THREE.Vector3(0, 0, 0.09)).normalize();
    const q2 = new THREE.Quaternion().setFromUnitVectors(forearm, target);
    arms[sign] = { S, q1, q2, elbow, upper: S.distanceTo(E) };
  }

  const ankleX = Math.abs(joints.l.ankle[0]);
  // 남성은 어깨너비로 서고, 여성은 두 발을 모으고 한쪽 발을 살짝 내민다.
  const stance = body.female ? 0.04 : 0.072;
  const legShift = Math.max(0, ankleX - Math.max(stance * h, ankleX * (body.female ? 0.45 : 0.7)));
  const step = body.female ? 0.035 * h : 0;
  const legTop = joints.pelvis[1] - 0.01 * h;
  const ankleY = joints.l.ankle[1];

  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();

  // 점 하나를 옮긴다. a, b: 원래 몸의 정점 번호, t: 둘 사이 위치 (팔이 아니면 a를 생략)
  function move(pos, k, a, b = a, t = 0) {
    v.fromArray(pos, k);
    const rest = { x: v.x, y: v.y };
    let arm = 0;
    if (a !== undefined) {
      arm = w1[a] + (w1[b] - w1[a]) * t;
      if (arm > 0.001) {
        const along = info.along[a] + (info.along[b] - info.along[a]) * t;
        const side = arms[verts[a * 3] >= 0 ? 1 : -1];
        v.sub(side.S).applyQuaternion(q.slerpQuaternions(identity, side.q1, arm)).add(side.S);
        const fore = arm * smooth(side.upper - 0.035 * h, side.upper + 0.035 * h, along);
        if (fore > 0.001) {
          v.sub(side.elbow).applyQuaternion(q.slerpQuaternions(identity, side.q2, fore)).add(side.elbow);
        }
      }
    }
    if (arm < 0.999) {
      const down = clamp((legTop - rest.y) / (legTop - ankleY), 0, 1);
      const side = smooth(0, 0.035 * h, Math.abs(rest.x));
      v.x -= Math.sign(rest.x) * legShift * down * side * (1 - arm);
      if (rest.x < 0) v.z += step * down * side * (1 - arm);
    }
    v.toArray(pos, k);
  }

  const out2 = new Float32Array(3);
  const shifted = (p) => {
    out2.set(p);
    move(out2, 0);
    return [...out2];
  };
  const joint = {};
  for (const [key, sign] of [['l', 1], ['r', -1]]) {
    const a = arms[sign];
    const wrist = new THREE.Vector3(...joints[key].wrist)
      .sub(a.S).applyQuaternion(a.q1).add(a.S)
      .sub(a.elbow).applyQuaternion(a.q2).add(a.elbow);
    joint[key] = {
      shoulder: [...joints[key].shoulder],
      elbow: a.elbow.toArray(),
      wrist: wrist.toArray(),
      knee: joints[key].knee,
      ankle: joints[key].ankle,
      toe: joints[key].toe,
    };
  }

  return {
    // 마네킹 자세의 관절 좌표
    joints() {
      for (const key of ['l', 'r']) {
        for (const name of ['knee', 'ankle', 'toe']) joint[key][name] = shifted(joints[key][name]);
      }
      return { ...joints, l: joint.l, r: joint.r };
    },
    // 몸 정점 배열의 자세를 바꾼 복사본
    body() {
      const out = Float32Array.from(verts);
      for (let i = 0; i < out.length / 3; i++) move(out, i * 3, i);
      return out;
    },
    // 3D 옷 하나(geometry)의 자세를 바꾼다. from이 있으면 팔도 함께 움직인다.
    geometry(g) {
      const p = g.attributes.position;
      if (g.userData.rigid) return;
      const from = g.userData.from;
      for (let i = 0; i < p.count; i++) {
        if (from) move(p.array, i * 3, ...from[i]);
        else move(p.array, i * 3);
      }
      p.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    },
  };
}
