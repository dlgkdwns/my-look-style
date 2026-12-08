// 옷 분류, 사이즈, 체형 특이사항 정의와 사이즈 추천 계산

// kinds의 값은 악세사리에서 착용 부위(한 부위에는 하나만)로 쓴다.
const kinds = (...names) => Object.fromEntries(names.map((n) => [n, {}]));

export const CATEGORIES = {
  outer: { label: '겉옷', kinds: kinds('가디건', '후드 집업', '바람막이', '자켓', '코트', '패딩', '롱 패딩') },
  top: {
    label: '상의',
    kinds: kinds('반팔 티셔츠', '긴팔 티셔츠', '민소매', '카라 티셔츠', '셔츠', '니트', '맨투맨', '후드티'),
  },
  bottom: {
    label: '하의',
    kinds: kinds('청바지', '슬랙스', '면바지', '와이드 팬츠', '카고 팬츠', '커브드 팬츠', '트레이닝 팬츠', '반바지', '미니 스커트'),
  },
  socks: { label: '양말', kinds: kinds('덧신', '발목 양말', '중목 양말', '니삭스') },
  shoes: { label: '신발', kinds: kinds('스니커즈', '러닝화', '구두', '로퍼', '부츠', '샌들', '슬리퍼') },
  accessory: {
    label: '액세서리',
    kinds: {
      '볼캡': { part: 'head' }, '비니': { part: 'head' }, '페도라': { part: 'head' },
      '안경': { part: 'face' }, '선글라스': { part: 'face' }, '머플러': { part: 'neck' }, '목걸이': { part: 'neck' }, '넥타이': { part: 'tie' },
      '벨트': { part: 'waist' }, '손목시계': { part: 'wrist' },
      '크로스백': { part: 'bag' }, '토트백': { part: 'bag' }, '백팩': { part: 'bag' },
    },
  },
};

// 착용 칸 이름. 옷은 분류마다 하나, 악세사리는 부위마다 하나씩 착용한다.
export const slotOf = (item) => (item.cat === 'accessory'
  ? `accessory:${CATEGORIES.accessory.kinds[item.kind]?.part || 'head'}`
  : item.cat);

const range = (from, to, step) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const UPPER = ['XS (85)', 'S (90)', 'M (95)', 'L (100)', 'XL (105)', '2XL (110)', '3XL (115)'];

export const SIZES = {
  outer: UPPER,
  top: UPPER,
  accessory: ['S', 'FREE', 'L'],
  bottom: range(24, 40, 1).map((n) => `${n}인치`),
  shoes: range(220, 300, 5).map((n) => `${n}mm`),
  socks: ['S (220~240)', 'M (245~265)', 'L (270~290)'],
};

export const FEATURES = {
  wideShoulder: '어깨가 넓음',
  narrowShoulder: '어깨가 좁음',
  bigChest: '상체가 발달함',
  belly: '배가 나온 편',
  bigHip: '골반·엉덩이가 큼',
  thickThigh: '허벅지가 굵음',
  longArm: '팔이 긴 편',
  shortArm: '팔이 짧은 편',
  longLeg: '다리가 긴 편',
  shortLeg: '다리가 짧은 편',
  wideFoot: '발볼이 넓음',
};

// 함께 선택할 수 없는 항목
export const EXCLUSIVE = [
  ['wideShoulder', 'narrowShoulder'],
  ['longArm', 'shortArm'],
  ['longLeg', 'shortLeg'],
];

export const bmiOf = (p) => p.weight / (p.height / 100) ** 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 키·몸무게 기반의 대략적인 추천. 브랜드마다 실측이 달라 참고용이다.
export function recommendSize(cat, profile) {
  if (!profile) return null;
  const { gender, height, weight, features = [], foot } = profile;
  const has = (f) => features.includes(f);
  const male = gender !== 'female';

  if (cat === 'accessory') return null;

  if (cat === 'top' || cat === 'outer') {
    // 여성은 국내 호칭(44=85, 55=90, 66=95, 77=100, 88=105)에 맞춘 몸무게 구간이며,
    // 키가 큰 만큼 늘어난 몸무게는 덜어 내고 비교한다.
    const limits = male ? [52, 60, 68, 77, 86, 95] : [48, 56, 64, 73, 83, 93];
    const compared = male ? weight : weight - Math.max(0, height - 162) * 0.35;
    let i = limits.filter((l) => compared >= l).length;
    if (height >= (male ? 183 : 172)) i += 1;
    if (has('wideShoulder') || has('bigChest')) i += 1;
    return UPPER[clamp(i, 0, UPPER.length - 1)];
  }

  if (cat === 'bottom') {
    const bmi = bmiOf(profile);
    let inch = male
      ? 31 + (bmi - 22) * 0.9 + (height - 173) * 0.08
      : 27 + (bmi - 21) * 0.9 + (height - 161) * 0.06;
    if (has('bigHip') || has('thickThigh')) inch += 1;
    if (has('belly')) inch += 1;
    return `${clamp(Math.round(inch), 24, 40)}인치`;
  }

  if (!foot) return null;
  if (cat === 'socks') return SIZES.socks[Number(foot) <= 240 ? 0 : Number(foot) <= 265 ? 1 : 2];
  return `${clamp(Number(foot) + (has('wideFoot') ? 5 : 0), 220, 300)}mm`;
}

// 추천 사이즈와의 차이(단계 수). 양수면 크게 입는 것.
export function sizeDiff(cat, size, profile) {
  if (cat === 'accessory') return SIZES.accessory.indexOf(size) - 1;
  const rec = recommendSize(cat, profile);
  if (!rec) return 0;
  const d = SIZES[cat].indexOf(size) - SIZES[cat].indexOf(rec);
  return cat === 'bottom' ? d / 2 : d;
}

// 화면 표시: "작은 편" 같은 평가는 보여 주지 않고, 내 몸에 맞는 사이즈에만 "추천"을 붙인다.
// (fitLabel은 추천 코디가 옷을 고를 때 안에서만 쓴다)
export const isRecommended = (cat, size, profile) => Boolean(size) && size === recommendSize(cat, profile);
export const sizeOptions = (cat, profile) => SIZES[cat].map((s) => [s, isRecommended(cat, s, profile) ? `${s} · 추천` : s]);

export function fitLabel(cat, size, profile) {
  if (!recommendSize(cat, profile)) return '';
  const d = sizeDiff(cat, size, profile);
  if (d <= -2) return '많이 작음';
  if (d < 0) return '작은 편';
  if (d === 0) return '추천 사이즈';
  if (d < 2) return '여유 있음';
  return '많이 큼';
}
