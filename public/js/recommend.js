// 추천 코디: 옷장의 옷을 분위기(테마)별로 조합해 보여 준다.
// 고르는 기준: ① 테마에 어울리는 종류 ② 내 체형의 추천 사이즈와 맞는지(핏) ③ 색 조합 ④ 코디끼리 겹치지 않게.
import { CATEGORIES, fitLabel, recommendSize, slotOf } from './data.js';
import { load, allItems } from './store.js';
import { cutout, features } from './imaging.js';

// 겉옷을 꼭 입히지 않는다. 상황·날씨·계절·날짜를 보고 겉옷 없이도 되는 날에는 겉옷을 빼기도 한다.
// 겉옷을 입힐 가능성(0~1). 체감 기온을 알면 기온으로, 모르면 그 날짜의 달로 정한다.
// 계절·날씨·일정 카드: 겨울(12~2월)이나 추운 날처럼 겉옷이 꼭 필요하면 반드시 입힌다(1).
const MONTH_OUTER = [1, 1, 0.9, 0.6, 0.3, 0, 0, 0, 0.3, 0.65, 0.9, 1]; // 1월 ~ 12월
function outerChance(date, feels, style) {
  let chance = feels == null ? MONTH_OUTER[date.getMonth()]
    : feels < 12 ? 1 : feels < 15 ? 0.85 : feels < 18 ? 0.55 : feels < 21 ? 0.25 : 0;
  // 운동·야외 활동은 몸에 열이 나 겉옷을 덜 입고, 격식 있는 자리는 자켓까지가 한 벌이다.
  if (style === 'sporty') chance *= 0.7;
  if (style === 'formal' || style === 'funeral') chance = 1;
  return chance;
}

// 무채색·기본색: 어느 옷과도 잘 어울린다.
const NEUTRAL = new Set(['블랙', '화이트', '아이보리', '그레이', '차콜', '네이비', '베이지', '브라운', '카키', '블루', '하늘색']);

// 테마: 칸마다 어울리는 종류(앞에 있을수록 더 잘 어울림). need: 꼭 있어야 하는 칸
const THEMES = [
  {
    id: 'office', title: '깔끔한 출근룩', note: '각 잡힌 겉옷과 슬랙스로 단정하게',
    need: ['top', 'bottom', 'shoes'],
    slots: {
      outer: ['코트', '자켓'],
      top: ['셔츠', '니트', '카라 티셔츠'],
      bottom: ['슬랙스', '면바지'],
      shoes: ['로퍼', '구두'],
      socks: ['중목 양말', '발목 양말'],
      'accessory:wrist': ['손목시계'],
      'accessory:neck': ['머플러'],
    },
  },
  {
    id: 'weekend', title: '주말 캐주얼', note: '편한 상의와 요즘 유행하는 바지로 가볍게',
    need: ['top', 'bottom', 'shoes'],
    slots: {
      top: ['맨투맨', '후드티', '긴팔 티셔츠', '반팔 티셔츠'],
      bottom: ['커브드 팬츠', '카고 팬츠', '청바지', '와이드 팬츠'],
      shoes: ['스니커즈'],
      socks: ['중목 양말'],
      'accessory:head': ['볼캡', '비니'],
      'accessory:bag': ['크로스백', '토트백'],
    },
  },
  {
    id: 'sporty', title: '스포티 데일리', note: '바람막이와 러닝화로 활동적으로',
    need: ['top', 'bottom', 'shoes'],
    slots: {
      outer: ['바람막이', '후드 집업'],
      top: ['후드티', '맨투맨', '반팔 티셔츠'],
      bottom: ['트레이닝 팬츠', '카고 팬츠', '와이드 팬츠'],
      shoes: ['러닝화', '스니커즈'],
      socks: ['중목 양말', '발목 양말'],
      'accessory:head': ['볼캡'],
      'accessory:bag': ['백팩'],
    },
  },
  {
    id: 'winter', title: '한겨울 따뜻하게', note: '긴 패딩과 니트로 포근하게',
    need: ['outer', 'top', 'bottom', 'shoes'],
    slots: {
      outer: ['롱 패딩', '패딩', '코트'],
      top: ['니트', '후드티', '맨투맨'],
      bottom: ['와이드 팬츠', '청바지', '카고 팬츠', '슬랙스'],
      shoes: ['부츠', '스니커즈'],
      socks: ['니삭스', '중목 양말'],
      'accessory:neck': ['머플러'],
      'accessory:head': ['비니'],
    },
  },
];

// 핏 점수: 추천 사이즈에 가까울수록 높다.
const FIT_SCORE = { '추천 사이즈': 2, '여유 있음': 1.2, '작은 편': -0.5, '많이 큼': -1.5, '많이 작음': -2.5, '': 0 };

const wantsSlot = (slot) => slot === 'socks' || slot.startsWith('accessory:');

// 옷 정보 준비: 옷장의 옷 + 대표 색 + 핏
async function prepare(profile) {
  const items = (await allItems()).filter((i) => !i.trashedAt);
  const colors = load('itemColors', {});
  let changed = false;
  for (const item of items) {
    if (!colors[item.id]) {
      try {
        colors[item.id] = (await features(item.blob)).color;
        changed = true;
      } catch {
        colors[item.id] = '';
      }
    }
  }
  if (changed) localStorage.setItem('itemColors', JSON.stringify(colors));
  return items.map((item) => ({
    item,
    slot: slotOf(item),
    color: colors[item.id] || '',
    fit: profile ? fitLabel(item.cat, item.size, profile) : '',
    // 카드에 적는 사이즈: 저장된 신체 정보에 맞는 사이즈. (신체 정보가 없으면 옷에 적힌 사이즈)
    size: (profile && recommendSize(item.cat, profile)) || item.size || '',
  }));
}

