import { CATEGORIES, SIZES, FEATURES, EXCLUSIVE, bmiOf, recommendSize, isRecommended, sizeOptions, slotOf } from './data.js';
import { PALETTE, cutout, features, shrink, whitenBackground } from './imaging.js';
import { FABRIC_NAMES, guessFabric } from './fabric.js';
import { load, save, allItems, putItem, deleteItem } from './store.js';
import { createWardrobe } from './wardrobe.js';
import { addDefaultItems } from './defaults.js';
import { hasFit, fitChoices, fitInfo, FIT_NAMES } from './ai.js';
import { translate, buildPrompt, imageUrl } from './pollinations.js';

const $ = (sel) => document.querySelector(sel);

// 태그 생성 도우미. 외부에서 온 문자열은 항상 텍스트로만 넣는다.
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c !== null && c !== ''));
  return node;
}

const options = (select, values, selected) => {
  select.replaceChildren(...values.map((v) => {
    const [value, label] = Array.isArray(v) ? v : [v, v];
    return h('option', { value, textContent: label });
  }));
  if (selected !== undefined && selected !== null) select.value = selected;
};

const chips = (box, entries, current, onPick) => {
  box.replaceChildren(...entries.map(([value, label]) => {
    const b = h('button', { type: 'button', textContent: label, onclick: () => onPick(value) });
    b.setAttribute('aria-pressed', String(value === current));
    return b;
  }));
};

// 마네킹 위에 뜨는 안내(#stageMsg)는 잠시 보여 준 뒤 흐릿하게 사라진다. (오류는 조금 더 오래)
const FADE_AFTER = 3500;
const FADE_ERROR_AFTER = 6000;
const FADE_TIME = 800;
const fadeTimers = new WeakMap();
// 받침에 따라 조사를 고른다.
const jong = (word) => { const c = word.charCodeAt(word.length - 1) - 0xac00; return c >= 0 && c < 11172 ? c % 28 : 0; };
const ro = (word) => (jong(word) && jong(word) !== 8 ? '으로' : '로'); // 8: ㄹ 받침
const message = (sel, text, error = false) => {
  const node = $(sel);
  clearTimeout(fadeTimers.get(node));
  node.classList.remove('fading');
  node.textContent = text;
  node.classList.toggle('error', error);
  if (sel !== '#stageMsg' || !text) return;
  fadeTimers.set(node, setTimeout(() => {
    node.classList.add('fading');
    fadeTimers.set(node, setTimeout(() => {
      node.textContent = '';
      node.classList.remove('fading', 'error');
    }, FADE_TIME));
  }, error ? FADE_ERROR_AFTER : FADE_AFTER));
};

const state = {
  profile: load('profile', null),
  worn: load('worn', {}),
  items: new Map(),
  arts: new Map(), // 배경 제거 결과 캐시
  addCat: 'top',
  addFit: 'regular', // 핏: 슬림·레귤러·오버(와이드)
  photo: null,
  art: null, // 올린 사진에서 배경을 지운 결과
  gen: null, // AI가 만든 옷 이미지(Blob)
  judged: null, // AI의 판단 { cat, kind, score, ranked }
  busy: false, // 이미지를 만드는 중
  fitHint: '', // 옷 설명에 적힌 핏
  display: null, // 옷 설명으로 만든 이미지(있으면 이것을 옷장 사진으로 쓴다)
  adjustCat: null,
  previewGender: 'male', // 신체 정보를 저장하기 전에 보는 마네킹
  outerClosed: load('outerClosed', false), // 겉옷을 여며 입을지
};

// 3D 모듈은 따로 불러와, 3D를 쓸 수 없어도 나머지 기능은 동작하게 한다.
let viewer = null;
let defaultAdjust = {};
let examples = {};

// ───────── 1. 신체 정보 ─────────
const bodyForm = $('#bodyForm');
const checkedFeatures = () => [...bodyForm.querySelectorAll('input[name="features"]:checked')].map((b) => b.value);

function initBodyForm() {
  options(bodyForm.foot, [['', '선택 안 함'], ...SIZES.shoes.map((s) => [String(parseInt(s, 10)), s])]);
  $('#featureList').replaceChildren(...Object.entries(FEATURES).map(([key, label]) =>
    h('label', {},
      h('input', { type: 'checkbox', name: 'features', value: key }),
      h('span', { textContent: label }))));

  $('#featureList').addEventListener('change', (e) => {
    if (e.target.checked) {
      for (const pair of EXCLUSIVE) {
        if (!pair.includes(e.target.value)) continue;
        const other = pair.find((k) => k !== e.target.value);
        bodyForm.querySelector(`input[value="${other}"]`).checked = false;
      }
    }
    // 누르는 즉시 마네킹 모양과 추천 사이즈(옷의 핏)에 반영한다.
    if (state.profile) {
      state.profile.features = checkedFeatures();
      save('profile', state.profile);
      renderSummary();
      renderAddPanel();
      renderCloset();
    }
    renderStage();
  });

  const p = state.profile;
  if (!p) return;
  // 남성 마네킹만 쓴다. 예전에 여성으로 저장했다면 남성으로 바꿔 둔다.
  if (p.gender !== 'male') {
    p.gender = 'male';
    save('profile', p);
  }
  bodyForm.height.value = p.height;
  bodyForm.weight.value = p.weight;
  bodyForm.foot.value = p.foot || '';
  bodyForm.note.value = p.note || '';
  for (const box of bodyForm.querySelectorAll('input[name="features"]')) {
    box.checked = p.features.includes(box.value);
  }
}

// 값을 고치거나 입력이 거부되면 이전 "저장했어요" 문구를 지운다.
bodyForm.addEventListener('input', () => message('#bodyMsg', ''));
bodyForm.addEventListener('invalid', () => message('#bodyMsg', ''), true);
bodyForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const data = new FormData(bodyForm);
  state.profile = {
    gender: 'male',
    height: Number(data.get('height')),
    weight: Number(data.get('weight')),
    foot: data.get('foot'),
    features: data.getAll('features'),
    note: data.get('note').trim(),
  };
  save('profile', state.profile);
  const bmi = state.profile.weight / (state.profile.height / 100) ** 2;
  message('#bodyMsg', bmi < 13 || bmi > 45
    ? '저장했어요. 그런데 흔하지 않은 값이에요. 키와 몸무게가 맞는지 확인해 주세요.'
    : '저장했어요. 키·몸무게와 체형 특이사항이 마네킹에 반영됐어요.', bmi < 13 || bmi > 45);
  renderSummary();
  renderAddPanel(true);
  renderCloset();
  renderStage();
});


function renderSummary() {
  const p = state.profile;
  const box = $('#bodySummary');
  box.hidden = !p;
  if (!p) return;
  const rows = [
    ['BMI', bmiOf(p).toFixed(1)],
    ['추천 상의', recommendSize('top', p)],
    ['추천 하의', recommendSize('bottom', p)],
    ['추천 신발', recommendSize('shoes', p) || '발 사이즈를 입력해 주세요'],
    ['특이사항', [...p.features.map((f) => FEATURES[f]), p.note].filter(Boolean).join(', ') || '없음'],
  ];
  box.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { textContent: k }), h('dd', { textContent: v })]));
}

// ───────── 2. 옷 추가 ─────────
// 분류를 바꾸거나 종류·핏을 고치면, 올린 사진이 있을 때 옷 이미지를 다시 만든다.
function onManualChange() {
  if (!state.photo) return;
  state.judged = null;
  renderFacts();
  regenerate();
}

function renderFitPick() {
  const select = $('#fitPick');
  const kind = $('#kindPick').value;
  const usable = hasFit(state.addCat, kind);
  options(select, usable ? fitChoices(state.addCat).map((k) => [k, FIT_NAMES[k]]) : [['regular', '해당 없음']],
    usable ? (fitChoices(state.addCat).includes(state.addFit) ? state.addFit : 'regular') : 'regular');
  select.disabled = !usable;
  state.addFit = select.value;
}

function renderAddPanel(resetSize = false) {
  chips($('#catPick'), Object.entries(CATEGORIES).map(([k, c]) => [k, c.label]), state.addCat, (cat) => {
    if (cat === state.addCat) return;
    state.addCat = cat;
    message('#addMsg', '');
    renderAddPanel(true);
    onManualChange();
  });

  const kind = $('#kindPick');
  const kinds = Object.keys(CATEGORIES[state.addCat].kinds);
  options(kind, kinds, kinds.includes(kind.value) ? kind.value : kinds[0]);
  renderFitPick();

  const size = $('#sizePick');
  const list = SIZES[state.addCat];
  const rec = recommendSize(state.addCat, state.profile);
  const keep = !resetSize && list.includes(size.value) ? size.value : rec || list[Math.floor(list.length / 2)];
  options(size, sizeOptions(state.addCat, state.profile), keep);
  $('#sizeHint').textContent = rec
    ? `내 체형 추천 사이즈: ${rec} (참고용, 브랜드마다 다를 수 있어요)`
    : state.addCat === 'accessory'
      ? '액세서리는 S · FREE · L 중에서 골라요.'
      : '신체 정보를 저장하면 추천 사이즈를 알려드려요.';
  updateShopLinks();
}

