// 첫 화면 아래 '추천 코디' 구역: 카드 4장(AI 추천 코디 · 계절 · 오늘 날씨 · 캘린더 일정)을 그린다.
import {
  recommend, outfitShot, weatherPlace, setWeatherPlace, seasonOf, setPickedSeason, SEASON_NAMES,
  eventOutfit, weatherOutfit, dateKey, loadEvents, addEvent, removeEvent, specialOf, eventsOn,
} from './recommend.js';
import { closetReady } from './defaults.js';
import { CATEGORIES } from './data.js';
const $ = (s) => document.querySelector(s);
const thumbs = new Map();
const pic = (item) => {
  if (!thumbs.has(item.id)) thumbs.set(item.id, URL.createObjectURL(item.thumb || item.blob));
  return thumbs.get(item.id);
};
// 피팅룸에서 이 코디를 그대로 입는다.
const wear = (o) => {
  localStorage.setItem('worn', JSON.stringify(o.worn));
  localStorage.setItem('outerClosed', JSON.stringify(o.closed));
  location.hash = '#app';
  location.reload();
};

function makeCard(o, n) {
  const item = document.createElement('li');
  item.className = 'rec-item';
  const over = document.createElement('div');
  over.className = 'rec-over';
  const li = document.createElement('div');
  li.className = 'rec-card';
  item.append(over, li);
  li.innerHTML = `<div class="rec-pic"><span class="rec-tag"></span><span class="wait">마네킹에 입히는 중…</span></div>
    <div class="rec-body"><h3></h3><p class="rec-note"></p><ul class="rec-items"></ul><ul class="rec-why"></ul>
    <button type="button" class="rec-wear">피팅룸에서 입혀 보기</button></div>`;
  li.querySelector('.rec-tag').textContent = String(n + 1).padStart(2, '0');
  // 날짜·날씨 표시는 카드 밖(위)에 둔다. (마네킹 머리 위 악세사리를 가리지 않게)
  if (o.badge) {
    const badge = document.createElement('span');
    badge.className = 'rec-badge' + (o.kind === 'weather' ? ' weather' : '') + (o.kind === 'event' ? ' event' : '') + (o.kind === 'ai' ? ' ai' : '');
    badge.textContent = o.badge;
    over.append(badge);
  }
  // 추천 룩 옆에 어떤 때 입기 좋은 코디인지 적는다.
  if (o.when) {
    const when = document.createElement('span');
    when.className = 'rec-when';
    when.textContent = o.when;
    over.append(when);
  }
  // 계절 카드: 자동(오늘) / 봄·여름·가을·겨울 직접 고르기
  if (o.kind === 'season') {
    const box = document.createElement('div');
    box.className = 'rec-seasons';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', '계절 고르기');
    const today = seasonOf(new Date());
    for (const [key, label] of [['', '자동'], ...Object.entries(SEASON_NAMES)]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (key === today) { b.classList.add('today'); b.title = '오늘 날짜의 계절'; }
      b.setAttribute('aria-pressed', String(key ? !o.auto && o.season === key : o.auto));
      b.onclick = () => { setPickedSeason(key); render(); };
      box.append(b);
    }
    over.append(box);
  }
  if (o.empty) {
    li.querySelector('.wait').textContent = o.empty;
    li.querySelector('.wait').classList.add('empty');
    li.querySelector('.rec-wear').disabled = true;
  }
  li.querySelector('h3').textContent = o.title;
  li.querySelector('.rec-note').textContent = o.note;
  li.querySelector('.rec-items').append(...o.picks.map((p) => {
    const row = document.createElement('li');
    const img = new Image();
    img.alt = '';
    img.src = pic(p.item);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.item.name;
    const small = document.createElement('small');
    // 내 신체 정보에 맞는 사이즈를 적는다. ("작은 편" 같은 딱지는 붙이지 않는다)
    small.textContent = [CATEGORIES[p.item.cat].label, p.size ?? p.item.size].filter(Boolean).join(' · ');
    name.append(small);
    row.append(img, name);
    return row;
  }));
  li.querySelector('.rec-why').append(...o.reasons.map((r) => Object.assign(document.createElement('li'), { textContent: r })));
  if (o.source) {
    const src = document.createElement('p');
    src.className = 'rec-src';
    src.textContent = `날씨: ${o.source} · ${o.time?.replace('T', ' ')} 기준`;
    li.querySelector('.rec-why').after(src);
  }
  li.querySelector('.rec-wear').onclick = () => wear(o);
  if (o.kind === 'event') {
    // 달력은 버튼으로 보이고 접는다. (접으면 카드 위 빈 공간이 줄어든다) 고른 상태는 기억한다.
    const cal = calendar(o.date);
    const open = localStorage.getItem('calendarOpen') === '1';
    cal.hidden = !open;
    const toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'cal-toggle' });
    const label = (on) => { toggle.textContent = on ? '달력 접기 ▲' : '달력 보기 ▼'; toggle.setAttribute('aria-expanded', String(on)); };
    label(open);
    toggle.onclick = () => {
      const on = cal.hidden;
      cal.hidden = !on;
      label(on);
      localStorage.setItem('calendarOpen', on ? '1' : '0');
    };
    over.append(toggle, cal);
  }
  if (o.kind === 'weather') { const tools = $('#weatherTools'); tools.hidden = false; over.prepend(tools); }
  return { item, li, o };
}

