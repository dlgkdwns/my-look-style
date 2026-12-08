// 옷 종류별 3D 옷을 재단해 몸에 입히고, 옷 사진을 앞면(신발은 옆면)에 입힌다.
import * as THREE from 'three';
import { sizeDiff } from './data.js';
import { loft, project } from './shell.js';
import { photoTexture, clothMaterial, shoeMaterial, fabricOf, wrinkleOf } from './fabric.js';
import { buildAccessory } from './accessories.js';
import {
  SEG, angleOf, taut, blur, folds, surface, cord, offsetRing, torsoGrid, sampleGrid, limbTube,
  hullRadii, smooth, clamp,
} from './tailor.js';

export const DEFAULT_ADJUST = { loose: 0, length: 1, texScale: 1, texX: 0, texY: 0, flip: false };

// ease: 몸에서 뜨는 여유(m), sleeve: 팔 길이 대비 소매, cuff: 소맷부리 반지름(키 대비)
const TOPS = {
  '반팔 티셔츠': { fabric: 'jersey', ease: 0.014, sleeve: 0.36, cuff: 0.034, length: 1.0 },
  '긴팔 티셔츠': { fabric: 'jersey', ease: 0.012, sleeve: 0.98, cuff: 0.022, length: 1.02 },
  '민소매': { fabric: 'jersey', ease: 0.01, sleeve: 0, cuff: 0, length: 1.0 },
  '카라 티셔츠': { fabric: 'jersey', ease: 0.014, sleeve: 0.36, cuff: 0.033, length: 1.0, collar: true, buttons: 3 },
  '셔츠': { fabric: 'weave', ease: 0.018, sleeve: 0.99, cuff: 0.024, length: 1.07, collar: true, buttons: 6, band: true },
  '니트': { fabric: 'knit', ease: 0.018, sleeve: 1.0, cuff: 0.025, length: 1.02, rib: true },
  '맨투맨': { fabric: 'fleece', ease: 0.024, sleeve: 1.0, cuff: 0.026, length: 1.03, rib: true },
  '후드티': { fabric: 'fleece', ease: 0.028, sleeve: 1.0, cuff: 0.027, length: 1.07, rib: true, hood: true, pouch: true },
};

// 겉옷은 상의 위에 겹쳐 입는다.
const OUTERS = {
  '가디건': { fabric: 'knit', ease: 0.024, sleeve: 0.99, cuff: 0.027, length: 1.12, rib: true, vee: true, buttons: 5, pockets: true },
  '바람막이': { fabric: 'nylon', ease: 0.03, sleeve: 0.99, cuff: 0.028, length: 1.12, zipper: true, stand: true, pockets: true },
  '후드 집업': { fabric: 'fleece', ease: 0.028, sleeve: 1.0, cuff: 0.027, length: 1.06, rib: true, hood: true, zipper: true, pockets: true },
  '자켓': { fabric: 'weave', ease: 0.026, sleeve: 0.98, cuff: 0.029, length: 1.14, lapel: true, buttons: 2, pockets: true },
  '코트': { fabric: 'wool', ease: 0.034, sleeve: 0.99, cuff: 0.033, length: 1.72, lapel: true, buttons: 3, pockets: true },
  '패딩': { fabric: 'nylon', ease: 0.046, sleeve: 0.98, cuff: 0.03, length: 1.1, rib: true, quilt: true, zipper: true, stand: true },
  // 무릎 아래까지 내려오는 롱패딩(밑단 시보리 없이 곧게 떨어진다)
  '롱 패딩': { fabric: 'nylon', ease: 0.05, sleeve: 0.99, cuff: 0.03, length: 2.05, quilt: true, zipper: true, stand: true, pockets: true },
};

// leg: 다리통 반지름(키 대비) [허벅지, 밑단], end: 허리~발목 중 밑단 위치
const PANTS = {
  '청바지': { fabric: 'denim', ease: 0.008, leg: [0.047, 0.036], end: 1.02, stitch: 0xc99a4a, pockets: true },
  '슬랙스': { fabric: 'weave', ease: 0.009, leg: [0.05, 0.039], end: 1.02, crease: true },
  '면바지': { fabric: 'weave', ease: 0.009, leg: [0.048, 0.036], end: 1.0, pockets: true },
  '와이드 팬츠': { fabric: 'weave', ease: 0.012, leg: [0.056, 0.058], end: 1.0, crease: true },
  '트레이닝 팬츠': { fabric: 'fleece', ease: 0.012, leg: [0.054, 0.024], end: 0.99, cuffRib: true },
  '반바지': { fabric: 'weave', ease: 0.012, leg: [0.054, 0.052], end: 0.47, pockets: true },
  // 요즘 유행: 허벅지 옆에 덮개 달린 큰 주머니가 있는 넉넉한 카고 팬츠
  '카고 팬츠': { fabric: 'twill', ease: 0.013, leg: [0.06, 0.054], end: 1.0, pockets: true, cargo: true },
  // 요즘 유행: 무릎 쪽이 둥글게 휘어 나왔다가 밑단으로 좁아지는 커브드(벌룬) 데님
  '커브드 팬츠': { fabric: 'denim', ease: 0.011, leg: [0.056, 0.043], curve: 0.014, end: 1.01, stitch: 0xc99a4a, pockets: true },
};
const SKIRTS = {
  '미니 스커트': { fabric: 'weave', end: 0.36, flare: 0.2 },
  '롱 스커트': { fabric: 'jersey', end: 0.86, flare: 0.17 },
};

// 운동화는 실제 코트화·러닝화 형태를 참고해 덧댐 조각·박음질·숨구멍·혀를 붙인다(court / runner).
const SHOES = {
  '스니커즈': { sole: 0.03, soleColor: 0xe9e6de, collar: 0.05, pad: 0.007, rough: 0.6, lace: true, fabric: 'leather', court: true },
  '러닝화': { sole: 0.038, soleColor: 0xf2f2f0, collar: 0.05, pad: 0.008, rough: 0.6, lace: true, fabric: 'jersey', runner: true },
  '구두': { sole: 0.018, soleColor: 0x1b1613, collar: 0.048, pad: 0.005, rough: 0.22, fabric: 'leather' },
  '로퍼': { sole: 0.017, soleColor: 0x231a14, collar: 0.042, pad: 0.005, rough: 0.35, saddle: true, fabric: 'leather' },
  '부츠': { sole: 0.03, soleColor: 0x1d1a18, collar: 0.06, pad: 0.009, rough: 0.5, shaft: 0.12, fabric: 'leather' },
  '샌들': { sole: 0.022, soleColor: 0x2a2724, collar: 0.045, pad: 0.004, rough: 0.7, straps: [[0.52, 0.72], [0.22, 0.32]], fabric: 'leather' },
  '슬리퍼': { sole: 0.025, soleColor: 0x2a2724, collar: 0.05, pad: 0.007, rough: 0.8, straps: [[0.45, 0.76]], fabric: 'nylon' },
};

const mesh = (g, material, group) => {
  const m = new THREE.Mesh(g, material);
  group.add(m);
  return m;
};

// 사진 좌표를 정한다. at(x, y, z) → [u, v, 사진 비중]
function paint(g, adjust, at) {
  const p = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  const front = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const [u, v, weight = 1] = at(p.getX(i), p.getY(i), p.getZ(i), i);
    uv[i * 2] = (u - 0.5 - adjust.texX) / adjust.texScale + 0.5;
    uv[i * 2 + 1] = (v - 0.5 - adjust.texY) / adjust.texScale + 0.5;
    front[i] = weight * smooth(-0.15, 0.4, nor.getZ(i));
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('front', new THREE.BufferAttribute(front, 1));
  addTile(g);
}

// 원단 무늬 좌표(m). 링으로 만든 면은 둘레를 따라, 나머지는 정면에서 본 위치를 쓴다.
function addTile(g) {
  const p = g.attributes.position;
  const rings = g.userData.rings;
  const tile = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    let across = p.getX(i) + p.getZ(i) * 0.5;
    if (rings) {
      const m = rings[0].length;
      across = (Math.abs((i % m) - m / 2) / m) * (m === SEG ? 0.7 : 1);
    }
    tile.set([across, p.getY(i)], i * 2);
  }
  g.setAttribute('tile', new THREE.BufferAttribute(tile, 2));
  // 원단 무늬는 사진 위치가 아니라 옷 위의 실제 길이를 따라 반복한다. (30cm가 무늬 좌표 1)
  g.setAttribute('uv', new THREE.BufferAttribute(tile.map((v) => v / 0.3), 2));
}

// 끈·장식처럼 원단 색만 쓰는 부분
function plain(g) {
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('front', new THREE.BufferAttribute(new Float32Array(n), 1));
  addTile(g);
  return g;
}