const searchQuery = () => {
  const gender = state.profile ? (state.profile.gender === 'female' ? '여성' : '남성') : '';
  return [gender, $('#colorPick').value, $('#keyword').value.trim(), $('#kindPick').value]
    .filter(Boolean).join(' ');
};

// 옷 판매 사이트의 검색 화면 주소
const SHOPS = [
  { name: '무신사', hosts: ['musinsa.com', 'msscdn.net'], url: (q) => `https://www.musinsa.com/search/goods?keyword=${q}` },
  { name: '29CM', hosts: ['29cm.co.kr'], url: (q) => `https://www.29cm.co.kr/store/search?keyword=${q}` },
  { name: 'W컨셉', hosts: ['wconcept.co.kr'], url: (q) => `https://display.wconcept.co.kr/search?keyword=${q}` },
  { name: '지그재그', hosts: ['zigzag.kr'], url: (q) => `https://zigzag.kr/search?keyword=${q}` },
  { name: '11번가', hosts: ['11st.co.kr', '011st.com'], url: (q) => `https://search.11st.co.kr/pc/total-search?kwd=${q}` },
  { name: '쿠팡', hosts: ['coupang.com', 'coupangcdn.com'], url: (q) => `https://www.coupang.com/np/search?q=${q}` },
  { name: '네이버 쇼핑', hosts: ['shopping.naver.com'], url: (q) => `https://search.shopping.naver.com/search/all?query=${q}` },
  { name: '구글 이미지', hosts: [], url: (q) => `https://www.google.com/search?tbm=isch&q=${q}` },
];

let autoStore = ''; // 누른 사이트 이름으로 자동 입력한 판매처

function updateShopLinks() {
  const query = searchQuery();
  $('#shopQuery').textContent = `검색어: ${query}`;
  $('#shopLinks').replaceChildren(...SHOPS.map((shop) => {
    const link = h('a', { href: shop.url(encodeURIComponent(query)), target: '_blank', rel: 'noopener noreferrer' },
      h('span', { textContent: shop.name }), h('span', { textContent: '↗', ariaHidden: 'true' }));
    link.addEventListener('click', () => {
      const store = $('#infoStore');
      const value = shop.hosts.length ? shop.name : '';
      if (!store.value || store.value === autoStore) store.value = autoStore = value;
    });
    return link;
  }));
}

$('#searchBtn').addEventListener('click', () => {
  const box = $('#shopBox');
  box.hidden = !box.hidden;
  $('#searchBtn').setAttribute('aria-expanded', String(!box.hidden));
  updateShopLinks();
});

let photoSeq = 0;
// 터치 기기에는 Ctrl+V나 끌어오기 안내를 하지 않는다.
if (matchMedia('(pointer: coarse)').matches) {
  $('#dropText').replaceChildren('눌러서 옷 사진을 찍거나', document.createElement('br'), '앨범에서 골라 주세요');
}
const dropHint = [...$('#dropText').childNodes];

const safeUrl = (url) => (/^https?:\/\//i.test(url || '') ? url : '');
const toPrice = (text) => Number(String(text ?? '').replace(/[^0-9]/g, '')) || 0;

function readInfo() {
  return {
    name: $('#infoName').value.trim(),
    price: toPrice($('#infoPrice').value),
    store: $('#infoStore').value.trim(),
    pageUrl: safeUrl($('#infoUrl').value.trim()),
  };
}

$('#infoPrice').addEventListener('input', (e) => {
  const clean = e.target.value.replace(/[^\d,]/g, '');
  if (clean !== e.target.value) {
    e.target.value = clean;
    message('#addMsg', '가격은 숫자만 넣을 수 있어요.', true);
  }
});
$('#infoUrl').addEventListener('change', (e) => {
  const value = e.target.value.trim();
  if (value && !safeUrl(value)) {
    e.target.value = '';
    message('#addMsg', '상품 페이지 주소는 http 또는 https로 시작해야 해요.', true);
  }
});

function clearInfo() {
  for (const sel of ['#infoName', '#infoPrice', '#infoStore', '#infoUrl', '#imageUrl']) $(sel).value = '';
}

// 이전 사진이 다른 옷으로 담기지 않도록 선택을 비운다.
function clearPhoto() {
  photoSeq++;
  generation++;
  state.photo = null;
  state.art = null;
  state.gen = null;
  state.display = null;
  state.judged = null;
  state.busy = false;
  $('#photo').value = '';
  for (const sel of ['#photoPreview', '#genImage']) {
    const img = $(sel);
    URL.revokeObjectURL(img.src);
    img.removeAttribute('src');
    img.hidden = true;
  }
  $('#analysis').hidden = true;
  $('#aiStatus').textContent = '';
  $('#aiFacts').replaceChildren();
  $('#dropText').replaceChildren(...dropHint);
  $('#colorPick').value = '';
  $('#fabricPick').value = '';
  $('#useMine').disabled = true;
}

const setStatus = (text, error = false) => {
  const node = $('#aiStatus');
  node.textContent = text;
  node.classList.toggle('error', error);
};

// AI가 판단한 내용(또는 직접 고른 내용)을 보여준다.
// 고른 원단, 아니면 이름·설명에서 알아낸 원단, 아니면 종류에 맞는 기본 원단
const fabricGuess = () => guessFabric([$('#infoName').value, design.desc].join(' '));
function fabricLabel() {
  const picked = $('#fabricPick').value;
  if (picked) return FABRIC_NAMES[picked];
  const guess = fabricGuess();
  return guess ? `${FABRIC_NAMES[guess]} (이름에서 알아냄)` : '종류에 맞는 기본 원단';
}

function renderFacts() {
  const kind = $('#kindPick').value;
  const rows = [
    ['종류', `${kind} (${CATEGORIES[state.addCat].label})`],
    ['색상', $('#colorPick').value || '선택 안 함'],
    ['핏', hasFit(state.addCat, kind) ? FIT_NAMES[state.addFit] : '해당 없음'],
    ['원단', fabricLabel()],
  ];
  const j = state.judged;
  const why = j
    ? `AI 확신도 ${Math.round(j.score * 100)}%${j.ranked.length > 1 ? ` · 다른 후보: ${j.ranked.slice(1, 3).map((r) => `${r.kind} ${Math.round(r.score * 100)}%`).join(', ')}` : ''}`
    : '직접 고른 값이에요.';
  $('#aiFacts').replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { textContent: k }), h('dd', { textContent: v })]),
    h('dd', { className: 'why', textContent: why }));
}

let generation = 0;

