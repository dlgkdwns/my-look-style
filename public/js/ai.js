// 옷 사진을 보고 종류와 핏을 스스로 판단한다.
// 종류: 브라우저 안에서 도는 CLIP 모델(사진과 글자를 같은 공간에 놓는 모델)로 판단한다.
//       사진은 이 기기 밖으로 나가지 않고, 모델은 처음 한 번만 내려받아 브라우저에 저장된다.
// 핏: 배경을 지운 옷 모양의 비율로 계산한다.

import { whenLoaded } from './imaging.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6';
const MODEL = 'Xenova/clip-vit-base-patch32';

let ready = null;
let labels = null;

// 모델 파일이 이 사이트 안(models/ 폴더)에 있으면 그것을 쓰고, 없으면 Hugging Face에서 내려받는다.
async function hostedLocally() {
  try {
    // 작은 설정 파일 하나로 확인한다. (서버가 HEAD 요청을 받지 않는 경우도 있다.)
    return (await fetch(`models/${MODEL}/config.json`)).ok;
  } catch {
    return false;
  }
}

// 모델을 내려받아 준비한다. onProgress(0~1): 내려받은 비율
function load(onProgress) {
  ready ??= (async () => {
    const T = await import(LIB);
    if (await hostedLocally()) {
      T.env.allowLocalModels = true;
      T.env.allowRemoteModels = false;
      T.env.localModelPath = new URL('models/', location.href).href;
    } else {
      T.env.allowLocalModels = false;
    }
    const files = new Map();
    const progress = (p) => {
      if (p.status !== 'progress' || !p.total) return;
      files.set(p.file, [p.loaded, p.total]);
      let got = 0;
      let all = 0;
      for (const [loaded, total] of files.values()) { got += loaded; all += total; }
      onProgress?.(all ? got / all : 0);
    };
    // 인터넷이 잠깐 끊겨도 처음부터 다시 받지 않도록 두 번까지 다시 시도한다.
    const again = async (task) => {
      for (let n = 0; ; n++) {
        try {
          return await task();
        } catch (err) {
          if (n >= 2) throw err;
          files.clear();
        }
      }
    };
    const [processor, model, list] = await Promise.all([
      again(() => T.AutoProcessor.from_pretrained(MODEL)),
      again(() => T.CLIPVisionModelWithProjection.from_pretrained(MODEL, { dtype: 'q8', progress_callback: progress })),
      fetch('ai/labels.json').then((r) => {
        if (!r.ok) throw new Error('옷 종류 목록을 읽지 못했어요.');
        return r.json();
      }),
    ]);
    labels = list.labels;
    return { T, processor, model };
  })().catch((err) => {
    ready = null; // 다음에 다시 시도할 수 있게 한다.
    throw err;
  });
  return ready;
}

// 사진을 흰 정사각형 가운데에 놓는다. (긴 옷이 잘려 나가지 않게)
function squared(source) {
  const side = Math.max(source.width, source.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(source, (side - source.width) / 2, (side - source.height) / 2);
  return canvas;
}

async function bitmapOf(blob) {
  try {
    return await createImageBitmap(blob);
  } catch {
    throw new Error('이미지를 읽을 수 없습니다.');
  }
}

// 옷 종류를 판단한다. 반환: { cat, kind, score(0~1), ranked: [{ cat, kind, score }] }
export async function classify(blob, onProgress) {
  const { T, processor, model } = await load(onProgress);
  const bitmap = await bitmapOf(blob);
  const image = T.RawImage.fromCanvas(squared(bitmap));
  bitmap.close();
  const { image_embeds: out } = await model(await processor(image));
  const dim = out.dims[1];
  const vec = Array.from(out.data.slice(0, dim));
  const norm = Math.hypot(...vec) || 1;
  // 사진과 각 이름표의 닮은 정도(코사인 유사도)에 온도를 곱해 확률로 바꾼다.
  const logits = labels.map((l) => 100 * l.vec.reduce((sum, v, i) => sum + (v * vec[i]) / norm, 0));
  const top = Math.max(...logits);
  const exp = logits.map((v) => Math.exp(v - top));
  const total = exp.reduce((a, b) => a + b, 0);
  const all = labels.map((l, i) => ({ cat: l.cat, kind: l.kind, score: exp[i] / total }));
  // 먼저 분류(상의·하의·신발 등)를 정한다: 분류에 속한 모든 종류의 확률을 합친다.
  // 비슷한 종류끼리 표가 갈려도 분류는 흔들리지 않게 하기 위해서다.
  const byCat = {};
  for (const l of all) byCat[l.cat] = (byCat[l.cat] || 0) + l.score;
  const cat = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a])[0];
  // 그 분류 안에서 가장 닮은 종류를 고른다.
  const inside = all.filter((l) => l.cat === cat).sort((a, b) => b.score - a.score);
  const sum = inside.reduce((t, l) => t + l.score, 0);
  const ranked = inside.map((l) => ({ ...l, score: l.score / sum }));
  return { cat, kind: ranked[0].kind, score: ranked[0].score, catScore: byCat[cat], ranked: ranked.slice(0, 5) };
}