// ───────── 상의 ─────────
function makeTop(ctx) {
  const { body, info, spec, diff, adjust, under, photo, group } = ctx;
  // 옷장 상품 사진용: 몸의 굴곡을 따르지 않는 곧은 재단
  const product = Boolean(ctx.layers.product);
  const h = body.height;
  const j = body.joints;
  // 겉옷은 안에 입은 상의보다 항상 넉넉해야 한다.
  // 여성 상의는 남성보다 몸에 가깝게 재단한다. (사이즈와 품 조절은 그대로 반영)
  const slim = ctx.cat === 'top' && body.female;
  // 원단이 빳빳할수록, 옷이 넉넉할수록(오버핏) 주름이 깊고 많아진다.
  const crease = wrinkleOf(spec.fabric) * (1 + 0.35 * Math.max(0, adjust.loose)) * (spec.smooth || 1);
  const loosen = Math.max(0, adjust.loose) * (spec.smooth || 1);
  const ease = Math.max(0.006, spec.ease * (slim ? 0.55 : 1) + diff * 0.007 + adjust.loose * 0.014,
    ctx.layers.innerEase ? ctx.layers.innerEase + 0.014 : 0);
  const lengthScale = adjust.length * clamp(1 + diff * 0.025, 0.92, 1.12);
  const collarY = j.neck[1] + 0.006 * h;
  const shoulderY = j.l.shoulder[1];
  const armpitY = shoulderY - 0.065 * h;
  const tucked = Boolean(ctx.layers.tucked); // 바지 안에 넣어 입기
  const hem = tucked ? j.waist[1] - 0.014 * h : Math.max(j.l.knee[1] - 0.1 * h,
    collarY - (collarY - (j.pelvis[1] - 0.012 * h)) * spec.length * lengthScale);
  const sleeveless = !spec.sleeve;

  // 몸통 단면: 겨드랑이 위로는 어깨를 감싼다.
  const ROWS = 96;
  const top = collarY + 0.03 * h;
  const torso = torsoGrid(body, info, hem - 0.01, top, ROWS, !sleeveless);
  const rowOf = (y) => clamp(Math.round((y - torso.fromY) / torso.step), 0, ROWS - 1);
  // 가슴·배의 굴곡을 위아래로 팽팽하게 덮는다.
  const chestTop = rowOf(shoulderY - 0.01 * h);
  for (let a = 0; a < SEG; a++) {
    const column = torso.grid.map((r) => r[a]);
    const skin = column.slice();
    // 옆구리는 겨드랑이 아래까지만 이어야 어깨 너비가 몸통으로 번지지 않는다.
    const facing = Math.abs(Math.sin(angleOf(a)));
    taut(column, 0, facing > 0.6 ? chestTop : rowOf(armpitY - 0.035 * h));
    // 가슴 아래로는 천이 곧게 떨어진다.
    for (let r = tucked ? -1 : rowOf(armpitY - 0.02 * h) - 1; r >= 0; r--) {
      column[r] = Math.max(column[r], column[r + 1] - torso.step * (spec.rib ? 0.2 : 0.12));
    }
    // 여성 상의의 옆선은 허리 곡선을 따라 들어간다. 앞가슴은 평평하게 유지한다.
    const follow = slim ? 0.65 * Math.cos(angleOf(a)) ** 2 + 0.12 : 0;
    column.forEach((v, r) => { torso.grid[r][a] = v - (v - skin[r]) * follow; });
  }
  blur(torso.grid, 8, 8);
  if (product) {
    // 겨드랑이에서 밑단까지 곧게
    const high = rowOf(armpitY - 0.012 * h);
    const flare = spec.length > 1.4 ? 1.07 : 0.965;
    const chest = Float64Array.from(torso.grid[high]);
    for (let r = 0; r < high; r++) {
      const t = clamp((torso.fromY + torso.step * r - hem) / (armpitY - 0.012 * h - hem), 0, 1);
      for (let a = 0; a < SEG; a++) torso.grid[r][a] = chest[a] * (flare + (1 - flare) * t);
    }
  }

  // 목선과 소매 없는 옷의 진동둘레
  const veeY = armpitY - 0.085 * h; // 재킷 여밈이 시작되는 높이
  const neckline = (a) => {
    const front = Math.sin(a);
    if (spec.lapel || spec.vee) {
      const turn = Math.abs(Math.atan2(Math.cos(a), front)); // 앞 중심에서 벌어진 각도
      const high = collarY - 0.004 * h * Math.max(0, front);
      // V선이 뒤 목둘레로 꺾이는 모서리를 둥글게 잇되, 목 옆까지 일찍 올라와 어깨를 덮는다.
      return veeY + (high - veeY) * Math.sin((Math.PI / 2) * Math.min(1, turn / 0.72));
    }
    if (!sleeveless) return collarY - 0.02 * h * Math.max(0, front) ** 2 + 0.004 * h * Math.max(0, -front);
    const side = Math.abs(Math.cos(a));
    const scoop = collarY - (front > 0 ? 0.05 : 0.022) * h * (1 - smooth(0.1, 0.65, side));
    return scoop + (armpitY + 0.005 * h - scoop) * smooth(0.7, 0.94, side);
  };

  const radiusAt = (a, y) => {
    const angle = angleOf(a);
    // 어깨 끝(옆)에서는 여유를 줄여 어깨가 각져 솟지 않게 한다.
    const tip = smooth(armpitY, shoulderY, y) * Math.cos(angle) ** 2;
    let r = sampleGrid(torso, a, y) + ease * (1 - 0.65 * smooth(shoulderY - 0.01 * h, collarY, y)) * (1 - 0.45 * tip)
      - (sleeveless ? 0 : 0.0035 * h * tip);
    // 넣어 입으면 허리에서 몸에 붙고 그 위는 살짝 불룩해진다.
    if (tucked) r -= (ease - 0.003) * (1 - smooth(j.waist[1], j.waist[1] + 0.07 * h, y));
    // 상의의 옆선은 겨드랑이에서 어깨 끝까지 곧게 이어, 몸판에 어깨 혹이 생기지 않게 한다.
    const side = Math.abs(Math.cos(angle));
    if (armhole && side > 0.6 && y > armpitY) {
      const t = (y - armpitY) / (armhole.top - armpitY);
      const edge = armhole.edge[Math.cos(angle) > 0 ? 0 : 1];
      // 어깨 끝보다 위는 목 쪽으로 완만하게 좁아진다.
      const limit = (t < 1 ? edge[0] + (edge[1] - edge[0]) * t : edge[1] - (y - armhole.top) * 0.6) / side;
      if (r > limit) r -= (r - limit) * smooth(0.6, 0.92, side);
    }
    return r;
  };
  // 소매를 몸판에 붙이는 상의의 진동둘레: [겨드랑이, 어깨 끝]의 가로 위치
  let armhole = null;
  if ((ctx.cat === 'top' || product) && !sleeveless) {
    const top = shoulderY - 0.008 * h;
    const edge = [['l', 0], ['r', SEG / 2]].map(([key, a]) => [
      Math.abs(Math.cos(angleOf(a))) * radiusAt(a, armpitY),
      Math.abs(j[key].shoulder[0]) + ease * 0.4,
    ]);
    armhole = { top, edge };
  }
  // 안에 입은 하의보다 바깥에 놓일 최소 반지름
  const beneath = (angle, y) => {
    if (tucked) return 0;
    // 어깨 위는 겉옷 자체의 여유로 덮이므로, 겨드랑이 아래만 안쪽 옷을 따진다.
    const inner = y < armpitY - 0.01 * h ? under?.radiusAt(angle, y) : 0;
    // 바지 허리 위에 덮이는 여유를 줄여 밑단이 띠처럼 튀어나오지 않게 한다.
    // 겉옷(특히 긴 코트)은 다리 위로 떨어지므로 예전 여유를 그대로 둔다. (줄이면 바지가 뚫고 나온다)
    const margin = y < body.joints.waist[1] + 0.02 * h ? (slim ? 0.014 : ctx.cat === 'top' ? 0.009 : 0.019) : 0.007;
    return inner ? inner + margin - (torso.zc - under.zc) * Math.sin(angle) : 0;
  };

  // 몸에 붙는 상의는 하의 위로 넘어가는 자리가 턱지지 않게 위아래로 비스듬히 잇는다.
  const outside = (angle, y) => {
    let r = beneath(angle, y);
    // 남성 상의도 턱 없이 비스듬히 잇는다. 겉옷은 위쪽(가슴)으로만 완만하게 넓힌다.
    const slope = slim ? 0.3 : 0.15;
    {
      // 촘촘히 살펴 계단처럼 층지지 않게 하고, 겨드랑이 위로는 빨리 좁혀
      // 안에 입은 옷의 품이 어깨와 옷깃까지 번지지 않게 한다. (가로 줄무늬 주름·깔때기 옷깃 방지)
      const edge = armpitY - 0.01 * h;
      const over = Math.max(0, y - edge);
      if (over > 0) r = Math.max(r, beneath(angle, edge - 1e-5) - over * 0.5);
      for (let k = -36; k <= 36; k++) {
        const dy = k * 0.004 * h;
        const cost = y + dy < edge ? Math.abs(dy) * slope + over * (0.5 - slope) : Math.abs(dy) * slope;
        r = Math.max(r, beneath(angle, y + dy) - cost);
      }
    }
    return r;
  };

  const onBody = (a, y, lift) => {
    const i = Math.floor(a);
    const r = radiusAt((i + SEG) % SEG, y) * (1 - a + i) + radiusAt((i + 1 + SEG) % SEG, y) * (a - i);
    const angle = angleOf(a);
    const outer = Math.max(r, outside(angle, y)) + lift;
    return [Math.cos(angle) * outer, y, torso.zc + Math.sin(angle) * outer];
  };

  // 겉옷은 앞을 열거나 여며 입는다. (옷장 상품 사진은 여민 모습)
  const open = ctx.cat === 'outer' && !ctx.layers.product && !ctx.layers.closed;
  const openTop = spec.lapel || spec.vee ? veeY : collarY;
  // 높이 y에서 앞 중심부터 벌어진 각도: 아래로 갈수록 조금 넓어진다.
  // 세운 깃이 있는 겉옷은 열었을 때 목 쪽도 넉넉히 벌어진다.
  const gapTop = spec.stand && !spec.lapel && !spec.vee ? 0.36 : 0.21;
  const gapAt = (y) => gapTop + (0.41 - gapTop) * clamp((openTop - y) / (openTop - hem), 0, 1);
  const turnOf = (angle) => Math.abs(Math.atan2(Math.sin(angle - Math.PI / 2), Math.cos(angle - Math.PI / 2)));

  const STEPS = 90;
  const rings = [];
  const shades = [];
  // 몸판의 한 점과 그 밝기. a: 각도 칸(정수가 아니어도 된다)
  const clothAt = (a, y) => {
    const angle = angleOf(a);
    const low = Math.floor(a);
    const wrap = (k) => ((k % SEG) + SEG) % SEG;
    let r = radiusAt(wrap(low), y) * (1 - a + low) + radiusAt(wrap(low + 1), y) * (a - low);
    // 허리 위에 잡히는 가로 주름과 겨드랑이에서 흐르는 세로 주름
    const waist = Math.exp(-(((y - j.waist[1] + 0.02 * h) / (0.06 * h)) ** 2));
    const drape = (1 - smooth(armpitY - 0.12 * h, armpitY, y)) * Math.abs(Math.cos(angle)) ** 2;
    // 배 근처에 가로로 쌓이는 주름(넉넉한 옷일수록 깊다)
    const belly = Math.exp(-(((y - j.waist[1] - 0.04 * h) / (0.09 * h)) ** 2));
    let wrinkle = (crease * 0.0022 * waist * folds(angle * 0.5, y * 3.2, 1)
      + crease * 0.0024 * drape * folds(angle * 1.7, y * 0.7, 4)
      + 0.0013 * loosen * belly * folds(angle * 0.8, y * 5.5, 7)) * (spec.quilt ? 0.3 : 1);
    if (spec.quilt) {
      const cell = Math.abs(Math.sin(((y - hem) / (0.052 * h)) * Math.PI));
      wrinkle += 0.011 * (cell ** 0.45 - 0.7) * (1 - smooth(shoulderY - 0.02 * h, collarY, y));
    }
    // 시보리 밑단은 살짝 조인다.
    if (spec.rib && !tucked) r -= ease * (product ? 0.12 : 0.45) * (1 - smooth(hem + 0.012 * h, hem + 0.06 * h, y));
    r = Math.max(product ? r : r + wrinkle, outside(angle, y));
    return {
      point: [Math.cos(angle) * r, y, torso.zc + Math.sin(angle) * r],
      shade: product && spec.quilt
        ? 0.55 + 0.9 * Math.abs(Math.sin(((y - hem) / (0.052 * h)) * Math.PI)) ** 0.6
        : clamp(0.98 + wrinkle * (spec.quilt ? 14 : 8), 0.9, 1.04),
    };
  };
  const openRings = [];
  const openShades = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = 1 - (1 - i / STEPS) ** 1.35;
    const heightAt = (angle) => hem + (neckline(angle) - hem) * t;
    const full = Array.from({ length: SEG }, (_, a) => clothAt(a, heightAt(angleOf(a))));
    rings.push(full.map((q) => q.point));
    shades.push(full.map((q) => q.shade));
    if (!open) continue;
    // 앞 한쪽 끝에서 등을 돌아 반대쪽 끝까지
    const part = Array.from({ length: SEG + 1 }, (_, k) => {
      let gap = gapAt(hem);
      let angle = 0;
      for (let n = 0; n < 4; n++) {
        angle = Math.PI / 2 + gap + ((Math.PI * 2 - gap * 2) * k) / SEG;
        gap = gapAt(heightAt(angle));
      }
      return clothAt((angle / (Math.PI * 2)) * SEG, heightAt(angle));
    });
    openRings.push(part.map((q) => q.point));
    openShades.push(part.map((q) => q.shade));
  }
  const shown = open ? openRings : rings;
  // 열린 옷은 앞의 두 끝을 잇지 않는다.
  const wrapUp = (g, columns) => {
    if (!open) return g;
    const index = Array.from(g.index.array).filter((_, n) => Math.floor(n / 6) % columns !== columns - 1);
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  const bodyGeometry = wrapUp(surface(shown, open ? openShades : shades), shown[0].length);

  // 사진에서 몸판이 차지하는 가로 범위에 몸통을 맞춘다.
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x] of rings[Math.round(STEPS * 0.35)]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  const [left, right] = photo.torso;
  const topY = collarY + 0.005 * h;
  paint(bodyGeometry, adjust, (x, y, z) => [
    left + ((x - minX) / (maxX - minX)) * (right - left),
    (y - hem) / (topY - hem),
    smooth(-0.04, 0, z - torso.zc), // 뒤쪽의 접힌 면에는 앞면 사진을 입히지 않는다.
  ]);

  const material = clothMaterial(photo, spec.fabric);
  const trim = clothMaterial(photo, spec.rib ? 'rib' : spec.fabric, 0.86);
  const seam = clothMaterial(photo, spec.fabric, 0.62);
  mesh(bodyGeometry, material, group);

  if (product && spec.quilt) {
    const lightLine = new THREE.MeshStandardMaterial({ color: 0x6a6a72, roughness: 0.45 });
    for (let y = hem + 0.052 * h; y < armpitY + 0.04 * h; y += 0.052 * h) {
      mesh(cord(Array.from({ length: SEG }, (_, a) => onBody(a, y, 0.001)), 0.0016), lightLine, group);
    }
  }
  // 밑단과 목둘레의 두께
  const first = shown[0];
  const last = shown[STEPS];
  mesh(plain(cord(offsetRing(first, -0.001), spec.rib ? 0.005 : 0.0026, !open)), trim, group);
  const neckBand = spec.rib || spec.fabric === 'jersey' ? (armhole ? 0.0045 : 0.0065) : 0.0035;
  // 후드를 머리에 쓰면 목둘레 테두리는 후드 밑단에 덮인다.
  if (!(ctx.hoodUp && spec.hood && !ctx.layers.covered)) mesh(plain(cord(last, neckBand, !open)), trim, group);
  if (spec.rib && !tucked) {
    const band = shown.slice(0, 7).map((r) => offsetRing(r, 0.0022));
    mesh(plain(wrapUp(surface(band), band[0].length)), trim, group);
    mesh(plain(cord(band[6], 0.0011, !open)), seam, group);
  } else if (spec.length <= 1.4) {
    // 긴 코트는 밑단 박음선이 점선처럼 깜박여 보이므로 생략한다.
    mesh(plain(cord(offsetRing(shown[2], 0.0006), 0.0008, !open)), seam, group);
  }
  if (open) {
    // 앞여밈 양쪽 끝의 덧단과 지퍼 이빨 또는 단추
    for (const k of [0, SEG]) {
      // V넥은 앞여밈 덧단을 목둘레 모서리 바로 앞에서 끝내 갈고리처럼 말리지 않게 한다.
      const edge = shown.map((r) => r[k]).slice(0, spec.vee ? -5 : undefined);
      mesh(plain(cord(edge, 0.0036, false, 6)), trim, group);
      if (spec.zipper) {
        const metal = new THREE.MeshStandardMaterial({ color: 0x9a9ca3, metalness: 0.7, roughness: 0.35 });
        mesh(cord(edge.map(([x, y, z]) => [x, y, z + 0.004]), 0.0014, false, 5), metal, group);
      }
    }
  }
  // 옆선
  for (const side of [1, -1]) {
    // 옆선: 가장 바깥에 놓인 칸
    const row = shown[Math.round(STEPS * 0.3)];
    const column = row.reduce((best, p, k) => (p[0] * side > row[best][0] * side ? k : best), 0);
    mesh(plain(cord(shown.slice(0, Math.round(STEPS * 0.66)).map((r) => offsetRing(r, 0.0005)[column]), 0.0008, false, 5)), seam, group);
  }

  // 소매
  const armLength = project(j.l.wrist, info.lines[1]).along;
  const sleeveEnd = sleeveless ? 0 : armLength * clamp(spec.sleeve * (spec.sleeve > 0.6 ? 1 : lengthScale), 0.2, 1.02);
  // 긴소매 겉옷 안의 소매는 보이지 않으므로 만들지 않는다.
  if (!sleeveless && !ctx.layers.coveredSleeves) {
    for (const [key, sign] of [['l', 1], ['r', -1]]) {
      const points = [];
      for (let i = 0; i < body.verts.length / 3; i++) {
        if (info.arm[i] === sign) points.push(...body.verts.subarray(i * 3, i * 3 + 3));
      }
      const S = j[key].shoulder;
      const start = [S[0] - sign * 0.012 * h, S[1] - 0.004 * h, S[2]];
      // 상품 사진은 팔꿈치를 굽히지 않은 곧은 소매
      const path = [start, product ? start.map((v, k) => (v + j[key].wrist[k]) / 2) : j[key].elbow, j[key].wrist];
      const long = spec.sleeve > 0.6;
      const elbowAt = 0.55 * armLength;
      const tube = limbTube({
        points, path, from: 0.01 * h, to: sleeveEnd, rings: 54, seed: sign * 2,
        radius: (skin, s) => {
          const t = clamp(s / sleeveEnd, 0, 1);
          // 어깨에서 소맷부리까지 곧게 좁아지는 통
          // 상의의 반팔은 부풀지 않게 팔에 가깝게 만든다.
          const short = armhole && !long;
          const wide = (slim ? 0.0245 : armhole ? 0.031 : 0.034) * h * (short ? 0.86 : 1) + ease * (short ? 0.45 : 0.7);
          const narrow = spec.cuff * h * (slim ? 0.86 : 1) * (short ? 0.76 : 1) + ease * (long ? 0.1 : 0.2);
          const straight = wide + (narrow - wide) * (long ? t ** 0.85 : t);
          const cover = skin + 0.005 + ease * 0.35 * (1 - (long ? t * 0.8 : 0));
          const shoulder = smooth(0, 0.075 * h, s);
          // 긴소매 위팔이 풍선처럼 부풀지 않게 팔을 따라 조금 더 가늘게
          const slimArm = long && !product ? 0.88 + 0.12 * t : 1;
          // 겉옷 소매 윗부분이 어깨 위에서 혹처럼 솟지 않게 더 좁게 시작한다.
          // 반팔도 어깨 끝이 뾰족하게 각지지 않게 소매 윗부분을 둥글게 줄인다.
          const cap = product ? 0.84 + 0.16 * shoulder
            : !armhole ? 0.72 + 0.28 * smooth(0, 0.12 * h, s) : short ? 0.76 + 0.24 * smooth(0, 0.07 * h, s) : 0.84 + 0.16 * shoulder;
          return (product ? straight : Math.max(cover, straight * slimArm)) * cap;
        },
        bunch: (s) => {
          const elbow = Math.exp(-(((s - elbowAt) / (0.032 * h)) ** 2));
          const cuff = long ? Math.exp(-(((s - sleeveEnd + 0.06 * h) / (0.035 * h)) ** 2)) : 0;
          // 상의 소매는 마디처럼 보이지 않게 주름을 옅게 잡는다.
          const soft = spec.quilt ? 0.4 : armhole ? 0.5 : 0.55;
          return product ? 0 : soft * crease * smooth(0.03 * h, 0.1 * h, s) * (0.0001 + 0.0026 * elbow + 0.0028 * cuff);
        },
      });
      if (armhole) {
        setInSleeve(tube, {
          sign, h, onBody, top: armhole.top, bottom: armpitY - 0.028 * h, zc: torso.zc, product,
          from: 0.01 * h, to: sleeveEnd, join: long ? Math.min(0.13 * h, sleeveEnd * 0.72) : sleeveEnd * 0.93,
        });
      } else {
        roundShoulder(tube, sign, Math.abs(onBody(sign > 0 ? 0 : SEG / 2, shoulderY - 0.006 * h, 0)[0]), shoulderY, h);
      }
      if (spec.quilt) quiltTube(tube.geometry, tube.rings, h, product);
      // 소매는 사진의 대표 원단 색으로 만든다.
      plain(tube.geometry);
      mesh(tube.geometry, material, group);
      const end = tube.rings[0];
      mesh(plain(cord(end, long && spec.rib ? 0.0042 : 0.0025)), trim, group);
      if (long && (spec.rib || spec.collar)) {
        const band = tube.rings.slice(0, 6).map((r) => grow(r, 0.0018));
        mesh(plain(surface(band)), trim, group);
        mesh(plain(cord(band[5], 0.001)), seam, group);
      } else if (!long) {
        mesh(plain(cord(grow(tube.rings[3], 0.0006), 0.0008)), seam, group);
      }
    }
  }

  const frontLine = (from, to, offset = 0, lift = 0.002) => Array.from({ length: 24 }, (_, i) => {
    const y = from + ((to - from) * i) / 23;
    const r = radiusAt(SEG / 4, y) + lift;
    return [offset, y, torso.zc + r];
  });
  if (!open && (spec.buttons || spec.zipper)) {
    const high = neckline(Math.PI / 2) - 0.008 * h;
    mesh(plain(cord(frontLine(hem + 0.004, high), spec.zipper ? 0.0024 : 0.0012, false)), seam, group);
    if (spec.zipper) {
      mesh(plain(cord(frontLine(hem + 0.004, high, 0.007), 0.0011, false)), seam, group);
      mesh(plain(cord(frontLine(hem + 0.004, high, -0.007), 0.0011, false)), seam, group);
    }
    if (spec.buttons) {
      if (spec.band) mesh(plain(cord(frontLine(hem + 0.004, high, 0.016), 0.001, false)), seam, group);
      const button = new THREE.MeshStandardMaterial({ color: photo.fabric.clone().multiplyScalar(0.3), roughness: 0.3 });
      const from = high - 0.018 * h;
      // 재킷은 여밈 시작점부터 아래로, 나머지는 목에서 아래로 단추를 단다.
      const span = spec.lapel ? 0.065 * h * (spec.buttons - 1)
        : Math.min(high - hem - 0.07 * h, spec.buttons < 4 ? 0.09 * h : 0.32 * h);
      for (let k = 0; k < spec.buttons; k++) {
        const y = from - (span * k) / (spec.buttons - 1);
        const size = spec.lapel ? 0.0105 : 0.0065;
        const m = mesh(new THREE.CylinderGeometry(size, size, 0.004, 18), button, group);
        m.rotation.x = Math.PI / 2;
        m.position.set(spec.band ? 0.008 : 0.012, y, torso.zc + radiusAt(SEG / 4, y) + 0.0035);
      }
    }
  }
  // 열어 입은 옷의 단추는 한쪽 앞단에 단다.
  if (open && spec.buttons) {
    const button = new THREE.MeshStandardMaterial({ color: photo.fabric.clone().multiplyScalar(0.3), roughness: 0.3 });
    const from = openTop - 0.025 * h;
    const span = Math.min(from - hem - 0.07 * h, 0.065 * h * (spec.buttons - 1));
    for (let k = 0; k < spec.buttons; k++) {
      const y = from - (span * k) / Math.max(1, spec.buttons - 1);
      const angle = Math.PI / 2 - gapAt(y) - 0.075;
      const [x, , z] = onBody((angle / (Math.PI * 2)) * SEG, y, 0.0045);
      const m = mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.004, 18), button, group);
      m.rotation.set(Math.PI / 2, 0, -(Math.PI / 2 - angle));
      m.position.set(x, y, z);
    }
  }
  if (spec.vee) {
    const from = open ? gapAt(veeY) : 0;
    const edge = [-1, 1].map((side) => Array.from({ length: 16 }, (_, i) => {
      const a = SEG / 4 + (side * (from + (i / 15) * (0.82 - from)) * SEG) / (Math.PI * 2);
      return onBody(a, neckline(angleOf(a)), 0.002);
    }));
    for (const points of edge) mesh(plain(cord(points, 0.007, false)), trim, group);
  }
  if (spec.lapel) {
    for (const side of [-1, 1]) {
      const { face, edge } = lapel(h, side, veeY, neckline, onBody, open ? gapAt(veeY) : 0);
      mesh(plain(face), trim, group);
      mesh(plain(cord(edge, 0.0024, false, 6)), seam, group);
    }
    // 라펠 윗끝에서 이어져 목 뒤를 두르는 접힌 깃. 목 옆 어깨 모서리를 덮는다.
    if (!product) {
      const { faces, edges } = collar(h, neckline, onBody, 1.05, false, (0.62 * SEG) / (Math.PI * 2));
      for (const g of faces) mesh(plain(g), trim, group);
      for (const points of edges) mesh(plain(cord(points, 0.0022, false, 6)), seam, group);
    }
  }
  if (spec.pockets && !tucked) {
    const y = hem + (spec.length > 1.4 ? 0.2 : 0.075) * h;
    for (const side of [-1, 1]) {
      if (spec.length > 1.4) {
        // 롱코트는 사진처럼 큼직한 패치 주머니의 네모난 윤곽을 그린다.
        const a0 = open ? 7 : 5;
        const a1 = a0 + 7;
        const y0 = hem + 0.15 * h;
        const y1 = hem + 0.285 * h;
        const steps = 6;
        const lerp = (p, q, i) => p + ((q - p) * i) / steps;
        const loop = [
          ...Array.from({ length: steps + 1 }, (_, i) => [lerp(a0, a1, i), y0]),
          ...Array.from({ length: steps }, (_, i) => [a1, lerp(y0, y1, i + 1)]),
          ...Array.from({ length: steps }, (_, i) => [lerp(a1, a0, i + 1), y1]),
          ...Array.from({ length: steps - 1 }, (_, i) => [a0, lerp(y1, y0, i + 1)]),
        ].map(([a, yy]) => onBody(SEG / 4 + side * a, yy, 0.0035));
        mesh(plain(cord(loop, 0.0016, true, 5)), seam, group);
        continue;
      }
      const flap = [0, 1, 2, 3, 4, 5, 6].map((k) => onBody(SEG / 4 + side * ((open ? 7 : 5) + k), y + k * 0.0012 * h, 0.0045));
      mesh(plain(cord(flap, 0.0028, false, 6)), seam, group);
    }
    if (spec.lapel) {
      const chest = [0, 1, 2, 3].map((k) => onBody(SEG / 4 + 7 + k, veeY + 0.012 * h, 0.004));
      mesh(plain(cord(chest, 0.0018, false, 6)), seam, group);
    }
  }
  if (spec.pouch && (!ctx.layers.covered || ctx.layers.openOver) && !tucked) {
    const low = hem + 0.075 * h;
    const patch = Array.from({ length: 14 }, (_, i) => {
      const t = i / 13;
      const y = low + t * 0.11 * h;
      const half = 8 - 3.5 * t;
      return Array.from({ length: 17 }, (__, k) => onBody(SEG / 4 + (k / 8 - 1) * half, y, 0.0055));
    });
    const m = loft(patch, false);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.pos.length).fill(0.97), 3));
    g.setIndex(m.index);
    g.computeVertexNormals();
    paint(g, adjust, (x, y) => [left + ((x - minX) / (maxX - minX)) * (right - left), (y - hem) / (topY - hem)]);
    mesh(g, material, group);
    const outline = [...patch.map((r) => r[0]), ...patch[13], ...patch.map((r) => r[r.length - 1]).reverse()];
    mesh(plain(cord(outline, 0.0013, false)), seam, group);
  }
  if (spec.collar) {
    // 겉옷 안에서는 깃을 작게 눕혀 겉옷 어깨 밖으로 삐져나오지 않게 한다.
    // 셔츠(밴드 깃)는 0.35배, 카라 티는 깃이 보이도록 0.7배
    const small = ctx.layers.covered ? (spec.band ? 0.35 : 0.7) : 1;
    const { faces, edges } = collar(h, neckline, onBody, small, Boolean(spec.band));
    for (const g of faces) mesh(plain(g), trim, group);
    for (const points of edges) mesh(plain(cord(points, 0.0017, false, 6)), seam, group);
  }
  if (spec.stand) {
    // 세운 깃은 위로 갈수록 목 쪽으로 오므라들어 목을 감싼다. (깔때기처럼 넓게 서지 않게)
    const hug = (k) => 1 - 0.09 * k;
    const band = [0, 1, 2, 3].map((k) => offsetRing(last, 0.004 - k * 0.0025)
      .map(([x, y, z], n, ring) => {
        // 열어 입으면 깃의 앞쪽 끝이 목을 조이지 않고 바깥으로 젖혀져 낮게 눕는다.
        const edge = open ? smooth(0, 1, 1 - Math.min(n, ring.length - 1 - n) / 9) : 0;
        const f = hug(k) + edge * k * 0.1;
        return [x * f, y + k * 0.012 * h * (spec.standLow || 1) * (1 - 0.6 * edge), torso.zc + (z - torso.zc) * f];
      }));
    mesh(plain(wrapUp(surface(band), band[0].length)), trim, group);
    mesh(plain(cord(band[3], 0.004, !open)), trim, group);
  }
  if (spec.hood && !ctx.layers.covered) {
    const up = ctx.hoodUp && ctx.head;
    const parts = up ? hoodUp(h, neckline, onBody, ctx.head) : hood(h, neckline, onBody, armhole ? 15 : 21);
    // 머리에 쓴 후드는 시보리가 아니라 몸판과 같은 원단이다. (테두리·끈만 시보리)
    // 내려놓은 후드와 목을 두른 부분도 몸판 원단으로 만든다. (시보리 무늬가 얼룩져 보이지 않게)
    const shell = up ? 1 : 2;
    parts.forEach((g, n) => mesh(plain(g), n < shell ? clothMaterial(photo, spec.fabric, 0.96) : trim, group));
  }

  const hide = (i) => {
    // (반팔 아래로 드러나는 팔은 가리지 않는다.)
    if (armhole && (!info.arm[i] || info.along[i] < sleeveEnd - 0.02)) {
      // 어깨선을 다듬은 상의는 어깨와 겨드랑이의 살이 비치지 않게 넓게 가린다.
      const x = Math.abs(body.verts[i * 3]);
      const y = body.verts[i * 3 + 1];
      if (y > armpitY - 0.05 * h && y < collarY + 0.02 * h && x > 0.05 * h
        && x < Math.abs(j.l.shoulder[0]) + 0.045 * h) return true;
    }
    if (info.arm[i]) return !sleeveless && info.along[i] < sleeveEnd - 0.02;
    const x = ctx.rest.verts[i * 3];
    const y = body.verts[i * 3 + 1];
    const angle = Math.atan2(body.verts[i * 3 + 2] - torso.zc, x);
    // 겉옷의 어깨 쪽으로는 몸이 비치지 않게 가린다.
    if (ctx.cat === 'outer' && Math.abs(body.verts[i * 3]) > 0.072 * h && y > armpitY && y < neckline(angle) - 0.022) return true;
    if (ctx.cat === 'outer' && Math.abs(body.verts[i * 3]) > 0.088 * h && y > armpitY && y < collarY + 0.02 * h) return true;
    // 벌어진 틈으로 비스듬히 들여다보이는 몸까지 남긴다.
    if (open && turnOf(angle) < gapAt(Math.min(y, openTop)) + (y < openTop ? 0.5 : 0.75)) return false;
    return y > hem + 0.015 && y < neckline(angle) - (sleeveless ? 0.04 : 0.018) * h;
  };
  return {
    hide,
    ease,
    longSleeve: spec.sleeve > 0.6,
    outline: radiusAround(rings.flat(), torso.zc, hem, collarY - 0.035 * h),
  };
}

