// Codi Studio - 로컬 서버 (설치할 패키지 없음, Node.js 20 이상)
// 하는 일: 화면 파일 제공, 사용자가 넣은 주소의 이미지 가져오기
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(ROOT, 'public');

try {
  process.loadEnvFile(join(ROOT, '.env'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

const PORT = Number(process.env.PORT) || 5173;
const MAX_IMAGE = 10 * 1024 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function isPrivate(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  // IPv6: 전역 유니캐스트(2000::/3)만 허용
  return !/^[23]/i.test(ip);
}

async function fetchImage(url, hops = 0) {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol)) throw new Error('blocked');
  const addresses = await lookup(target.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (addresses.some((a) => isPrivate(a.address))) throw new Error('blocked');

  const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location') && hops < 4) {
    return fetchImage(new URL(res.headers.get('location'), target).href, hops + 1);
  }
  // 일부 쇼핑몰은 표준이 아닌 "image/jpg"로 보낸다. 표준 이름으로 바꿔 돌려준다.
  const sent = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const type = sent === 'image/jpg' ? 'image/jpeg' : sent;
  if (!res.ok || !/^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(type)) throw new Error('not an image');

  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_IMAGE) throw new Error('too large');
    chunks.push(chunk);
  }
  return { type, data: Buffer.concat(chunks) };
}

// 옷 설명으로 만든 이미지: 무료 이미지 서비스(Pollinations.ai)에서만 받아 온다.
// 이 서비스는 브라우저가 직접 요청(Origin 헤더 포함)하면 막으므로 서버가 대신 받아 준다.
async function fetchDesign(url) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.hostname !== 'image.pollinations.ai' || !target.pathname.startsWith('/prompt/')) {
    throw Object.assign(new Error('blocked'), { status: 400 });
  }
  const res = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(80000) });
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!res.ok || !/^image\/(jpeg|png|webp)$/i.test(type)) {
    const body = await res.json().catch(() => ({}));
    const text = String(body?.error?.message || body?.error || '');
    const wait = Number(res.headers.get('retry-after')) || Number(/Retry after (\d+)s/i.exec(text)?.[1]) || 0;
    throw Object.assign(new Error(text || 'failed'), { status: res.status, wait });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_IMAGE) throw new Error('too large');
    chunks.push(chunk);
  }
  return { type, data: Buffer.concat(chunks) };
}

async function handle(req, res) {
  // 다른 사이트가 DNS를 속여 이 서버를 호출하는 것을 막는다.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) {
    return send(res, 403, { message: 'forbidden' });
  }
  // HEAD는 AI 모델 파일의 크기를 확인할 때 쓰인다. (본문은 Node가 자동으로 뺀다.)
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { message: 'method not allowed' });
  const url = new URL(req.url, 'http://localhost');

  // 사용자가 직접 넣은 이미지 주소 하나를 가져온다.
  if (url.pathname === '/api/import') {
    // 다른 웹사이트는 이 헤더를 붙여 요청할 수 없다.
    if (req.headers['x-closet'] !== '1') return send(res, 403, { message: 'forbidden' });
    try {
      const { type, data } = await fetchImage(url.searchParams.get('url') || '');
      return send(res, 200, data, type);
    } catch {
      return send(res, 502, {
        message: '이 주소에서는 이미지를 가져오지 못했어요. 이미지를 우클릭해 "이미지 복사"한 뒤 Ctrl+V를 눌러 주세요.',
      });
    }
  }

  if (url.pathname === '/api/design') {
    if (req.headers['x-closet'] !== '1') return send(res, 403, { message: 'forbidden' });
    try {
      const { type, data } = await fetchDesign(url.searchParams.get('url') || '');
      return send(res, 200, data, type);
    } catch (err) {
      // 무료 한도(45초에 1장)와 서버 혼잡을 알아보기 쉽게 알려 준다.
      const wait = err.wait || 0;
      const message = err.status === 402 || err.status === 429
        ? `무료 이미지 서비스는 45초에 한 장만 만들 수 있어요.${wait ? ` ${wait}초 뒤에 다시 눌러 주세요.` : ''}`
        : err.status === 503
          ? '무료 이미지 서비스가 지금 붐벼요. 잠시 뒤에 다시 눌러 주세요.'
          : '이미지를 만들지 못했어요. 잠시 뒤에 다시 눌러 주세요.';
      // 한도(402·429)나 서버 혼잡·시간 초과는 잠시 뒤 다시 시도하면 되는 오류(busy)다.
      const busy = !err.status || [402, 429, 500, 502, 503, 504].includes(err.status);
      return send(res, 502, { message, wait, busy });
    }
  }

  const path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = normalize(join(PUBLIC, path));
  if (!file.startsWith(PUBLIC + sep)) return send(res, 404, { message: 'not found' });
  try {
    return send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch {
    return send(res, 404, { message: 'not found' });
  }
}

createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, 400, { message: 'bad request' });
  });
})
  .on('error', (err) => {
    console.error(err.code === 'EADDRINUSE'
      ? `${PORT}번 포트가 이미 사용 중입니다. 켜져 있는 서버를 끄거나 .env에 PORT=다른번호 를 적어 주세요.`
      : err);
    process.exit(1);
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`Codi Studio: http://localhost:${PORT}`);
  });