const FIT = {
  slim: { label: '슬림핏', loose: -0.8 },
  regular: { label: '레귤러핏', loose: 0 },
  over: { label: '오버핏', loose: 2 },
  wide: { label: '와이드핏', loose: 1.6 },
};
export const FIT_NAMES = {
  regular: '레귤러핏', slim: '슬림핏', over: '오버핏', wide: '와이드핏',
};
export const fitInfo = (key) => FIT[key] || FIT.regular;
// 핏을 고를 수 있는 분류
export const hasFit = (cat, kind) => cat === 'top' || cat === 'outer' || (cat === 'bottom' && !/스커트/.test(kind));
// 분류별로 고를 수 있는 핏 이름
export const fitChoices = (cat) => (cat === 'bottom' ? ['slim', 'regular', 'wide'] : ['slim', 'regular', 'over']);

// 배경을 지운 옷 사진(art)의 모양으로 핏을 계산한다. 배경이 안 지워졌으면 레귤러로 본다.
export async function estimateFit(art, cat, kind) {
  if (!hasFit(cat, kind)) return null;
  if (!art?.removed) return 'regular';
  const img = new Image();
  img.src = art.url;
  await whenLoaded(img);
  const W = Math.min(img.width, 400);
  const H = Math.max(2, Math.round((img.height * W) / img.width));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);
  const solid = (x, y) => data[(y * W + x) * 4 + 3] > 128;
  // 한 줄에서 가장 넓게 이어진 덩어리의 너비(좁은 틈은 이어진 것으로 본다)
  const runAt = (y) => {
    let best = 0;
    let start = -1;
    let gap = 0;
    for (let x = 0; x <= W; x++) {
      if (x < W && solid(x, y)) {
        if (start < 0) start = x;
        gap = 0;
        best = Math.max(best, x - start + 1);
      } else if (start >= 0 && ++gap > 4) {
        start = -1;
      }
    }
    return best;
  };
  const spanAt = (y) => {
    let lo = -1;
    let hi = -1;
    for (let x = 0; x < W; x++) if (solid(x, y)) { if (lo < 0) lo = x; hi = x; }
    return lo < 0 ? 0 : hi - lo + 1;
  };
  const rows = (from, to, fn) => {
    const v = [];
    for (let y = Math.round(H * from); y <= Math.round(H * to); y += 2) v.push(fn(y));
    return v.sort((a, b) => a - b)[Math.floor(v.length / 2)] || 0;
  };
  // 옷이 차지하는 세로 범위
  let top = 0;
  let bottom = H - 1;
  while (top < H && !spanAt(top)) top++;
  while (bottom > 0 && !spanAt(bottom)) bottom--;
  const tall = Math.max(1, bottom - top);
  const at = (f) => top / H + (tall / H) * f;

  if (cat === 'bottom') {
    const hip = rows(at(0.1), at(0.2), spanAt);
    const hem = rows(at(0.85), at(0.95), spanAt);
    const ratio = hem / Math.max(1, hip);
    return /와이드/.test(kind) || ratio > 1.12 ? 'wide' : ratio < 0.8 ? 'slim' : 'regular';
  }
  // 상의·겉옷: 밑단 가까이의 몸판 너비 / 옷의 길이
  const hem = rows(at(0.75), at(0.9), runAt);
  const ratio = hem / (tall * (W / W));
  const shift = cat === 'outer' ? 0.05 : /니트|맨투맨|후드티/.test(kind) ? 0.03 : 0;
  return ratio < 0.64 + shift ? 'slim' : ratio > 0.8 + shift ? 'over' : 'regular';
}