// 링을 자기 중심에서 바깥으로 조금 키운다(기울어진 소매용).
function grow(ring, amount) {
  const c = [0, 1, 2].map((k) => ring.reduce((t, p) => t + p[k], 0) / ring.length);
  return ring.map((p) => {
    const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const l = Math.hypot(...d) || 1;
    return p.map((v, k) => v + (d[k] / l) * amount);
  });
}

// 소매 윗부분이 몸판의 어깨 끝에서 턱 없이 이어지도록 바깥쪽을 둥글게 눌러 넣는다.
// peak: 몸판의 어깨 끝 가로 위치(중심에서의 거리)
function roundShoulder({ geometry: g, rings }, sign, peak, shoulderY, h) {
  const reach = 0.1 * h;
  const lowY = shoulderY - reach;
  let wide = peak;
  for (const ring of rings) {
    for (const [x, y] of ring) if (Math.abs(y - lowY) < 0.02) wide = Math.max(wide, x * sign);
  }
  const p = g.attributes.position;
  rings.forEach((ring, i) => ring.forEach((q, j) => {
    const t = (shoulderY - q[1]) / reach;
    if (t >= 1) return;
    const limit = t > 0
      ? peak - 0.012 + (wide - peak + 0.012) * Math.sin((t * Math.PI) / 2) ** 1.4
      : peak - 0.012 + t * reach * 0.8;
    if (q[0] * sign <= limit) return;
    q[0] = sign * limit;
    p.setX(i * ring.length + j, q[0]);
  }));
  g.computeVertexNormals();
}

