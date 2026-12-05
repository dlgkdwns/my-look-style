// 옷 설명(한국어)으로 옷 이미지를 만든다: 무료 이미지 생성 서비스 Pollinations.ai를 쓴다.
// 가입, 결제, API 키가 필요 없다. 입력한 설명이 Pollinations 서버로 전송된다.

const HOST = 'https://image.pollinations.ai/prompt/';

// 한국어 → 영어 대응표. 긴 말부터 먼저 바꾼다. (예: "트렌치코트"를 "코트"보다 먼저)
const WORDS = [
  // 색상
  ['블랙', 'black'], ['검정', 'black'], ['검은', 'black'], ['화이트', 'white'], ['흰색', 'white'], ['하얀', 'white'],
  ['아이보리', 'ivory'], ['크림', 'cream'], ['오트밀', 'oatmeal'], ['그레이', 'gray'], ['회색', 'gray'], ['차콜', 'charcoal'],
  ['네이비', 'navy'], ['남색', 'navy'], ['하늘색', 'sky blue'], ['연청', 'light wash blue'], ['진청', 'dark wash blue'],
  ['블루', 'blue'], ['파란', 'blue'], ['파랑', 'blue'], ['레드', 'red'], ['빨간', 'red'], ['빨강', 'red'],
  ['버건디', 'burgundy'], ['와인', 'wine red'], ['핑크', 'pink'], ['분홍', 'pink'], ['오렌지', 'orange'],
  ['옐로우', 'yellow'], ['노란', 'yellow'], ['노랑', 'yellow'], ['베이지', 'beige'], ['브라운', 'brown'], ['갈색', 'brown'],
  ['카멜', 'camel'], ['카키', 'khaki'], ['올리브', 'olive'], ['그린', 'green'], ['초록', 'green'], ['민트', 'mint'],
  ['퍼플', 'purple'], ['보라', 'purple'], ['라벤더', 'lavender'], ['골드', 'gold'], ['실버', 'silver'],
  // 핏·길이
  ['세미 오버핏', 'semi-oversized'], ['세미오버핏', 'semi-oversized'], ['오버핏', 'oversized'], ['오버사이즈', 'oversized'],
  ['슬림핏', 'slim fit'], ['레귤러핏', 'regular fit'], ['루즈핏', 'loose fit'], ['크롭', 'cropped'], ['스트레이트', 'straight leg'],
  ['테이퍼드', 'tapered'], ['부츠컷', 'bootcut'], ['하이웨스트', 'high-waisted'], ['롱', 'long'], ['숏', 'short'], ['미디', 'midi'], ['미니', 'mini'],
  // 겉옷
  ['트렌치코트', 'trench coat'], ['롱코트', 'long coat'], ['더블코트', 'double-breasted coat'], ['코트', 'coat'],
  ['블레이저', 'blazer'], ['자켓', 'jacket'], ['재킷', 'jacket'], ['점퍼', 'jumper jacket'], ['롱패딩', 'long puffer coat'],
  ['숏패딩', 'short puffer jacket'], ['패딩', 'puffer jacket'], ['바람막이', 'windbreaker jacket'], ['후드집업', 'zip-up hoodie'],
  ['후드 집업', 'zip-up hoodie'], ['가디건', 'cardigan'], ['무스탕', 'shearling jacket'], ['라이더', 'leather biker jacket'],
  // 상의
  ['후드티', 'hoodie'], ['맨투맨', 'crewneck sweatshirt'], ['스웨트셔츠', 'sweatshirt'], ['니트', 'knit sweater'], ['스웨터', 'sweater'],
  ['터틀넥', 'turtleneck'], ['폴라', 'turtleneck'], ['카라티', 'polo shirt'], ['카라 티셔츠', 'polo shirt'], ['셔츠', 'button-up shirt'],
  ['블라우스', 'blouse'], ['티셔츠', 't-shirt'], ['티', 't-shirt'], ['반팔', 'short sleeve'], ['긴팔', 'long sleeve'], ['민소매', 'sleeveless tank top'],
  ['나시', 'sleeveless tank top'], ['조끼', 'vest'], ['원피스', 'dress'],
  // 하의
  ['청바지', 'blue jeans'], ['데님팬츠', 'denim pants'], ['데님', 'denim'], ['슬랙스', 'dress slacks trousers'], ['면바지', 'chino pants'],
  ['와이드 팬츠', 'wide leg pants'], ['와이드팬츠', 'wide leg pants'], ['와이드', 'wide leg'], ['트레이닝 팬츠', 'jogger sweatpants'],
  ['트레이닝', 'track'], ['조거', 'jogger'], ['카고', 'cargo'], ['커브드', 'curved balloon fit'], ['벌룬', 'balloon fit'], ['반바지', 'shorts'], ['미니스커트', 'mini skirt'], ['롱스커트', 'long skirt'],
  ['스커트', 'skirt'], ['치마', 'skirt'], ['팬츠', 'pants'], ['바지', 'pants'],
  // 신발·양말
  ['스니커즈', 'sneakers'], ['운동화', 'sneakers'], ['러닝화', 'running shoes'], ['구두', 'leather dress shoes'], ['로퍼', 'loafers'],
  ['부츠', 'boots'], ['샌들', 'sandals'], ['슬리퍼', 'slippers'], ['니삭스', 'knee-high socks'], ['양말', 'socks'],
  // 악세사리
  ['볼캡', 'baseball cap'], ['야구모자', 'baseball cap'], ['모자', 'hat'], ['비니', 'beanie'], ['페도라', 'fedora hat'],
  ['선글라스', 'sunglasses'], ['안경', 'eyeglasses'], ['머플러', 'scarf'], ['목도리', 'scarf'], ['스카프', 'scarf'], ['목걸이', 'necklace'],
  ['벨트', 'leather belt'], ['손목시계', 'wristwatch'], ['시계', 'wristwatch'], ['크로스백', 'crossbody bag'], ['토트백', 'tote bag'],
  ['백팩', 'backpack'], ['가방', 'bag'],
  // 소재·무늬·디테일
  ['캐시미어', 'cashmere'], ['코듀로이', 'corduroy'], ['트위드', 'tweed'], ['헤링본', 'herringbone'], ['스웨이드', 'suede'],
  ['가죽', 'leather'], ['레더', 'leather'], ['나일론', 'nylon'], ['플리스', 'fleece'], ['기모', 'brushed fleece-lined'], ['린넨', 'linen'],
  ['코튼', 'cotton'], ['면', 'cotton'], ['울', 'wool'], ['실크', 'silk'], ['새틴', 'satin'], ['벨벳', 'velvet'], ['퀼팅', 'quilted'],
  ['골지', 'ribbed'], ['워싱', 'washed'], ['빈티지', 'vintage'], ['체크', 'plaid check'], ['스트라이프', 'striped'], ['줄무늬', 'striped'],
  ['물방울', 'polka dot'], ['도트', 'polka dot'], ['꽃무늬', 'floral'], ['카모', 'camouflage'], ['무지', 'plain solid color'], ['프린트', 'graphic print'],
  ['라운드넥', 'round neck'], ['브이넥', 'v-neck'], ['후드', 'hooded'], ['지퍼', 'zipper'], ['단추', 'buttons'], ['주머니', 'pockets'], ['포켓', 'pockets'],
  // 분위기·성별·계절
  ['남성용', "men's"], ['남성', "men's"], ['남자', "men's"], ['여성용', "women's"], ['여성', "women's"], ['여자', "women's"],
  ['중목 양말', 'crew socks'], ['발목 양말', 'ankle socks'], ['덧신', 'no-show socks'], ['상의', ''], ['하의', ''], ['겉옷', ''],
  ['캐주얼', 'casual'], ['포멀', 'formal'], ['스포티', 'sporty'], ['심플', 'simple'], ['미니멀', 'minimal'], ['클래식', 'classic'],
  ['겨울', 'winter'], ['여름', 'summer'], ['봄', 'spring'], ['가을', 'autumn'],
].sort((a, b) => b[0].length - a[0].length);