// 이미 고른 옷들과의 색 조합 점수
function colorScore(color, picked) {
  if (!color) return 0;
  const points = picked.filter((p) => p.color && !NEUTRAL.has(p.color));
  if (NEUTRAL.has(color)) return 0.6;
  // 강한 색은 한 벌만: 이미 다른 강한 색이 있으면 감점
  if (points.some((p) => p.color !== color)) return -2;
  if (points.some((p) => p.color === color)) return -0.6;
  return 0.3;
}

function pick(theme, pool, used, jitter, avoid) {
  const picked = [];
  const order = ['outer', 'top', 'bottom', 'shoes', 'socks', ...Object.keys(theme.slots).filter((s) => s.startsWith('accessory:'))];
  for (const slot of order) {
    const kinds = theme.slots[slot];
    if (!kinds) continue;
    // 겉옷이 꼭 필요하지 않은 날에는 가능성에 따라 겉옷을 뺀다.
    // 처음 화면(jitter 0)은 가능성이 절반 이상일 때만 입히고, "다른 조합 보기"는 그 가능성대로 뽑는다.
    if (slot === 'outer' && theme.outerChance !== undefined && theme.outerChance < 1) {
      if (jitter ? Math.random() >= theme.outerChance : theme.outerChance < 0.5) continue;
    }
    // 넥타이는 셔츠를 입었을 때만 맨다.
    if (slot === 'accessory:tie' && picked.find((x) => x.slot === 'top')?.item.kind !== '셔츠') continue;
    let options = pool.filter((p) => p.slot === slot && kinds.includes(p.item.kind));
    // 비·눈 오는 날에는 쉽게 더러워지는 밝은 신발을 뺀다. (다른 신발이 있을 때)
    if (slot === 'shoes' && theme.wet) {
      const dark = options.filter((p) => !['화이트', '아이보리', '베이지'].includes(p.color));
      if (dark.length) options = dark;
    }
    if (!options.length) continue;
    const scored = options.map((p) => {
      // 특별한 날(colorFirst)은 옷 종류 순서보다 그날의 색을 더 크게 본다.
      let s = 4 - kinds.indexOf(p.item.kind) * (theme.colorFirst ? 0.3 : 0.8);
      s += FIT_SCORE[p.fit] ?? 0;
      s += colorScore(p.color, picked);
      s -= (used.get(p.item.id) || 0) * 1.6; // 다른 코디에 이미 쓴 옷은 덜 고른다
      // 격식 있는 코디에는 야구점퍼·가죽 자켓 같은 캐주얼한 자켓을 쓰지 않고, 정장 옷을 먼저 고른다.
      if (theme.formal && slot === 'outer' && /야구\s*점퍼|바시티|레더|라이더|가죽/.test(p.item.name || '')) s -= 8;
      if (theme.formal && /정장/.test(p.item.name || '')) s += 1.5;
      // "다른 조합 보기": 방금 이 카드에 나온 옷은 덜 고른다. 상의·하의가 가장 먼저 바뀐다.
      if (avoid?.has(p.item.id)) s -= slot === 'top' || slot === 'bottom' ? 3 : slot === 'outer' || slot === 'shoes' ? 1.5 : 0.5;
      // 특별한 날의 색(예: 블랙데이는 블랙, 빼빼로데이는 브라운)을 더 고른다.
      if (theme.colors && !slot.startsWith('accessory:') && slot !== 'socks' && theme.colors.includes(p.color)) s += theme.colorWeight ?? 1.4;
      // 양말은 신발 색에 맞춘다.
      if (slot === 'socks') {
        const shoe = picked.find((x) => x.slot === 'shoes');
        if (shoe?.color && p.color === shoe.color) s += 1.2;
        // 구두·로퍼 같은 단정한 신발에는 어두운 양말이 어울린다.
        if ((theme.id === 'office' || theme.formal) && ['블랙', '차콜', '네이비', '그레이'].includes(p.color)) s += 1.5;
      }
      return { p, s: s + Math.random() * jitter };
    }).sort((a, b) => b.s - a.s);
    // 소품·양말은 어울릴 때만(점수가 낮으면 뺀다)
    if (wantsSlot(slot) && scored[0].s < 1.5) continue;
    picked.push(scored[0].p);
  }
  return picked;
}

function reasons(picks, profile) {
  const lines = [];
  if (profile && picks.some((p) => p.fit)) {
    lines.push(`키 ${profile.height}cm · ${profile.weight}kg에 맞는 사이즈로 적었어요`);
  }
  const tones = [...new Set(picks.filter((p) => ['outer', 'top', 'bottom'].includes(p.slot)).map((p) => p.color).filter(Boolean))];
  if (tones.length) lines.push(`${tones.join(' · ')} 톤 조합`);
  return lines;
}

// 추천 코디 목록을 만든다. jitter가 크면 비슷한 점수의 옷끼리 바꿔 가며 새 조합을 낸다.
// 계절을 직접 고른 값(없으면 오늘 날짜로 정한다)
export const pickedSeason = () => load('seasonPick', '');
export function setPickedSeason(key) {
  if (key) localStorage.setItem('seasonPick', JSON.stringify(key));
  else localStorage.removeItem('seasonPick');
}
export const SEASON_NAMES = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };

// 테마 하나로 코디 하나를 만든다. (옷이 모자라면 빈 카드 정보를 돌려준다)
function build(theme, pool, used, jitter, profile, avoid) {
  if (theme.unavailable) return { ...theme, picks: [], empty: theme.unavailable, reasons: [] };
  const picks = theme.preset || pick(theme, pool, used, jitter, avoid);
  const optionalOuter = theme.outerChance !== undefined && theme.outerChance < 1;
  const missing = theme.need.filter((slot) => !(slot === 'outer' && optionalOuter) && !picks.some((p) => p.slot === slot));
  if (missing.length) {
    // 자리는 지키고, 어떤 옷이 없어서 못 골랐는지 알려 준다.
    return { ...theme, picks: [], empty: `옷장에 ${missing.map((s) => CATEGORIES[s]?.label || s).join('·')} 중 어울리는 옷이 없어서 고르지 못했어요. (${theme.lack || '옷을 더 담아 주세요'})`, reasons: [] };
  }
  for (const p of picks) used.set(p.item.id, (used.get(p.item.id) || 0) + 1);
  const order = Object.keys(CATEGORIES);
  picks.sort((a, b) => order.indexOf(a.item.cat) - order.indexOf(b.item.cat));
  // 특별한 날 설명이 말한 색을 실제로 고르지 못했으면 색 이야기를 뺀다.
  const named = COLOR_WORDS.filter(([word]) => theme.special && theme.note.includes(word)).map(([, color]) => color);
  const note = named.length && !picks.some((p) => named.includes(p.color)) ? `${theme.special}에 어울리게 골랐어요` : theme.note;
  return {
    ...theme,
    note,
    picks,
    worn: Object.fromEntries(picks.map((p) => [p.slot, p.item.id])),
    closed: theme.closed ?? (theme.id === 'winter' || theme.id === 'office'),
    // 겉옷을 뺀 코디에는 "겉옷을 골랐어요"라는 설명을 남기지 않는다.
    reasons: [...(theme.why || []).filter((line) => picks.some((p) => p.slot === 'outer') || !/겉옷을 골랐어요/.test(line)), ...(optionalOuter && theme.slots.outer && !picks.some((p) => p.slot === 'outer')
      ? [theme.bare ? '실내에서 입기 좋게 겉옷 없이 골랐어요' : '겉옷 없이도 괜찮은 날이라 겉옷을 뺐어요'] : []), ...reasons(picks, profile)],
  };
}

// 한 벌로 입었을 때 얼마나 잘 어울리는지: 색 조합 · 사이즈 · 갖춰 입은 정도
function harmony(picks) {
  const main = picks.filter((p) => ['outer', 'top', 'bottom', 'shoes'].includes(p.slot));
  const colors = main.map((p) => p.color).filter(Boolean);
  const points = new Set(colors.filter((c) => !NEUTRAL.has(c)));
  let s = 0;
  // 강한 색은 하나일 때 포인트가 되고, 둘 이상이면 서로 부딪친다.
  s += points.size === 1 ? 1.2 : points.size === 0 ? 0.6 : -2 * (points.size - 1);
  // 상의와 하의의 색이 다르면 위아래가 나뉘어 보여 좋다.
  const top = picks.find((p) => p.slot === 'top')?.color;
  const bottom = picks.find((p) => p.slot === 'bottom')?.color;
  if (top && bottom) s += top === bottom ? -0.6 : 0.8;
  // 겉옷과 상의의 색이 다르면 겹쳐 입은 모습이 살아난다.
  const outer = picks.find((p) => p.slot === 'outer')?.color;
  if (outer && top) s += outer === top ? -0.4 : 0.5;
  // 신발은 겉옷이나 하의와 색이 통하면 정돈돼 보인다.
  const shoes = picks.find((p) => p.slot === 'shoes')?.color;
  if (shoes && (shoes === outer || shoes === bottom || shoes === top)) s += 0.5;
  // 색이 너무 여러 가지면 산만하다.
  s -= Math.max(0, new Set(colors).size - 3) * 0.7;
  s += main.reduce((t, p) => t + (FIT_SCORE[p.fit] ?? 0), 0) / Math.max(1, main.length) * 0.5;
  // 양말·소품까지 갖추면 조금 더 좋다.
  s += Math.min(3, picks.length - main.length) * 0.25;
  return s;
}

// 분위기마다 어떤 때 입기 좋은 코디인지 (추천 룩 옆에 적는다)
const WHEN = {
  formal: '면접·발표·결혼식처럼 격식 있는 자리에',
  smart: '출근이나 모임처럼 단정해야 하는 날에',
  date: '데이트나 약속이 있는 날에',
  sporty: '운동·여행 같은 야외 활동을 하는 날에',
  casual: '편하게 다니는 평소 외출에',
};

// 1번 카드(AI 추천 코디): 여러 분위기로 한 벌씩 짜 보고, 가장 잘 어울리는 조합을 고른다.
function aiTheme(pool, jitter, now, avoid, feels, bare) {
  const season = seasonOf(now);
  let best = null;
  for (const [key, style] of Object.entries(STYLES)) {
    if (!WHEN[key]) continue; // 조문 코디처럼 특별한 날에만 입는 옷차림은 뺀다.
    if (bare && style.formal && key === 'formal') continue; // 정장은 자켓까지가 한 벌이라, 겉옷을 벗는 차례에는 고르지 않는다.
    const theme = { ...fitSeason(style, season, bare ? 0 : outerChance(now, feels, key)), bare };
    // 겉옷을 벗은 모습에는 머플러도 두르지 않는다.
    if (bare && theme.slots['accessory:neck']) theme.slots = { ...theme.slots, 'accessory:neck': theme.slots['accessory:neck'].filter((kind) => kind !== '머플러') };
    const picks = pick(theme, pool, new Map(), jitter, avoid);
    if (theme.need.some((slot) => !(slot === 'outer' && theme.outerChance < 1) && !picks.some((p) => p.slot === slot))) continue;
    const score = harmony(picks) + Math.random() * jitter;
    if (!best || score > best.score) best = { theme, picks, score, style, key };
  }
  const label = { id: 'ai', kind: 'ai', title: 'AI 추천 코디', badge: '✨ 추천 룩' };
  if (!best) {
    return { ...label, note: '옷장의 옷을 조합해 가장 잘 어울리는 코디', need: ['top', 'bottom', 'shoes'], slots: {}, lack: '상의·하의·신발을 담아 주세요' };
  }
  return {
    ...best.theme, ...label,
    note: '옷장의 옷을 여러 가지로 조합해 보고 가장 잘 어울리는 코디를 골랐어요',
    preset: best.picks,
    when: `${WHEN[best.key]} 입기 좋아요`,
    closed: Boolean(best.theme.formal),
    why: [`여러 분위기로 짜 본 조합 중 "${best.style.title}"가 색 조합이 가장 좋았어요`],
  };
}