// 소매의 윗부분을 몸판의 진동둘레에서 시작해 팔을 따라 둥글게 이어지도록 다시 만든다.
// 몸판에 닿는 자리는 음영(법선)도 몸판과 맞춰 이음새가 보이지 않게 한다.
function setInSleeve({ geometry: g, rings }, { sign, h, onBody, top, bottom, zc, from, to, join, product }) {
  const last = rings.length - 1; // 0: 소맷부리, last: 어깨
  const start = clamp(Math.round(last * (1 - (join - from) / (to - from))), 1, last - 8);
  const count = last - start;
  const mid = (top + bottom) / 2;
  const half = (top - bottom) / 2;
  const base = sign > 0 ? 0 : SEG / 2;
  const deep = Math.abs(onBody(SEG / 4, mid, 0)[2] - zc) * 0.74;
  const sub = (a, b) => a.map((v, k) => v - b[k]);
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const seams = rings[start].map((end, j) => {
    // 소매의 바깥쪽은 진동의 위, 안쪽은 겨드랑이에 이어진다.
    const angle = angleOf(j);
    const y = mid + half * sign * Math.cos(angle);
    const depth = deep * Math.sin(angle);
    let a = base;
    for (let k = 0; k < 3; k++) {
      const p = onBody((a + SEG) % SEG, y, 0);
      const turn = Math.asin(clamp(depth / Math.hypot(p[0], p[2] - zc), -0.95, 0.95));
      a = base + (sign * turn * SEG) / (Math.PI * 2);
    }
    const at = onBody((a + SEG) % SEG, y, -0.0015);
    let normal = unit(cross(sub(onBody((a + 1 + SEG) % SEG, y, 0), onBody((a - 1 + SEG) % SEG, y, 0)),
      sub(onBody((a + SEG) % SEG, y + 0.012, 0), onBody((a + SEG) % SEG, y - 0.012, 0))));
    if (normal[0] * sign < 0) normal = normal.map((v) => -v);
    const arm = unit(sub(rings[start - 1][j], end));
    const upper = Math.max(0, sign * Math.cos(angle));
    const length = Math.hypot(...sub(end, at));
    // 어깨 위쪽은 어깨선의 기울기를 이어받아 둥글게 팔로 내려간다.
    // 반팔은 진동에서 소맷부리까지 거의 곧게 이어야 둥글게 부풀지 않는다.
    const short = product || to < 0.3;
    const straight = unit(sub(end, at));
    const leave = unit(short
      ? [straight[0] + sign * (product ? 0.12 : 0.3) * upper, straight[1], straight[2]]
      : [arm[0] + sign * 0.75 * upper, arm[1], arm[2]]);
    const arrive = short ? unit(straight.map((v, k) => v + arm[k])) : arm;
    return {
      points: [at, at.map((v, k) => v + leave[k] * length * 0.36), end.map((v, k) => v - arrive[k] * length * 0.36), end],
      normal,
      // 겨드랑이 쪽은 면이 접히므로 음영을 맞추지 않는다.
      blend: clamp(sign * Math.cos(angle) * 2 + 0.4, 0, 1),
    };
  });
  const p = g.attributes.position;
  for (let i = start + 1; i <= last; i++) {
    const t = 1 - (i - start) / count; // 0: 진동, 1: 팔
    const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    seams.forEach(({ points }, j) => {
      const q = [0, 1, 2].map((k) => points.reduce((sum, pt, n) => sum + pt[k] * w[n], 0));
      rings[i][j] = q;
      p.setXYZ(i * SEG + j, ...q);
    });
  }
  g.computeVertexNormals();
  const normals = g.attributes.normal;
  for (let i = last; i > last - 9; i--) {
    const near = 1 - (last - i) / 9;
    seams.forEach(({ normal, blend }, j) => {
      const keep = 1 - near * blend;
      const k = i * SEG + j;
      const own = [normals.getX(k), normals.getY(k), normals.getZ(k)];
      normals.setXYZ(k, ...unit(own.map((v, n) => v * keep + normal[n] * (1 - keep))));
    });
  }
}

function quiltTube(g, rings, h, product = false) {
  const p = g.attributes.position;
  const centers = rings.map((r) => [0, 1, 2].map((k) => r.reduce((t, q) => t + q[k], 0) / r.length));
  let along = 0;
  rings.forEach((ring, i) => {
    if (i) along += Math.hypot(...[0, 1, 2].map((k) => centers[i][k] - centers[i - 1][k]));
    if (product) {
      // 상품 사진은 누빔을 모양 대신 밝기로만 나타낸다.
      const cell = Math.abs(Math.sin((along / (0.055 * h)) * Math.PI)) ** 0.45;
      const tone = g.attributes.color;
      ring.forEach((_, j) => tone.setXYZ(i * ring.length + j, ...Array(3).fill(0.62 + 0.45 * cell)));
      return;
    }
    const puff = 0.009 * (Math.abs(Math.sin((along / (0.055 * h)) * Math.PI)) ** 0.45 - 0.65);
    grow(ring, puff).forEach((q, j) => p.setXYZ(i * ring.length + j, ...q));
  });
  g.computeVertexNormals();
}

// 격자 점들로 면을 만든다.
function sheet(rows) {
  const m = loft(rows, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.pos.length).fill(1), 3));
  g.setIndex(m.index);
  g.computeVertexNormals();
  return g;
}

// 여밈선을 따라 바깥으로 젖혀진 라펠. 위쪽에 새김(notch)이 있다.
function lapel(h, side, veeY, neckline, onBody, from = 0) {
  const STEPS = 22;
  const COLS = 5;
  const edge = [];
  const rows = Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = i / STEPS;
    // 라펠 윗끝은 목 옆에서 몸판에 납작하게 붙어, 어깨 위로 뿔처럼 서지 않게 한다.
    const turn = from + t * (0.76 - from);
    const a = SEG / 4 + (side * turn * SEG) / (Math.PI * 2);
    const y = neckline(angleOf(a));
    let width = 0.3 + 5.4 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.5);
    if (t > 0.72) width *= t < 0.8 ? 0.62 : Math.max(0.05, 1 - (t - 0.8) * 4.6);
    const flat = 1 - 0.75 * smooth(0.55, 1, t);
    const row = Array.from({ length: COLS }, (__, k) => {
      const q = k / (COLS - 1);
      const fold = (0.005 + 0.008 * Math.sin(Math.PI * Math.min(1, q * 0.9 + 0.1))) * flat;
      return onBody(a + side * width * q, y - q * 0.006 * h * (1 - t), fold);
    });
    edge.push(row[COLS - 1]);
    return side > 0 ? row : row.slice().reverse();
  });
  return { face: sheet(rows), edge };
}

// 접어 내린 옷깃: 목선에서 세웠다가 몸판 위로 눕히며, 앞쪽 끝은 뾰족하다.
// start: 앞 중심에서 깃이 시작하는 각도 칸 (라펠이 있는 옷은 라펠이 끝나는 자리부터)
function collar(h, neckline, onBody, small = 1, pointed = false, start = 0.8) {
  const faces = [];
  const edges = [];
  for (const side of [-1, 1]) {
    const rows = [0, 1, 2, 3, 4].map((r) => Array.from({ length: 22 }, (_, n) => {
      const turn = n / 21; // 0: 앞 중심, 1: 뒤 중심
      const a = SEG / 4 + side * (start + turn * (SEG / 2 - start));
      const t = r / 4;
      // 셔츠 깃: 뒤·옆은 좁게 서 있고, 앞 끝만 뾰족하게 내려온다.
      const tip = pointed
        ? Math.max(0, 1 - Math.abs(turn - 0.09) / 0.09) ** 0.8
        : Math.max(0, 1 - Math.abs(turn - 0.1) / 0.2);
      const drop = h * (pointed ? 0.006 + 0.034 * tip : 0.017 + 0.03 * tip) * small;
      const stand = (pointed ? 0.015 : 0.011) * h * small;
      const y = neckline(angleOf(a)) + (r === 0 ? 0 : stand * Math.sin(Math.PI * Math.min(1, t * 1.5))) - drop * t * t;
      return onBody(a, y, r === 0 ? 0.003 : (0.006 + 0.005 * Math.sin(Math.PI * t)) * small);
    }));
    faces.push(sheet(side > 0 ? rows : rows.map((row) => row.slice().reverse())));
    edges.push([...rows.map((row) => row[0]), ...rows[4]]);
  }
  return { faces, edges };
}