async function shoot(card, check) {
  if (card.o.empty) return;
  try {
    const url = await outfitShot(card.o, profileNow);
    if (!check()) return;
    const img = new Image();
    img.alt = `${card.o.title} 코디를 입은 마네킹`;
    img.src = url;
    card.li.querySelector('.wait')?.replaceWith(img);
  } catch (err) {
    console.warn(err);
    const w = card.li.querySelector('.wait');
    if (w) w.textContent = '마네킹 사진을 만들지 못했어요';
  }
}

// ───────── 4번: 미니 캘린더 ─────────
let selected = '';         // 고른 날짜(YYYY-MM-DD)
let shownMonth = null;     // 캘린더에 보이는 달(Date, 1일)
function calendar(sel) {
  const today = dateKey(new Date());
  const d0 = new Date(sel.slice(0, 4), Number(sel.slice(5, 7)) - 1, 1);
  if (!shownMonth) shownMonth = d0;
  const wrap = document.createElement('div');
  wrap.className = 'mini-cal';
  const y = shownMonth.getFullYear();
  const m = shownMonth.getMonth();
  const head = document.createElement('div');
  head.className = 'cal-head';
  const prev = Object.assign(document.createElement('button'), { type: 'button', textContent: '‹', title: '이전 달' });
  const next = Object.assign(document.createElement('button'), { type: 'button', textContent: '›', title: '다음 달' });
  const label = Object.assign(document.createElement('strong'), { textContent: `${y}년 ${m + 1}월` });
  prev.onclick = () => { shownMonth = new Date(y, m - 1, 1); redrawEvent(false); };
  next.onclick = () => { shownMonth = new Date(y, m + 1, 1); redrawEvent(false); };
  head.append(prev, label, next);
  const grid = document.createElement('div');
  grid.className = 'cal-grid';
  for (const w of ['일', '월', '화', '수', '목', '금', '토']) grid.append(Object.assign(document.createElement('span'), { className: 'cal-w', textContent: w }));
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  for (let i = 0; i < first; i++) grid.append(document.createElement('span'));
  for (let d = 1; d <= days; d++) {
    const key = dateKey(new Date(y, m, d));
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: d });
    const mine = eventsOn(key).length;
    const sp = specialOf(key);
    if (mine) b.classList.add('has-mine');
    if (sp) b.classList.add('has-special');
    if (key === today) b.classList.add('today');
    if (key === sel) b.setAttribute('aria-pressed', 'true');
    b.title = [sp?.name, ...eventsOn(key).map((e) => e.title)].filter(Boolean).join(' · ') || '일정 없음';
    b.onclick = () => { selected = key; redrawEvent(true); };
    grid.append(b);
  }
  // 고른 날의 일정 + 일정 추가
  const day = document.createElement('div');
  day.className = 'cal-day';
  const sp = specialOf(sel);
  const list = document.createElement('ul');
  if (sp) list.append(Object.assign(document.createElement('li'), { className: 'special', textContent: `★ ${sp.name}` }));
  for (const e of eventsOn(sel)) {
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('span'), { textContent: e.title }));
    const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: '일정 지우기' });
    del.onclick = () => { removeEvent(e.id); redrawEvent(true); renderAgenda(); };
    li.append(del);
    list.append(li);
  }
  const form = document.createElement('form');
  form.className = 'cal-add';
  const input = Object.assign(document.createElement('input'), { type: 'text', maxLength: 40, placeholder: `${Number(sel.slice(5, 7))}/${Number(sel.slice(8))} 일정 (예: 면접)`, required: true });
  form.append(input, Object.assign(document.createElement('button'), { type: 'submit', textContent: '추가' }));
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    addEvent(sel, input.value);
    redrawEvent(true);
    renderAgenda();
  };
  day.append(list, form);
  const agendaBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'cal-agenda-btn', textContent: '내 일정 모두 보기' });
  agendaBtn.onclick = () => { $('#agenda').hidden = !$('#agenda').hidden; renderAgenda(); };
  wrap.append(head, grid, day, agendaBtn);
  return wrap;
}