// 옷장에 보여 줄 평면 옷 이미지를 정한다.
// - 옷 설명으로 만든 이미지는 그대로 쓰고,
// - 올린 사진은 배경을 흰색으로 정리해 쓴다. (3D 마네킹에는 이 이미지가 아니라 색·원단·핏 정보만 쓰인다.)
async function regenerate() {
  if (!state.photo) return;
  const img = $('#genImage');
  const show = (blob, caption) => {
    state.gen = blob;
    URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(blob);
    img.hidden = false;
    $('#genCaption').textContent = caption;
  };
  if (state.display) {
    generation++;
    state.busy = false;
    show(state.display, '설명으로 만든 옷 이미지');
    $('#useMine').disabled = false;
    return;
  }
  const mine = ++generation;
  state.busy = true;
  state.gen = null;
  $('#useMine').disabled = true;
  img.hidden = true;
  $('#genWait').textContent = '정리하는 중…';
  try {
    const result = await whitenBackground(state.photo, { strength: 50 });
    if (mine !== generation) return;
    const blob = await new Promise((resolve, reject) =>
      result.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 변환 실패'))), 'image/png'));
    show(blob, '정리한 옷 사진 (옷장에 보여요)');
  } catch (err) {
    if (mine !== generation) return;
    console.error(err);
    $('#genWait').textContent = '이미지를 정리하지 못했어요';
    setStatus('옷 이미지를 정리하지 못했어요. 그래도 옷장에 담으면 올린 사진으로 담겨요.', true);
  }
  if (mine === generation) {
    state.busy = false;
    $('#useMine').disabled = false;
  }
}

// 올린 사진을 AI가 살펴 종류·핏을 정하고, 그에 맞는 옷 이미지를 만든다.
async function analysePhoto(seq) {
  setStatus('AI가 옷을 살펴보는 중…');
  const ai = await import('./ai.js');
  let judged = null;
  let waiting = true; // 판단이 끝난 뒤에 늦게 오는 진행률은 무시한다.
  try {
    judged = await ai.classify(state.photo, (p) => {
      if (waiting && seq === photoSeq) setStatus(`AI 모델을 내려받는 중… ${Math.round(p * 100)}% (처음 한 번만 내려받아요)`);
    });
    waiting = false;
  } catch (err) {
    waiting = false;
    console.warn('AI 판단 실패', err);
    if (seq !== photoSeq) return;
    $('#manualBox').open = true;
    setStatus('AI 모델을 불러오지 못했어요(인터넷 연결이 필요해요). 아래에서 종류를 직접 골라 주세요.', true);
  }
  if (seq !== photoSeq) return;
  if (judged) {
    state.addCat = judged.cat;
    state.judged = judged;
    renderAddPanel(true);
    $('#kindPick').value = judged.kind;
    const unsure = judged.score < 0.4;
    // 확신이 낮으면 고칠 수 있게 직접 고르기 칸을 열어 둔다.
    if (unsure) $('#manualBox').open = true;
    setStatus(unsure
      ? `AI가 "${judged.kind}"${ro(judged.kind)} 판단했지만 확신이 낮아요. 아래에서 확인해 주세요.`
      : `AI가 "${judged.kind}"${ro(judged.kind)} 판단했어요.`);
  }
  state.art = await cutout(state.photo, 28);
  if (seq !== photoSeq) return;
  const fit = await ai.estimateFit(state.art, state.addCat, $('#kindPick').value);
  state.addFit = fit || 'regular';
  state.fitChosen = false;
  // 설명으로 만든 옷은 설명에 적은 핏을 따른다. (바지의 오버핏은 와이드핏)
  // 상품명에 핏이 적혀 있으면 그것도 따른다. (예: "데님 오버핏 자켓")
  const hint = state.fitHint || translate($('#infoName').value).fit;
  if (hint && fit) { state.addFit = state.addCat === 'bottom' && hint === 'over' ? 'wide' : hint; state.fitChosen = true; }
  renderFitPick();
  updateShopLinks();
  renderFacts();
  await regenerate();
}

async function setPhoto(file, { display = null, fit = '' } = {}) {
  if (!file) return;
  if (!file.type.startsWith('image/')) return message('#addMsg', '이미지 파일만 넣을 수 있어요.', true);
  clearPhoto();
  state.display = display;
  state.fitHint = fit;
  const seq = photoSeq;
  try {
    message('#addMsg', '사진을 읽는 중…');
    const photo = await shrink(file);
    const found = await features(photo);
    if (seq !== photoSeq) return; // 분석 중에 다른 사진을 골랐음
    state.photo = photo;
    const preview = $('#photoPreview');
    preview.src = URL.createObjectURL(photo);
    preview.hidden = false;
    $('#analysis').hidden = false;
    $('#dropText').textContent = file.name;
    $('#colorPick').value = found.color;
    message('#addMsg', '');
    await analysePhoto(seq);
  } catch (err) {
    if (seq === photoSeq) message('#addMsg', err.message, true);
  }
}

async function addToCloset(blob, extra, choice) {
  const item = {
    id: crypto.randomUUID(),
    cat: choice.cat,
    kind: choice.kind,
    size: choice.size,
    blob,
    tolerance: 28,
    createdAt: Date.now(),
    ...extra,
  };
  const art = await cutout(blob, item.tolerance);
  await putItem(item);
  await autoFit(item);
  state.items.set(item.id, item);
  state.arts.set(item.id, art);
}

const currentChoice = () => ({ cat: state.addCat, kind: $('#kindPick').value, size: $('#sizePick').value });

$('#useMine').addEventListener('click', async () => {
  const info = readInfo();
  const choice = currentChoice();
  const fitted = hasFit(choice.cat, choice.kind);
  try {
    await addToCloset(state.photo, {
      name: info.name || [$('#colorPick').value, choice.kind].filter(Boolean).join(' '),
      source: info.store || '내 사진',
      price: info.price,
      pageUrl: info.pageUrl,
      // AI가 만든 옷 이미지와 판단한 핏(품 여유)을 함께 저장한다.
      ...(state.gen ? { thumb: state.gen } : {}),
      ...(fitted ? { cut: FIT_NAMES[state.addFit], adjust: { loose: fitInfo(state.addFit).loose } } : {}),
      // 핏을 직접 골랐거나 설명·상품명에 핏이 적혀 있으면 자동 조정이 다시 바꾸지 않는다.
      ...(state.fitChosen ? { autoFit: 2 } : {}),
      // 3D 마네킹의 원단 질감: 직접 고른 값, 없으면 이름에서 알아낸 값
      ...(($('#fabricPick').value || fabricGuess()) ? { fabric: $('#fabricPick').value || fabricGuess() } : {}),
    }, choice);
    clearInfo();
    clearPhoto();
    message('#addMsg', '옷장에 담았어요. 화면 위의 "옷장 열기"를 눌러 입혀 보세요.');
  } catch (err) {
    message('#addMsg', `담지 못했어요: ${err.message}`, true);
  }
});

// 이미지 주소로 가져오기. data: 주소는 바로 읽고, 웹 주소는 서버가 대신 받아 온다.
async function importUrl(address) {
  const url = address.trim();
  if (!/^(https?:\/\/|data:image\/)/i.test(url)) {
    return message('#addMsg', 'http 또는 https로 시작하는 이미지 주소를 넣어 주세요.', true);
  }
  message('#addMsg', '이미지를 가져오는 중…');
  try {
    const web = /^http/i.test(url);
    const res = await fetch(web ? `/api/import?url=${encodeURIComponent(url)}` : url,
      web ? { headers: { 'x-closet': '1' } } : {});
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || '이미지를 가져오지 못했어요.');
    const blob = await res.blob();
    await setPhoto(new File([blob], '가져온 이미지', { type: blob.type }));
    // 알려진 쇼핑몰의 주소면 판매처를 채운다.
    const host = web ? new URL(url).hostname : '';
    const shop = SHOPS.find((s) => s.hosts.some((x) => host === x || host.endsWith(`.${x}`)));
    if (shop && (!$('#infoStore').value || $('#infoStore').value === autoStore)) {
      $('#infoStore').value = autoStore = shop.name;
    }
  } catch (err) {
    message('#addMsg', err.message, true);
  }
}

// 붙여 넣거나 끌어온 자료에서 이미지 파일 또는 이미지 주소를 꺼낸다.
function takeImage(data) {
  const file = [...(data?.files || [])].find((f) => f.type.startsWith('image/'));
  if (file) {
    setPhoto(file);
    return true;
  }
  const html = data?.getData('text/html') || '';
  const fromHtml = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src');
  const text = (data?.getData('text/uri-list') || data?.getData('text/plain') || '').split('\n')[0].trim();
  const url = fromHtml || text;
  if (/^(https?:\/\/|data:image\/)/i.test(url)) {
    importUrl(url);
    return true;
  }
  return false;
}

$('#urlBtn').addEventListener('click', () => importUrl($('#imageUrl').value));
$('#imageUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') importUrl(e.target.value); });

$('#pasteBtn').addEventListener('click', async () => {
  try {
    for (const entry of await navigator.clipboard.read()) {
      const type = entry.types.find((t) => t.startsWith('image/'));
      if (type) return setPhoto(new File([await entry.getType(type)], '붙여 넣은 이미지', { type }));
      if (entry.types.includes('text/plain')) {
        return importUrl(await (await entry.getType('text/plain')).text());
      }
    }
    message('#addMsg', '복사된 이미지가 없어요. 옷 이미지를 우클릭해 "이미지 복사"를 먼저 눌러 주세요.', true);
  } catch {
    message('#addMsg', '클립보드를 읽지 못했어요. 이 화면에서 Ctrl+V를 눌러 주세요.', true);
  }
});

// 쇼핑몰 상품 카드의 글자 부분: 상품명, 가격, 판매처
function productText({ name, price, store, pageUrl }) {
  const url = safeUrl(pageUrl);
  return [
    url
      ? h('a', { className: 'title', href: url, target: '_blank', rel: 'noopener noreferrer', textContent: name, title: name })
      : h('span', { className: 'title', textContent: name, title: name }),
    price
      ? h('span', { className: 'price', textContent: `₩${price.toLocaleString('ko-KR')}` })
      : h('span', { className: 'price none', textContent: '가격 정보 없음' }),
    h('span', { className: 'store', textContent: store }),
  ];
}

// ───────── 3. 옷장 & 착용 ─────────
const isWorn = (item) => state.worn[slotOf(item)] === item.id;

function toggleWear(item) {
  const slot = slotOf(item);
  if (isWorn(item)) {
    delete state.worn[slot];
    if (state.adjustCat === slot) state.adjustCat = null;
  } else {
    state.worn[slot] = item.id;
    state.adjustCat = slot;
  }
  save('worn', state.worn);
  renderStage();
}

// 휴지통으로 옮긴다. 옷은 지워지지 않고, 입고 있었다면 벗긴다.
async function moveToTrash(items) {
  if (!items.length) return;
  try {
    for (const item of items) {
      const trashedAt = Date.now();
      await putItem({ ...item, trashedAt });
      item.trashedAt = trashedAt;
      if (isWorn(item)) delete state.worn[slotOf(item)];
    }
    message('#wdMsg', `${items.length}개를 휴지통으로 옮겼어요.`);
  } catch (err) {
    message('#wdMsg', `휴지통으로 옮기지 못했어요: ${err.message}`, true);
  }
  save('worn', state.worn);
  renderCloset();
  renderStage();
}

async function restoreItems(items) {
  if (!items.length) return;
  try {
    for (const item of items) {
      const kept = { ...item };
      delete kept.trashedAt;
      await putItem(kept);
      delete item.trashedAt;
    }
    message('#wdMsg', `${items.length}개를 옷장으로 되돌렸어요.`);
  } catch (err) {
    message('#wdMsg', `되돌리지 못했어요: ${err.message}`, true);
  }
  renderCloset();
}