// 등 뒤로 늘어진 후드와 앞의 끈. onBody로 몸판 바깥에 놓는다.
function hood(h, neckline, onBody, width) {
  const back = (SEG * 3) / 4;
  const rows = Array.from({ length: 16 }, (_, i) => {
    const t = i / 15; // 0: 목선, 1: 후드 끝
    return Array.from({ length: 41 }, (__, n) => {
      const q = n / 20 - 1; // -1 ~ 1
      const side = Math.sqrt(Math.max(0, 1 - q * q));
      {
        // 물방울처럼 한 점에 매달리지 않게, 어깨 너비로 넓고 납작하게 늘어뜨린다.
        const spread = width * 1.2 * (1 - 0.34 * t * t);
        const a = back + q * spread;
        const y = neckline(angleOf(a)) - 0.005 * h - t * h * (0.02 + 0.085 * side ** 0.7);
        const puff = Math.sin(Math.PI * t) ** 0.8 * side ** 0.7;
        return onBody(a, y, 0.004 + 0.02 * puff);
      }
    });
  });
  const m = loft(rows.slice().reverse(), false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.pos.length).fill(0.94), 3));
  g.setIndex(m.index);
  g.computeVertexNormals();
  const strings = [-1, 1].map((s) => cord([0, 1, 2, 3].map((k) => {
    const a = SEG / 4 + s * (3 + k * 0.25);
    return onBody(a, neckline(angleOf(a)) - k * 0.04 * h, 0.007);
  }), 0.0028, false));
  {
    // 내려놓은 후드가 목을 두르며 도톰하게 말려 있는 부분. 앞의 끈 자리에서 가늘게 끝난다.
    const N = 64;
    const from = SEG / 4 + 3.1;
    const roll = Array.from({ length: N + 1 }, (_, n) => {
      const a = from + (n / N) * (SEG - 6.2);
      const thick = 0.3 + 0.7 * Math.sin((Math.PI * n) / N) ** 0.6;
      return Array.from({ length: 9 }, (__, k) => {
        const u = k / 8;
        const arch = Math.sin(Math.PI * u);
        return onBody(a, neckline(angleOf(a)) + thick * h * (0.013 * arch - 0.022 * u), 0.003 + thick * 0.022 * arch);
      });
    });
    const band = sheet(roll);
    band.attributes.color.array.fill(0.94);
    return [g, band, cord(rows[15], 0.0032, false), ...strings];
  }
}

// 머리에 쓴 후드: 목선에서 올라와 머리를 감싸고, 얼굴 쪽은 열려 있다.
function hoodUp(h, neckline, onBody, head) {
  const LOW = 8; // 목선 → 턱 높이
  const HIGH = 24; // 턱 높이 → 정수리 위
  const COLS = 49;
  const rise = 0.04;
  const yA = head.chin + 0.08 * (head.top - head.chin);
  const toIndex = (a) => ((a / (Math.PI * 2)) * SEG + SEG * 2) % SEG;
  // 머리에서 띄운 거리: 옆과 뒤는 천이 남아 넉넉하고, 얼굴 둘레는 조금 붙는다.
  const padAt = (a) => 0.026 + 0.014 * Math.max(0, -Math.sin(a)) + 0.006 * Math.cos(a) ** 2;
  // 얼굴 쪽 열린 너비(라디안의 절반): 턱 아래는 좁고, 눈 높이에서 가장 넓고,
  // 이마 높이(FACE_TOP)에서 둥글게 닫혀 이마를 덮는다.
  const FACE_TOP = 0.56;
  const open = (u) => {
    if (u < 0.3) return 0.5 + 0.6 * Math.sin((Math.PI / 2) * (u / 0.3));
    const t = (u - 0.3) / (FACE_TOP - 0.3);
    return t >= 1 ? 0 : 1.1 * Math.sqrt(1 - t * t);
  };
  const angle = (q, d) => Math.PI / 2 + d + q * (Math.PI * 2 - 2 * d);
  const crownAt = (a, u) => {
    // 이마 앞은 천이 이마에 가깝게 얹힌다. (챙처럼 떠 있지 않게)
    const pad = padAt(a) - 0.014 * Math.max(0, Math.sin(a)) ** 2 * smooth(0.3, FACE_TOP, u);
    const y = yA + (head.top + rise - yA) * u;
    const follow = Math.min(y, yA + (head.top - 0.012 - yA) * u);
    const [x, , z] = head.point(a, follow, pad);
    // 둥글게 오므리는 기준은 턱(앞으로 나온 턱선)이 아니라 머리 가운데 높이로 잡는다.
    // (턱 깊이를 쓰면 후드 앞 윗부분이 챙처럼 얼굴 앞으로 튀어나온다.)
    const base = head.point(a, Math.max(yA, head.chin + 0.5 * (head.top - head.chin)), pad);
    const dome = Math.sqrt(Math.max(0, 1 - u ** 1.8));
    const px = Math.sign(x) * Math.max(Math.abs(x) * Math.min(1, dome * 1.2), Math.abs(base[0]) * dome);
    const dz = (z - head.cz) * Math.min(1, dome * 1.2);
    const cz = (base[2] - head.cz) * dome;
    // 뒤통수 쪽은 천이 남아 둥글게 부풀고, 이마 위는 챙처럼 살짝 앞으로 나온다.
    const back = Math.max(0, -Math.sin(a)) * Math.sin(Math.PI * Math.min(1, u * 1.05)) * 0.016;
    // 얼굴 구멍 윗선(이마 위)은 챙처럼 앞으로 조금 나와 이마를 덮는다.
    const brow = Math.max(0, Math.sin(a)) ** 2 * smooth(0.45, FACE_TOP, u) * (1 - smooth(0.75, 0.95, u)) * 0.01;
    return [px * (1 + back * 3), y, head.cz + (Math.abs(dz) > Math.abs(cz) ? dz : cz) - back + brow];
  };
  const rows = [];
  for (let i = 0; i <= LOW; i++) {
    const s = i / LOW;
    const d = open(0);
    rows.push(Array.from({ length: COLS }, (_, k) => {
      const a = angle(k / (COLS - 1), d);
      // 후드는 옷의 목선(박음선)에서 시작해 옷깃 끝을 덮고, 곧바로 목 쪽으로 모여 올라간다.
      // (옷깃 끝이 후드 밖으로 튀어나오지도, 어깨로 망토처럼 퍼지지도 않게)
      // 밑단은 옷 표면에 거의 붙여, 가장자리가 턱처럼 보이지 않게 한다.
      const seam = onBody(toIndex(a), neckline(a) - 0.002 * h, 0.0015);
      const neck = [seam[0] * 0.9, seam[1], head.cz + (seam[2] - head.cz) * 0.93];
      const up = crownAt(a, 0);
      const y = seam[1] + (up[1] - seam[1]) * s;
      const mixTo = (p, q, t) => [p[0] + (q[0] - p[0]) * t, y, p[2] + (q[2] - p[2]) * t];
      const tight = smooth(0, 0.3, s);
      const rise = smooth(0.2, 1, s);
      const r = mixTo(mixTo(seam, neck, tight), up, rise);
      // 목 둘레는 천이 살짝 부풀어 목을 감싼다.
      const puff = Math.sin(Math.PI * s) * 0.009;
      const len = Math.hypot(r[0], r[2] - head.cz) || 1;
      return [r[0] + (r[0] / len) * puff, r[1], r[2] + ((r[2] - head.cz) / len) * puff];
    }));
  }
  for (let i = 1; i <= HIGH; i++) {
    const u = i / HIGH;
    const d = open(u);
    rows.push(Array.from({ length: COLS }, (_, k) => crownAt(angle(k / (COLS - 1), d), u)));
  }
  // 목 부분과 머리 부분이 만나는 턱 높이에서 꺾이지 않도록 세로로 부드럽게 다듬는다.
  // (맨 아래 목선과 정수리 쪽은 그대로 둔다.)
  const last = LOW + Math.round(HIGH * 0.45);
  for (let pass = 0; pass < 70; pass++) {
    for (let i = 1; i < last; i++) {
      for (let k = 0; k < COLS; k++) {
        const [a, b, c] = [rows[i - 1][k], rows[i][k], rows[i + 1][k]];
        rows[i][k] = b.map((v, n) => (n === 1 ? v : v * 0.5 + (a[n] + c[n]) * 0.25));
      }
    }
  }
  const g = sheet(rows);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.94), 3));
  // 얼굴 둘레 테두리(턱 아래부터 머리 위까지)와 턱 아래에서 늘어진 끈
  // 얼굴 구멍이 닫히는 이마 높이까지만 테두리를 두른다.
  const closeRow = LOW + Math.ceil(HIGH * FACE_TOP);
  const face = rows.slice(LOW - 2, closeRow);
  const peak = rows[closeRow][0];
  const rim = [...face.map((r) => r[0]), peak, ...face.map((r) => r[COLS - 1]).reverse()];
  const strings = [0, COLS - 1].map((k) => {
    const [x, y, z] = rows[LOW][k];
    return cord([0, 1, 2, 3].map((n) => [x * (1 - n * 0.08), y - n * 0.032 * h, z + 0.006 + n * 0.003]), 0.0026, false);
  });
  return [g, cord(rim, 0.0045, false), ...strings];
}

// ───────── 하의 ─────────
function waistAndHem(body, endRatio, diff, adjust) {
  const j = body.joints;
  const waist = j.waist[1] + 0.005 * body.height;
  const ankle = j.l.ankle[1] + 0.008 * body.height;
  const ratio = clamp(endRatio * adjust.length * clamp(1 + diff * 0.025, 0.92, 1.1), 0.2, 1.03);
  return { waist, hem: waist - (waist - ankle) * ratio };
}

// 카고 주머니: 중심 방향(바깥 옆에서 앞쪽으로 조금)과 반폭(라디안)
const CARGO = { turn: 0.72, half: 0.4 };
const cargoAngle = (sign) => (sign > 0 ? CARGO.turn : Math.PI - CARGO.turn);