// 4번 카드만 다시 그린다. (shot: 마네킹 사진도 다시 찍을지)
let eventCard = null;
async function redrawEvent(shot) {
  const o = await eventOutfit(selected);
  const fresh = makeCard(o, 3);
  if (!shot && eventCard?.li.querySelector('.rec-pic img')) {
    fresh.li.querySelector('.rec-pic').replaceWith(eventCard.li.querySelector('.rec-pic'));
  }
  eventCard?.item.replaceWith(fresh.item);
  eventCard = fresh;
  if (shot) { const mine = ++eventRound; shoot(fresh, () => mine === eventRound); }
}
let eventRound = 0;

// 내 일정 모두 보기: 일정마다 추천 코디를 확인하고 바로 입힐 수 있다.
async function renderAgenda() {
  const box = $('#agenda');
  if (box.hidden) return;
  const today = dateKey(new Date());
  const list = loadEvents();
  const rows = [];
  for (const e of list) {
    const o = await eventOutfit(e.date);
    const li = document.createElement('li');
    const when = Object.assign(document.createElement('b'), { textContent: `${Number(e.date.slice(5, 7))}월 ${Number(e.date.slice(8))}일${e.date < today ? ' (지남)' : ''}` });
    const what = Object.assign(document.createElement('span'), { textContent: e.title });
    const look = Object.assign(document.createElement('small'), { textContent: o.empty ? '어울리는 옷이 모자라요' : `${o.title.split(' · ')[1]}: ${o.picks.filter((p) => ['outer', 'top', 'bottom', 'shoes'].includes(p.slot)).map((p) => p.item.name).join(', ')}` });
    const show = Object.assign(document.createElement('button'), { type: 'button', textContent: '코디 보기' });
    show.onclick = () => { selected = e.date; shownMonth = null; redrawEvent(true); eventCard.item.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    const go = Object.assign(document.createElement('button'), { type: 'button', className: 'go', textContent: '입혀 보기' });
    go.disabled = Boolean(o.empty);
    go.onclick = () => wear(o);
    li.append(when, what, look, show, go);
    rows.push(li);
  }
  $('#agendaList').replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement('li'), { className: 'none', textContent: '아직 저장한 일정이 없어요. 캘린더에서 날짜를 누르고 일정을 추가해 보세요.' })]));
}

let round = 0;
let profileNow = null;
async function render(jitter = 0) {
  const mine = ++round;
  const { profile, outfits, eventDate } = await recommend({ jitter, eventDate: selected });
  if (mine !== round) return;
  profileNow = profile;
  selected = eventDate;
  if (!profile) $('#recLead').textContent = '신체 정보를 저장하면 내 사이즈에 맞춰 골라 드려요. 지금은 옷 종류와 색 조합만 보고 골랐어요.';
  // 4번 캘린더 카드는 다른 카드와 겹쳐도 그날에 맞는 옷을 그대로 고른다.
  outfits[3] = await eventOutfit(selected);
  const cards = outfits.map((o, n) => makeCard(o, n));
  weatherCard = cards[2];
  eventCard = cards[3];
  $('#recList').replaceChildren(...cards.map((c) => c.item));
  for (const card of cards) await shoot(card, () => mine === round);
}
$('#recShuffle').onclick = () => render(2.5);