// 휴지통에 있는 옷만 완전히 삭제한다.
async function deleteForever(items) {
  const targets = items.filter((i) => i.trashedAt);
  if (!targets.length) return;
  const what = targets.length === 1 ? `'${targets[0].name}'${jong(targets[0].name) ? '을' : '를'}` : `선택한 옷 ${targets.length}개를`;
  if (!confirm(`${what} 완전히 삭제할까요? 삭제하면 되돌릴 수 없어요.`)) return;
  try {
    for (const item of targets) {
      await deleteItem(item.id);
      state.items.delete(item.id);
      state.arts.delete(item.id);
    }
    message('#wdMsg', `${targets.length}개를 완전히 삭제했어요.`);
  } catch (err) {
    message('#wdMsg', `삭제하지 못했어요: ${err.message}`, true);
  }
  renderCloset();
}

// 옷장의 상품 정보 보기와 고치기
function infoEditor(item) {
  const field = (key, label, value) =>
    h('input', { type: 'text', name: key, value: value || '', placeholder: label, 'aria-label': label, maxLength: 500 });
  const form = h('form', {},
    field('name', '상품명', item.name),
    field('price', '가격 (원)', item.price),
    field('store', '판매처', item.source),
    field('url', '상품 페이지 주소', item.pageUrl),
    h('button', { type: 'submit', textContent: '저장' }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    item.name = data.get('name').trim() || item.name;
    item.price = toPrice(data.get('price'));
    item.source = data.get('store').trim();
    item.pageUrl = safeUrl(data.get('url').trim());
    await putItem(item);
    renderCloset();
    renderStage();
  };
  return h('details', {}, h('summary', { textContent: '상품 정보' }),
    ...productText({ name: item.name, price: item.price, store: item.source, pageUrl: item.pageUrl }),
    form);
}

// 옷장의 옷 아래에 붙는 사이즈 선택, 맞음새, 상품 정보
function itemTools(item) {
  const size = h('select', { 'aria-label': `${item.name} 사이즈` });
  options(size, sizeOptions(item.cat, state.profile), item.size);
  size.onchange = async () => {
    item.size = size.value;
    await putItem(item);
    renderCloset();
    renderStage();
  };
  const meta = [item.kind, item.cut, isRecommended(item.cat, item.size, state.profile) ? '추천 사이즈' : ''].filter(Boolean).join(' · ');
  return [h('span', { className: 'wd-meta', textContent: meta }), size, infoEditor(item)];
}

function wornEntries() {
  const result = {};
  for (const [slot, id] of Object.entries(state.worn)) {
    const item = state.items.get(id);
    if (item) result[slot] = { item, art: state.arts.get(id) };
  }
  return result;
}

let drawing = 0;
let lastDraw = Promise.resolve(); // 마지막으로 시작한 마네킹 그리기 (프리셋 사진을 찍기 전에 기다린다)
async function drawMannequin() {
  if (!viewer) return;
  const mine = ++drawing;
  try {
    // 체형 특이사항(shape)은 마네킹 모양을, features는 추천 사이즈(3D 옷의 조임 정도)를 바꾼다.
    const base = state.profile || { ...examples[state.previewGender], features: checkedFeatures() };
    await viewer.update({ ...base, shape: base.features || [] }, wornEntries(), { closed: state.outerClosed });
    // "내 정보 되돌리기"가 있는 안내는 뒤이은 그리기가 지우지 않는다.
    if (mine === drawing && !$('#stageMsg .undo-body')) message('#stageMsg', state.profile ? '' : '예시 체형이에요. 신체 정보를 저장해 주세요.');
  } catch (err) {
    console.error(err);
    message('#stageMsg', `마네킹을 그리지 못했어요: ${err.message}`, true);
  }
}

function renderStage() {
  lastDraw = drawMannequin();
  const worn = wornEntries();
  const rank = Object.keys(CATEGORIES);
  const order = Object.keys(worn).sort((a, b) => rank.indexOf(worn[a].item.cat) - rank.indexOf(worn[b].item.cat));
  $('#wornList').replaceChildren(...order.map((slot) => {
    const { item } = worn[slot];
    return h('li', {
      textContent: [CATEGORIES[item.cat].label, item.name, item.size, isRecommended(item.cat, item.size, state.profile) ? '추천' : '']
        .filter(Boolean).join(' · '),
    });
  }));
  $('#undressAll').disabled = !order.length;
  renderPresetSave();
  renderOuterMode(worn);
  $('#wornPanel').hidden = !order.length;
  renderAdjust(worn, order);
  wardrobe.sync();
}

// 겉옷 여밈·열기 버튼. 겉옷을 입었을 때만 누를 수 있다.
function renderOuterMode(worn) {
  for (const button of document.querySelectorAll('#outerMode button')) {
    button.setAttribute('aria-pressed', String((button.dataset.closed === 'true') === state.outerClosed));
    button.disabled = !worn.outer;
  }
}

for (const button of document.querySelectorAll('#outerMode button')) {
  button.onclick = () => {
    state.outerClosed = button.dataset.closed === 'true';
    save('outerClosed', state.outerClosed);
    renderOuterMode(wornEntries());
    drawMannequin();
  };
}

// 착용 모양(품)을 스스로 맞춘다: 옷 종류마다 흔히 입는 품을 기본으로 하고,
// 이름에 핏이 적혀 있으면(오버핏·와이드·슬림 등) 그것을 따른다. 옷마다 한 번만 한다.
// (옷 사진의 윤곽으로 재는 방식은 바지를 모두 와이드핏으로, 상의를 대부분 슬림핏으로 잘못 봐서 쓰지 않는다)
const KIND_LOOSE = {
  '가디건': 0.3, '후드 집업': 0.5, '바람막이': 0.5, '자켓': 0, '코트': 0.3, '패딩': 0.6, '롱 패딩': 0.5,
  '반팔 티셔츠': 0.2, '긴팔 티셔츠': 0.2, '민소매': 0, '카라 티셔츠': 0, '셔츠': 0.1, '니트': 0.3, '맨투맨': 0.6, '후드티': 0.7,
  '청바지': 0.3, '슬랙스': 0.2, '면바지': 0.3, '와이드 팬츠': 1.6, '카고 팬츠': 0.9, '커브드 팬츠': 1, '트레이닝 팬츠': 0.5, '반바지': 0.4,
};
function looseOf(item) {
  const name = item.name || '';
  if (/슬림|스키니|타이트/.test(name)) return -0.6;
  if (/오버핏|오버사이즈|루즈|박시|와이드/.test(name)) return item.cat === 'bottom' ? 1.6 : 1.5;
  return KIND_LOOSE[item.kind] ?? 0;
}
async function autoFit(item) {
  if (item.autoFit >= 2 || !hasFit(item.cat, item.kind)) return;
  item.autoFit = 2;
  // 사진으로 잰 예전 값(슬림 -0.8 · 레귤러 0 · 와이드 1.6 · 오버 2)이거나 값이 없을 때만 바꾼다. 직접 맞춘 값은 둔다.
  const old = item.adjust?.loose;
  if (old === undefined || [-0.8, 0, 1.6, 2].includes(old)) {
    const loose = looseOf(item);
    item.adjust = { ...item.adjust, loose };
    item.cut = FIT_NAMES[loose <= -0.4 ? 'slim' : loose >= 1.2 ? (item.cat === 'bottom' ? 'wide' : 'over') : 'regular'];
  }
  await putItem(item);
}

function renderAdjust(worn, order) {
  $('#adjustBox').hidden = !order.length;
  if (!order.length) return;
  if (!order.includes(state.adjustCat)) state.adjustCat = order[0];
  const slot = state.adjustCat;
  const { item } = worn[slot];
  const { cat } = item;
  const label = (s) => (worn[s].item.cat === 'accessory' ? worn[s].item.kind : CATEGORIES[worn[s].item.cat].label);

  chips($('#adjustTabs'), order.map((s) => [s, label(s)]), slot, (c) => {
    state.adjustCat = c;
    renderAdjust(worn, order);
  });

  item.adjust = { ...defaultAdjust, ...item.adjust };
  const slider = (label, value, min, max, step, onDone) => {
    const out = h('output', { textContent: value });
    const input = h('input', { type: 'range', min, max, step });
    input.value = value;
    input.oninput = () => { out.textContent = input.value; };
    input.onchange = () => onDone(Number(input.value));
    return h('label', { className: 'slider' }, label, input, out);
  };
  const adjuster = (label, key, min, max, step) =>
    slider(label, item.adjust[key], min, max, step, async (v) => {
      item.adjust[key] = v;
      drawMannequin();
      await putItem(item);
    });

  const shoes = cat === 'shoes';
  const sock = cat === 'socks';
  const sized = shoes || cat === 'accessory';
  const controls = [
    sock ? null : adjuster(sized ? '크기' : '품 (여유)', 'loose', -1, 2, 0.1),
    sized ? null : adjuster('기장', 'length', 0.7, 1.3, 0.02),
    // 양말은 사진의 원단 색만 쓴다.
    sock ? null : adjuster('사진 확대', 'texScale', 0.5, 2, 0.02),
    sock ? null : adjuster('사진 좌우', 'texX', -0.4, 0.4, 0.01),
    sock ? null : adjuster('사진 상하', 'texY', -0.4, 0.4, 0.01),
    slider('배경 지우기', item.tolerance, 0, 90, 2, async (v) => {
      item.tolerance = v;
      state.arts.set(item.id, await cutout(item.blob, v));
      await putItem(item);
      renderCloset();
      drawMannequin();
    }),
  ].filter(Boolean);

  if (shoes) {
    const box = h('input', { type: 'checkbox', checked: item.adjust.flip });
    box.onchange = async () => {
      item.adjust.flip = box.checked;
      drawMannequin();
      await putItem(item);
    };
    controls.push(h('label', { className: 'check' }, box, '신발 사진 앞뒤 뒤집기'));
  }

  controls.push(h('button', {
    type: 'button',
    textContent: '조정값 초기화',
    onclick: async () => {
      item.adjust = { ...defaultAdjust };
      await putItem(item);
      renderStage();
    },
  }));
  $('#adjustControls').replaceChildren(...controls);
}

// ───────── 시작 ─────────
function initAddPanel() {
  options($('#colorPick'), [['', '색상 선택 안 함'], ...Object.keys(PALETTE)]);
  for (const sel of ['#colorPick', '#kindPick']) $(sel).addEventListener('change', updateShopLinks);
  $('#colorPick').addEventListener('change', () => { if (state.photo) { state.judged = null; renderFacts(); } });
  $('#kindPick').addEventListener('change', () => { renderFitPick(); onManualChange(); });
  $('#fitPick').addEventListener('change', (e) => { state.addFit = e.target.value; state.fitChosen = true; onManualChange(); });
  options($('#fabricPick'), [['', '자동 (이름·종류에 맞춤)'], ...Object.entries(FABRIC_NAMES)]);
  $('#fabricPick').addEventListener('change', () => { if (state.photo) renderFacts(); });
  $('#keyword').addEventListener('input', updateShopLinks);
  $('#photo').addEventListener('change', (e) => setPhoto(e.target.files[0]));

  // 쇼핑몰 등에서 복사한 이미지를 붙여 넣기. 입력 칸에 글자를 붙여 넣는 것은 그대로 둔다.
  document.addEventListener('paste', (e) => {
    const hasFile = [...(e.clipboardData?.files || [])].some((f) => f.type.startsWith('image/'));
    if (!hasFile && e.target.closest?.('input, textarea')) return;
    if (takeImage(e.clipboardData)) e.preventDefault();
  });

  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (!takeImage(e.dataTransfer)) {
      message('#addMsg', '이미지를 받지 못했어요. 우클릭해 "이미지 복사"한 뒤 Ctrl+V를 눌러 주세요.', true);
    }
  });
}