function makePants(ctx) {
  const { body, info, spec, diff, adjust, photo, group } = ctx;
  const h = body.height;
  const j = body.joints;
  const ease = Math.max(0.005, spec.ease + diff * 0.003 + adjust.loose * 0.008);
  const loose = 1 + diff * 0.045 + adjust.loose * 0.14;
  // 넉넉한 바지가 누빔처럼 울퉁불퉁해 보이지 않게 주름을 얕게 한다.
  const crease = wrinkleOf(spec.fabric) * (1 + 0.35 * Math.max(0, adjust.loose)) * 0.45;
  const { waist, hem } = waistAndHem(body, spec.end, diff, adjust);
  const crotch = j.pelvis[1] - 0.075 * h;
  const zc = j.pelvis[2];
  const material = clothMaterial(photo, spec.fabric);
  const trim = clothMaterial(photo, spec.cuffRib ? 'rib' : spec.fabric, 0.88);
  const stitch = spec.stitch
    ? new THREE.MeshStandardMaterial({ color: spec.stitch, roughness: 0.7 })
    : clothMaterial(photo, spec.fabric, 0.6);
  const addStitch = (points, radius = 0.0009, closed = false) => {
    const g = cord(points, radius, closed, 5);
    mesh(spec.stitch ? g : plain(g), stitch, group);
  };

  // 카고 주머니의 높이(가랑이 아래 허벅지)
  const cargoTop = crotch - 0.035 * h;
  const cargoBottom = crotch - 0.16 * h;

  // 다리 한쪽씩 허리부터 밑단까지 하나의 통으로 만들면 가운데에서 맞닿아 앞·뒤 중심선이 된다.
  const parts = [];
  for (const [key, sign] of [['l', 1], ['r', -1]]) {
    const knee = j[key].knee;
    const ankle = j[key].ankle;
    const hip = [sign * Math.abs(knee[0]) * 0.9, crotch, zc];
    const ROWS = 100;
    const step = (waist - hem) / (ROWS - 1);
    const axis = (y) => {
      if (y >= crotch) {
        const t = smooth(crotch, crotch + 0.06 * h, y);
        return [hip[0] * (1 - t) + sign * 0.038 * h * t, zc];
      }
      const [a, b] = y > knee[1] ? [hip, knee] : [knee, ankle];
      const t = clamp((a[1] - y) / (a[1] - b[1]), 0, 1.2);
      return [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t];
    };
    const slices = Array.from({ length: ROWS }, () => []);
    for (let i = 0; i < body.verts.length / 3; i++) {
      if (info.arm[i]) continue;
      const x = body.verts[i * 3];
      const y = body.verts[i * 3 + 1];
      if (ctx.rest.verts[i * 3] * sign < -0.004) continue;
      const band = Math.max(step, 0.012);
      const lo = Math.max(0, Math.ceil((y - band - hem) / step));
      const hi = Math.min(ROWS - 1, Math.floor((y + band - hem) / step));
      for (let r = lo; r <= hi; r++) {
        const [cx, cz] = axis(hem + step * r);
        slices[r].push(x - cx, body.verts[i * 3 + 2] - cz);
      }
    }
    const grid = slices.map((s, r) => {
      const y = hem + step * r;
      const radii = hullRadii(s);
      const t = clamp((crotch - y) / (crotch - j.l.ankle[1]), 0, 1);
      // curve: 무릎 근처가 둥글게 부푸는 정도(키 대비)
      const bulge = spec.curve ? spec.curve * Math.sin(Math.PI * clamp(t / 0.95, 0, 1)) ** 1.5 : 0;
      const want = (spec.leg[0] + (spec.leg[1] - spec.leg[0]) * smooth(0.05, 0.85, t) + bulge) * h * loose;
      const below = 1 - smooth(crotch - 0.05 * h, crotch + 0.015 * h, y);
      // 와이드·오버핏의 여유는 다리에만 주고, 허리는 몸에 맞게 둔다.
      const waistEase = ease - Math.max(0, adjust.loose) * 0.008 * smooth(crotch, crotch + 0.08 * h, y);
      return Float64Array.from(radii, (v) => {
        const fitted = v + waistEase;
        return fitted + (Math.max(v + ease * 0.6, want) - fitted) * below;
      });
    });
    for (let a = 0; a < SEG; a++) {
      const column = grid.map((r) => r[a]);
      taut(column);
      column.forEach((v, r) => { grid[r][a] = v; });
    }
    blur(grid, 7, 5);

    const rings = [];
    const shades = [];
    for (let r = 0; r < ROWS; r++) {
      const y = hem + step * r;
      const [cx, cz] = axis(y);
      const ring = [];
      const shade = [];
      for (let a = 0; a < SEG; a++) {
        const angle = angleOf(a);
        const kneeFold = Math.exp(-(((y - knee[1]) / (0.045 * h)) ** 2));
        const ankleFold = spec.end > 0.9 ? 1 - smooth(hem, hem + 0.11 * h, y) : 0;
        const hipFold = Math.exp(-(((y - crotch - 0.005 * h) / (0.035 * h)) ** 2));
        const wrinkle = crease * (0.0009 * folds(angle, y * 2, sign)
          + 0.0011 * kneeFold * folds(angle * 0.4, y * 5, sign * 3) // 무릎 가로 주름이 마디처럼 보이지 않게 옅게
          + 0.002 * ankleFold * folds(angle * 0.5, y * 5.5, sign * 5)
          + 0.002 * hipFold * folds(angle * 1.3, y * 3, 2));
        let radius = grid[r][a] + wrinkle;
        if (spec.crease && y < crotch) radius += 0.004 * Math.max(0, Math.abs(Math.sin(angle)) - 0.93) / 0.07;
        if (spec.cuffRib) radius -= 0.004 * (1 - smooth(hem + 0.02 * h, hem + 0.05 * h, y));
        // 카고 주머니: 허벅지 바깥 옆(조금 앞쪽)에 두툼하게 덧붙인다.
        if (spec.cargo) {
          const toward = Math.cos(angle - cargoAngle(sign));
          const across = smooth(Math.cos(CARGO.half + 0.06), Math.cos(CARGO.half - 0.04), toward);
          const along = smooth(cargoBottom - 0.008 * h, cargoBottom, y) * (1 - smooth(cargoTop, cargoTop + 0.006 * h, y));
          radius += 0.0055 * across * along;
        }
        let x = cx + Math.cos(angle) * radius;
        // 가랑이 아래에서는 두 다리 사이를 띄운다.
        const apart = 0.0006 + 0.007 * (1 - smooth(crotch - 0.07 * h, crotch - 0.005 * h, y));
        if (x * sign < apart) x = apart * sign;
        ring.push([x, y, cz + Math.sin(angle) * radius]);
        const seamShade = Math.abs(x) < 0.006 && y > crotch ? 0.9 : 1;
        shade.push(clamp(0.98 + wrinkle * 8, 0.92, 1.04) * seamShade);
      }
      rings.push(ring);
      shades.push(shade);
    }
    parts.push({ geometry: surface(rings, shades), rings, sign });
  }

  // 사진은 바지 전체의 정면 외곽에 맞춘다.
  const box = new THREE.Box3();
  for (const { geometry } of parts) { geometry.computeBoundingBox(); box.union(geometry.boundingBox); }
  for (const { geometry, rings, sign } of parts) {
    paint(geometry, adjust, (x, y) => [
      (x - box.min.x) / (box.max.x - box.min.x),
      (y - box.min.y) / (box.max.y - box.min.y),
    ]);
    mesh(geometry, material, group);
    const n = rings.length;
    mesh(plain(cord(rings[0], spec.cuffRib ? 0.0055 : 0.0028)), trim, group);
    if (spec.cuffRib) mesh(plain(surface(rings.slice(0, 6).map((r) => grow(r, 0.0018)))), trim, group);
    else addStitch(grow(rings[2], 0.0007), 0.0008, true);
    // 허리 밴드
    const band = rings.slice(n - 7).map((r) => r.map(([x, y, z]) => [x, y, z]));
    mesh(plain(cord(rings[n - 1], 0.0035)), trim, group);
    addStitch(grow(band[0], 0.0007), 0.0008, true);
    const outer = sign > 0 ? 0 : SEG / 2;
    addStitch(rings.map((r) => [r[outer][0] + sign * 0.0008, r[outer][1], r[outer][2]]));
    if (spec.cargo) {
      // 주머니 테두리, 덮개 아랫선, 가운데 주름선을 박음질로 그린다.
      const rowOf = (y) => clamp(Math.round(((y - hem) / (waist - hem)) * (n - 1)), 0, n - 1);
      const center = (cargoAngle(sign) / (Math.PI * 2)) * SEG;
      const span = (CARGO.half / (Math.PI * 2)) * SEG;
      const at = (a, y) => grow(rings[rowOf(y)], 0.0014)[(Math.round(a) + SEG) % SEG];
      const top = cargoTop;
      const bottom = cargoBottom + 0.004 * h;
      const flap = top - 0.032 * h;
      const across = (y) => Array.from({ length: 9 }, (_, k) => at(center - span + (2 * span * k) / 8, y));
      const down = (a) => Array.from({ length: 12 }, (_, k) => at(a, top - ((top - bottom) * k) / 11));
      addStitch(across(top), 0.001);
      addStitch(across(flap), 0.0012);
      addStitch(across(bottom), 0.001);
      addStitch(down(center - span), 0.001);
      addStitch(down(center + span), 0.001);
      const snap = mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 14),
        new THREE.MeshStandardMaterial({ color: 0x4a4636, metalness: 0.5, roughness: 0.45 }), group);
      const p = at(center, flap + 0.008 * h);
      const out = [Math.cos(cargoAngle(sign)), 0, Math.sin(cargoAngle(sign))];
      snap.position.set(p[0] + out[0] * 0.002, p[1], p[2] + out[2] * 0.002);
      snap.lookAt(p[0] + out[0], p[1], p[2] + out[2]);
      snap.rotateX(Math.PI / 2);
    }
    if (spec.pockets) {
      const front = sign > 0 ? [[3, n - 8], [5, n - 12], [8, n - 16], [12, n - 18]]
        : [[SEG / 2 - 3, n - 8], [SEG / 2 - 5, n - 12], [SEG / 2 - 8, n - 16], [SEG / 2 - 12, n - 18]];
      addStitch(front.map(([a, r]) => grow(rings[r], 0.0016)[a]), 0.0011);
      const center = (SEG * 3) / 4 + sign * 9;
      const pocket = [[-6, n - 17], [6, n - 17], [6, n - 28], [0, n - 32], [-6, n - 28], [-6, n - 17]];
      addStitch(pocket.map(([a, r]) => grow(rings[r], 0.0016)[(center + a + SEG) % SEG]), 0.001);
    }
  }
  if (spec.pockets) {
    const zFront = (r) => Math.max(...parts[0].rings[r].map((p) => p[2]).filter(Boolean));
    const n = parts[0].rings.length;
    const fly = Array.from({ length: 12 }, (_, i) => {
      const r = n - 8 - Math.round(i * 1.6);
      const point = parts[0].rings[r].reduce((best, p) =>
        (Math.abs(p[0] - 0.014) < 0.008 && p[2] > best[2] ? p : best), [0.014, parts[0].rings[r][0][1], -1]);
      return [0.014 * (1 - smooth(8, 11, i)), point[1], (point[2] > -1 ? point[2] : zFront(r)) + 0.0015];
    });
    addStitch(fly);
    const button = mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.004, 16),
      new THREE.MeshStandardMaterial({ color: 0x9a8a68, metalness: 0.7, roughness: 0.35 }), group);
    button.rotation.x = Math.PI / 2;
    button.position.set(0.004, waist - 0.013 * h, fly[0][2] + 0.002);
  }

  // 겉옷이 바지 바깥에 놓이도록 허리 부근의 외곽을 알려 준다.
  const outline = radiusAround(parts.flatMap((p) => p.rings.flat()), zc, hem, waist);
  const hide = (i) => !info.arm[i] && body.verts[i * 3 + 1] < waist - 0.015 && body.verts[i * 3 + 1] > hem + 0.015;
  return { hide, outline, coversAnkle: spec.end > 0.9 };
}

// 점들을 둘러싼 높이별 반지름 함수
function radiusAround(points, zc, fromY, toY) {
  const ROWS = 24;
  const step = (toY - fromY) / ROWS;
  const slices = Array.from({ length: ROWS + 1 }, () => []);
  for (const [x, y, z] of points) slices[clamp(Math.round((y - fromY) / step), 0, ROWS)].push(x, z - zc);
  const radii = slices.map((s) => hullRadii(s));
  blur(radii, 2, 2);
  const grid = { grid: radii, fromY, step, rows: ROWS + 1 };
  return {
    zc,
    radiusAt(angle, y) {
      if (y < fromY - 0.02 || y > toY + 0.025) return 0;
      const a = ((angle / (Math.PI * 2)) * SEG + SEG * 2) % SEG;
      const i = Math.floor(a);
      return sampleGrid(grid, i, y) * (1 - a + i) + sampleGrid(grid, (i + 1) % SEG, y) * (a - i);
    },
  };
}

function makeSkirt(ctx) {
  const { body, info, spec, diff, adjust, photo, group } = ctx;
  const h = body.height;
  const { waist, hem } = waistAndHem(body, spec.end, diff, adjust);
  const ease = Math.max(0.005, 0.009 + diff * 0.003 + adjust.loose * 0.008);
  const flare = Math.max(0.02, spec.flare + adjust.loose * 0.1);
  const ROWS = 60;
  const torso = torsoGrid(body, info, hem, waist, ROWS, false);
  // 엉덩이에서 아래로 퍼지며 떨어진다.
  for (let r = ROWS - 2; r >= 0; r--) {
    for (let a = 0; a < SEG; a++) {
      torso.grid[r][a] = Math.max(torso.grid[r][a], torso.grid[r + 1][a] + torso.step * flare);
    }
  }
  blur(torso.grid, 5, 7);
  const rings = [];
  const shades = [];
  for (let r = 0; r < ROWS; r++) {
    const y = hem + torso.step * r;
    const fall = 1 - r / (ROWS - 1);
    const ring = [];
    const shade = [];
    for (let a = 0; a < SEG; a++) {
      const angle = angleOf(a);
      const pleat = 0.011 * fall ** 1.4 * (Math.sin(angle * 11) + 0.35 * Math.sin(angle * 5 + 1));
      const radius = torso.grid[r][a] + ease + pleat;
      ring.push([Math.cos(angle) * radius, y, torso.zc + Math.sin(angle) * radius]);
      shade.push(clamp(0.97 + pleat * 11, 0.82, 1.07));
    }
    rings.push(ring);
    shades.push(shade);
  }
  const g = surface(rings, shades);
  g.computeBoundingBox();
  const box = g.boundingBox;
  paint(g, adjust, (x, y) => [(x - box.min.x) / (box.max.x - box.min.x), (y - hem) / (waist - hem)]);
  mesh(g, clothMaterial(photo, spec.fabric), group);
  const trim = clothMaterial(photo, spec.fabric, 0.82);
  mesh(plain(cord(rings[0], 0.0025)), trim, group);
  mesh(plain(cord(rings[ROWS - 1], 0.004)), trim, group);
  mesh(plain(cord(offsetRing(rings[ROWS - 5], 0.0006), 0.0009)), trim, group);
  const hide = (i) => !info.arm[i] && body.verts[i * 3 + 1] < waist - 0.015 && body.verts[i * 3 + 1] > hem + 0.03;
  return { hide, outline: radiusAround(rings.flat(), torso.zc, hem, waist) };
}

