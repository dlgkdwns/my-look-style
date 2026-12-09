// 3D 화면: 얼굴 없는 마네킹과 옷을 그리고 360도로 돌려 본다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildBody, vertexNormals, DEFAULT_PROFILE } from './human.js';
import { analyse, clipMesh, loft } from './shell.js';
import { buildGarment } from './garments.js';
import { createPose } from './pose.js';
import { underwear, socks } from './basics.js';

// 남성은 차분한 회백색 무광, 여성은 따뜻한 아이보리 유광
const FINISH = {
  male: { color: 0xd9dbde, roughness: 0.55, clearcoat: 0.15 },
  female: { color: 0xf0e7df, roughness: 0.3, clearcoat: 0.6 },
};
const mannequinMaterial = (female) => new THREE.MeshPhysicalMaterial({
  ...FINISH[female ? 'female' : 'male'], clearcoatRoughness: 0.3, side: THREE.DoubleSide,
});

// 머리의 높이별 폭 비율 [높이 위치, 폭]. 남성은 각진 턱, 여성은 갸름한 턱
const HEADS = {
  male: {
    size: 1.02, neck: 0.66,
    egg: [[0, 0], [0.025, 0.4], [0.09, 0.66], [0.2, 0.81], [0.32, 0.9], [0.46, 0.96],
      [0.62, 1], [0.76, 0.95], [0.87, 0.8], [0.95, 0.54], [1, 0]],
  },
  female: {
    size: 0.95, neck: 0.48,
    egg: [[0, 0], [0.03, 0.24], [0.1, 0.46], [0.2, 0.65], [0.32, 0.81], [0.46, 0.95],
      [0.62, 1], [0.76, 0.96], [0.87, 0.82], [0.95, 0.56], [1, 0]],
  },
};

// 머리의 크기. 머리 모양과 모자·안경이 함께 쓴다.
export function headShape(body) {
  const { verts, height: h } = body;
  const shape = HEADS[body.female ? 'female' : 'male'];
  let half = 0;
  let front = -Infinity;
  let back = Infinity;
  for (let i = 0; i < verts.length / 3; i++) {
    const x = Math.abs(verts[i * 3]);
    const y = verts[i * 3 + 1];
    const z = verts[i * 3 + 2];
    // 귀를 빼고 머리 윗부분의 크기를 잰다.
    if (y > h - 0.055 * h) half = Math.max(half, x);
    if (y > h - 0.09 * h) {
      front = Math.max(front, z);
      back = Math.min(back, z);
    }
  }
  half *= shape.size;
  const chin = h - 0.132 * shape.size * h;
  const cz = (front + back) / 2;
  const depth = ((front - back) / 2) * 0.97;
  // 높이 위치(0: 턱, 1: 정수리)의 폭 비율
  const widthAt = (t) => {
    const k = Math.max(0, shape.egg.findIndex(([at]) => at >= t) - 1);
    const [a, wa] = shape.egg[k];
    const [b, wb] = shape.egg[k + 1] || shape.egg[k];
    return wa + (wb - wa) * Math.min(1, Math.max(0, (t - a) / (b - a || 1)));
  };
  // 머리 표면의 점: 각도 a, 높이 y, 표면에서 띄울 거리 pad
  const point = (a, y, pad = 0) => {
    const t = Math.min(1, Math.max(0, (y - chin) / (h - chin)));
    const jaw = 1 - Math.min(1, t / 0.5);
    const w = widthAt(t);
    return [
      Math.cos(a) * (half * w + pad),
      y,
      cz + jaw * jaw * depth * 0.3 + Math.sin(a) * (depth * w * (1 - jaw * 0.12) + pad),
    ];
  };
  return { shape, half, depth, cz, chin, top: h, widthAt, point };
}