async function initViewer() {
  try {
    const [{ createViewer }, { DEFAULT_ADJUST }, { EXAMPLE_PROFILES }] = await Promise.all([
      import('./viewer.js'), import('./garments.js'), import('./human.js'),
    ]);
    examples = EXAMPLE_PROFILES;
    defaultAdjust = DEFAULT_ADJUST;
    viewer = createViewer($('#stage'));
  } catch (err) {
    console.error(err);
    $('#stage').replaceChildren(h('p', {
      className: 'stage-note',
      textContent: '이 브라우저에서는 3D 화면을 열 수 없어요. 최신 크롬이나 엣지에서 하드웨어 가속을 켜 주세요.',
    }));
    return;
  }
  for (const button of document.querySelectorAll('[data-angle]')) {
    button.onclick = () => viewer.view((Number(button.dataset.angle) * Math.PI) / 180);
  }
  $('#autoRotate').onclick = (e) => {
    const on = e.target.getAttribute('aria-pressed') !== 'true';
    e.target.setAttribute('aria-pressed', String(on));
    viewer.setAutoRotate(on);
  };
}

// ───────── 옷 설명으로 이미지 만들기 (Pollinations.ai) ─────────
// 설명을 영어로 바꿔 무료 이미지 생성 주소에 넣고, <img>로 불러온다. (가입·결제·키 없음)
const design = { seq: 0, url: '', original: '', cut: false, timer: 0, desc: '', direct: false, blobUrl: '', startedAt: 0, fit: '', active: false, raw: null };
const designImg = $('#designImg');

function designWait(text, busy = true) {
  $('#designWait').hidden = false;
  $('#designWait').classList.toggle('busy', busy);
  $('#designMsg').textContent = text;
  designImg.hidden = true;
}

function designFail(text) {
  clearTimeout(design.timer);
  design.active = false;
  tickCooldown();
  designWait(text, false);
  for (const sel of ['#designUse', '#designCut']) $(sel).disabled = true;
  $('#designAgain').disabled = cooldownUntil > Date.now();
}

// 무료 서비스는 한 곳(IP)에서 45초에 한 장만 만들어 준다. 그 사이에는 누를 수 없게 하고 남은 시간을 보여 준다.
const COOLDOWN = 45000;
let cooldownUntil = load('designCooldown', 0);
let cooldownTimer = 0;

function tickCooldown() {
  clearInterval(cooldownTimer);
  const update = () => {
    const left = Math.ceil((cooldownUntil - Date.now()) / 1000);
    const waiting = left > 0;
    // 대기 중이거나 자동 재시도 중에는 누를 수 없고, 남은 시간을 보여 준다.
    $('#descBtn').disabled = waiting || design.active;
    $('#descBtn').textContent = waiting ? `${left}초 후 다시 생성 가능` : design.active ? '만드는 중…' : '만들기';
    $('#designAgain').textContent = waiting ? `다시 만들기 (${left}초)` : '다시 만들기';
    if (waiting && design.seq) $('#designAgain').disabled = true;
    if (!waiting && !design.active) clearInterval(cooldownTimer);
  };
  update();
  if (cooldownUntil > Date.now()) cooldownTimer = setInterval(update, 1000);
}

// 처음 요청하면 45초를 세고, 서비스가 더 기다리라고 하면 그만큼 늘린다. (줄이지는 않는다.)
function startCooldown(ms = COOLDOWN) {
  cooldownUntil = Date.now() + ms;
  save('designCooldown', cooldownUntil);
  tickCooldown();
}

// 서버가 붐비면(429·한도·에러 응답) 에러 화면을 바로 띄우지 않고, 15초 기다렸다가 최대 2번까지 자동으로 다시 시도한다.
// 서비스가 더 오래 기다리라고 하면(retry-after) 그만큼 기다린다. 시도마다 무료 한도(45초에 1장)가 소모되므로
// 너무 일찍 다시 보내 한도에 걸리는 일을 피하기 위해서다.
const RETRY_WAIT = 15;
const MAX_RETRIES = 2;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 이미지를 불러온다. 불러오는 동안 안내 문구와 돌아가는 표시를 보여 주고, onload가 끝나면 이미지를 보여 준다.
// 이 서비스는 브라우저의 직접 요청을 막으므로 이 사이트의 서버가 대신 받아 오고,
// 서버가 없는 곳(정적 호스팅)에서는 <img>로 직접 불러와 보여 주기만 한다.
async function designLoad(src, seq) {
  const arm = () => {
    clearTimeout(design.timer);
    design.timer = setTimeout(() => {
      if (seq === design.seq) designFail('이미지를 만드는 데 너무 오래 걸려요. 잠시 뒤에 "다시 만들기"를 눌러 주세요.');
    }, 100000);
  };
  designImg.onload = () => {
    if (seq !== design.seq) return;
    clearTimeout(design.timer);
    design.active = false;
    tickCooldown();
    $('#designWait').hidden = true;
    designImg.hidden = false;
    $('#designAgain').disabled = cooldownUntil > Date.now();
    for (const sel of ['#designUse', '#designCut']) $(sel).disabled = design.direct;
    if (design.direct) message('#descMsg', '이 환경에서는 이미지를 보기만 할 수 있어요. 옷장에 담으려면 이 사이트의 서버를 켠 상태에서 만들어 주세요.', true);
  };
  designImg.onerror = () => {
    if (seq === design.seq) designFail('이미지를 불러오지 못했어요. 잠시 뒤에 "다시 만들기"를 눌러 주세요.');
  };
  design.direct = false;
  design.active = true;
  tickCooldown();
  try {
    for (let attempt = 0; ; attempt++) {
      arm();
      // 시도할 때마다 45초를 다시 센다.
      design.startedAt = Date.now();
      startCooldown();
      const res = await fetch(`/api/design?url=${encodeURIComponent(src)}`, { headers: { 'x-closet': '1' } });
      if (seq !== design.seq) return;
      let blob = null;
      let body = null;
      if (res.ok) {
        blob = await res.blob();
        // 에러 안내 그림처럼 아주 작은 이미지는 실패로 본다.
        if (blob.size < 4096) { body = { busy: true, message: '이미지를 만들지 못했어요.' }; blob = null; }
      } else {
        body = await res.json().catch(() => null);
        // 서버가 이 주소를 모르면(정적 호스팅) 브라우저가 직접 불러온다.
        if (!body) throw new Error('no-server');
      }
      if (blob) {
        design.raw = blob;
        await showDesign(seq);
        return;
      }
      if (!body.busy) return designFail(body.message || '이미지를 만들지 못했어요.');
      if (attempt >= MAX_RETRIES) {
        return designFail(`지금은 이미지를 만들 수 없어요. 자동으로 ${MAX_RETRIES}번 더 시도했어요. 잠시 뒤에 "다시 만들기"를 눌러 주세요.`);
      }
      // 에러 화면 대신 안내 문구로 기다린다.
      clearTimeout(design.timer);
      const seconds = Math.max(RETRY_WAIT, Math.ceil(body.wait || 0));
      for (let left = seconds; left > 0; left--) {
        designWait(`서버가 붐벼서 ${left}초 뒤에 자동으로 다시 시도해요 (${attempt + 1}/${MAX_RETRIES})`);
        await sleep(1000);
        if (seq !== design.seq) return;
      }
      designWait(`옷을 디자인하는 중이에요... (다시 시도 ${attempt + 1}/${MAX_RETRIES})`);
    }
  } catch (err) {
    if (seq !== design.seq) return;
    if (err.message !== 'no-server' && err.name !== 'TypeError') return designFail('이미지를 만들지 못했어요. 잠시 뒤에 "다시 만들기"를 눌러 주세요.');
    design.direct = true;
    designImg.removeAttribute('crossorigin');
    designImg.src = src; // Origin 헤더가 없는 평범한 <img> 요청은 막히지 않는다.
  }
}