function geometry(pos, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ───────── 신발 ─────────
function makeShoe(body, spec, key, photo, adjust, size, product = false) {
  const { verts } = body;
  const j = body.joints[key];
  const sign = key === 'l' ? 1 : -1;
  const dir = new THREE.Vector2(j.toe[0] - j.ankle[0], j.toe[2] - j.ankle[2]).normalize();
  const toUV = (x, z) => {
    const dx = x - j.ankle[0];
    const dz = z - j.ankle[2];
    return [dx * dir.x + dz * dir.y, dx * dir.y - dz * dir.x];
  };
  const points = [];
  for (let i = 0; i < verts.length / 3; i++) {
    if (verts[i * 3 + 1] > j.ankle[1] + 0.01 || verts[i * 3] * sign <= 0) continue;
    const [u, w] = toUV(verts[i * 3], verts[i * 3 + 2]);
    points.push([u, w, verts[i * 3 + 1]]);
  }
  const u0 = Math.min(...points.map((p) => p[0])) - spec.pad;
  const u1 = Math.max(...points.map((p) => p[0])) + spec.pad + size;
  const SLICES = 44;
  // 앞코와 뒤꿈치의 곡선이 매끈하도록 양 끝을 촘촘하게 나눈다.
  const cuts = Array.from({ length: SLICES + 1 }, (_, s) => {
    const even = s / SLICES;
    const t = even * 0.35 + ((1 - Math.cos(Math.PI * even)) / 2) * 0.65;
    const u = u0 + (u1 - u0) * t;
    const near = points.filter((p) => Math.abs(p[0] - u) < (u1 - u0) * 0.05);
    const ws = near.map((p) => p[1]);
    return {
      t, u,
      lo: near.length ? Math.min(...ws) : null,
      hi: near.length ? Math.max(...ws) : null,
      foot: near.length ? Math.max(...near.map((p) => p[2])) : 0.025,
    };
  });
  const valid = cuts.filter((c) => c.lo !== null);
  for (const c of cuts) {
    if (c.lo !== null) continue;
    const n = valid.reduce((a, b) => (Math.abs(b.t - c.t) < Math.abs(a.t - c.t) ? b : a));
    c.lo = n.lo; c.hi = n.hi;
  }
  // 옆 칸과 평균해 매끈하게
  for (let k = 0; k < (product ? 5 : 3); k++) {
    for (const prop of ['lo', 'hi', 'foot']) {
      const v = cuts.map((c) => c[prop]);
      for (let i = 1; i < SLICES; i++) cuts[i][prop] = (v[i - 1] + v[i] * 2 + v[i + 1]) / 4;
    }
  }

  const world = (u, w, y) => [j.ankle[0] + u * dir.x + w * dir.y, y, j.ankle[2] + u * dir.y - w * dir.x];
  const RING = 36;
  // 앞코와 뒤꿈치는 반원처럼 둥글게 닫는다.
  const roundAt = (t) => {
    const heel = t < 0.17 ? Math.sqrt(Math.max(0, 1 - ((0.17 - t) / 0.17) ** 2)) : 1;
    // 운동화 앞코는 더 일찍부터 둥글게 좁아진다.
    const toe = spec.court || spec.runner
      ? (t > 0.6 ? Math.max(0, 1 - ((t - 0.6) / 0.4) ** 2.4) ** 0.55 : 1)
      : (t > 0.66 ? Math.max(0, 1 - ((t - 0.66) / 0.34) ** 2.1) ** 0.62 : 1);
    return Math.max(0.05, Math.min(heel, toe));
  };
  const outline = (c, pad) => {
    const round = roundAt(c.t);
    return { mid: (c.lo + c.hi) / 2, half: ((c.hi - c.lo) / 2 + pad) * round, round };
  };
  // 앞코는 바닥에서 살짝 들린다.
  const spring = (t) => (spec.straps ? 0 : 0.01 * smooth(0.7, 1, t) ** 2);
  // 윗선: 뒤꿈치에서 발목 구멍까지 높고, 발등을 따라 낮아져 앞코에서 둥글게 닫힌다.
  const collarTop = spec.collar + 0.02;
  let ceiling = Infinity;
  const sneaker = spec.court || spec.runner;
  const tops = cuts.map((c) => {
    const vamp = Math.min(c.foot + spec.pad, collarTop);
    let top = collarTop + (vamp - collarTop) * smooth(0.28, 0.56, c.t);
    if (c.t > 0.56) top = ceiling = Math.min(ceiling, top);
    return Math.max(top, 0.024 + spec.pad);
  });

  const group = new THREE.Group();
  const upperRings = cuts.map((c, k) => {
    const o = outline(c, spec.pad);
    // 운동화는 앞코를 낮고 길게 빼 날렵하게 한다.
    // 운동화는 앞코를 낮고 길게 빼 날렵하게 한다.
    const sleek = sneaker ? 1 - 0.24 * smooth(0.58, 1, c.t) : 1;
    const height = Math.max(0.006, tops[k] * sleek * (spec.straps ? 0.55 + 0.45 * o.round : 0.3 + 0.7 * o.round ** 0.6));
    return Array.from({ length: RING + 1 }, (_, i) => {
      const a = (Math.PI * i) / RING;
      const cos = Math.cos(a);
      return world(c.u, o.mid + o.half * Math.sign(cos) * Math.abs(cos) ** 0.72,
        Math.sin(a) ** 0.74 * height - 0.002 + spring(c.t));
    });
  });
  const nearest = (t) => cuts.reduce((best, c, i) => (Math.abs(c.t - t) < Math.abs(cuts[best].t - t) ? i : best), 0);
  const pieces = spec.straps
    ? spec.straps.map(([a, b]) => upperRings.slice(nearest(a), nearest(b) + 1))
    : [upperRings];
  const material = shoeMaterial(photo, spec.rough, spec.fabric);
  const addUpper = (rings, vTop, mat = material) => {
    const m = loft(rings, false);
    const g = geometry(m.pos, m.index);
    const p = g.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      let u = (toUV(p.getX(i), p.getZ(i))[0] - u0) / (u1 - u0);
      if (adjust.flip) u = 1 - u;
      const v = (p.getY(i) + spec.sole) / (vTop + spec.sole);
      uv[i * 2] = (u - 0.5 - adjust.texX) / adjust.texScale + 0.5;
      uv[i * 2 + 1] = (v - 0.5 - adjust.texY) / adjust.texScale + 0.5;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('front', new THREE.BufferAttribute(new Float32Array(p.count).fill(1), 1));
    g.setAttribute('tile', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
    group.add(new THREE.Mesh(g, mat));
  };
  const vTop = Math.max(...tops) + (spec.shaft ? spec.shaft * 0.8 : 0);
  pieces.forEach((rings) => addUpper(rings, vTop));

  // 끈, 발등 띠, 앞코 봉제선
  const mid = RING / 2;
  const on = (t, i, lift = 0.002) => {
    const [x, y, z] = upperRings[nearest(t)][i];
    return [x, y + lift, z];
  };
  const trimOf = (color, rough) => new THREE.MeshStandardMaterial({ color, roughness: rough });
  const line = (points, radius, material) => group.add(new THREE.Mesh(cord(points, radius, false, 6), material));
  if (spec.lace) {
    const lace = trimOf(new THREE.Color(spec.soleColor).multiplyScalar(0.82), 0.85);
    const steps = [0.43, 0.5, 0.57, 0.64, 0.71];
    for (let k = 0; k < steps.length - 1; k++) {
      for (const side of [-1, 1]) {
        line([on(steps[k], mid - side * 5), on(steps[k] + 0.035, mid, 0.0035), on(steps[k + 1], mid + side * 5)], 0.0017, lace);
      }
    }
    for (const side of [-1, 1]) line(steps.map((t) => on(t, mid + side * 6, 0.0012)), 0.0014, lace);
  }
  if (spec.saddle) {
    const leather = trimOf(photo.fabric.clone().multiplyScalar(0.65), spec.rough);
    for (const t of [0.55, 0.58, 0.61]) {
      line(Array.from({ length: 13 }, (_, k) => on(t, mid - 12 + k * 2, 0.0014)), 0.0028, leather);
    }
  }
  if (!spec.straps && !spec.court && !spec.runner) {
    const seam = trimOf(photo.fabric.clone().multiplyScalar(0.6), 0.7);
    line(Array.from({ length: 19 }, (_, k) => on(0.82 - 0.05 * Math.sin((k / 18) * Math.PI), k * 2, 0.0006)), 0.0009, seam);
  }
  // 운동화 덧댐 조각(코트화: 앞코·끈 구멍 띠·뒤꿈치·옆 띠 / 러닝화: 뒤꿈치·끈 구멍 띠·앞코 범퍼)
  // 실제 운동화처럼 겹쳐 박은 가죽 조각을 갑피 위에 살짝 띄워 붙이고 가장자리를 박음질한다.
  if (spec.court || spec.runner) {
    const overlay = material.clone();
    if (overlay.color) overlay.color = overlay.color.clone().multiplyScalar(spec.runner ? 0.9 : 0.95);
    const stitchMat = trimOf(photo.fabric.clone().multiplyScalar(photo.fabric.getHSL({}).l > 0.5 ? 0.72 : 1.9), 0.8);
    // 단면 k의 중심(갑피를 바깥으로 띄울 기준점)
    const centerOf = (k) => {
      const ring = upperRings[k];
      return [0, 1, 2].map((a) => ring.reduce((t, p) => t + p[a], 0) / ring.length);
    };
    const push = (p, c, d) => {
      const v = [p[0] - c[0], (p[1] - c[1]) * 0.6, p[2] - c[2]];
      const l = Math.hypot(...v) || 1;
      return [p[0] + (v[0] / l) * d, p[1] + (v[1] / l) * d, p[2] + (v[2] / l) * d];
    };
    // 단면 k에서 소수 위치 f(0~RING)의 점
    const pointAt = (k, f) => {
      const i = Math.min(RING - 1, Math.max(0, Math.floor(f)));
      const s = Math.min(1, Math.max(0, f - i));
      const a = upperRings[k][i];
      const b = upperRings[k][i + 1];
      return [0, 1, 2].map((n) => a[n] + (b[n] - a[n]) * s);
    };
    const panel = (t0, t1, from, to, d = 0.0012, edges = [true, true, true, true]) => {
      const k0 = nearest(t0);
      const k1 = nearest(t1);
      const N = 14;
      const rows = [];
      for (let k = k0; k <= k1; k++) {
        const c = centerOf(k);
        const a = from(cuts[k].t);
        const b = to(cuts[k].t);
        rows.push(Array.from({ length: N + 1 }, (_, n) => push(pointAt(k, a + ((b - a) * n) / N), c, d)));
      }
      if (rows.length < 2) return;
      addUpper(rows, vTop, overlay);
      const inset = (pts, toward) => pts.map((p, n) => {
        const q = toward[n];
        return [p[0] + (q[0] - p[0]) * 0.18, p[1] + (q[1] - p[1]) * 0.18 + 0.0004, p[2] + (q[2] - p[2]) * 0.18];
      });
      // 가장자리에서 조금 안쪽으로 박음질
      if (edges[0]) line(inset(rows[0], rows[1]), 0.0006, stitchMat);
      if (edges[1]) line(inset(rows[rows.length - 1], rows[rows.length - 2]), 0.0006, stitchMat);
      const col = (n, m) => rows.map((r) => [r[n][0] + (r[m][0] - r[n][0]) * 0.12, r[n][1] + (r[m][1] - r[n][1]) * 0.12, r[n][2] + (r[m][2] - r[n][2]) * 0.12]);
      if (edges[2]) line(col(0, 1), 0.0006, stitchMat);
      if (edges[3]) line(col(N, N - 1), 0.0006, stitchMat);
    };
    const all = () => 0;
    const end = () => RING;
    if (spec.court) {
      panel(0.79, 0.995, all, end, 0.0012, [true, false, false, false]); // 앞코
      panel(0.36, 0.78, () => mid - 8, () => mid + 8, 0.0016, [true, true, true, true]); // 끈 구멍 띠
      panel(0.005, 0.25, all, end, 0.0014, [false, true, false, false]); // 뒤꿈치
      panel(0.2, 0.84, all, () => 6, 0.001, [false, false, false, true]); // 옆 아래 띠
      panel(0.2, 0.84, () => RING - 6, end, 0.001, [false, false, true, false]);
      // 앞코 숨구멍(작은 구멍 줄)
      const holes = [];
      for (const t of [0.85, 0.89, 0.93]) {
        for (let f = mid - 9; f <= mid + 9; f += 3) holes.push([t, f + (t === 0.89 ? 1.5 : 0)]);
      }
      // (자세를 잡을 때 정점이 함께 옮겨지도록 위치를 정점에 직접 넣는다)
      const holeMat = trimOf(photo.fabric.clone().multiplyScalar(0.35), 0.9);
      for (const [t, f] of holes) {
        const k = nearest(t);
        const c = centerOf(k);
        line([push(pointAt(k, f), c, 0.0009), push(pointAt(k, f), c, 0.0014)], 0.0011, holeMat);
      }
    } else {
      panel(0.005, 0.3, all, end, 0.0014, [false, true, false, false]); // 뒤꿈치 받침
      panel(0.38, 0.76, () => mid - 7, () => mid + 7, 0.0014, [true, true, true, true]); // 끈 구멍 띠
      panel(0.9, 0.995, all, end, 0.001, [true, false, false, false]); // 앞코 범퍼
    }
  }

  // 높이 y에서 다리 단면의 중심과 반너비
  // (몸의 점이 성긴 높이에서는 점이 잡힐 때까지 범위를 넓힌다.)
  const slice = (y, band = 0.015) => {
    const lo = [Infinity, Infinity];
    const hi = [-Infinity, -Infinity];
    let count = 0;
    for (let i = 0; i < verts.length / 3; i++) {
      if (Math.abs(verts[i * 3 + 1] - y) > band || verts[i * 3] * sign <= 0) continue;
      count++;
      [verts[i * 3], verts[i * 3 + 2]].forEach((v, k) => {
        lo[k] = Math.min(lo[k], v);
        hi[k] = Math.max(hi[k], v);
      });
    }
    if (count < 12) return slice(y, band * 1.5);
    return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2];
  };
  // 낮은 신발: 발목을 감싸는 목 부분과 도톰한 테두리
  if (!spec.shaft && !spec.straps) {
    const [cx, cz, rx, rz] = slice(collarTop);
    const levels = sneaker
      ? [[-0.034, 0.009], [-0.02, 0.006], [-0.008, 0.0042], [0.001, 0.0036]]
      : [[-0.034, 0.012], [-0.02, 0.008], [-0.008, 0.0055], [0.001, 0.0048]];
    const rings = levels.map(([dy, pad]) => Array.from({ length: 37 }, (_, i) => {
      const a = (Math.PI * 2 * i) / 36;
      const forward = Math.max(0, Math.sin(a));
      // 앞은 낮게, 뒤꿈치는 조금 높게 (운동화는 뒤꿈치가 확실히 높고 앞은 혀 쪽으로 깊게 파인다)
      const lift = sneaker
        ? dy + 0.009 * Math.max(0, -Math.sin(a)) - 0.007 * forward ** 1.5
        : dy + 0.006 * Math.max(0, -Math.sin(a)) - 0.004 * forward;
      return [cx + Math.cos(a) * (rx + pad), collarTop + lift, cz + Math.sin(a) * (rz + pad + 0.004 * forward)];
    }));
    addUpper(rings, vTop);
    const lining = new THREE.MeshStandardMaterial({
      color: photo.fabric.clone().multiplyScalar(0.55), roughness: 0.9, side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(cord(rings[3].slice(0, 36), sneaker ? 0.0028 : 0.0042), lining));
    // 발목과 신발 사이의 틈은 안감으로 막는다.
    const insole = loft([rings[2], rings[2].map(([, y]) => [cx, y, cz])]);
    group.add(new THREE.Mesh(geometry(insole.pos, insole.index), lining));
    // 운동화의 혀(텅): 끈 묶는 곳 뒤에서 발목 앞으로 비스듬히 솟아 테두리 위로 살짝 나온다.
    if (spec.court || spec.runner) {
      const k = nearest(0.42);
      const across = [dir.y, -dir.x]; // 발 너비 방향(xz)
      const start = Array.from({ length: 15 }, (_, n) => {
        const [x, y, z] = upperRings[k][mid - 7 + n];
        return [x, y + 0.0015, z];
      });
      const half = Math.hypot(start[14][0] - start[0][0], start[14][2] - start[0][2]) / 2 * 0.85;
      const front = [cx + dir.x * (rz + 0.006), collarTop + 0.02, cz + dir.y * (rz + 0.006)];
      const end = Array.from({ length: 15 }, (_, n) => {
        const s = (n / 14) * 2 - 1;
        return [front[0] + across[0] * half * s, front[1] - 0.003 * s * s, front[2] + across[1] * half * s];
      });
      const rowsT = Array.from({ length: 9 }, (_, r) => {
        const q = r / 8;
        const bulge = Math.sin(Math.PI * q) * 0.004;
        return start.map((p, n) => [
          p[0] + (end[n][0] - p[0]) * q + dir.x * bulge,
          p[1] + (end[n][1] - p[1]) * q + bulge * 0.6,
          p[2] + (end[n][2] - p[2]) * q + dir.y * bulge,
        ]);
      });
      addUpper(rowsT, vTop);
      group.add(new THREE.Mesh(cord(rowsT[8], 0.0022, false, 6), lining));
    }
  }

  if (spec.shaft) {
    const from = spec.collar - 0.012;
    const to = j.ankle[1] + spec.shaft;
    // 발목과 목 끝의 두 단면을 매끈하게 이어 하나의 통으로 만든다.
    const low = slice(j.ankle[1] + 0.03);
    const high = slice(to);
    const rings = Array.from({ length: 16 }, (_, s) => {
      const t = s / 15;
      const y = from + (to - from) * t;
      const u = smooth(0.2, 1, t);
      const [cx, cz, rx, rz] = low.map((v, k) => v + (high[k] - v) * u);
      const foot = 1 - smooth(0, 0.5, t); // 아래는 발등을 덮도록 앞으로 늘린다.
      const crease = product ? 0 : 0.0016 * Math.sin(t * 22) * Math.exp(-(((t - 0.32) / 0.16) ** 2));
      return Array.from({ length: 37 }, (__, i) => {
        const a = (Math.PI * 2 * i) / 36;
        return [
          cx + Math.cos(a) * (rx + spec.pad + 0.002 * t + crease),
          y,
          cz + foot * 0.012 + Math.sin(a) * (rz + spec.pad + 0.004 * t + foot * 0.016 + crease),
        ];
      });
    });
    addUpper(rings, vTop);
    group.add(new THREE.Mesh(
      cord(rings[15].slice(0, 36), 0.0035),
      new THREE.MeshStandardMaterial({ color: spec.soleColor, roughness: 0.6 }),
    ));
  }

  // 밑창
  // 러닝화: 뒤꿈치 쪽 쿠션을 두껍게(앞뒤 높이 차) 하고 앞코를 살짝 들어 올린다.
  // (바닥은 그대로 두고 앞쪽 밑창을 얇게 깎아, 뒤꿈치가 두꺼워 보이게 한다)
  const drop = (t, y) => (spec.runner && y < -0.004 ? -y * 0.34 * smooth(0.3, 0.95, t) : 0);
  const soleRing = (y, pad) => [
    ...cuts.map((c) => { const o = outline(c, pad); return world(c.u, o.mid + o.half, y + spring(c.t) + drop(c.t, y)); }),
    ...cuts.slice().reverse().map((c) => { const o = outline(c, pad); return world(c.u, o.mid - o.half, y + spring(c.t) + drop(c.t, y)); }),
  ];
  const levels = [
    soleRing(-spec.sole, spec.pad - 0.003), soleRing(-spec.sole * 0.82, spec.pad + 0.003),
    soleRing(-spec.sole * 0.2, spec.pad + 0.0042), soleRing(0.001, spec.pad + 0.0015),
  ];
  // 밑창의 아랫단 홈과 갑피가 붙는 선
  const groove = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.soleColor).multiplyScalar(0.62), roughness: 0.8,
  });
  for (const [y, grow, radius] of [[-spec.sole * 0.58, 0.0042, 0.0009], [0.0015, 0.0022, 0.0013]]) {
    group.add(new THREE.Mesh(cord(soleRing(y, spec.pad + grow).filter((_, i) => i % 2 === 0), radius, true, 5), groove));
  }
  const count = levels[0].length;
  const side = loft(levels);
  const cap = (ringStart) => {
    const idx = [];
    for (let i = 0; i < SLICES; i++) {
      const a = ringStart + i;
      const b = ringStart + count - 1 - i;
      idx.push(a, a + 1, b, b, a + 1, b - 1);
    }
    return idx;
  };
  group.add(new THREE.Mesh(
    geometry(side.pos, [...side.index, ...cap(0), ...cap(count * (levels.length - 1))]),
    new THREE.MeshStandardMaterial({ color: spec.soleColor, roughness: 0.75, side: THREE.DoubleSide }),
  ));
  return group;
}