// 이목구비가 없는 머리와 목. edge: 몸을 자른 목 둘레의 점들
function blankHead(body, edge, cutY) {
  const { joints, height: h } = body;
  const SEG = 48;
  const { shape, half, depth: rz, cz, chin } = headShape(body);
  const angles = Array.from({ length: SEG }, (_, j) => (Math.PI * 2 * j) / SEG - Math.PI);
  const ring = (y, rx, depthR, centerZ) =>
    angles.map((a) => [Math.cos(a) * rx, y, centerZ + Math.sin(a) * depthR]);

  const headRings = shape.egg.map(([t, w]) => {
    const jaw = 1 - Math.min(1, t / 0.5); // 턱 쪽은 앞으로 내민다.
    return ring(chin + (h - chin) * t, half * w, rz * w * (1 - jaw * 0.12), cz + jaw * jaw * rz * 0.3);
  });

  // 잘린 단면을 각도 순서로 다시 나눠, 몸과 틈 없이 이어지는 첫 링을 만든다.
  const midZ = edge.reduce((sum, q) => sum + q[2], 0) / edge.length;
  const around = edge.map((q) => ({ a: Math.atan2(q[2] - midZ, q[0]), q })).sort((m, n) => m.a - n.a);
  const base = angles.map((a) => {
    let i = around.findIndex((e) => e.a >= a);
    if (i < 0) i = 0;
    const next = around[i];
    const prev = around[(i + around.length - 1) % around.length];
    const turn = Math.PI * 2;
    const span = (next.a - prev.a + turn) % turn || 1;
    const t = ((a - prev.a + turn) % turn) / span;
    return prev.q.map((v, k) => v + (next.q[k] - v) * Math.min(1, t));
  });
  const radius = Math.min(half * shape.neck, Math.max(...base.map((q) => Math.abs(q[0]))));
  const top = ring(chin + 0.045 * h, radius * 0.95, radius * 0.95, joints.head[2] + 0.001 * h);
  const neckRings = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => {
    const k = Math.sin((t * Math.PI) / 2);
    return base.map((q, j) => [
      q[0] + (top[j][0] - q[0]) * k,
      cutY + (top[j][1] - cutY) * t,
      q[2] + (top[j][2] - q[2]) * k,
    ]);
  });

  const material = mannequinMaterial(body.female);
  return [headRings, neckRings].map((rings, part) => {
    const m = loft(rings);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    const normal = vertexNormals(m.pos, m.index);
    if (part === 1) {
      // 이음새가 보이지 않도록 아래쪽 법선을 몸의 법선에서 이어 받는다.
      for (let r = 0; r < 3; r++) {
        base.forEach((q, j) => {
          const k = (r * SEG + j) * 3;
          const mix = r / 3;
          for (let c = 0; c < 3; c++) normal[k + c] = q[3 + c] * (1 - mix) + normal[k + c] * mix;
        });
      }
    }
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setIndex(m.index);
    return new THREE.Mesh(g, material);
  });
}

// 머리를 목에서 잘라 낸 몸. 옷 안에 완전히 가려진 부분은 그리지 않는다.
function figureParts(body, posed, hidden, cutY) {
  const { tris, verts } = body;
  const normals = vertexNormals(posed, tris);
  const field = new Float32Array(verts.length / 3);
  for (let i = 0; i < field.length; i++) field[i] = cutY - verts[i * 3 + 1];
  const shown = [];
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
    if (!hidden.some((h) => h(a) && h(b) && h(c))) shown.push(a, b, c);
  }
  const mesh = clipMesh({ verts: posed, normals, tris: shown }, field);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.nor, 3));
  g.setIndex(mesh.index);

  const whole = clipMesh({ verts: posed, normals, tris }, field);
  const edge = whole.from.flatMap(([a, b], v) =>
    (a !== b ? [[...whole.pos.subarray(v * 3, v * 3 + 3), ...whole.nor.subarray(v * 3, v * 3 + 3)]] : []));
  return [new THREE.Mesh(g, mannequinMaterial(body.female)), ...blankHead(body, edge, cutY)];
}

// 겹쳐 입은 옷들의 바깥 반지름을 합친다.
function combine(a, b) {
  if (!a) return b;
  return {
    zc: b.zc,
    radiusAt(angle, y) {
      const first = a.radiusAt(angle, y);
      const moved = first ? first + (a.zc - b.zc) * Math.sin(angle) : 0;
      return Math.max(moved, b.radiusAt(angle, y));
    },
  };
}

function dispose(object) {
  object.traverse((node) => {
    node.geometry?.dispose();
    node.material?.dispose();
  });
}

