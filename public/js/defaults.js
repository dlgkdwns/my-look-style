// 옷장에 처음부터 들어 있는 기본 옷: 분류마다 3벌. 목록과 사진은 defaults 폴더에 있다.
import { recommendSize } from './data.js';
import { load, save, allItems, putItem, deleteItem } from './store.js';

// 무신사 상품 사진으로 만든 추가 옷(closet-extra 폴더). 브라우저마다 한 번 넣는다.
// 쇼핑몰 사진이라 저장소(GitHub)에는 올리지 않으므로, 폴더가 없으면 건너뛴다.
// 나중에 추가한 옷(batch)은 그 묶음만 한 번 더 넣는다. (2: 악세사리 9개 · 3: 면접·직장인·대학생 룩 8개)
async function addExtraItems() {
  const done = load('extraItemsBatch', load('extraItemsAdded', false) ? 1 : 0);
  const res = await fetch('closet-extra/items.json', { cache: 'no-cache' });
  if (!res.ok) return;
  const list = await res.json();
  const latest = Math.max(...list.map((e) => e.batch || 1));
  if (done >= latest) return;
  const have = await allItems();
  const file = async (name) => {
    const r = await fetch(`closet-extra/${name}`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`추가 옷 사진을 읽지 못했어요: ${name}`);
    return new Blob([await r.blob()], { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' });
  };
  for (const { file: main, thumbFile, batch = 1, ...item } of list) {
    if (batch <= done) continue;
    // 같은 옷이 이미 있으면 겹쳐 넣지 않는다.
    if (have.some((i) => i.id === item.id || (i.name === item.name && i.kind === item.kind))) continue;
    await putItem({ ...item, blob: await file(main), thumb: await file(thumbFile), createdAt: Date.now() });
  }
  save('extraItemsAdded', true);
  save('extraItemsBatch', latest);
}

// 옷장에서 뺀 가방(카키 크로스백 · 베이지 토트백). 브라우저마다 한 번만 지운다.
// (나중에 같은 이름의 옷을 직접 담으면 다시 지우지 않는다)
const REMOVED_BAGS = [['크로스백', '카키 크로스백'], ['토트백', '베이지 토트백']];
async function removeBags() {
  if (load('bagsRemoved', false)) return;
  const worn = load('worn', {});
  for (const item of await allItems()) {
    if (item.cat !== 'accessory' || !REMOVED_BAGS.some(([kind, name]) => item.kind === kind && item.name === name)) continue;
    await deleteItem(item.id);
    for (const slot of Object.keys(worn)) if (worn[slot] === item.id) delete worn[slot];
  }
  save('worn', worn);
  save('bagsRemoved', true);
}

// 기본 옷에서 뺀 옷(브라운 롱 스커트)
const RETIRED = ['default-bottom-skirt'];
const RETIRED_NAMES = ['브라운 롱 스커트'];

// 신체 정보를 저장하기 전에 쓰는 사이즈
const FALLBACK = { outer: 'M (95)', top: 'M (95)', bottom: '30인치', socks: 'M (245~265)', shoes: '260mm', accessory: 'FREE' };

async function image(name) {
  const res = await fetch(`defaults/${name}.png`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`기본 옷 사진을 읽지 못했어요: ${name}`);
  return new Blob([await res.blob()], { type: 'image/png' });
}

// 옷장 사진을 고친 기본 옷(rev)은 이미 넣은 것의 사진만 바꾼다. 사이즈나 이름은 그대로 둔다.
async function updatePictures(list, have) {
  for (const entry of list) {
    const item = have.find((i) => i.id === `default-${entry.id}`);
    if (!item || (item.rev || 1) >= (entry.rev || 1)) continue;
    await putItem({ ...item, thumb: await image(`${entry.id}-thumb`), rev: entry.rev });
  }
}

// 기본 옷의 옷장 사진을 이 컴퓨터에만 있는 상품 사진으로 바꾼다. (closet-extra/replace.json)
// 쇼핑몰 사진이라 저장소(GitHub)에는 없으므로, 파일이 없으면 기본 사진을 그대로 쓴다.
async function replacePictures() {
  try {
    const res = await fetch('closet-extra/replace.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const have = await allItems();
    for (const { id, thumbFile, rev } of await res.json()) {
      const item = have.find((i) => i.id === id);
      if (!item || (item.extraRev || 0) >= rev) continue;
      const picture = await fetch(`closet-extra/${thumbFile}`, { cache: 'no-cache' });
      if (!picture.ok) continue;
      await putItem({ ...item, thumb: new Blob([await picture.blob()], { type: 'image/png' }), extraRev: rev });
    }
  } catch (err) {
    console.warn(err);
  }
}

// 옷장에 처음 넣는 일이 끝났다는 신호. 추천 코디는 이 뒤에 그린다. (첫 방문에 빈 카드가 뜨지 않게)
let closetDone;
export const closetReady = new Promise((resolve) => { closetDone = resolve; });
export const addDefaultItems = (profile) => fillCloset(profile).then(replacePictures).finally(() => closetDone());

// 기본 옷은 브라우저마다 한 번만 넣는다. 그 뒤에 버리거나 삭제한 기본 옷은 다시 생기지 않는다.
// 나중에 추가한 기본 옷(batch)은 그 묶음만 한 번 더 넣는다.
async function fillCloset(profile) {
  const res = await fetch('defaults/items.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('기본 옷 목록을 읽지 못했어요.');
  const list = await res.json();
  // 기본 옷에서 뺀 옷은 이미 넣은 브라우저의 옷장에서도 지운다.
  for (const item of await allItems()) {
    if (RETIRED.includes(item.id) || (item.source === '기본 옷' && RETIRED_NAMES.includes(item.name))) await deleteItem(item.id);
  }
  await addExtraItems();
  const have = await allItems();
  await updatePictures(list, have);
  const done = load('defaultsBatch', load('defaultsAdded', false) ? 1 : 0);
  const latest = Math.max(...list.map((e) => e.batch || 1));
  if (done >= latest) return removeBags();
  for (const [index, entry] of list.entries()) {
    if ((entry.batch || 1) <= done) continue;
    const id = `default-${entry.id}`;
    // 같은 옷이 이미 있으면 겹쳐 넣지 않는다.
    if (have.some((i) => i.id === id || (i.name === entry.name && i.kind === entry.kind))) continue;
    const [blob, thumb] = await Promise.all([image(entry.id), image(`${entry.id}-thumb`)]);
    await putItem({
      id,
      cat: entry.cat,
      kind: entry.kind,
      name: entry.name,
      size: recommendSize(entry.cat, profile) || FALLBACK[entry.cat],
      blob,
      thumb,
      source: '기본 옷',
      price: 0,
      pageUrl: '',
      tolerance: entry.tolerance,
      rev: entry.rev || 1,
      createdAt: index + 1, // 직접 담은 옷이 앞에 오도록 가장 오래된 옷으로 둔다.
    });
  }
  save('defaultsBatch', latest);
  // 기본 옷을 넣은 뒤에 지워야, 처음 여는 브라우저에서도 뺀 가방이 남지 않는다.
  await removeBags();
}
