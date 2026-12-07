// 옷 색과 원단별 재질(짜임, 광택, 주름). 옷 사진을 늘려 붙이지 않고, 사진에서 읽은 색에 원단 질감을 입힌다.
import * as THREE from 'three';
import { whenLoaded } from './imaging.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 투명한 부분을 가까운 옷 색으로 채워 어느 위치를 입혀도 구멍이 없게 만든다.
export async function photoTexture(art) {
  const img = new Image();
  img.src = art.url;
  await whenLoaded(img);
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, S, S);
  const image = ctx.getImageData(0, 0, S, S);
  const d = image.data;
  const original = Uint8ClampedArray.from(d);
  // 가장자리의 배경색이 섞인 픽셀은 옷 색으로 보지 않는다.
  const EDGE = 5;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const solid = [[0, 0], [-EDGE, 0], [EDGE, 0], [0, -EDGE], [0, EDGE]].every(([dx, dy]) => {
        const px = x + dx;
        const py = y + dy;
        return px >= 0 && px < S && py >= 0 && py < S && original[(py * S + px) * 4 + 3] > 200;
      });
      if (!solid) d[(y * S + x) * 4 + 3] = 0;
    }
  }

  // 대표 원단 색: 불투명 픽셀의 채널별 중앙값
  const channels = [[], [], []];
  for (let i = 0; i < d.length; i += 4 * 7) {
    if (d[i + 3] > 200) for (let c = 0; c < 3; c++) channels[c].push(d[i + c]);
  }
  const fabric = channels.map((v) => v.sort((a, b) => a - b)[v.length >> 1] ?? 128);

  const filled = new Uint8Array(S);
  for (let y = 0; y < S; y++) {
    const row = y * S * 4;
    const near = new Int32Array(S).fill(-1);
    let last = -1;
    for (let x = 0; x < S; x++) {
      if (d[row + x * 4 + 3] > 200) last = x;
      near[x] = last;
    }
    if (last < 0) continue;
    filled[y] = 1;
    last = -1;
    for (let x = S - 1; x >= 0; x--) {
      if (d[row + x * 4 + 3] > 200) last = x;
      else if (last >= 0 && (near[x] < 0 || last - x < x - near[x])) near[x] = last;
    }
    const copy = d.slice(row, row + S * 4);
    for (let x = 0; x < S; x++) {
      const a = copy[x * 4 + 3] / 255;
      if (a >= 0.99) continue;
      // 멀리 번진 색은 원단 색에 가깝게 섞어 줄무늬처럼 늘어지지 않게 한다.
      const far = clamp(Math.abs(near[x] - x) / 40, 0, 1);
      for (let c = 0; c < 3; c++) {
        d[row + x * 4 + c] = copy[near[x] * 4 + c] * (1 - far) + fabric[c] * far;
      }
      d[row + x * 4 + 3] = 255;
    }
  }
  for (let y = 0; y < S; y++) {
    if (filled[y]) continue;
    for (let x = 0; x < S; x++) d.set([...fabric, 255], (y * S + x) * 4);
  }
  ctx.putImageData(image, 0, 0);

  // 사진 아래쪽에서 몸판이 차지하는 가로 범위(소매는 제외)
  const row = Math.floor(S * 0.78) * S * 4;
  const opaque = (x) => original[row + x * 4 + 3] > 200;
  let lo = S >> 1;
  let hi = S >> 1;
  while (lo > 0 && opaque(lo - 1)) lo--;
  while (hi < S - 1 && opaque(hi + 1)) hi++;
  const torso = opaque(S >> 1) && hi - lo > S * 0.35 ? [lo / S, hi / S] : [0.18, 0.82];

  // 소매와 뒷면에 쓸 원단 견본: 몸판 아래쪽 가운데를 잘라 낸다(가슴 로고는 피한다).
  const span = Math.max(32, Math.round((torso[1] - torso[0]) * S * 0.42));
  const sample = document.createElement('canvas');
  sample.width = sample.height = 128;
  sample.getContext('2d').drawImage(canvas,
    Math.round(((torso[0] + torso[1]) / 2) * S - span / 2), Math.round(S * 0.84 - span), span, span,
    0, 0, 128, 128);
  const swatch = new THREE.CanvasTexture(sample);
  swatch.colorSpace = THREE.SRGBColorSpace;
  swatch.wrapS = swatch.wrapT = THREE.MirroredRepeatWrapping;
  swatch.anisotropy = 4;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { swatch, texture, torso, fabric: new THREE.Color().setRGB(...fabric.map((v) => v / 255), THREE.SRGBColorSpace) };
}

