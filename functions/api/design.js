// Cloudflare Pages Function: 옷 설명으로 만든 이미지를 무료 이미지 서비스(Pollinations.ai)에서 대신 받아 준다.
// 로컬 서버(server.mjs)의 /api/design 과 같은 일을 한다. 다른 주소는 받아 주지 않는다.
const MAX_IMAGE = 10 * 1024 * 1024;
const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' },
});

export async function onRequestGet({ request }) {
  // 다른 웹사이트는 이 헤더를 붙여 요청할 수 없다.
  if (request.headers.get('x-closet') !== '1') return json(403, { message: 'forbidden' });
  let status = 0;
  let wait = 0;
  try {
    const target = new URL(new URL(request.url).searchParams.get('url') || '');
    if (target.protocol !== 'https:' || target.hostname !== 'image.pollinations.ai' || !target.pathname.startsWith('/prompt/')) {
      status = 400;
      throw new Error('blocked');
    }
    // Cloudflare에서는 redirect: 'error'를 쓸 수 없다. 따라가지 않게만 하고, 다른 주소로 넘기면 실패로 본다.
    const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(80000) });
    if (res.status >= 300 && res.status < 400) throw new Error('redirected');
    const type = (res.headers.get('content-type') || '').split(';')[0].trim();
    if (!res.ok || !/^image\/(jpeg|png|webp)$/i.test(type)) {
      status = res.status;
      const body = await res.json().catch(() => ({}));
      const text = String(body?.error?.message || body?.error || '');
      wait = Number(res.headers.get('retry-after')) || Number(/Retry after (\d+)s/i.exec(text)?.[1]) || 0;
      throw new Error(text || 'failed');
    }
    const data = await res.arrayBuffer();
    if (data.byteLength > MAX_IMAGE) throw new Error('too large');
    return new Response(data, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff' } });
  } catch {
    // 무료 한도(45초에 1장)와 서버 혼잡을 알아보기 쉽게 알려 준다.
    const message = status === 402 || status === 429
      ? `무료 이미지 서비스는 45초에 한 장만 만들 수 있어요.${wait ? ` ${wait}초 뒤에 다시 눌러 주세요.` : ''}`
      : status === 503
        ? '무료 이미지 서비스가 지금 붐벼요. 잠시 뒤에 다시 눌러 주세요.'
        : '이미지를 만들지 못했어요. 잠시 뒤에 다시 눌러 주세요.';
    const busy = !status || [402, 429, 500, 502, 503, 504].includes(status);
    return json(502, { message, wait, busy });
  }
}