// eventDate: 4번 캘린더에서 고른 날짜('YYYY-MM-DD'). 없으면 다가오는 일정·특별한 날.
export async function recommend({ jitter = 0, eventDate = '' } = {}) {
  const profile = load('profile', null);
  const [pool, weather] = await Promise.all([prepare(profile), getWeather().catch((err) => ({ error: err.message }))]);
  const now = new Date();
  const day = eventDate || nextEventDate(now);
  // 1번: AI 추천 코디 · 2번: 오늘 날짜의 계절 · 3번: 지금 날씨 · 4번: 캘린더 일정
  return { profile, outfits: freshOutfits(pool, jitter, profile, now, weather, day), weather, eventDate: day };
}

// "다른 조합 보기"의 섞기 규칙.
// ① 누르면 방금 나온 옷(특히 상의·하의)을 덜 골라 눈에 띄게 바뀐다.
// ② 한 번 보여 준 룩(겉옷·상의·하의가 같은 조합)은 그 뒤 두 번 누를 동안 다시 나오지 않는다.
const shownLooks = [[], [], [], []]; // 카드마다 최근에 보여 준 룩 2개
const lastItems = [null, null, null, null]; // 카드마다 방금 보여 준 옷
const lookOf = (o) => ['outer', 'top', 'bottom'].map((slot) => o.worn?.[slot] || '').join('|');
function freshOutfits(pool, jitter, profile, now, weather, day) {
  const makers = [
    (avoid) => aiTheme(pool, jitter, now, avoid, weather?.error ? null : weather?.feels, bare),
    () => seasonTheme(now), () => weatherTheme(weather), () => eventTheme(day, now),
  ];
  // 1번 AI 추천 코디는 세 번 중 한 번(3번째, 6번째 …)은 겉옷을 벗은 모습으로 보여 준다. (횟수는 브라우저에 기억한다)
  const shown = load('aiLookCount', 0) + 1;
  localStorage.setItem('aiLookCount', JSON.stringify(shown));
  const bare = shown % 3 === 0;
  const used = new Map();
  return makers.map((make, i) => {
    const avoid = jitter > 0 ? lastItems[i] : null;
    let chosen = null;
    let after = used;
    // 최근 두 번에 나온 룩이면 다시 짠다. (옷이 모자라 다른 룩이 안 나오면 마지막 것을 쓴다)
    for (let attempt = 0; attempt < 30; attempt++) {
      const trial = new Map(used);
      chosen = build(make(avoid), pool, trial, jitter + attempt * 0.5, profile, avoid);
      after = trial;
      if (!jitter || chosen.empty || !shownLooks[i].includes(lookOf(chosen))) break;
    }
    for (const [id, n] of after) used.set(id, n);
    if (!chosen.empty) {
      shownLooks[i] = [lookOf(chosen), ...shownLooks[i].filter((l) => l !== lookOf(chosen))].slice(0, 2);
      lastItems[i] = new Set(chosen.picks.map((p) => p.item.id));
    }
    return chosen;
  });
}

// 날씨 지역을 바꿨을 때 날씨 코디 하나만 만든다.
export async function weatherOutfit() {
  const profile = load('profile', null);
  const [pool, weather] = await Promise.all([prepare(profile), getWeather().catch((err) => ({ error: err.message }))]);
  return build(weatherTheme(weather), pool, new Map(), 0, profile);
}

// 일정 목록에서 "입혀 보기"를 누른 날짜의 코디 하나만 만든다.
export async function eventOutfit(dateKey) {
  const profile = load('profile', null);
  const pool = await prepare(profile);
  return build(eventTheme(dateKey, new Date()), pool, new Map(), 0, profile);
}

// ───────── 4번: 캘린더 일정 코디 ─────────
const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

// 해마다 같은 날인 특별한 날(양력). style: 코디 분위기, colors: 더 고를 색
// 설명 문구 속 색 이름 → 옷의 색
const COLOR_WORDS = [['버건디', '버건디'], ['빨강', '레드'], ['초록', '그린'], ['브라운', '브라운'], ['초코', '브라운'], ['블랙', '블랙'], ['베이지', '베이지']];
export const SPECIAL_DAYS = {
  '01-01': { name: '새해 첫날', style: 'smart', colors: ['화이트', '아이보리', '네이비'], note: '새해를 깔끔하고 산뜻하게' },
  '02-14': { name: '발렌타인데이', style: 'date', colors: ['버건디', '레드', '브라운', '베이지'], note: '초콜릿 같은 따뜻한 색으로 데이트 코디' },
  '03-14': { name: '화이트데이', style: 'date', colors: ['화이트', '아이보리', '하늘색'], note: '화이트데이에 맞춘 밝은 톤 데이트 코디' },
  '04-14': { name: '블랙데이', style: 'casual', colors: ['블랙', '차콜'], colorWeight: 3.5, note: '짜장면 먹는 날, 블랙으로 맞춘 올블랙 코디' },
  '05-08': { name: '어버이날', style: 'smart', colors: ['네이비', '베이지', '아이보리', '그레이'], note: '부모님과의 식사 자리에 단정한 코디' },
  '05-15': { name: '스승의 날', style: 'smart', colors: ['네이비', '베이지', '아이보리'], note: '선생님을 뵈러 가는 단정한 코디' },
  '10-31': { name: '할로윈', style: 'casual', colors: ['블랙', '오렌지', '버건디', '차콜'], colorWeight: 3, note: '블랙에 진한 포인트를 더한 할로윈 코디' },
  '11-11': { name: '빼빼로데이', style: 'casual', colors: ['브라운', '베이지', '카키'], colorWeight: 3, note: '초코 과자처럼 브라운·베이지 톤 코디' },
  '12-24': { name: '크리스마스 이브', style: 'date', colors: ['버건디', '레드', '그린', '아이보리'], note: '버건디 포인트로 따뜻한 크리스마스 이브' },
  '12-25': { name: '크리스마스', style: 'casual', colors: ['버건디', '레드', '그린', '아이보리', '화이트'], note: '빨강·초록 포인트로 크리스마스 분위기' },
  '12-31': { name: '연말 파티', style: 'smart', colors: ['블랙', '차콜', '버건디'], note: '한 해를 마무리하는 차분한 파티 코디' },
};

