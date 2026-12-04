// 이미지 처리: 배경 제거(누끼), 대표 색상 인식

export const PALETTE = {
  '블랙': [25, 25, 28],
  '화이트': [245, 245, 245],
  '아이보리': [238, 232, 214],
  '그레이': [150, 150, 152],
  '차콜': [70, 72, 76],
  '네이비': [32, 42, 72],
  '블루': [50, 100, 185],
  '하늘색': [155, 195, 230],
  '레드': [200, 40, 45],
  '버건디': [110, 30, 45],
  '핑크': [235, 150, 175],
  '오렌지': [230, 125, 40],
  '옐로우': [238, 205, 60],
  '베이지': [200, 176, 142],
  '브라운': [110, 75, 50],
  '카키': [108, 108, 72],
  '그린': [45, 125, 75],
  '퍼플': [120, 80, 160],
};

const NAMES = Object.keys(PALETTE);

// 이미지가 읽힐 때까지 기다린다. (decode()는 보이지 않는 탭에서 멈출 수 있어 load 이벤트를 쓴다.)
export function whenLoaded(img) {
  if (img.complete && img.naturalWidth) return Promise.resolve();
  return new Promise((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
  });
}

function toLab([r, g, b]) {
  const lin = (v) => {
    v /= 255;
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const PALETTE_LAB = NAMES.map((n) => toLab(PALETTE[n]));

function nearestColor(rgb) {
  const lab = toLab(rgb);
  let best = 0;
  let bestD = Infinity;
  PALETTE_LAB.forEach((p, i) => {
    const d = (p[0] - lab[0]) ** 2 + (p[1] - lab[1]) ** 2 + (p[2] - lab[2]) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

async function toCanvas(blob, maxSide) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('이미지를 읽을 수 없습니다. JPG, PNG, WEBP 파일을 사용해 주세요.');
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

// 큰 원본 사진은 저장 전에 줄인다(투명도 유지).
export async function shrink(blob, maxSide = 1000) {
  const canvas = await toCanvas(blob, maxSide);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 변환 실패'))), 'image/png'));
}

// 가장자리에서 시작해 배경색과 비슷한 영역을 투명하게 만든다.
function removeBackground(data, width, height, tolerance) {
  if (tolerance <= 0) return;
  const border = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);

  // 이미 투명 배경인 이미지는 그대로 둔다.
  const clear = border.filter((i) => data[i * 4 + 3] < 20).length;
  if (clear > border.length * 0.4) return;

  const median = (c) => {
    const v = border.map((i) => data[i * 4 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const bg = [median(0), median(1), median(2)];
  const limit = tolerance * tolerance * 3;
  const isBg = (i) => {
    const j = i * 4;
    return (data[j] - bg[0]) ** 2 + (data[j + 1] - bg[1]) ** 2 + (data[j + 2] - bg[2]) ** 2 <= limit;
  };

  const seen = new Uint8Array(width * height);
  const stack = [];
  const visit = (i) => {
    if (!seen[i] && isBg(i)) { seen[i] = 1; stack.push(i); }
  };
  border.forEach(visit);
  while (stack.length) {
    const i = stack.pop();
    data[i * 4 + 3] = 0;
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < width * (height - 1)) visit(i + width);
  }
}

function opaqueBounds(data, width, height) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 30) {
        count++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, count };
}

// 배경을 지우고 옷 영역만 잘라낸 이미지를 만든다.
export async function cutout(blob, tolerance = 28, maxSide = 700) {
  let canvas = await toCanvas(blob, maxSide);
  let ctx = canvas.getContext('2d');
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  removeBackground(image.data, canvas.width, canvas.height, tolerance);
  const box = opaqueBounds(image.data, canvas.width, canvas.height);

  // 거의 다 지워졌다면 옷까지 지워진 것이므로 원본을 사용한다.
  if (box.count < canvas.width * canvas.height * 0.03) {
    return { url: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, removed: false };
  }
  ctx.putImageData(image, 0, 0);
  const out = document.createElement('canvas');
  out.width = box.w;
  out.height = box.h;
  out.getContext('2d').drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return { url: out.toDataURL('image/png'), width: box.w, height: box.h, removed: true };
}

// 옷의 대표 색상을 알아낸다.
export async function features(blob) {
  const art = await cutout(blob, 28, 160);
  const img = new Image();
  img.src = art.url;
  await whenLoaded(img);
  const canvas = document.createElement('canvas');
  canvas.width = art.width;
  canvas.height = art.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, art.width, art.height);

  const hist = new Array(NAMES.length).fill(0);
  let total = 0;
  for (let y = 0; y < art.height; y++) {
    for (let x = 0; x < art.width; x++) {
      const i = (y * art.width + x) * 4;
      if (data[i + 3] <= 30) continue;
      // 중앙에 있는 픽셀일수록 옷일 가능성이 높으므로 가중치를 준다.
      const central = Math.abs(x / art.width - 0.5) < 0.28 && Math.abs(y / art.height - 0.5) < 0.32;
      const weight = central ? 3 : 1;
      hist[nearestColor([data[i], data[i + 1], data[i + 2]])] += weight;
      total += weight;
    }
  }
  const norm = hist.map((v) => v / (total || 1));
  return { color: NAMES[norm.indexOf(Math.max(...norm))] };
}

// 만든 옷 이미지의 배경을 순수한 흰색으로 정리하고 옷을 가운데에 맞춘다.
// - 가장자리 색에서 시작해, 이웃 픽셀과 조금씩만 다른 곳을 따라 번지며 배경을 찾는다.
//   (가운데가 더 밝은 그라데이션 배경도 잡힌다.)
// - 지우는 강도를 여러 단계로 해 보고, 옷의 윤곽이 "실제로 색이 확 바뀌는 선"에 놓이는 단계를 고른다.
//   (옷 색이 배경과 비슷할 때 옷 속까지 지워지는 것을 막는다.)
// - 옷과 떨어져 있는 작은 조각(워터마크, 글자 자국)은 지운다.
// - 옷을 잘라 정사각형 가운데에 여백을 두고 놓는다.
// strength(0~100): 지울 수 있는 가장 센 단계. 낮출수록 조심스럽게 지운다.
const LEVELS = [10, 20, 32, 46, 62, 80];

// 한 단계로 배경을 찾는다. d: RGBA 데이터
function findBackground(d, W, H, level) {
  const N = W * H;
  const edge = [];
  for (let x = 0; x < W; x++) edge.push(x, W + x, (H - 1) * W + x, (H - 2) * W + x);
  for (let y = 2; y < H - 2; y++) edge.push(y * W, y * W + 1, y * W + W - 1, y * W + W - 2);
  const median = (c) => edge.map((i) => d[i * 4 + c]).sort((a, b) => a - b)[edge.length >> 1];
  const bg = [median(0), median(1), median(2)];
  const near = 30 + level * 0.9; // 배경색과 이만큼까지는 배경
  const step = 4 + level * 0.12; // 이웃과 이만큼까지 다르면 같은 배경으로 본다
  const dist = (i, r, g, b) => Math.hypot(d[i * 4] - r, d[i * 4 + 1] - g, d[i * 4 + 2] - b);

  // 좌우·상하로 두 칸 떨어진 픽셀과의 색 차이(윤곽 세기). 부드러운 배경은 작고 옷의 윤곽은 크다.
  const wall = 5 + level * 0.12;
  const sharp = new Uint8Array(N);
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      const a = Math.hypot(d[(i - 2) * 4] - d[(i + 2) * 4], d[(i - 2) * 4 + 1] - d[(i + 2) * 4 + 1], d[(i - 2) * 4 + 2] - d[(i + 2) * 4 + 2]);
      const b = Math.hypot(d[(i - 2 * W) * 4] - d[(i + 2 * W) * 4], d[(i - 2 * W) * 4 + 1] - d[(i + 2 * W) * 4 + 1], d[(i - 2 * W) * 4 + 2] - d[(i + 2 * W) * 4 + 2]);
      if (a > wall || b > wall) sharp[i] = 1;
    }
  }

  const isBg = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  const seed = (i) => {
    if (!isBg[i] && dist(i, bg[0], bg[1], bg[2]) <= near) { isBg[i] = 1; queue[tail++] = i; }
  };
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
  for (let y = 1; y < H - 1; y++) { seed(y * W); seed(y * W + W - 1); }
  while (head < tail) {
    const i = queue[head++];
    const x = i % W;
    const r = d[i * 4];
    const g = d[i * 4 + 1];
    const b = d[i * 4 + 2];
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1]) {
      if (j < 0 || isBg[j]) continue;
      if (!sharp[j] && dist(j, bg[0], bg[1], bg[2]) <= near && dist(j, r, g, b) <= step) { isBg[j] = 1; queue[tail++] = j; }
    }
  }

  // 윤곽 장벽(sharp) 때문에 옷 둘레에 남은 배경색 테두리(2~3픽셀)는 배경 쪽으로 마저 지운다.
  for (let pass = 0; pass < 3; pass++) {
    const add = [];
    for (let i = 0; i < N; i++) {
      if (isBg[i] || dist(i, bg[0], bg[1], bg[2]) > near * 0.8) continue;
      const x = i % W;
      if ((x > 0 && isBg[i - 1]) || (x < W - 1 && isBg[i + 1]) || (i >= W && isBg[i - W]) || (i < N - W && isBg[i + W])) add.push(i);
    }
    for (const i of add) isBg[i] = 1;
  }

  // 오른쪽 아래 모서리(생성 서비스의 워터마크 자리)에 옷이 거의 없으면 그 자리는 통째로 배경으로 본다.
  {
    const rx = Math.round(W * 0.7);
    const ry = Math.round(H * 0.93);
    let filled = 0;
    for (let y = ry; y < H; y++) for (let x = rx; x < W; x++) if (!isBg[y * W + x]) filled++;
    if (filled < (W - rx) * (H - ry) * 0.3) {
      for (let y = ry; y < H; y++) for (let x = rx; x < W; x++) isBg[y * W + x] = 1;
    }
  }

  // 옷 쪽 덩어리들 중 가장 큰 덩어리와 비슷한 크기만 남긴다.
  const label = new Int32Array(N).fill(-1);
  const sizes = [];
  for (let start = 0; start < N; start++) {
    if (isBg[start] || label[start] >= 0) continue;
    const id = sizes.length;
    let count = 0;
    head = 0;
    tail = 0;
    queue[tail++] = start;
    label[start] = id;
    while (head < tail) {
      const i = queue[head++];
      count++;
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1]) {
        if (j >= 0 && !isBg[j] && label[j] < 0) { label[j] = id; queue[tail++] = j; }
      }
    }
    sizes.push(count);
  }
  const biggest = Math.max(0, ...sizes);
  const keep = sizes.map((n) => n >= biggest * 0.2);
  const garment = new Uint8Array(N);
  let solid = 0;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < N; i++) {
    if (label[i] >= 0 && keep[label[i]]) {
      garment[i] = 1;
      solid++;
      const x = i % W;
      const y = (i / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { garment, solid, box: [x0, y0, x1, y1], removed: 1 - solid / N };
}

// 옷의 윤곽 픽셀이 이웃(배경 쪽)과 얼마나 다른 색인지의 평균. 클수록 윤곽이 뚜렷한 선 위에 있다.
function edgeContrast(d, W, H, garment) {
  let sum = 0;
  let count = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!garment[i]) continue;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (garment[j]) continue;
        sum += Math.hypot(d[i * 4] - d[j * 4], d[i * 4 + 1] - d[j * 4 + 1], d[i * 4 + 2] - d[j * 4 + 2]);
        count++;
        break;
      }
    }
  }
  return count ? sum / count : 0;
}