// 짜임 무늬(밝기 = 높낮이)를 그린다.
const PATTERNS = {
  jersey: (x, y, n) => 128 + 22 * Math.sin(x * 1.57) * Math.sin(y * 1.57) + n * 18,
  weave: (x, y, n) => 128 + (((x >> 1) + (y >> 1)) % 2 ? 24 : -24) + n * 22,
  twill: (x, y, n) => 128 + 38 * Math.sin((x + y) * 1.05) + n * 16, // 개버딘(트렌치코트 같은 사선 짜임)
  denim: (x, y, n) => 128 + 46 * Math.sin((x + y) * 0.785) + n * 46,
  knit: (x, y, n) => 128 + 70 * Math.abs(Math.sin((x * Math.PI) / 8)) * (0.6 + 0.4 * Math.abs(Math.sin(((y + Math.abs((x % 8) - 4)) * Math.PI) / 6))) - 35 + n * 14,
  rib: (x, y, n) => 128 + 80 * Math.abs(Math.sin((x * Math.PI) / 8)) - 40 + n * 10,
  fleece: (x, y, n) => 128 + n * 70,
  wool: (x, y, n) => 128 + n * 76 + 18 * Math.sin((x - y) * 0.52),
  nylon: (x, y, n) => 128 + n * 8,
  linen: (x, y, n) => 128 + (((x >> 1) + (y >> 1)) % 2 ? 16 : -16) + 34 * Math.sin(x * 0.35 + 2 * Math.sin(y * 0.11)) + 28 * Math.sin(y * 0.4 + 2 * Math.sin(x * 0.13)) + n * 30,
  corduroy: (x, y, n) => 128 + 78 * Math.sin((x * Math.PI) / 4) + n * 12,
  leather: (x, y, n) => 128 + n * 64 + 18 * Math.sin(x * 0.9) * Math.sin(y * 1.1),
  satin: (x, y, n) => 128 + n * 5,
};
// rough: 거칠기(1이 가장 거침), bump: 질감의 세기, repeat: 반복 횟수, sheen: 잔털 광택, coat: 겉광택,
// wrinkle: 주름의 깊이(1이 보통). 빳빳한 천은 크고 날카롭게, 부드러운 천은 얕고 둥글게 접힌다.
const FINISH = {
  jersey: { rough: 0.9, bump: 0.5, repeat: 9, sheen: 0.25, wrinkle: 0.9 },
  weave: { rough: 0.86, bump: 0.55, repeat: 8, sheen: 0.2, wrinkle: 1.05 },
  twill: { rough: 0.82, bump: 0.8, repeat: 8, sheen: 0.2, wrinkle: 1.2 },
  denim: { rough: 0.9, bump: 0.9, repeat: 7, sheen: 0.12, wrinkle: 1.15 },
  knit: { rough: 0.96, bump: 1.8, repeat: 5, sheen: 0.45, wrinkle: 0.75 },
  rib: { rough: 0.95, bump: 1.8, repeat: 1, sheen: 0.35, wrinkle: 0.7 },
  fleece: { rough: 1, bump: 0.8, repeat: 7, sheen: 0.55, wrinkle: 0.95 },
  wool: { rough: 1, bump: 1.2, repeat: 6, sheen: 0.5, wrinkle: 0.55 },
  nylon: { rough: 0.46, bump: 0.2, repeat: 4, sheen: 0.1, coat: 0.25, wrinkle: 1.35 },
  linen: { rough: 0.93, bump: 1.2, repeat: 7, sheen: 0.12, wrinkle: 1.6 },
  corduroy: { rough: 0.95, bump: 1.6, repeat: 6, sheen: 0.4, wrinkle: 1.0 },
  leather: { rough: 0.36, bump: 0.5, repeat: 5, sheen: 0, coat: 0.4, wrinkle: 1.1 },
  satin: { rough: 0.26, bump: 0.1, repeat: 3, sheen: 0.8, coat: 0.25, wrinkle: 1.3 },
};

// 원단 이름(화면에 보이는 말)
export const FABRIC_NAMES = {
  jersey: '면 (티셔츠 천)', weave: '면 (직조)', twill: '개버딘 (트렌치 천)', denim: '데님', knit: '니트', fleece: '플리스·기모',
  wool: '울', linen: '린넨', nylon: '나일론', corduroy: '코듀로이', leather: '가죽', satin: '새틴·실크',
};

// 이름이나 설명에 적힌 말에서 원단을 알아낸다. 못 알아내면 ''(종류에 맞는 기본 원단을 쓴다).
const KEYWORDS = [
  [/린넨|linen/i, 'linen'], [/코듀로이|골덴|corduroy/i, 'corduroy'],
  [/트렌치|개버딘|gabardine|trench/i, 'twill'], [/데님|청바지|denim|jeans/i, 'denim'],
  [/가죽|레더|레자|스웨이드|leather|suede/i, 'leather'], [/실크|새틴|silk|satin/i, 'satin'],
  [/니트|스웨터|가디건|터틀넥|폴라|knit|sweater|cardigan/i, 'knit'],
  [/울|트위드|헤링본|캐시미어|wool|tweed|cashmere|코트/i, 'wool'],
  [/플리스|기모|후드|맨투맨|fleece|sweatshirt|hoodie/i, 'fleece'],
  [/나일론|패딩|바람막이|nylon|puffer|windbreaker/i, 'nylon'],
  // "티셔츠"·"카라 티"는 "셔츠"보다 먼저 보아 티셔츠 천으로 알아낸다.
  [/티셔츠|카라\s*티|폴로|t-shirt|polo/i, 'jersey'],
  [/면바지|슬랙스|셔츠|chino|shirt/i, 'weave'], [/면|코튼|티셔츠|cotton|t-shirt/i, 'jersey'],
];
export function guessFabric(text) {
  const hit = KEYWORDS.find(([pattern]) => pattern.test(String(text || '')));
  return hit ? hit[1] : '';
}
// 옷 하나의 원단: 직접 고른 값 → 이름에서 알아낸 값 순서
export const fabricOf = (item) => (item.fabric && FINISH[item.fabric] ? item.fabric : guessFabric(item.name));
export const wrinkleOf = (kind) => (FINISH[kind] || FINISH.jersey).wrinkle;

