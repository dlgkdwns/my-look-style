// 옷장에 처음부터 들어 있는 기본 옷: 분류마다 3벌. 목록과 사진은 defaults 폴더에 있다.
import { recommendSize } from './data.js';
import { load, save, allItems, putItem } from './store.js';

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

// 기본 옷은 브라우저마다 한 번만 넣는다. 그 뒤에 버리거나 삭제한 기본 옷은 다시 생기지 않는다.
// 나중에 추가한 기본 옷(batch)은 그 묶음만 한 번 더 넣는다.
export async function addDefaultItems(profile) {
  const res = await fetch('defaults/items.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('기본 옷 목록을 읽지 못했어요.');
  const list = await res.json();
  const have = await allItems();
  await updatePictures(list, have);
  const done = load('defaultsBatch', load('defaultsAdded', false) ? 1 : 0);
  const latest = Math.max(...list.map((e) => e.batch || 1));
  if (done >= latest) return;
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
}