// 받은 원본을 보여 준다. "흰 배경 자동 정리"가 켜져 있으면 배경을 흰색으로 정리하고 옷을 가운데에 맞춘 이미지를 보여 준다.
async function showDesign(seq) {
  let blob = design.raw;
  design.cut = false;
  $('#designCut').textContent = '흰 배경 투명하게';
  if ($('#designClean').checked) {
    try {
      const result = await whitenBackground(design.raw, { strength: Number($('#designStrength').value) });
      if (seq !== design.seq) return;
      if (result.changed) {
        blob = await new Promise((resolve, reject) =>
          result.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 변환 실패'))), 'image/png'));
      }
    } catch (err) {
      console.warn('배경 정리 실패', err); // 정리하지 못해도 원본을 보여 준다.
    }
  }
  if (seq !== design.seq) return;
  URL.revokeObjectURL(design.blobUrl);
  design.blobUrl = URL.createObjectURL(blob);
  designImg.src = design.blobUrl;
}

$('#designClean').addEventListener('change', () => { if (design.raw && !design.active) showDesign(design.seq); });
let strengthTimer = 0;
$('#designStrength').addEventListener('input', (e) => {
  $('#designStrengthOut').textContent = e.target.value;
  clearTimeout(strengthTimer);
  strengthTimer = setTimeout(() => { if (design.raw && !design.active && $('#designClean').checked) showDesign(design.seq); }, 250);
});

function startDesign(keepWords = false) {
  const text = keepWords ? design.desc : $('#descInput').value.trim();
  if (!text) return message('#descMsg', '만들 옷을 설명해 주세요. 예) 베이지 오버핏 트렌치코트', true);
  const { english, ignored, fit } = translate(text);
  if (!english) return message('#descMsg', '옷 종류를 알아듣지 못했어요. 예) 코트, 청바지, 후드티처럼 옷 이름을 넣어 주세요.', true);
  if (cooldownUntil > Date.now()) return message('#descMsg', `무료 서비스는 45초에 한 장만 만들 수 있어요. ${Math.ceil((cooldownUntil - Date.now()) / 1000)}초 후 다시 생성 가능해요.`, true);
  design.desc = text;
  design.fit = fit;
  message('#descMsg', ignored.length ? `알아듣지 못해 뺀 말: ${ignored.join(', ')}` : '');
  $('#descPrompt').textContent = `영어 설명: ${english}`;
  $('#designBox').hidden = false;
  design.seq++;
  design.cut = false;
  design.raw = null;
  $('#designCut').textContent = '흰 배경 투명하게';
  for (const sel of ['#designUse', '#designCut', '#designAgain']) $(sel).disabled = true;
  designWait('옷을 디자인하는 중이에요...');
  // 같은 설명이라도 누를 때마다 다른 결과가 나오도록 새 번호(seed)를 쓴다.
  design.url = imageUrl(buildPrompt(english), Math.floor(Math.random() * 1e6));
  design.startedAt = Date.now();
  startCooldown();
  designLoad(design.url, design.seq);
}

$('#descBtn').addEventListener('click', () => startDesign());
$('#descInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') startDesign(); });
$('#designAgain').addEventListener('click', () => startDesign(true));
tickCooldown();

// 흰 배경이 옷을 가리지 않게: 곱하기 합성(겹쳐 놓을 때 흰색이 비치게)과 흰 배경 투명화
function applyMultiply() {
  const on = $('#designMultiply').checked;
  designImg.classList.toggle('multiply', on);
  save('designMultiply', on);
}
$('#designMultiply').checked = load('designMultiply', true);
$('#designMultiply').addEventListener('change', applyMultiply);
applyMultiply();

// 지금 보이는 이미지를 PNG로 읽는다.
const designBlob = () => new Promise((resolve, reject) => {
  const canvas = document.createElement('canvas');
  canvas.width = designImg.naturalWidth;
  canvas.height = designImg.naturalHeight;
  canvas.getContext('2d').drawImage(designImg, 0, 0);
  try {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지를 읽지 못했어요.'))), 'image/png');
  } catch {
    reject(new Error('이 이미지는 보안 때문에 픽셀을 읽을 수 없어요.'));
  }
});

$('#designCut').addEventListener('click', async () => {
  const button = $('#designCut');
  if (design.cut) {
    designImg.src = design.original;
    design.cut = false;
    button.textContent = '흰 배경 투명하게';
    return;
  }
  button.disabled = true;
  try {
    // 만든 이미지의 배경은 가운데가 더 밝은 흰색에 가까워, 일반 사진보다 허용치를 넓게 잡는다.
    const art = await cutout(await designBlob(), 42, 1024);
    if (!art.removed) throw new Error('흰 배경을 찾지 못했어요. 곱하기 합성을 켜 보세요.');
    design.original = designImg.src;
    designImg.src = art.url;
    design.cut = true;
    button.textContent = '원래 이미지로';
    message('#descMsg', '흰 배경을 투명하게 만들었어요.');
  } catch (err) {
    message('#descMsg', err.message, true);
  }
  button.disabled = false;
});

// 만든 이미지로 옷을 추가한다: 이미지가 곧 옷장 사진이 되고, 종류·핏·색상은 AI가 판단한다.
$('#designUse').addEventListener('click', async () => {
  try {
    const blob = await designBlob();
    if (!$('#infoName').value.trim()) $('#infoName').value = design.desc.slice(0, 100);
    await setPhoto(new File([blob], '옷 설명.png', { type: 'image/png' }), { display: blob, fit: design.fit });
    $('#analysis').scrollIntoView({ block: 'nearest' });
  } catch (err) {
    message('#descMsg', err.message, true);
  }
});

// ───────── 마네킹 전체화면 ─────────
const stageWrap = $('#stageWrap');
const isFull = () => stageWrap.classList.contains('full');

// 브라우저 전체화면을 지원하지 않거나 막힌 곳에서는 창 안을 가득 채운다.
function setFull(on) {
  stageWrap.classList.toggle('full', on);
  document.body.classList.toggle('stage-full', on);
  const button = $('#fullBtn');
  // 아이콘은 두고 글자만 바꾼다.
  (button.querySelector('.label') ?? button).textContent = on ? '전체화면 닫기' : '전체화면';
  button.setAttribute('aria-pressed', String(on));
}

$('#fullBtn').addEventListener('click', async () => {
  const on = !isFull();
  setFull(on);
  try {
    if (on) await stageWrap.requestFullscreen?.();
    else if (document.fullscreenElement) await document.exitFullscreen();
  } catch {
    // 거절되면 창 안에서 확대한 상태를 그대로 쓴다.
  }
});
// Esc 등으로 브라우저가 전체화면을 끝낸 경우
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && isFull()) setFull(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isFull() && !document.fullscreenElement) setFull(false);
});

function undressAll() {
  state.worn = {};
  save('worn', state.worn);
  renderStage();
}
$('#undressAll').addEventListener('click', undressAll);
$('#wdUndress').addEventListener('click', undressAll);

// ───────── 프리셋 룸: 완성한 코디 세트 저장 (최대 20개) ─────────
// 한 프리셋 = { id, savedAt, worn(부위→옷 id), closed(겉옷 여밈), thumb(정면 마네킹 사진) }
const PRESET_MAX = 20;
let presets = load('presets', []);
const savePresets = () => save('presets', presets);
const sameSet = (a, b) => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};
const wornCount = () => Object.keys(wornEntries()).length;

// 피팅룸의 "저장하기": 옷을 하나라도 입었고, 20개가 다 차지 않았을 때만 누를 수 있다.
function renderPresetSave() {
  const button = $('#presetSave');
  const full = presets.length >= PRESET_MAX;
  button.disabled = !wornCount() || full;
  button.title = full ? `프리셋은 ${PRESET_MAX}개까지 저장할 수 있어요. 프리셋 룸에서 하나를 지워 주세요.`
    : !wornCount() ? '옷을 하나 이상 입히면 저장할 수 있어요.' : `지금 코디를 프리셋으로 저장 (${presets.length}/${PRESET_MAX})`;
  $('#presetCountBadge').textContent = `${presets.length}/${PRESET_MAX}`;
  // 저장할 수 없게 되면(옷을 모두 벗는 등) 이름 입력창도 닫는다.
  if ($('#presetSave').disabled) $('#presetNameBox').hidden = true;
}