// 오리지 않고, 가장자리(배경) 색이 흰색이 되도록 밝기를 맞춰 가운데에 놓는다.
function levelsOnly(source, data, W, H, size) {
  const edge = [];
  for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) edge.push(y * W, y * W + W - 1);
  const gain = [0, 1, 2].map((c) => 255 / Math.max(120, edge.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[edge.length >> 1]));
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');
  const image = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] = Math.min(255, data[i * 4 + c] * gain[c]);
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  // 오른쪽 아래 모서리의 워터마크: 그 자리가 거의 배경(밝음)이면 흰색으로 덮는다.
  const mx = Math.round(W * 0.72);
  const my = Math.round(H * 0.94);
  const corner = ctx.getImageData(mx, my, W - mx, H - my).data;
  let bright = 0;
  for (let i = 0; i < corner.length; i += 4) if (corner[i] + corner[i + 1] + corner[i + 2] > 3 * 200) bright++;
  if (bright > (corner.length / 4) * 0.85) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(mx, my, W - mx, H - my);
  }
  const square = document.createElement('canvas');
  square.width = square.height = size;
  const c2 = square.getContext('2d');
  c2.fillStyle = '#fff';
  c2.fillRect(0, 0, size, size);
  c2.imageSmoothingQuality = 'high';
  const scale = size / Math.max(W, H);
  c2.drawImage(out, (size - W * scale) / 2, (size - H * scale) / 2, W * scale, H * scale);
  return { canvas: square, removed: 0, level: 0, changed: true, levelsOnly: true };
}