// 한국어 설명을 영어로 바꾼다. 대응표에 없는 한글은 빼고, 빠진 말을 ignored로 알려 준다.
export function translate(text) {
  let rest = String(text || '').normalize('NFC').toLowerCase();
  const found = [];
  for (const [ko, en] of WORDS) {
    let at = rest.indexOf(ko);
    while (at >= 0) {
      // 바꾼 자리는 구분 문자로 채워, 이미 바꾼 말이 다시 바뀌지 않게 한다.
      found.push([at, en]);
      rest = `${rest.slice(0, at)}${'\u0000'.repeat(ko.length)}${rest.slice(at + ko.length)}`;
      at = rest.indexOf(ko);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  // 영어와 숫자로 쓴 말은 그대로 쓴다.
  const latin = rest.replace(/[\u0000]+/g, ' ').match(/[a-z0-9][a-z0-9'\- ]*/g) || [];
  const ignored = (rest.replace(/[\u0000]+/g, ' ').match(/[가-힣]+/g) || []);
  const english = [...found.map(([, en]) => en), ...latin.map((s) => s.trim()).filter(Boolean)]
    .filter((w, i, all) => w && all.indexOf(w) === i)
    .join(' ');
  // 설명에 핏이 적혀 있으면 그대로 따른다. (사진 모양으로 짐작하는 것보다 정확하다.)
  const fit = /oversized|loose fit/.test(english) ? 'over' : /slim fit|tapered/.test(english) ? 'slim'
    : /wide leg/.test(english) ? 'wide' : /regular fit|straight leg/.test(english) ? 'regular' : '';
  return { english, ignored, fit };
}

// 쇼핑몰 상품 사진 같은 결과가 나오도록 고정 문구를 앞뒤에 붙인다.
export function buildPrompt(english) {
  return `flat lay product photography of ${english}, isolated on a pure solid white background, studio lighting, minimalist, top-down view, high detail fabric texture, no mannequin, no human, no shadows`;
}

export function imageUrl(prompt, seed = Math.floor(Math.random() * 1e6)) {
  return `${HOST}${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true&seed=${seed}`;
}