// 정면 마네킹을 3:4 사진으로 찍는다. 3D 화면을 쓸 수 없으면 사진 없이 저장한다.
async function presetThumb() {
  const canvas = $('#stage canvas');
  if (!viewer || !canvas) return '';
  await lastDraw;
  viewer.view(0);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const out = document.createElement('canvas');
  out.width = 300;
  out.height = 400;
  viewer.render();
  const cw = Math.min(canvas.width, canvas.height * 0.75);
  out.getContext('2d').drawImage(canvas, (canvas.width - cw) / 2, 0, cw, canvas.height, 0, 0, 300, 400);
  return out.toDataURL('image/webp', 0.85);
}

const currentWorn = () => Object.fromEntries(Object.entries(wornEntries()).map(([slot, { item }]) => [slot, item.id]));

// 저장할 수 있는지 먼저 확인한다. (안 되면 이유를 알려 주고 false)
function canSavePreset(worn) {
  if (!Object.keys(worn).length) return false;
  if (presets.length >= PRESET_MAX) {
    message('#stageMsg', `프리셋은 ${PRESET_MAX}개까지 저장할 수 있어요. 프리셋 룸에서 하나를 지워 주세요.`, true);
    return false;
  }
  const same = presets.findIndex((p) => sameSet(p.worn, worn) && p.closed === state.outerClosed);
  if (same >= 0) {
    message('#stageMsg', `같은 코디가 이미 ${presets[same].name ? `'${presets[same].name}'(프리셋 ${same + 1}번)` : `프리셋 ${same + 1}번`}에 있어요.`);
    return false;
  }
  return true;
}

async function savePreset(name) {
  const worn = currentWorn();
  if (!canSavePreset(worn)) return;
  const button = $('#presetSave');
  button.disabled = true;
  try {
    const preset = { id: crypto.randomUUID(), savedAt: Date.now(), worn, closed: state.outerClosed, thumb: await presetThumb() };
    // 저장할 때의 신체 정보(키·몸무게·발 사이즈·체형 특이사항)도 함께 담아, 입혀 볼 때 마네킹에 그대로 적용한다.
    // (프리셋 카드의 정보란에는 보여 주지 않는다)
    if (state.profile) {
      const { height, weight, foot, features } = state.profile;
      preset.body = { height, weight, foot: foot || '', features: [...(features || [])] };
    }
    if (name) preset.name = name;
    presets.push(preset);
    try {
      savePresets();
    } catch {
      presets.pop();
      throw new Error('브라우저 저장 공간이 부족해요.');
    }
    message('#stageMsg', `${name ? `'${name}'(프리셋 ${presets.length}번)` : `프리셋 ${presets.length}번`}으로 저장했어요. 프리셋 룸에서 볼 수 있어요.`);
    renderPresets();
  } catch (err) {
    message('#stageMsg', `프리셋을 저장하지 못했어요: ${err.message}`, true);
  }
  renderPresetSave();
}

// 저장하기 → 이름 입력창(10자 이내)을 띄운다. 이름을 비워 두면 "프리셋 N"으로 저장한다.
const nameBox = $('#presetNameBox');
const nameInput = $('#presetName');
const closeNameBox = () => {
  nameBox.hidden = true;
  $('#presetSave').setAttribute('aria-expanded', 'false');
};
// 한글 입력 중(조합 중)에는 10자를 넘길 수 있어, 조합이 끝나면 10자로 자른다.
const countName = (e) => {
  if (!e?.isComposing && [...nameInput.value].length > 10) nameInput.value = [...nameInput.value].slice(0, 10).join('');
  $('#presetNameCount').textContent = `${Math.min(10, [...nameInput.value].length)}/10`;
};
nameInput.addEventListener('compositionend', countName);
$('#presetSave').addEventListener('click', () => {
  if (!nameBox.hidden) return closeNameBox();
  if (!canSavePreset(currentWorn())) return;
  nameInput.value = '';
  countName();
  nameBox.hidden = false;
  $('#presetSave').setAttribute('aria-expanded', 'true');
  nameInput.focus();
});
nameInput.addEventListener('input', countName);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNameBox(); });
$('#presetNameCancel').addEventListener('click', closeNameBox);
nameBox.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = [...nameInput.value.trim()].slice(0, 10).join('');
  closeNameBox();
  savePreset(name);
});

// 프리셋 이름 + 이름 바꾸기(✎). 누르면 그 자리에서 10자 이내로 고친다. 비우면 "프리셋 N"으로 돌아간다.
function presetTitle(preset, i) {
  const title = h('h3', { className: 'preset-title' },
    h('span', { textContent: preset.name || `프리셋 ${i + 1}` }),
    h('button', { type: 'button', className: 'preset-rename', textContent: '✎', title: '이름 바꾸기', 'aria-label': '이름 바꾸기' }));
  title.querySelector('button').onclick = () => {
    const input = h('input', { type: 'text', maxLength: 10, placeholder: '10자 이내', value: preset.name || '', 'aria-label': '프리셋 이름' });
    const count = h('span', { className: 'count' });
    const fix = (e) => {
      if (!e?.isComposing && [...input.value].length > 10) input.value = [...input.value].slice(0, 10).join('');
      count.textContent = `${Math.min(10, [...input.value].length)}/10`;
    };
    const form = h('form', { className: 'preset-rename-form' }, input, count,
      h('button', { type: 'submit', className: 'ok', textContent: '저장' }),
      h('button', { type: 'button', className: 'cancel', textContent: '취소', onclick: () => form.replaceWith(title) }));
    input.addEventListener('input', fix);
    input.addEventListener('compositionend', fix);
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') form.replaceWith(title); });
    form.onsubmit = (e) => {
      e.preventDefault();
      const name = [...input.value.trim()].slice(0, 10).join('');
      if (name) preset.name = name; else delete preset.name;
      savePresets();
      renderPresets();
    };
    fix();
    title.replaceWith(form);
    input.focus();
    input.select();
  };
  return title;
}