// 원단별로 노멀맵(짜임의 요철), 러프니스맵(거칠기 변화), 알베도(밝기 얼룩)를 만든다.
const fabricTextures = new Map();
function fabricMaps(kind) {
  if (fabricTextures.has(kind)) return fabricTextures.get(kind);
  const S = 128;
  const height = new Float32Array(S * S);
  let seed = 7;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      seed = (seed * 16807) % 2147483647;
      height[y * S + x] = clamp(PATTERNS[kind](x, y, seed / 2147483647 - 0.5), 0, 255);
    }
  }
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    return c;
  };
  const [normalCanvas, roughCanvas, albedoCanvas] = [canvas(), canvas(), canvas()];
  const normal = normalCanvas.getContext('2d').createImageData(S, S);
  const rough = roughCanvas.getContext('2d').createImageData(S, S);
  const albedo = albedoCanvas.getContext('2d').createImageData(S, S);
  const at = (x, y) => height[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // 이웃 높이 차이로 기울기를 구해 노멀 벡터로 바꾼다.
      const dx = (at(x - 1, y) - at(x + 1, y)) / 255;
      const dy = (at(x, y - 1) - at(x, y + 1)) / 255;
      const len = Math.hypot(dx * 3, dy * 3, 1);
      const i = (y * S + x) * 4;
      normal.data.set([(dx * 3 / len * 0.5 + 0.5) * 255, (dy * 3 / len * 0.5 + 0.5) * 255, (1 / len * 0.5 + 0.5) * 255, 255], i);
      const h = height[y * S + x] / 255;
      // 움푹 들어간 곳은 더 거칠고 튀어나온 곳은 살짝 매끈하게
      const r = clamp(0.82 + (0.5 - h) * 0.5, 0.4, 1) * 255;
      rough.data.set([r, r, r, 255], i);
      const a = (0.84 + 0.2 * h) * 255;
      albedo.data.set([a, a, a, 255], i);
    }
  }
  normalCanvas.getContext('2d').putImageData(normal, 0, 0);
  roughCanvas.getContext('2d').putImageData(rough, 0, 0);
  albedoCanvas.getContext('2d').putImageData(albedo, 0, 0);
  const make = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    // 끈 모양 장식은 둘레를 따라 골이 촘촘하게 보이도록 반복한다.
    if (kind === 'rib') t.repeat.set(24, 1);
    else t.repeat.setScalar(FINISH[kind].repeat);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const maps = { normal: make(normalCanvas), rough: make(roughCanvas), albedo: make(albedoCanvas, true) };
  fabricTextures.set(kind, maps);
  return maps;
}

// 옷감: 사진에서 읽은 색(photo.fabric)에 원단의 노멀맵·러프니스맵을 입힌다.
export function clothMaterial(photo, kind, shade = 1) {
  const name = kind in FINISH ? kind : 'jersey';
  const finish = FINISH[name];
  const maps = fabricMaps(name);
  return new THREE.MeshPhysicalMaterial({
    color: photo.fabric.clone().multiplyScalar(shade),
    map: maps.albedo,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(finish.bump * 0.9, finish.bump * 0.9),
    roughnessMap: maps.rough,
    roughness: finish.rough,
    vertexColors: true,
    side: THREE.DoubleSide,
    sheen: finish.sheen,
    sheenRoughness: 0.8,
    sheenColor: photo.fabric.clone().lerp(new THREE.Color(0xffffff), 0.35),
    clearcoat: finish.coat || 0,
    clearcoatRoughness: 0.5,
  });
}

// 신발 갑피: 종류에 맞는 소재(가죽·캔버스 등)의 질감
export function shoeMaterial(photo, rough, kind = 'weave') {
  const name = kind in FINISH ? kind : 'weave';
  const finish = FINISH[name];
  const maps = fabricMaps(name);
  return new THREE.MeshPhysicalMaterial({
    color: photo.fabric.clone(),
    map: maps.albedo,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(finish.bump * 0.6, finish.bump * 0.6),
    roughnessMap: maps.rough,
    roughness: rough,
    side: THREE.DoubleSide,
    clearcoat: finish.coat || 0,
    clearcoatRoughness: 0.4,
  });
}