const photoCache = new WeakMap();

// 착용 중인 옷 하나를 3D로 만든다.
// rest: 팔을 벌린 기본 몸, body: 마네킹 자세의 몸
// 반환: { group, hide(몸을 숨길 정점 판정), lift(밑창 두께), outline, pose(자세 변환 필요 여부) }
export async function buildGarment(cat, entry, { rest, body, info, head }, profile, layers = {}) {
  const { item, art } = entry;
  if (!photoCache.has(art)) photoCache.set(art, await photoTexture(art));
  const photo = photoCache.get(art);
  const adjust = { ...DEFAULT_ADJUST, ...item.adjust };
  const diff = clamp(sizeDiff(cat, item.size, profile), -3, 3);
  const group = new THREE.Group();

  if (cat === 'shoes') {
    let spec = SHOES[item.kind] || SHOES['스니커즈'];
    // 긴 바지에 가려지는 부츠 목은 만들지 않는다.
    if (layers.coversAnkle) spec = { ...spec, shaft: 0 };
    // 슬리퍼(슬라이드)는 밑창까지 한 가지 색이다: 밑창을 사진 색보다 살짝 어둡게.
    if (item.kind === '슬리퍼') spec = { ...spec, soleColor: photo.fabric.clone().multiplyScalar(0.82).getHex() };
    for (const key of ['l', 'r']) {
      group.add(makeShoe(rest, spec, key, photo, adjust, clamp(diff * 0.004, -0.006, 0.016) + adjust.loose * 0.008, Boolean(layers.product)));
    }
    const ankle = rest.joints.l.ankle[1];
    // 낮은 신발: 발목 테두리 아래의 발과, 발목보다 앞으로 나온 발등을 가린다.
    const insideLow = (i) => {
      const [x, y, z] = rest.verts.subarray(i * 3, i * 3 + 3);
      return y < spec.collar + 0.015
        || (y < ankle + 0.012 && z > rest.joints[x > 0 ? 'l' : 'r'].ankle[2] + 0.032);
    };
    return {
      group,
      pose: true,
      lift: spec.sole,
      // 부츠는 목 속의 발목과 다리까지 가린다.
      hide: spec.straps ? null : spec.shaft
        ? (i) => rest.verts[i * 3 + 1] < ankle + spec.shaft - 0.012
        : insideLow,
    };
  }

  if (cat === 'accessory') {
    buildAccessory(item.kind, {
      body, info, head, layers, photo, group, adjust, paint, plain,
      grow: clamp(1 + diff * 0.1 + adjust.loose * 0.15, 0.8, 1.45),
    });
    return { group, pose: false, lift: 0, hide: null };
  }

  const upper = cat === 'top' || cat === 'outer';
  const make = upper ? makeTop : SKIRTS[item.kind] ? makeSkirt : makePants;
  let spec = upper
    ? (cat === 'outer' ? OUTERS[item.kind] || OUTERS['자켓'] : TOPS[item.kind] || TOPS['반팔 티셔츠'])
    : SKIRTS[item.kind] || PANTS[item.kind] || PANTS['청바지'];
  // 라이더·레더 자켓은 접힌 깃과 단추 대신 세운 깃과 지퍼로 만든다.
  if (cat === 'outer' && item.kind === '자켓' && /라이더|레더|가죽|블루종|rider|leather/i.test(item.name || '')) {
    // 깃은 낮게, 몸에 조금 더 맞게, 주름은 얕게 (패딩처럼 보이지 않게)
    spec = { ...spec, lapel: false, buttons: 0, zipper: true, stand: true, standLow: 0.45, ease: spec.ease * 0.7, smooth: 0.35 };
  }
  // 야구점퍼(바시티 자켓)는 라펠 대신 낮은 시보리 깃과 단추, 시보리 밑단으로 만든다.
  if (cat === 'outer' && item.kind === '자켓' && /야구\s*점퍼|바시티|스타디움|varsity/i.test(item.name || '')) {
    spec = { ...spec, lapel: false, buttons: 5, pockets: false, stand: true, standLow: 0.5, rib: true, length: 1.05, ease: spec.ease * 1.15 };
  }
  // 겉옷 안에 입은 상의는 겉옷 밑단보다 길지 않게 줄인다.
  if (cat === 'top' && layers.outerItem) {
    const outerSpec = OUTERS[layers.outerItem.kind] || OUTERS['자켓'];
    const outerLength = outerSpec.length * ({ ...DEFAULT_ADJUST, ...layers.outerItem.adjust }).length;
    const most = (outerLength - 0.06) / spec.length;
    if (adjust.length > most) adjust.length = most;
  }
  // 원단: 직접 고른 값 → 이름에서 알아낸 값 → 종류의 기본 원단
  const cloth = { ...spec, fabric: fabricOf(item) || spec.fabric };
  // 후드 집업은 모자를 머리에 쓴 모습으로 보여 준다. (옷장 상품 사진은 제외)
  const hoodUp = item.kind === '후드 집업' && !layers.product;
  const result = make({ cat, rest, body, info, spec: cloth, diff, adjust, layers, under: layers.outline, photo, group, head, hoodUp });
  return { group, pose: false, lift: 0, ...result };
}