// 사용자가 저장한 일정: [{ id, date: 'YYYY-MM-DD', title }]
export const loadEvents = () => load('events', []);
const saveEvents = (list) => localStorage.setItem('events', JSON.stringify(list));
export function addEvent(date, title) {
  const list = loadEvents();
  list.push({ id: crypto.randomUUID(), date, title: title.trim().slice(0, 40) });
  list.sort((a, b) => a.date.localeCompare(b.date));
  saveEvents(list);
}
export function removeEvent(id) { saveEvents(loadEvents().filter((e) => e.id !== id)); }
export const specialOf = (key) => SPECIAL_DAYS[key.slice(5)] || null;
export const eventsOn = (key) => loadEvents().filter((e) => e.date === key);

// 오늘부터 가장 가까운 일정(내 일정 → 특별한 날 순으로 같은 날이면 내 일정 먼저). 60일 안에 없으면 오늘.
function nextEventDate(now) {
  const today = dateKey(now);
  for (let i = 0; i <= 60; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const key = dateKey(d);
    if (eventsOn(key).length || specialOf(key)) return key;
  }
  return today;
}

// 일정 이름으로 분위기를 정한다.
const STYLE_WORDS = [
  ['funeral', /장례|조문|빈소/],
  ['formal', /면접|발표|결혼식|하객|상견례|미팅|회의|졸업식|입학식|프레젠테이션|정장|출장|세미나|시상식/],
  ['date', /데이트|소개팅|기념일|약속|생일|파티|공연|전시|콘서트/],
  ['sporty', /운동|등산|여행|캠핑|피크닉|헬스|러닝|축구|농구|자전거|놀이공원/],
];
const STYLES = {
  formal: {
    title: '정장 코디', note: '자켓과 슬랙스로 갖춰 입은 단정한 코디', formal: true, closed: true, suit: true,
    need: ['outer', 'top', 'bottom', 'shoes'], colors: ['네이비', '차콜', '블랙', '그레이', '화이트'],
    slots: { outer: ['자켓', '코트'], top: ['셔츠', '니트', '카라 티셔츠'], bottom: ['슬랙스', '면바지'], shoes: ['구두', '로퍼'], socks: ['중목 양말', '발목 양말'], 'accessory:wrist': ['손목시계'], 'accessory:tie': ['넥타이'] },
  },
  funeral: {
    title: '조문 코디', note: '검은색 위주로 차분하게 갖춰 입은 코디', formal: true, closed: true, suit: true,
    need: ['outer', 'top', 'bottom', 'shoes'], colors: ['블랙', '차콜', '네이비'], colorWeight: 3,
    slots: { outer: ['자켓', '코트'], top: ['셔츠', '니트'], bottom: ['슬랙스'], shoes: ['구두', '로퍼'], socks: ['중목 양말', '발목 양말'], 'accessory:tie': ['넥타이'] },
  },
  smart: {
    title: '단정한 코디', note: '깔끔하지만 너무 딱딱하지 않은 코디', formal: true,
    need: ['top', 'bottom', 'shoes'],
    slots: { outer: ['코트', '자켓', '가디건'], top: ['니트', '셔츠', '카라 티셔츠'], bottom: ['슬랙스', '면바지', '청바지'], shoes: ['로퍼', '구두', '스니커즈'], socks: ['중목 양말', '발목 양말'], 'accessory:wrist': ['손목시계'], 'accessory:neck': ['머플러'] },
  },
  date: {
    title: '데이트 코디', note: '부드러운 니트와 깔끔한 하의로 센스 있게',
    need: ['top', 'bottom', 'shoes'],
    slots: { outer: ['코트', '자켓', '가디건'], top: ['니트', '셔츠', '맨투맨'], bottom: ['슬랙스', '커브드 팬츠', '청바지'], shoes: ['로퍼', '스니커즈', '부츠'], socks: ['중목 양말'], 'accessory:neck': ['목걸이', '머플러'], 'accessory:wrist': ['손목시계'] },
  },
  sporty: {
    title: '활동 코디', note: '움직이기 편한 바람막이와 운동화로',
    need: ['top', 'bottom', 'shoes'],
    slots: { outer: ['바람막이', '후드 집업', '패딩'], top: ['후드티', '맨투맨', '반팔 티셔츠'], bottom: ['트레이닝 팬츠', '카고 팬츠', '와이드 팬츠'], shoes: ['러닝화', '스니커즈'], socks: ['중목 양말'], 'accessory:head': ['볼캡', '비니'], 'accessory:bag': ['백팩', '크로스백'] },
  },
  casual: {
    title: '데일리 코디', note: '편하게 입기 좋은 코디',
    need: ['top', 'bottom', 'shoes'],
    slots: { outer: ['자켓', '바람막이', '패딩', '코트', '가디건'], top: ['맨투맨', '후드티', '니트', '긴팔 티셔츠'], bottom: ['청바지', '카고 팬츠', '커브드 팬츠', '와이드 팬츠'], shoes: ['스니커즈', '부츠'], socks: ['중목 양말'], 'accessory:head': ['비니', '볼캡'], 'accessory:bag': ['크로스백'] },
  },
};
// 그날 계절에 맞게 겉옷을 정리한다(여름엔 겉옷 빼기, 겨울엔 두꺼운 겉옷 먼저).
function fitSeason(theme, season, chance) {
  const slots = { ...theme.slots };
  if (season === 'summer') {
    delete slots.outer;
    slots.top = ['반팔 티셔츠', '카라 티셔츠', '셔츠', ...(slots.top || [])];
    return { ...theme, slots, need: theme.need.filter((s) => s !== 'outer') };
  }
  if (season === 'winter' && slots.outer && !theme.formal) {
    slots.outer = [...new Set(['패딩', '롱 패딩', '코트', ...slots.outer])];
  }
  // 정장 차림(면접·조문)에는 겨울에도 목도리를 두르지 않는다. 대신 넥타이를 맨다.
  if (season === 'winter' && !theme.suit) slots['accessory:neck'] = [...new Set([...(slots['accessory:neck'] || []), '머플러'])];
  if (season === 'winter' && !theme.formal) slots['accessory:head'] = [...new Set([...(slots['accessory:head'] || []), '비니'])];
  return { ...theme, slots, need: season === 'winter' ? [...new Set([...theme.need, 'outer'])] : theme.need, outerChance: chance };
}

