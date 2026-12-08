// Cloudflare Pages 배포: public 폴더에서 올리지 않을 것을 빼고 dist 폴더를 만든 뒤 올린다.
//   node deploy.mjs            배포용 폴더(dist)만 만든다
//   node deploy.mjs --upload   만들고 Cloudflare Pages(codi-studio)에 올린다  (먼저 wrangler login 필요)
//   node deploy.mjs --with-extra  무신사 사진으로 만든 옷(closet-extra)도 함께 올린다
import { cp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const PROJECT = 'codi-studio';
// preview: 반영 전에 확인하던 파일 · models: 25MB가 넘는 AI 모델(없으면 Hugging Face에서 받는다)
// closet-extra: 쇼핑몰 상품 사진이라 공개 주소에는 기본으로 올리지 않는다.
const skip = ['preview', 'models', ...(process.argv.includes('--with-extra') ? [] : ['closet-extra'])];

await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', {
  recursive: true,
  filter: (src) => !skip.some((name) => src.replaceAll('\\', '/').split('/')[1] === name),
});
// 없는 파일을 요청하면 첫 화면 대신 404를 돌려주게 한다. (뺀 폴더의 파일을 "있다"고 잘못 알지 않게)
await writeFile('dist/404.html', '<!doctype html><meta charset="utf-8"><title>404</title><p>페이지를 찾을 수 없어요.</p>');
console.log(`dist 폴더를 만들었어요. (뺀 폴더: ${skip.join(', ')})`);

if (process.argv.includes('--upload')) {
  const run = spawnSync('wrangler', ['pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'],
    { stdio: 'inherit', shell: true });
  process.exit(run.status ?? 1);
}