// 프리셋 룸: 저장한 순서대로 1번부터 보여 준다.
function renderPresets() {
  const list = $('#presetList');
  $('#presetCount').textContent = `${presets.length} / ${PRESET_MAX}`;
  $('#presetEmpty').hidden = presets.length > 0;
  const rank = Object.keys(CATEGORIES);
  list.replaceChildren(...presets.map((preset, i) => {
    // 부위 이름은 "accessory:head"처럼 생겨 분류만 떼어 쓴다.
    const catOf = (slot) => slot.split(':')[0];
    const slots = Object.keys(preset.worn).sort((a, b) => rank.indexOf(catOf(a)) - rank.indexOf(catOf(b)));
    const pieces = slots.map((slot) => {
      const item = state.items.get(preset.worn[slot]);
      const gone = !item || item.trashedAt;
      return h('li', { className: gone ? 'gone' : '' },
        h('span', { className: 'cat', textContent: CATEGORIES[catOf(slot)]?.label || '옷' }),
        h('span', { className: 'name', textContent: gone ? '옷장에 없는 옷' : item.name }));
    });
    const date = new Date(preset.savedAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
    return h('li', { className: 'preset-card' },
      h('div', { className: 'preset-pic' },
        h('span', { className: 'preset-no', textContent: String(i + 1).padStart(2, '0') }),
        preset.thumb ? h('img', { src: preset.thumb, alt: `${preset.name || `프리셋 ${i + 1}번`} 코디를 입은 마네킹` }) : h('span', { className: 'preset-nopic', textContent: '사진 없음' })),
      h('div', { className: 'preset-body' },
        presetTitle(preset, i),
        h('p', { className: 'preset-meta', textContent: `${date} 저장 · ${slots.length}벌${preset.closed ? ' · 겉옷 여밈' : ''}` }),
        h('ul', { className: 'preset-items' }, ...pieces),
        h('div', { className: 'preset-actions' },
          h('button', { type: 'button', className: 'primary', textContent: '입혀 보기', onclick: () => wearPreset(preset) }),
          h('button', { type: 'button', textContent: '삭제', onclick: () => deletePreset(preset, i + 1) }))));
  }));
}

// 프리셋의 옷을 그대로 입히고 피팅룸으로 간다. 옷장에서 지운 옷은 빼고 입힌다.
function wearPreset(preset) {
  const worn = {};
  let missing = 0;
  for (const [slot, id] of Object.entries(preset.worn)) {
    const item = state.items.get(id);
    if (item && !item.trashedAt) worn[slot] = id;
    else missing++;
  }
  state.worn = worn;
  state.outerClosed = preset.closed;
  save('worn', state.worn);
  save('outerClosed', state.outerClosed);
  state.adjustCat = null;
  // 프리셋에 담아 둔 신체 정보가 있으면 마네킹과 '내 몸' 칸에 적용한다. (예전 프리셋에는 없다)
  const before = state.profile && { ...state.profile };
  let changed = false;
  if (preset.body) {
    const next = { gender: 'male', note: '', ...state.profile, ...preset.body, features: [...preset.body.features] };
    changed = Boolean(before) && ['height', 'weight', 'foot', 'features'].some((k) => String(before[k] ?? '') !== String(next[k] ?? ''));
    applyProfile(next);
  }
  renderStage();
  location.hash = '#app';
  // 마네킹을 다 그린 뒤에 알려야 그리기가 끝나며 지우는 안내에 덮이지 않는다.
  // 그리기가 끝나며 안내가 지워지므로, 그 뒤에 알린다.
  if (missing || changed) {
    lastDraw.then(() => {
      message('#stageMsg', [
        changed ? '저장할 때의 신체 정보를 적용했어요.' : '',
        missing ? `옷장에 없는 옷 ${missing}벌은 빼고 입혔어요.` : '',
      ].filter(Boolean).join(' '));
      if (changed) {
        const undo = h('button', { type: 'button', className: 'undo-body', textContent: '내 정보 되돌리기' });
        // 다시 그리기가 끝난 뒤에 알려야 안내가 지워지지 않는다.
        undo.onclick = () => { applyProfile(before); message('#stageMsg', ''); renderStage(); lastDraw.then(() => message('#stageMsg', '신체 정보를 되돌렸어요.')); };
        $('#stageMsg').append(' ', undo);
        // 되돌리기를 누를 시간이 있도록, 몇 초 뒤 흐려지는 기본 동작을 멈춘다.
        clearTimeout(fadeTimers.get($('#stageMsg')));
        setTimeout(() => { if (undo.isConnected) message('#stageMsg', ''); }, 30000); // 30초 뒤에는 거둔다.
      }
    });
  }
}

// 신체 정보를 저장하고 '내 몸' 칸과 옷장에 반영한다.
function applyProfile(profile) {
  state.profile = profile;
  save('profile', profile);
  bodyForm.height.value = profile.height;
  bodyForm.weight.value = profile.weight;
  bodyForm.foot.value = profile.foot || '';
  for (const box of bodyForm.querySelectorAll('input[name="features"]')) box.checked = (profile.features || []).includes(box.value);
  renderSummary();
  renderAddPanel(true);
  renderCloset();
}

function deletePreset(preset, no) {
  if (!confirm(`프리셋 ${no}번을 지울까요? 지운 프리셋은 되돌릴 수 없어요. (옷장의 옷은 그대로예요)`)) return;
  presets = presets.filter((p) => p.id !== preset.id);
  savePresets();
  renderPresets();
  renderPresetSave();
}
addEventListener('hashchange', () => { if (location.hash === '#presets') renderPresets(); });

// ───────── 코디 룸: 옷장의 옷을 카테고리별로 한 줄씩 진열 ─────────
const rackPics = new Map(); // 옷 id → 사진 주소
function rackPicture(item) {
  if (!rackPics.has(item.id)) {
    rackPics.set(item.id, item.thumb instanceof Blob ? URL.createObjectURL(item.thumb) : state.arts.get(item.id)?.url || '');
  }
  return rackPics.get(item.id);
}

// 옷장 열기처럼 분류 → 종류 버튼으로 골라 보기. (#coordiFilter가 있는 페이지에서만)
const coordiPick = { cat: 'all', kind: 'all' };
function renderCoordiFilter(items) {
  const box = $('#coordiFilter');
  if (!box) return;
  const chip = (label, count, pressed, onclick) => {
    const b = h('button', { type: 'button', onclick }, label, h('span', { className: 'n', textContent: count }));
    b.setAttribute('aria-pressed', String(pressed));
    return b;
  };
  const pickCat = (cat) => () => { Object.assign(coordiPick, { cat, kind: 'all' }); renderCoordi(); };
  const cats = h('div', { className: 'coordi-tabs', role: 'group', 'aria-label': '옷 분류' },
    chip('전체', items.length, coordiPick.cat === 'all', pickCat('all')),
    ...Object.entries(CATEGORIES).map(([cat, info]) =>
      chip(info.label, items.filter((i) => i.cat === cat).length, coordiPick.cat === cat, pickCat(cat))));
  const rows = [cats];
  const info = CATEGORIES[coordiPick.cat];
  if (info) {
    const inCat = items.filter((i) => i.cat === coordiPick.cat);
    // 옷장에 있는 종류만, 분류에 적힌 순서대로
    const kinds = Object.keys(info.kinds).filter((k) => inCat.some((i) => i.kind === k));
    for (const k of new Set(inCat.map((i) => i.kind))) if (!kinds.includes(k)) kinds.push(k);
    const pickKind = (kind) => () => { coordiPick.kind = kind; renderCoordi(); };
    rows.push(h('div', { className: 'coordi-tabs kinds', role: 'group', 'aria-label': `${info.label} 종류` },
      chip('모든 종류', inCat.length, coordiPick.kind === 'all', pickKind('all')),
      ...kinds.map((k) => chip(k, inCat.filter((i) => i.kind === k).length, coordiPick.kind === k, pickKind(k)))));
  }
  box.replaceChildren(...rows);
}

function renderCoordi() {
  const shelves = $('#coordiShelves');
  const items = [...state.items.values()].filter((i) => !i.trashedAt);
  $('#coordiEmpty').hidden = items.length > 0;
  $('#coordiWorn').textContent = `${wornCount()}벌`;
  // 고른 분류·종류가 옷장에서 사라졌으면 전체로 되돌린다.
  if (coordiPick.cat !== 'all' && !items.some((i) => i.cat === coordiPick.cat)) Object.assign(coordiPick, { cat: 'all', kind: 'all' });
  if (coordiPick.kind !== 'all' && !items.some((i) => i.cat === coordiPick.cat && i.kind === coordiPick.kind)) coordiPick.kind = 'all';
  const filtering = Boolean($('#coordiFilter'));
  renderCoordiFilter(items);
  shelves.replaceChildren(...Object.entries(CATEGORIES).map(([cat, info]) => {
    if (filtering && coordiPick.cat !== 'all' && cat !== coordiPick.cat) return '';
    const list = items.filter((i) => i.cat === cat && (!filtering || coordiPick.kind === 'all' || i.kind === coordiPick.kind));
    if (!list.length) return '';
    return h('section', { className: 'shelf', 'aria-label': info.label },
      h('div', { className: 'shelf-head' },
        h('h2', { textContent: info.label }),
        h('span', { textContent: `${list.length}벌` })),
      h('ul', { className: 'shelf-row' }, ...list.map((item) => {
        const btn = h('button', { type: 'button', className: 'rack-item', title: `${item.name} 입기/벗기` },
          h('span', { className: 'rack-pic' }, h('img', { src: rackPicture(item), alt: '', loading: 'lazy' })),
          h('span', { className: 'rack-name', textContent: item.name }),
          h('span', { className: 'rack-meta', textContent: [item.kind, item.size, isRecommended(item.cat, item.size, state.profile) ? '추천' : ''].filter(Boolean).join(' · ') }),
          h('span', { className: 'rack-badge', textContent: '착용 중' }));
        btn.setAttribute('aria-pressed', String(isWorn(item)));
        btn.onclick = () => { toggleWear(item); renderCoordi(); };
        return h('li', {}, btn);
      })));
  }).filter(Boolean));
}
addEventListener('hashchange', () => { if (location.hash === '#coordi') renderCoordi(); });

// ───────── 옷장 팝업 ─────────
const wardrobe = createWardrobe({
  items: state.items,
  arts: state.arts,
  isWorn,
  toolsOf: itemTools,
  onToggle: toggleWear,
  onTrash: moveToTrash,
  onRestore: restoreItems,
  onDelete: deleteForever,
});
// 옷장의 내용이 바뀌면 열려 있는 옷장을 다시 그린다.
function renderCloset() {
  wardrobe.refresh();
  renderCoordi();
}
$('#wardrobeBtn').addEventListener('click', wardrobe.open);

async function start() {
  // 예전 버전이 저장해 둔 Gemini 키가 있으면 지운다.
  localStorage.removeItem('geminiKey');
  localStorage.removeItem('geminiModel');
  initBodyForm();
  initAddPanel();
  renderSummary();
  renderAddPanel(true);
  await initViewer();
  renderStage();
  try {
    await addDefaultItems(state.profile);
  } catch (err) {
    console.warn(err);
    message('#addMsg', '기본 옷을 넣지 못했어요. 새로고침해 주세요.', true);
  }
  try {
    for (const item of await allItems()) {
      try {
        // 예전에 상의로 담은 겉옷은 겉옷 분류로 옮긴다.
        if (item.cat === 'top' && item.kind in CATEGORIES.outer.kinds) {
          item.cat = 'outer';
          if (state.worn.top === item.id) {
            delete state.worn.top;
            state.worn.outer = item.id;
            save('worn', state.worn);
          }
          await putItem(item);
        }
        state.arts.set(item.id, await cutout(item.blob, item.tolerance));
        state.items.set(item.id, item);
        await autoFit(item);
      } catch (err) {
        console.warn('불러오지 못한 옷', item.id, err);
      }
    }
  } catch {
    message('#addMsg', '브라우저 저장소를 열 수 없어 옷장을 불러오지 못했어요.', true);
  }
  for (const [slot, id] of Object.entries(state.worn)) {
    const item = state.items.get(id);
    // 옷장을 못 읽었을 때(옷이 하나도 없을 때)는 입은 옷 기록을 지우지 않는다.
    if (item ? item.trashedAt : state.items.size) delete state.worn[slot];
  }
  save('worn', state.worn);
  renderCloset();
  renderStage();
  renderPresets();
  renderCoordi();
}

start();
