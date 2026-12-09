// Cloudflare Pages Function: 사용자가 넣은 주소의 이미지 하나를 대신 받아 온다.
// 로컬 서버(server.mjs)의 /api/import 와 같은 일을 한다.
// 남의 주소를 대신 받아 주는 기능이라, 아래 조건을 모두 지킨 요청만 받는다.
//   · 이 사이트의 화면에서 보낸 요청 (다른 사이트가 이 기능을 빌려 쓰지 못하게)
//   · http/https, 기본 포트, 이름으로 된 공개 주소 (숫자 주소·내부 이름은 거절)
//   · 응답이 이미지이고 10MB 이하 (다른 종류의 파일은 돌려주지 않는다)
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_HOPS = 4;
const FAIL = '이 주소에서는 이미지를 가져오지 못했어요. 이미지를 우클릭해 "이미지 복사"한 뒤 Ctrl+V를 눌러 주세요.';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
});

// 받아 와도 되는 주소인지 확인한다. (리다이렉트로 넘어간 주소도 매번 다시 확인한다)
function allowed(target, self) {
  if (!['http:', 'https:'].includes(target.protocol)) return false;
  if (target.port || target.username || target.password) return false;
  const host = target.hostname.toLowerCase().replace(/\.$/, '');
  if (host === self) return false; // 이 사이트 자신을 다시 부르지 않는다.
  if (host.startsWith('[') || host.includes(':')) return false; // IPv6 숫자 주소
  if (/^[\d.]+$/.test(host) || /^0x[\da-f]+$/i.test(host)) return false; // IPv4 숫자 주소(10진·16진 표기 포함)
  if (!host.includes('.')) return false; // localhost 같은 한 단어 이름
  if (/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|test|invalid|example|onion)$/.test(host)) return false;
  return true;
}

async function fetchImage(url, self) {
  let target = new URL(url);
  for (let hop = 0; ; hop++) {
    if (!allowed(target, self)) throw new Error('blocked');
    // 브라우저 정보가 없는 요청은 이미지 서버들이 거절하므로, 무엇이 보내는 요청인지 밝힌다.
    const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { accept: 'image/avif,image/webp,image/*', 'user-agent': 'Mozilla/5.0 (compatible; CodiStudio/1.0; image import)' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      if (hop >= MAX_HOPS) throw new Error('too many redirects');
      target = new URL(res.headers.get('location'), target);
      continue;
    }
    // 일부 쇼핑몰은 표준이 아닌 "image/jpg"로 보낸다. 표준 이름으로 바꿔 돌려준다.
    const sent = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const type = sent === 'image/jpg' ? 'image/jpeg' : sent;
    if (!res.ok || !/^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(type)) throw new Error('not an image');
    if (Number(res.headers.get('content-length')) > MAX_IMAGE) throw new Error('too large');
    // 길이를 알려 주지 않는 응답도 10MB에서 끊는다.
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_IMAGE) {
        await reader.cancel();
        throw new Error('too large');
      }
      chunks.push(value);
    }
    return { type, data: new Blob(chunks) };
  }
}

export async function onRequestGet({ request }) {
  const here = new URL(request.url);
  // 이 사이트의 화면에서 보낸 요청만 받는다.
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  if (request.headers.get('x-closet') !== '1' || (site && site !== 'same-origin') || (origin && origin !== here.origin)) {
    return json(403, { message: 'forbidden' });
  }
  try {
    const { type, data } = await fetchImage(here.searchParams.get('url') || '', here.hostname);
    return new Response(data, {
      headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'" },
    });
  } catch {
    return json(502, { message: FAIL });
  }
}
