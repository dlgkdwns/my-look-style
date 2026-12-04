// 저장소: 신체 정보·착용 상태는 localStorage, 옷(이미지 포함)은 IndexedDB

export function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

let dbPromise;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('my-closet', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, action) {
  const conn = await db();
  return new Promise((resolve, reject) => {
    const tx = conn.transaction('items', mode);
    const req = action(tx.objectStore('items'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const allItems = () => run('readonly', (s) => s.getAll());
export const putItem = (item) => run('readwrite', (s) => s.put(item));
export const deleteItem = (id) => run('readwrite', (s) => s.delete(id));