export function createViewer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 1.2;
  controls.maxDistance = 8;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = Math.PI * 0.58;
  controls.autoRotateSpeed = 3;

  // 스튜디오 환경광: 회색 방 안에 소프트박스(밝은 판)를 걸어 두고 빛을 미리 구워
  // 옷감과 마네킹의 은은한 반사·음영이 사진처럼 부드럽게 나오게 한다.
  const studio = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(12, 8, 12),
    new THREE.MeshBasicMaterial({ color: 0x8c8a86, side: THREE.BackSide }),
  );
  room.position.y = 3.5;
  studio.add(room);
  const softbox = (w, h, x, y, z, power) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 0.97), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 1.2, 0);
    studio.add(m);
  };
  softbox(5, 3.2, 3.6, 3.6, 3.4, 5.5); // 앞쪽 큰 키 라이트
  softbox(3, 4, -4.2, 2.6, 1.6, 2.6); // 왼쪽 보조
  softbox(4, 2, 0.5, 6.6, 0.5, 3.6); // 위쪽
  softbox(3, 3, -2.4, 2.4, -4.2, 3.2); // 뒤쪽 윤곽
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.04).texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8279, 0.35));
  const key = new THREE.DirectionalLight(0xfff3e8, 1.6);
  key.position.set(1.1, 4.6, 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  // 그림자가 짙으면 어두운 옷에서 구멍처럼 보이므로 옅게 한다.
  key.shadow.intensity = 0.4;
  key.shadow.radius = 6;
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.4, bottom: -0.4 });
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.025;
  const rim = new THREE.DirectionalLight(0xdfe8ff, 0.7);
  rim.position.set(-2, 2.2, -2.4);
  scene.add(key, rim);

  // 바닥: 보이지 않는 판에 부드러운 그림자만 받고, 발 밑에는 타원형 접촉 그림자를 깐다.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const blobCanvas = document.createElement('canvas');
  blobCanvas.width = blobCanvas.height = 256;
  const bctx = blobCanvas.getContext('2d');
  const grad = bctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(40,38,34,0.5)');
  grad.addColorStop(0.45, 'rgba(40,38,34,0.22)');
  grad.addColorStop(1, 'rgba(40,38,34,0)');
  bctx.fillStyle = grad;
  bctx.fillRect(0, 0, 256, 256);
  const blobTex = new THREE.CanvasTexture(blobCanvas);
  blobTex.colorSpace = THREE.SRGBColorSpace;
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.8),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.002;
  scene.add(blob);

  container.replaceChildren(renderer.domElement);
  renderer.domElement.setAttribute('role', 'img');

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  let framed = 0;
  const view = (angle) => {
    const mid = framed * 0.51;
    // 몸 전체와 양팔이 화면에 들어오는 거리
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max((framed * 0.57) / half, (framed * 0.34) / (half * camera.aspect));
    controls.target.set(0, mid, 0);
    camera.position.set(Math.sin(angle) * distance, mid + 0.08, Math.cos(angle) * distance);
    controls.update();
  };

  // 화면에 보일 때만 그린다. 다른 방(첫 화면·추천 코디 등)에 있거나 화면 밖에 있으면 쉬어서,
  // 보이지 않는 3D 화면이 그래픽을 붙잡아 다른 화면이 버벅이지 않게 한다.
  let onScreen = true;
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }).observe(container);
  const shown = () => onScreen && (container.checkVisibility
    ? container.checkVisibility({ visibilityProperty: true })
    : getComputedStyle(container).visibility !== 'hidden');
  const render = () => {
    controls.update();
    renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(() => {
    if (shown()) render();
  });

  let bodyKey = '';
  let cache = null;
  let current = null;
  let seq = 0;

  // closed: 겉옷을 여며 입는다.
  async function update(profile, worn, { closed = false } = {}) {
    const mine = ++seq;
    const p = profile || DEFAULT_PROFILE;
    const nextKey = JSON.stringify([p.gender, p.height, p.weight, p.shape || []]);
    if (nextKey !== bodyKey) {
      const body = await buildBody(p);
      if (mine !== seq) return;
      const info = analyse(body);
      const pose = createPose(body, info);
      const posed = pose.body();
      const stance = { ...body, verts: posed, joints: pose.joints() };
      // 옷은 마네킹 자세에서 재단하므로 팔의 축도 그 자세로 바꾼다.
      const lines = Object.fromEntries([['l', 1], ['r', -1]].map(([key, sign]) => {
        const s = stance.joints[key];
        return [sign, [s.shoulder, s.elbow, s.wrist]];
      }));
      const wear = { rest: body, body: stance, info: { ...info, lines }, head: headShape(body) };
      cache = { body, info, pose, posed, wear };
      bodyKey = nextKey;
    }
    const { body, pose, posed, wear } = cache;
    // 안쪽부터 차례로 만든다: 하의 → 상의 → 겉옷 → 신발 → 악세사리
    const entries = Object.values(worn);
    const find = (cat) => entries.find((e) => e.item.cat === cat);
    const garments = [];
    const layers = { closed };
    const make = async (entry, extra = {}) => {
      const g = await buildGarment(entry.item.cat, entry, wear, p, { ...layers, ...extra });
      garments.push(g);
      // 가방 끈이 옷 위에 놓이도록 옷의 면을 모아 둔다.
      if (['bottom', 'top', 'outer'].includes(entry.item.cat)) {
        const meshes = [...(layers.meshes || [])];
        g.group.traverse((node) => node.isMesh && meshes.push(node));
        layers.meshes = meshes;
      }
      if (g.outline) layers.outline = combine(layers.outline, g.outline);
      return g;
    };
    const outer = find('outer');
    const belt = entries.find((e) => e.item.kind === '벨트');
    const bottom = find('bottom');
    if (bottom) layers.coversAnkle = (await make(bottom)).coversAnkle;
    const top = find('top');
    if (top) {
      // 겉옷 안에 입을 때는 후드, 주머니, 긴 소매를 생략한다.
      const tucked = Boolean(belt && bottom);
      const inner = await make(top, { tucked, ...(outer ? { covered: true, coveredSleeves: true, openOver: !closed, outerItem: outer.item } : {}) });
      layers.longSleeve = inner.longSleeve;
      if (outer) layers.innerEase = inner.ease;
    }
    if (belt) await make(belt);
    // 넥타이는 셔츠 위, 겉옷 안에 맨다.
    const tie = entries.find((e) => e.item.kind === '넥타이');
    if (tie) await make(tie);
    if (outer) layers.longSleeve = (await make(outer)).longSleeve;
    // 벨트는 겉옷 안에 맨다.
    const accessories = entries.filter((e) => e.item.cat === 'accessory');
    for (const entry of [find('shoes'), ...accessories.filter((e) => e.item.kind !== '벨트' && e.item.kind !== '넥타이')]) {
      if (entry) await make(entry);
    }
    if (mine !== seq) return;

    // 양말과 속옷은 몸에 붙으므로, 다른 옷에 가려지는 부분을 뺀 나머지만 만든다.
    const covers = garments.map((g) => g.hide).filter(Boolean);
    const sockEntry = find('socks');
    const sock = sockEntry ? await socks(sockEntry, body, cache.info, posed, covers) : null;
    if (mine !== seq) return;

    const figure = new THREE.Group();
    const cutY = body.joints.neck[1] - 0.006 * body.height;
    figure.add(...figureParts(body, posed, sock ? [...covers, sock.hide] : covers, cutY));
    figure.add(...underwear(body, cache.info, posed, covers), ...(sock?.meshes || []));
    for (const g of garments) {
      if (g.pose) g.group.traverse((node) => node.geometry && pose.geometry(node.geometry));
      figure.add(g.group);
    }
    figure.traverse((node) => {
      if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; }
    });
    figure.position.y = Math.max(0, ...garments.map((g) => g.lift));

    if (current) { scene.remove(current); dispose(current); }
    current = figure;
    scene.add(figure);
    renderer.domElement.setAttribute('aria-label', `키 ${p.height}cm, 몸무게 ${p.weight}kg 마네킹. 끌어서 돌려 보기`);

    if (Math.abs(framed - body.height) > 0.005) {
      const angle = framed ? controls.getAzimuthalAngle() : 0;
      framed = body.height;
      view(angle);
    }
  }

  return {
    update,
    view,
    // 사진을 찍기 직전에 한 번 그린다. (화면에 보이지 않는 3D 화면은 스스로 그리지 않는다)
    render,
    setAutoRotate: (on) => { controls.autoRotate = on; },
  };
}