// 날씨 지역을 바꾸면 날씨 카드만 다시 그린다. (다른 카드에서 고른 조합은 그대로 둔다)
let weatherCard = null;
let weatherRound = 0;
async function redrawWeather() {
  if (!weatherCard) return render();
  const mine = ++weatherRound;
  const o = await weatherOutfit();
  if (mine !== weatherRound) return;
  const fresh = makeCard(o, 2);
  weatherCard.item.replaceWith(fresh.item);
  weatherCard = fresh;
  await shoot(fresh, () => mine === weatherRound);
}
// 날씨 지역: 시·도별 대표 도시. "내 위치로"는 브라우저가 허락을 받은 뒤 지금 위치를 쓴다.
const REGIONS = [
  ['서울', 37.5665, 126.978], ['부산', 35.1796, 129.0756], ['대구', 35.8714, 128.6014], ['인천', 37.4563, 126.7052],
  ['광주', 35.1595, 126.8526], ['대전', 36.3504, 127.3845], ['울산', 35.5384, 129.3114], ['세종', 36.48, 127.289],
  ['경기 수원', 37.2636, 127.0286], ['강원 춘천', 37.8813, 127.7298], ['강원 강릉', 37.7519, 128.8761],
  ['충북 청주', 36.6424, 127.489], ['충남 천안', 36.8151, 127.1139], ['전북 전주', 35.8242, 127.148],
  ['전남 목포', 34.8118, 126.3922], ['경북 포항', 36.019, 129.3435], ['경북 안동', 36.5684, 128.7294],
  ['경남 창원', 35.2281, 128.6811], ['제주', 33.4996, 126.5312],
];
const region = $('#recRegion');
const fillRegions = () => {
  const now = weatherPlace();
  const options = REGIONS.map(([name]) => new Option(name, name));
  if (!REGIONS.some(([name]) => name === now.name)) options.unshift(new Option(now.name, now.name));
  region.replaceChildren(...options);
  region.value = now.name;
};
fillRegions();
region.onchange = () => {
  const r = REGIONS.find(([name]) => name === region.value);
  if (!r) return;
  setWeatherPlace({ name: r[0], lat: r[1], lon: r[2] });
  redrawWeather();
};
$('#recHere').onclick = () => {
  if (!navigator.geolocation) return alert('이 브라우저는 위치를 알 수 없어요.');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const lat = +pos.coords.latitude.toFixed(3);
    const lon = +pos.coords.longitude.toFixed(3);
    setWeatherPlace({ name: `내 위치(${await placeName(lat, lon)})`, lat, lon });
    fillRegions();
    redrawWeather();
  }, () => alert('위치를 가져오지 못했어요. 목록에서 지역을 골라 주세요.'), { timeout: 10000 });
};
// 좌표의 지역 이름(예: 서울 중구). 이름을 못 받으면 목록에서 가장 가까운 도시 이름을 쓴다.
async function placeName(lat, lon) {
  try {
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=ko`, { signal: AbortSignal.timeout(6000) });
    const d = await res.json();
    const short = (v) => (v || '').replace(/(특별자치시|특별자치도|특별시|광역시)$/, '');
    const name = [short(d.city || d.principalSubdivision), d.locality].filter((v, i, a) => v && a.indexOf(v) === i).join(' ');
    if (name) return name;
  } catch {}
  const near = REGIONS.reduce((a, b) => (Math.hypot(b[1] - lat, b[2] - lon) < Math.hypot(a[1] - lat, a[2] - lon) ? b : a));
  return `${near[0]} 근처`;
}
// 예전에 이름 없이 저장한 '내 위치'는 지역 이름을 붙여 둔다.
(async () => {
  const now = weatherPlace();
  if (now.name !== '내 위치') return;
  setWeatherPlace({ ...now, name: `내 위치(${await placeName(now.lat, now.lon)})` });
  fillRegions();
  render();
})();
$('#agendaClose').onclick = () => { $('#agenda').hidden = true; };
// 옷장 준비가 끝난 뒤에 그린다. 준비가 오래 걸리거나 실패해도 20초 뒤에는 그린다.
$('#recList').replaceChildren(Object.assign(document.createElement('li'), { className: 'rec-loading', textContent: '옷장을 준비하는 중이에요…' }));
Promise.race([closetReady, new Promise((resolve) => setTimeout(resolve, 20000))]).then(() => render());