function eventTheme(key, now) {
  const date = parseKey(key);
  const mine = eventsOn(key);
  const special = specialOf(key);
  const season = seasonOf(date);
  const title = mine[0]?.title || '';
  const word = STYLE_WORDS.find(([, re]) => re.test(title))?.[0];
  const style = word || special?.style || 'casual';
  const base = fitSeason(STYLES[style], season, outerChance(date, null, style));
  const label = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  const dday = Math.round((date - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const when = dday === 0 ? '오늘' : dday > 0 ? `D-${dday}` : `${-dday}일 전`;
  const name = title || special?.name || '일정 없음';
  const why = [];
  if (title) why.push(`"${title}" 일정이라 ${STYLES[style].title.replace(' 코디', '')}으로 골랐어요`);
  // 특별한 날 설명은 카드 제목 아래에 한 번만 적는다. (일정 제목이 있을 때만 이유에 남긴다)
  if (special && word) why.push(`${special.name}이기도 해요`);
  if (!title && !special) why.push('이날은 일정이 없어 편한 데일리 코디로 골랐어요. 캘린더에 일정을 적어 보세요');
  return {
    ...base,
    // 일정 단어가 정장류면 특별한 날 색보다 단정한 색을 따른다.
    colors: word ? base.colors : special?.colors || base.colors,
    colorWeight: word ? base.colorWeight : special?.colorWeight ?? base.colorWeight,
    colorFirst: !word && Boolean(special),
    id: 'event', kind: 'event', date: key,
    special: special && !word ? special.name : '',
    title: `${name} · ${STYLES[style].title}`,
    note: special && !word ? special.note : STYLES[style].note,
    badge: `📅 ${label} ${name} (${when})`,
    why: [...why, `${SEASON_NAMES[season]} 날씨에 맞게 겉옷을 골랐어요`],
  };
}

// ───────── 2번: 계절별 코디 (실제 오늘 날짜로 계절을 정하고, 계절이 바뀌면 코디도 바뀐다) ─────────
const SEASONS = {
  spring: {
    label: '봄', months: '3~5월', title: '봄 코디', note: '가벼운 겉옷을 걸치는 산뜻한 간절기 코디',
    need: ['top', 'bottom', 'shoes'], closed: false,
    slots: {
      outer: ['바람막이', '가디건', '자켓', '후드 집업'],
      top: ['맨투맨', '셔츠', '긴팔 티셔츠', '니트'],
      bottom: ['청바지', '면바지', '커브드 팬츠', '슬랙스'],
      shoes: ['스니커즈', '로퍼', '러닝화'],
      socks: ['중목 양말', '발목 양말'],
      'accessory:head': ['볼캡'],
      'accessory:bag': ['크로스백', '토트백'],
    },
  },
  summer: {
    label: '여름', months: '6~8월', title: '여름 코디', note: '시원한 반팔과 가벼운 하의로 산뜻하게',
    need: ['top', 'bottom', 'shoes'], closed: false, lack: '반팔·반바지 같은 여름 옷을 담으면 여기에 나와요',
    slots: {
      top: ['반팔 티셔츠', '카라 티셔츠', '민소매', '셔츠'],
      bottom: ['반바지', '와이드 팬츠', '면바지'],
      shoes: ['샌들', '슬리퍼', '스니커즈'],
      socks: ['덧신', '발목 양말'],
      'accessory:head': ['볼캡'],
      'accessory:face': ['선글라스'],
    },
  },
  autumn: {
    label: '가을', months: '9~11월', title: '가을 코디', note: '니트와 자켓·코트를 겹쳐 입는 차분한 코디',
    need: ['top', 'bottom', 'shoes'], closed: false,
    slots: {
      outer: ['자켓', '코트', '가디건', '바람막이'],
      top: ['니트', '셔츠', '맨투맨'],
      bottom: ['슬랙스', '면바지', '청바지', '커브드 팬츠'],
      shoes: ['로퍼', '부츠', '스니커즈'],
      socks: ['중목 양말', '발목 양말'],
      'accessory:neck': ['머플러'],
      'accessory:wrist': ['손목시계'],
    },
  },
  winter: {
    label: '겨울', months: '12~2월', title: '겨울 코디', note: '두꺼운 아우터와 니트로 따뜻하게',
    need: ['outer', 'top', 'bottom', 'shoes'], closed: true,
    slots: {
      outer: ['패딩', '롱 패딩', '코트'],
      top: ['니트', '후드티', '맨투맨'],
      bottom: ['청바지', '와이드 팬츠', '카고 팬츠', '슬랙스'],
      shoes: ['부츠', '스니커즈'],
      socks: ['니삭스', '중목 양말'],
      'accessory:neck': ['머플러'],
      'accessory:head': ['비니'],
    },
  },
};
export function seasonOf(date) {
  const m = date.getMonth() + 1;
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
}
function seasonTheme(date) {
  const today = seasonOf(date);
  const chosen = SEASONS[pickedSeason()] ? pickedSeason() : '';
  const key = chosen || today;
  const s = SEASONS[key];
  const day = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  return {
    ...s,
    id: `season-${key}`,
    kind: 'season',
    // 오늘 계절이면 오늘 달로, 직접 고른 계절이면 그 계절 한가운데 달로 겉옷을 입힐지 정한다.
    outerChance: outerChance(chosen ? new Date(2000, { spring: 3, summer: 6, autumn: 9, winter: 0 }[key], 15) : date, null, ''),
    season: key,
    auto: !chosen,
    badge: chosen ? `${s.label} 코디(직접 고름)` : `${day} · ${s.label}(${s.months})`,
    why: [chosen
      ? `직접 고른 ${s.label} 코디예요. "자동"을 누르면 오늘 날짜의 계절로 돌아가요`
      : `오늘(${day})은 ${s.label}이라 ${s.label} 옷으로 골랐어요. 계절이 바뀌면 코디도 바뀌어요`],
  };
}

// ───────── 3번: 지금 날씨 코디 (실시간 날씨: Open-Meteo, 가능하면 기상청 KMA 모델) ─────────
const SEOUL = { name: '서울', lat: 37.5665, lon: 126.978 };
const CACHE_MIN = 30;
export const weatherPlace = () => load('weatherPlace', SEOUL);
export function setWeatherPlace(place) {
  localStorage.setItem('weatherPlace', JSON.stringify(place));
  localStorage.removeItem('weatherCache');
}

const WEATHER_TEXT = (code) => (code === 0 ? '맑음' : code <= 2 ? '구름 조금' : code === 3 ? '흐림' : code <= 48 ? '안개'
  : code <= 57 ? '이슬비' : code <= 67 ? '비' : code <= 77 ? '눈' : code <= 82 ? '소나기' : code <= 86 ? '눈보라' : '뇌우');

export async function getWeather() {
  const place = weatherPlace();
  const cached = load('weatherCache', null);
  if (cached && cached.key === `${place.lat},${place.lon}` && Date.now() - cached.at < CACHE_MIN * 60000) return cached.data;
  const q = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'Asia/Seoul', forecast_days: 1,
    current: 'temperature_2m,apparent_temperature,precipitation,rain,snowfall,weather_code,wind_speed_10m',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  const get = async (extra) => {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}${extra}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('날씨를 가져오지 못했어요');
    return res.json();
  };
  // 기상청(KMA) 모델 값이 있으면 그것을, 비어 있으면 기본 예보를 쓴다.
  let raw = await get('&models=kma_seamless').catch(() => null);
  let source = '기상청(KMA) 예보 모델';
  if (raw?.current?.temperature_2m == null) {
    raw = await get('');
    source = 'Open-Meteo 예보';
  }
  // 강수확률은 기상청 모델에 없어서 기본 예보에서 따로 받는다.
  let pop = raw.daily?.precipitation_probability_max?.[0];
  if (pop == null) pop = (await get('').catch(() => null))?.daily?.precipitation_probability_max?.[0] ?? null;
  const c = raw.current;
  const data = {
    place: place.name,
    time: c.time,
    temp: c.temperature_2m,
    feels: c.apparent_temperature ?? c.temperature_2m,
    max: raw.daily?.temperature_2m_max?.[0],
    min: raw.daily?.temperature_2m_min?.[0],
    pop,
    rain: (c.rain || 0) + (c.precipitation || 0) > 0 || (c.weather_code >= 51 && c.weather_code <= 67) || (c.weather_code >= 80 && c.weather_code <= 82) || (pop ?? 0) >= 60,
    snow: (c.snowfall || 0) > 0 || (c.weather_code >= 71 && c.weather_code <= 77) || c.weather_code === 85 || c.weather_code === 86,
    wind: c.wind_speed_10m,
    text: WEATHER_TEXT(c.weather_code),
    source,
  };
  localStorage.setItem('weatherCache', JSON.stringify({ key: `${place.lat},${place.lon}`, at: Date.now(), data }));
  return data;
}

// 체감 온도별 옷차림(우리나라 기온별 옷차림 표 기준)
const BANDS = [
  { from: 27, label: '한여름 더위', slots: { top: ['반팔 티셔츠', '민소매', '카라 티셔츠'], bottom: ['반바지', '와이드 팬츠'], shoes: ['샌들', '슬리퍼', '스니커즈'], socks: ['덧신', '발목 양말'], 'accessory:head': ['볼캡'] } },
  { from: 23, label: '초여름 날씨', slots: { top: ['반팔 티셔츠', '카라 티셔츠', '셔츠'], bottom: ['면바지', '와이드 팬츠', '청바지'], shoes: ['스니커즈', '로퍼'], socks: ['발목 양말'] } },
  { from: 20, label: '선선한 날씨', slots: { top: ['긴팔 티셔츠', '셔츠', '카라 티셔츠'], bottom: ['면바지', '청바지', '커브드 팬츠'], shoes: ['스니커즈', '로퍼'], socks: ['발목 양말', '중목 양말'] } },
  { from: 17, label: '조금 쌀쌀한 날씨', slots: { top: ['맨투맨', '후드티', '니트'], bottom: ['청바지', '카고 팬츠', '커브드 팬츠'], shoes: ['스니커즈'], socks: ['중목 양말'] } },
  { from: 12, label: '쌀쌀한 날씨', outer: true, slots: { outer: ['바람막이', '자켓', '가디건', '후드 집업'], top: ['맨투맨', '긴팔 티셔츠', '셔츠'], bottom: ['청바지', '면바지', '카고 팬츠'], shoes: ['스니커즈', '러닝화'], socks: ['중목 양말'] } },
  { from: 9, label: '꽤 쌀쌀한 날씨', outer: true, slots: { outer: ['자켓', '바람막이', '코트'], top: ['니트', '맨투맨'], bottom: ['슬랙스', '청바지', '와이드 팬츠'], shoes: ['스니커즈', '로퍼', '부츠'], socks: ['중목 양말'] } },
  { from: 5, label: '추운 날씨', outer: true, slots: { outer: ['코트', '패딩'], top: ['니트', '후드티'], bottom: ['청바지', '와이드 팬츠', '슬랙스'], shoes: ['부츠', '스니커즈'], socks: ['중목 양말', '니삭스'], 'accessory:neck': ['머플러'] } },
  { from: 0, label: '매우 추운 날씨', outer: true, slots: { outer: ['롱 패딩', '패딩'], top: ['니트', '후드티'], bottom: ['와이드 팬츠', '청바지', '카고 팬츠'], shoes: ['부츠', '스니커즈'], socks: ['니삭스', '중목 양말'], 'accessory:neck': ['머플러'], 'accessory:head': ['비니'] } },
  { from: -99, label: '한파', outer: true, slots: { outer: ['롱 패딩', '패딩'], top: ['니트', '후드티'], bottom: ['와이드 팬츠', '청바지', '카고 팬츠'], shoes: ['부츠', '스니커즈'], socks: ['니삭스', '중목 양말'], 'accessory:neck': ['머플러'], 'accessory:head': ['비니'] } },
];
const ahead = (list, ...first) => [...first.filter((k) => list?.includes(k)), ...(list || []).filter((k) => !first.includes(k))];

function weatherTheme(w) {
  if (!w || w.error) {
    return { id: 'weather', kind: 'weather', title: '오늘 날씨 코디', note: '실시간 날씨에 맞춘 코디', badge: '날씨 정보 없음',
      unavailable: '날씨를 가져오지 못했어요. 인터넷 연결을 확인하고 "다른 조합 보기"를 눌러 주세요.' };
  }
  const band = BANDS.find((b) => Math.round(w.feels) >= b.from);
  const slots = Object.fromEntries(Object.entries(band.slots).map(([k, v]) => [k, [...v]]));
  // 받침이 있으면 '이라', 없으면 '라' (흐림이라 / 비라)
  const last = w.text.charCodeAt(w.text.length - 1) - 0xac00;
  const ira = last >= 0 && last < 11172 && last % 28 ? '이라' : '라';
  const why = [`${w.place} 지금 ${Math.round(w.temp)}°C(체감 ${Math.round(w.feels)}°C) · ${w.text}${ira} ${band.label}에 맞게 골랐어요`];
  // 비·눈·바람에 맞춰 순서를 바꾼다.
  if (w.snow) {
    slots.outer = ahead(slots.outer || ['롱 패딩', '패딩'], '롱 패딩', '패딩');
    slots.shoes = ahead(slots.shoes, '부츠');
    why.push('눈 소식이 있어 긴 패딩과 부츠를 먼저 골랐어요');
  } else if (w.rain) {
    // 비 오는 날: 젖어도 되는 나일론 겉옷(따뜻하면 바람막이, 추우면 패딩)을 울 코트보다 먼저
    const dry = w.feels >= 12 ? ['바람막이'] : ['패딩', '롱 패딩', '바람막이'];
    slots.outer = [...dry, ...(slots.outer || []).filter((k) => !dry.includes(k))];
    // 기온이 높아도 부츠를 후보에 넣어, 어두운 운동화가 없을 때 흰 운동화를 신지 않게 한다.
    slots.shoes = ahead([...new Set([...(slots.shoes || []).filter((k) => !['로퍼', '구두', '샌들'].includes(k)), '부츠'])], '부츠', '러닝화', '스니커즈');
    why.push(`비 소식(강수확률 ${w.pop ?? '-'}%)이 있어 젖어도 괜찮은 겉옷과 신발로 골랐어요`);
  }
  if (w.wind >= 25 && slots.outer) {
    slots.outer = ahead(slots.outer, '바람막이');
    why.push(`바람이 강해(${Math.round(w.wind)}km/h) 바람막이를 먼저 골랐어요`);
  }
  const need = ['top', 'bottom', 'shoes', ...(band.outer || w.rain ? ['outer'] : [])];
  // 비가 오지 않으면 체감 기온에 따라 겉옷을 빼기도 한다.
  const chance = w.rain || w.snow ? 1 : outerChance(new Date(), w.feels, '');
  if (w.rain && !slots.outer) slots.outer = ['바람막이'];
  return {
    id: 'weather', kind: 'weather', title: '오늘 날씨 코디',
    note: `${band.label}${w.rain ? ' · 비' : ''}${w.snow ? ' · 눈' : ''}에 맞춘 코디`,
    badge: `${w.place} ${Math.round(w.temp)}°C · ${w.text}${w.pop != null ? ` · 강수 ${w.pop}%` : ''}`,
    need, slots, closed: w.feels < 9 || w.rain || w.snow, wet: w.rain || w.snow, outerChance: chance,
    why, source: w.source, time: w.time,
  };
}

// 코디를 입힌 마네킹 사진을 찍는다(화면에 보이지 않는 3D 화면 하나를 돌려 쓴다).
let shooter = null;
const arts = new Map();
export async function outfitShot(outfit, profile) {
  if (!shooter) {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;width:420px;height:560px;pointer-events:none';
    document.body.append(box);
    const { createViewer } = await import('./viewer.js');
    shooter = { box, viewer: createViewer(box), busy: Promise.resolve() };
  }
  const run = shooter.busy.then(async () => {
    const worn = {};
    for (const p of outfit.picks) {
      if (!arts.has(p.item.id)) arts.set(p.item.id, await cutout(p.item.blob, p.item.tolerance));
      worn[p.slot] = { item: p.item, art: arts.get(p.item.id) };
    }
    const body = profile ? { ...profile, gender: 'male', shape: profile.features || [] } : null;
    await shooter.viewer.update(body, worn, { closed: outfit.closed });
    shooter.viewer.view(0);
    const canvas = shooter.box.querySelector('canvas');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return new Promise((resolve) => requestAnimationFrame(() => {
      shooter.viewer.render();
      const out = document.createElement('canvas');
      out.width = 420;
      out.height = 560;
      out.getContext('2d').drawImage(canvas, 0, 0, 420, 560);
      resolve(out.toDataURL('image/webp', 0.85));
    }));
  });
  shooter.busy = run.catch(() => {});
  return run;
}