export async function whitenBackground(blob, { strength = 50, size = 800, margin = 0.08 } = {}) {
  const source = await toCanvas(blob, 1024);
  const W = source.width;
  const H = source.height;
  const original = source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);

  // 1. 작은 그림으로 여러 단계를 해 보고 가장 뚜렷한 윤곽을 주는 단계를 고른다.
  const small = document.createElement('canvas');
  const k = Math.min(1, 320 / Math.max(W, H));
  small.width = Math.max(8, Math.round(W * k));
  small.height = Math.max(8, Math.round(H * k));
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(source, 0, 0, small.width, small.height);
  const sd = sctx.getImageData(0, 0, small.width, small.height).data;
  const cap = Math.max(LEVELS[0], strength);
  const scored = [];
  for (const level of LEVELS.filter((l) => l <= cap + 6)) {
    const r = findBackground(sd, small.width, small.height, level);
    // 옷이 거의 없거나(다 지워짐) 거의 전부(안 지워짐)이면 후보에서 뺀다.
    if (r.solid < small.width * small.height * 0.02 || r.removed < 0.08) continue;
    scored.push({ level, score: edgeContrast(sd, small.width, small.height, r.garment) });
  }
  if (!scored.length) return { canvas: source, removed: 0, level: 0, changed: false };
  const best = Math.max(...scored.map((c) => c.score));
  // 옷 색이 배경과 비슷해 윤곽이 뚜렷하지 않으면 오리지 않고, 배경색만 흰색으로 맞춘다.
  if (best < 26) return levelsOnly(source, original.data, W, H, size);
  // 비슷하게 뚜렷하면 더 센 단계(배경이 더 깨끗이 지워짐)를 쓴다.
  const level = scored.filter((c) => c.score >= best * 0.93).pop().level;

  // 2. 고른 단계로 원래 크기에서 배경을 찾는다.
  const result = findBackground(original.data, W, H, level);
  if (result.solid < W * H * 0.01) return { canvas: source, removed: 0, level, changed: false };
  const { garment, box } = result;
  const [x0, y0, x1, y1] = box;
  const d = original.data;

  // 윤곽의 배경색 번짐을 줄이기 위해 가장자리 픽셀은 흰색과 조금 섞는다.
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d');
  const image = octx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    if (garment[i]) {
      const x = i % W;
      const onEdge = x === 0 || x === W - 1 || !garment[i - 1] || !garment[i + 1] || !garment[i - W] || !garment[i + W];
      const mixWhite = onEdge ? 0.3 : 0;
      for (let c = 0; c < 3; c++) image.data[i * 4 + c] = d[i * 4 + c] * (1 - mixWhite) + 255 * mixWhite;
    } else {
      image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = 255;
    }
    image.data[i * 4 + 3] = 255;
  }
  octx.putImageData(image, 0, 0);

  // 3. 옷을 잘라 정사각형 가운데에 놓는다.
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const room = size * (1 - margin * 2);
  const scale = Math.min(room / bw, room / bh);
  const square = document.createElement('canvas');
  square.width = square.height = size;
  const c2 = square.getContext('2d');
  c2.fillStyle = '#fff';
  c2.fillRect(0, 0, size, size);
  c2.imageSmoothingQuality = 'high';
  c2.drawImage(out, x0, y0, bw, bh, (size - bw * scale) / 2, (size - bh * scale) / 2, bw * scale, bh * scale);
  return { canvas: square, removed: result.removed, level, changed: true };
}
