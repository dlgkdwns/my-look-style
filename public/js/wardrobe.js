// 옷장 팝업: 옷장 모양의 창에서 옷을 보고 골라 입히고, 휴지통으로 정리한다.
import { CATEGORIES } from './data.js';

const $ = (sel) => document.querySelector(sel);

// 옷장 위에서부터 보여줄 순서. 옷은 봉에 걸고, 신발과 악세사리는 선반에 놓는다.
const SECTIONS = [
  { cat: 'outer', place: 'rail' },
  { cat: 'top', place: 'rail' },
  { cat: 'bottom', place: 'rail' },
  { cat: 'accessory', place: 'shelf' },
  { cat: 'socks', place: 'shelf' },
  { cat: 'shoes', place: 'shelf' },
];

// 흰 배경의 상품 사진에서 여백을 잘라낸다. 흰 배경 자체는 화면에서 곱하기 합성으로 비쳐 보이게 한다.
async function trim(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 420 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      if (Math.min(data[i], data[i + 1], data[i + 2]) >= 250) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return canvas.toDataURL('image/png');
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function el(tag, className = '', ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

export function createWardrobe({ items, arts, isWorn, toolsOf, onToggle, onTrash, onRestore, onDelete }) {
  const dialog = $('#wardrobe');
  const inside = $('#wdInside');
  const pictures = new Map(); // 여백을 잘라낸 상품 사진
  const picked = new Set(); // 체크한 옷
  let cat = 'all'; // 'trash'면 휴지통
  let kind = 'all';

  // 상품 사진(thumb)이 있으면 그것을, 없으면 마네킹용으로 배경을 지운 사진을 쓴다.
  function pictureOf(item) {
    if (!item.thumb) return Promise.resolve(arts.get(item.id).url);
    if (!pictures.has(item.id)) pictures.set(item.id, trim(item.thumb));
    return pictures.get(item.id);
  }

  const inTrash = () => cat === 'trash';
  const owned = () => [...items.values()].filter((i) => !i.trashedAt);
  const trashed = () => [...items.values()].filter((i) => i.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt);

  // 지금 화면에 보이는 옷
  function visible() {
    if (inTrash()) return trashed();
    return owned()
      .filter((i) => cat === 'all' || i.cat === cat)
      .filter((i) => kind === 'all' || i.kind === kind)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  const button = (textContent, pressed, onclick) => {
    const b = el('button', '', textContent);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(pressed));
    b.onclick = onclick;
    return b;
  };

  function hanger(item, place) {
    const gone = Boolean(item.trashedAt);
    const img = document.createElement('img');
    img.alt = '';
    pictureOf(item).then((url) => { img.src = url; }).catch((err) => console.warn('옷장 사진', item.id, err));

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = picked.has(item.id);
    check.setAttribute('aria-label', `${item.name} 선택`);

    const hang = el('button', 'wd-hang',
      el('span', item.thumb ? 'wd-picture photo' : 'wd-picture', img),
      el('span', 'wd-name', item.name),
      el('span', 'wd-badge', '착용 중'));
    hang.type = 'button';
    hang.title = item.name;
    // 휴지통에서는 사진을 눌러도 입지 않고 선택만 한다.
    hang.onclick = () => (gone ? check.click() : onToggle(item));

    const node = el('div', `wd-item ${place}`, hang, el('label', 'wd-pick', check), ...(gone ? [] : toolsOf(item)));
    node.dataset.id = item.id;
    if (item.cat === 'bottom') node.classList.add('clip');
    node.classList.toggle('picked', check.checked);
    check.onchange = () => {
      if (check.checked) picked.add(item.id);
      else picked.delete(item.id);
      node.classList.toggle('picked', check.checked);
      renderPickBar();
    };
    return node;
  }

  // 선택한 개수에 맞춰 아래쪽의 버튼들을 갱신한다.
  function renderPickBar() {
    const list = visible();
    const n = picked.size;
    $('#pickBar').hidden = !list.length;
    const all = $('#pickAll');
    all.checked = n > 0 && n === list.length;
    all.indeterminate = n > 0 && n < list.length;
    $('#pickCount').textContent = n ? `${n}개 선택` : '';
    $('#toTrash').hidden = inTrash();
    $('#restorePicked').hidden = !inTrash();
    $('#deletePicked').hidden = !inTrash();
    for (const sel of ['#toTrash', '#restorePicked', '#deletePicked']) $(sel).disabled = !n;
  }

  // 지금 입고 있는 옷을 표시한다. 옷을 다시 그리지 않아 사진이 깜빡이지 않는다.
  function sync() {
    if (!dialog.open) return;
    for (const node of inside.querySelectorAll('.wd-item')) {
      const item = items.get(node.dataset.id);
      const worn = Boolean(item) && !item.trashedAt && isWorn(item);
      node.classList.toggle('worn', worn);
      if (!inTrash()) node.querySelector('.wd-hang').setAttribute('aria-pressed', String(worn));
    }
    const count = owned().filter(isWorn).length;
    $('#wdCount').textContent = count ? `${count}개 착용 중` : '옷을 눌러 마네킹에 입혀 보세요';
    $('#wdUndress').disabled = !count;
  }

  // 분류를 바꾸면 보이지 않는 옷이 함께 처리되지 않도록 선택을 비운다.
  function show(nextCat, nextKind = 'all') {
    cat = nextCat;
    kind = nextKind;
    picked.clear();
    $('#wdMsg').textContent = '';
    render();
    inside.scrollTop = 0;
  }

  function render() {
    const all = owned();
    const tabs = [['all', '전체'], ...Object.entries(CATEGORIES).map(([k, c]) => [k, c.label])];
    $('#wdTabs').replaceChildren(...tabs.map(([value, label]) => {
      const n = value === 'all' ? all.length : all.filter((i) => i.cat === value).length;
      return button(`${label} ${n}`, value === cat, () => {
        show(value);
        $('#wdTabs [aria-pressed="true"]').focus();
      });
    }));
    const kinds = CATEGORIES[cat] ? Object.keys(CATEGORIES[cat].kinds) : [];
    $('#wdKinds').replaceChildren(...(kinds.length ? ['all', ...kinds] : []).map((value) =>
      button(value === 'all' ? '모든 종류' : value, value === kind, () => {
        show(cat, value);
        $('#wdKinds [aria-pressed="true"]').focus();
      })));

    const gone = trashed().length;
    $('#trashBtn').textContent = `🗑 휴지통${gone ? ` (${gone})` : ''}`;
    $('#trashBtn').setAttribute('aria-pressed', String(inTrash()));
    $('#wdHint').textContent = inTrash()
      ? '휴지통의 옷은 여기에서 "완전히 삭제"해야 없어집니다. 휴지통 버튼을 다시 누르면 옷장으로 돌아가요.'
      : '옷을 누르면 입고, 다시 누르면 벗습니다. 버릴 옷은 오른쪽 위 네모칸에 체크하세요.';
    $('#wdUndress').hidden = inTrash();

    const list = visible();
    for (const id of [...picked]) {
      if (!list.some((i) => i.id === id)) picked.delete(id);
    }
    const sections = SECTIONS
      .map((s) => ({ ...s, list: list.filter((i) => i.cat === s.cat) }))
      .filter((s) => s.list.length);
    const empty = inTrash() ? '휴지통이 비어 있어요.' : '아직 담은 옷이 없어요. "옷 추가하기"에서 옷장에 담아 보세요.';

    inside.replaceChildren(...(sections.length
      ? sections.map((s) => el('section', 'wd-section',
        el('h3', '', CATEGORIES[s.cat].label),
        el('div', 'wd-row', ...s.list.map((item) => hanger(item, s.place)))))
      : [el('p', 'wd-empty', empty)]));
    renderPickBar();
    sync();
  }

  // 옷이 바뀌었을 때, 보던 위치를 유지한 채 다시 그린다.
  function refresh() {
    if (!dialog.open) return;
    const top = inside.scrollTop;
    render();
    inside.scrollTop = top;
  }

  function open() {
    dialog.showModal();
    show('all');
  }

  const pickedItems = () => [...picked].map((id) => items.get(id)).filter(Boolean);
  $('#trashBtn').addEventListener('click', () => show(inTrash() ? 'all' : 'trash'));
  $('#pickAll').addEventListener('change', (e) => {
    picked.clear();
    if (e.target.checked) for (const item of visible()) picked.add(item.id);
    refresh();
  });
  $('#toTrash').addEventListener('click', () => onTrash(pickedItems()));
  $('#restorePicked').addEventListener('click', () => onRestore(pickedItems()));
  $('#deletePicked').addEventListener('click', () => onDelete(pickedItems()));

  const close = () => dialog.close();
  $('#wdClose').addEventListener('click', close);
  $('#wdDone').addEventListener('click', close);
  // 옷장 바깥의 어두운 부분을 누르면 닫는다.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });

  return { open, sync, refresh };
}
