/* 3D view of the Mars settlement.
   It reads the numbers that script.js calculates and only draws them.
   Drawing library: three.js. If it cannot load, the 2D picture stays. */

const VERSION = 'three@0.170.0/build/three.module.min.js';
const THREE = await import(`https://cdn.jsdelivr.net/npm/${VERSION}`)
  .catch(() => import(`https://unpkg.com/${VERSION}`))
  .catch(() => null);

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const flat = $('sceneCanvas'); // the 2D picture
let renderer = null;
try {
  if (THREE) renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
} catch {
  /* no WebGL on this computer: keep the 2D picture */
}
if (renderer) start3D();

function start3D() {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const area = flat.parentElement;
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.style.cssText = 'cursor:grab;touch-action:pan-y';
  flat.after(canvas); // same place as the 2D picture, which is now hidden
  flat.style.display = 'none';
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#f3cfae', 0.008);
  const camera = new THREE.PerspectiveCamera(38, 2, 0.5, 400);

  /* ---------- small helpers ---------- */
  const paint = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more });
  function add(geometry, material, x = 0, y = 0, z = 0, parent = scene) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const waves = (x, z) => Math.sin(x * 0.11 + 1) * Math.cos(z * 0.09) + 0.6 * Math.sin(x * 0.05 - z * 0.07 + 2);

  /* ---------- light ---------- */
  const sky = new THREE.HemisphereLight('#ffe3c8', '#8a3a20', 1.4);
  const sun = new THREE.DirectionalLight('#fff1dc', 3);
  sun.position.set(-26, 34, 22);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 30, bottom: -30, far: 110 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sky, sun);

  /* ---------- ground, hills and rocks ---------- */
  const land = new THREE.PlaneGeometry(360, 360, 150, 150).rotateX(-Math.PI / 2);
  const spots = land.attributes.position, shades = [];
  for (let i = 0; i < spots.count; i++) {
    const x = spots.getX(i), z = spots.getZ(i), away = Math.hypot(x, z);
    const hill = clamp((away - 40) / 70, 0, 1);
    spots.setY(i, hill * hill * (9 + 7 * waves(x, z)) + clamp((away - 30) / 20, 0, 1) * 0.5 * waves(x * 3, z * 3));
    const s = 0.9 + 0.1 * waves(x * 2.3, z * 2.1);
    shades.push(s, s * 0.98, s * 0.95);
  }
  land.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  land.computeVertexNormals();
  const soil = paint('#c4603a', { vertexColors: true, roughness: 1 });
  add(land, soil).castShadow = false;

  const move = new THREE.Object3D();
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), paint('#a34d2e', { roughness: 1, flatShading: true }), 150);
  for (let i = 0; i < 150; i++) {
    const angle = i * 2.4, away = 30 + ((i * 37) % 50), size = 0.2 + ((i * 13) % 10) / 11;
    move.position.set(Math.cos(angle) * away, size * 0.3, Math.sin(angle) * away);
    move.rotation.set(i, i * 2, 0);
    move.scale.set(size, size * 0.7, size);
    move.updateMatrix();
    rocks.setMatrixAt(i, move.matrix);
  }
  rocks.castShadow = rocks.receiveShadow = true;
  scene.add(rocks);

  /* ---------- homes: one dome for each 100 people ---------- */
  const shell = paint('#eef3f4', { roughness: 0.35, flatShading: true });
  const glow = paint('#ffcf7a', { emissive: '#ffad3b' });
  const metal = paint('#c9cfd1', { roughness: 0.4, metalness: 0.3 });
  const ball = new THREE.IcosahedronGeometry(1, 3);
  const ring = new THREE.CylinderGeometry(1.03, 1.06, 0.12, 40);
  const strip = new THREE.CylinderGeometry(0.985, 1.005, 0.1, 40, 1, true);
  const places = [[0, -7, 4.8], [-9, -6, 3.6], [9.2, -6, 3.7], [-4.6, -14, 3.5], [5.2, -14.4, 3.4], [-12.6, -13, 2.8],
    [13.2, -13, 2.9], [0, -20.5, 3.1], [-8.6, -20.5, 2.6], [9, -20.8, 2.6], [-16.5, -19, 2.3], [17, -19.5, 2.3]];
  const homes = places.map(([x, z, r]) => {
    const home = new THREE.Group();
    home.position.set(x, 0, z);
    home.userData.size = r;
    add(ball, shell, 0, 0, 0, home);
    add(ring, metal, 0, 0.05, 0, home);
    add(strip, glow, 0, 0.26, 0, home);
    add(new THREE.BoxGeometry(0.34, 0.36, 0.5), metal, 0, 0.18, 0.88, home);
    add(new THREE.BoxGeometry(0.22, 0.27, 0.04), paint('#7c2b16'), 0, 0.15, 1.14, home);
    scene.add(home);
    return home;
  });

  /* ---------- stock: four tanks filled with blue ---------- */
  const glass = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.25, roughness: 0.1, depthWrite: false });
  const water = paint('#2b86e0', { roughness: 0.25, emissive: '#0b3f7c', emissiveIntensity: 0.5 });
  const TANK = 6.4;
  const levels = [0, 1, 2, 3].map((i) => {
    const x = -19 - (i % 2) * 3.7, z = i < 2 ? 0 : -4.5;
    add(new THREE.CylinderGeometry(1.55, 1.7, 0.5, 28), metal, x, 0.25, z);
    add(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 28), metal, x, TANK + 0.65, z);
    const wall = add(new THREE.CylinderGeometry(1.4, 1.4, TANK, 28, 1, true), glass, x, 0.5 + TANK / 2, z);
    wall.castShadow = false;
    return add(new THREE.CylinderGeometry(1.3, 1.3, 1, 28).translate(0, 0.5, 0), water, x, 0.5, z);
  });

  /* ---------- production: one greenhouse for each 500 kg/day ---------- */
  const tunnel = new THREE.CylinderGeometry(1.15, 1.15, 4.6, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
  const rib = new THREE.TorusGeometry(1.17, 0.05, 6, 20, Math.PI);
  const houses = Array.from({ length: 12 }, (_, i) => {
    const skin = paint('#5a3327', { roughness: 0.25, emissive: '#138a5b', side: THREE.DoubleSide });
    const house = add(tunnel, skin, 18.6 + (i % 4) * 2.6, 0, -1 - Math.floor(i / 4) * 5.4);
    for (const z of [-2.3, -1.15, 0, 1.15, 2.3]) add(rib, metal, 0, 0, z, house);
    return house;
  });
  const off = new THREE.Color('#5a3327'), growing = new THREE.Color('#2f9f74');

  /* ---------- people: one figure each ---------- */
  function figure() {
    const parts = [
      [new THREE.CapsuleGeometry(0.2, 0.42, 2, 7).translate(0, 0.42, 0), '#fff6ee'],
      [new THREE.SphereGeometry(0.2, 9, 7).translate(0, 0.98, 0), '#ffffff'],
      [new THREE.SphereGeometry(0.15, 7, 5).scale(1, 0.75, 0.6).translate(0, 0.99, 0.13), '#7c2b16'],
      [new THREE.BoxGeometry(0.28, 0.38, 0.16).translate(0, 0.62, -0.22), '#e08a52'],
    ];
    const position = [], normal = [], color = [];
    for (const [part, tint] of parts) {
      const g = part.index ? part.toNonIndexed() : part, c = new THREE.Color(tint);
      position.push(...g.attributes.position.array);
      normal.push(...g.attributes.normal.array);
      for (let i = 0; i < g.attributes.position.count; i++) color.push(c.r, c.g, c.b);
    }
    const whole = new THREE.BufferGeometry();
    whole.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    whole.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    whole.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    return whole;
  }
  const MOST = 2000;
  const crowd = new THREE.InstancedMesh(figure(), paint('#ffffff', { vertexColors: true }), MOST);
  const missing = new THREE.InstancedMesh(figure(), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false }), 400);
  crowd.castShadow = true;
  crowd.frustumCulled = missing.frustumCulled = false;
  scene.add(crowd, missing);

  /* ---------- supply ship ---------- */
  const ship = new THREE.Group();
  const outline = [[0, 0.6], [0.9, 0.6], [1.05, 1.6], [1.05, 4.2], [0.8, 5.4], [0.35, 6.3], [0, 6.7]].map(([x, y]) => new THREE.Vector2(x, y));
  add(new THREE.LatheGeometry(outline, 24), paint('#f4f1ee', { roughness: 0.4 }), 0, 0, 0, ship);
  add(new THREE.CylinderGeometry(1.08, 1.08, 0.4, 24), paint('#d4441c'), 0, 2.4, 0, ship);
  add(new THREE.SphereGeometry(0.34, 14, 10), paint('#35130b', { roughness: 0.2 }), 0, 4.1, 0.84, ship);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const leg = add(new THREE.CylinderGeometry(0.09, 0.09, 2, 8), metal, Math.cos(a) * 1.35, 0.8, Math.sin(a) * 1.35, ship);
    leg.rotation.set(-Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6);
  }
  const flame = add(new THREE.ConeGeometry(0.6, 2.6, 16).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#ffd98a' }), 0, -0.7, 0, ship);
  flame.castShadow = false;
  const pad = add(new THREE.CylinderGeometry(3, 3, 0.12, 40), paint('#8d8078'), 10.5, 0.06, 3);
  ship.position.set(10.5, 0, 3);
  scene.add(ship);

  /* ---------- dust in the air ---------- */
  const DUST = 1400, dustAt = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) dustAt.set([((i * 47.3) % 110) - 55, ((i * 7.7) % 17) + 0.3, ((i * 29.1) % 66) - 36], i * 3);
  const dustShape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dustAt, 3));
  const dot = document.createElement('canvas');
  dot.width = dot.height = 32;
  const pen = dot.getContext('2d');
  const soft = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
  soft.addColorStop(0, '#fff');
  soft.addColorStop(1, '#fff0');
  pen.fillStyle = soft;
  pen.fillRect(0, 0, 32, 32);
  const dustSkin = new THREE.PointsMaterial({ size: 0.9, map: new THREE.CanvasTexture(dot), color: '#f3c493', transparent: true, depthWrite: false });
  const dust = new THREE.Points(dustShape, dustSkin);
  dust.frustumCulled = false;
  scene.add(dust);

  /* ---------- text over the picture ---------- */
  const label = (x, y, z) => {
    const text = document.createElement('span');
    text.style.cssText = 'position:absolute;left:0;top:0;font:600 14px Barlow,system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #3a1008,0 0 8px #3a1008;white-space:nowrap;pointer-events:none';
    area.append(text);
    return { text, at: new THREE.Vector3(x, y, z) };
  };
  const labels = [label(-20.8, 8.4, -2), label(22.5, 3.6, -4), label(0, 0, 17.5)];
  const hint = label(0, 0, 0).text;
  hint.textContent = matchMedia('(pointer: coarse)').matches ? 'Drag to turn' : 'Drag to turn, scroll to zoom';
  hint.style.cssText += ';left:auto;top:auto;right:24px;bottom:14px;opacity:.85';

  /* ---------- camera: drag to turn, scroll to zoom, double click to reset ---------- */
  const view = { turn: 0, tilt: 0.21, zoom: 1, moved: false };
  let grip = null;
  canvas.addEventListener('pointerdown', (e) => {
    grip = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!grip) return;
    view.turn -= (e.clientX - grip[0]) * 0.006;
    view.tilt = clamp(view.tilt + (e.clientY - grip[1]) * 0.004, 0.05, 1.35);
    grip = [e.clientX, e.clientY];
    view.moved = true;
    hint.remove();
  });
  for (const name of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(name, () => {
      grip = null;
      canvas.style.cursor = 'grab';
    });
  }
  canvas.addEventListener('wheel', (e) => {
    if (document.documentElement.scrollHeight > innerHeight + 2) return; // let long pages scroll
    e.preventDefault();
    view.zoom = clamp(view.zoom * Math.exp(e.deltaY * 0.001), 0.35, 1.9);
    hint.remove();
  }, { passive: false });
  const resetView = () => Object.assign(view, { turn: 0, tilt: 0.21, zoom: 1, moved: false });
  canvas.addEventListener('dblclick', resetView);
  $('presentButton').addEventListener('click', resetView);

  /* ---------- numbers from script.js ---------- */
  const slider = (name) => +$(`slider-${name}`).value;
  let settings = '', limit = 0, tankSize = 20000;
  function readNumbers() {
    const words = flat.getAttribute('aria-label') || '';
    const found = words.match(/day ([\d,]+): ([\d,]+) people, stock ([\d,]+) kg, production ([\d,]+)/);
    if (!found) return null;
    const [day, people, stock, made] = found.slice(1).map((v) => +v.replaceAll(',', ''));
    const q = {}, ev = {};
    for (const key of Object.keys(MarsModel.REPORT)) q[key] = slider(`q-${key}`);
    for (const key of ['stormStart', 'stormLength', 'stormCapacity', 'rationing', 'surge', 'cargo', 'crew']) ev[key] = slider(`ev-${key}`);
    const start = { P: 10 ** slider('start-P'), R: slider('start-R') };
    const days = +$('runLength').value || 1500;

    const now = JSON.stringify([q, ev, start, days]);
    if (now !== settings) {
      settings = now; // a new run: find the threshold, and a tank size that fits the fullest day
      limit = MarsModel.equilibria(q)[1]?.P || 0;
      const fullest = Math.max(...MarsModel.simulate(q, start, ev, days).R, 1000);
      tankSize = [5e3, 1e4, 2e4, 25e3, 5e4, 75e3, 1e5, 2e5, 5e5, 1e6].find((v) => v * 4 >= fullest) || 2e6;
    }
    return { day, people, stock, made, q, ev, words };
  }

  /* ---------- colours for day and night, clear and stormy ---------- */
  const looks = {
    light: { top: '#e0a272', low: '#f6d6b8', stormTop: '#c98a58', stormLow: '#d99a66', sun: '#fff1dc', power: 2.7, fill: 1.4, lamp: 0.5 },
    dark: { top: '#1c1220', low: '#6d6478', stormTop: '#3c2318', stormLow: '#6b4029', sun: '#a9c4ff', power: 1.1, fill: 0.7, lamp: 1.6 },
  };
  const mix = (a, b, w) => new THREE.Color(a).lerp(new THREE.Color(b), w);

  /* ---------- draw one frame ---------- */
  let last = 0, walk = 0, storm = 0, arrive = calm ? 1 : 0, slow = 0, light = false;
  const grown = homes.map(() => 0);
  const target = new THREE.Vector3(0, 3.4, -1);

  function frame(time) {
    requestAnimationFrame(frame);
    const W = area.clientWidth, H = area.clientHeight;
    const dt = Math.min(0.05, (time - last) / 1000);
    last = time;
    const n = W && H ? readNumbers() : null;
    if (!n) return;
    const { ev } = n;
    const playing = $('playButton').textContent.trim() === 'Pause';
    if (playing && !calm) walk += dt;

    // On a slow computer, turn off shadows and draw fewer pixels
    slow = slow * 0.97 + (dt >= 0.05 ? 0.03 : 0);
    if (slow > 0.85 && !light) {
      light = true;
      sun.castShadow = false;
    }

    // Size
    const ratio = light ? 1 : Math.min(devicePixelRatio || 1, 1.75);
    if (canvas.width !== Math.floor(W * ratio) || canvas.height !== Math.floor(H * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    }
    const fit = clamp(1.85 / camera.aspect, 0.88, 2.3); // step back on narrow screens

    // Storm and sky
    const inStorm = ev.stormLength > 0 && n.day >= ev.stormStart && n.day < ev.stormStart + ev.stormLength;
    storm += ((inStorm ? 0.35 + 0.65 * (1 - ev.stormCapacity) : 0) - storm) * Math.min(1, dt * 4);
    const look = looks[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
    const low = mix(look.low, look.stormLow, storm);
    canvas.style.background = `linear-gradient(#${mix(look.top, look.stormTop, storm).getHexString()}, #${low.getHexString()} 62%)`;
    scene.fog.color.copy(low);
    scene.fog.density = (0.007 + storm * 0.014) / fit;
    sun.color.set(look.sun);
    sun.intensity = look.power * (1 - storm * 0.65);
    sky.intensity = look.fill * (1 - storm * 0.15);
    dust.visible = storm > 0.02;
    dustSkin.opacity = storm * 0.55;
    if (dust.visible && playing && !calm) {
      for (let i = 0; i < DUST; i++) {
        dustAt[i * 3] += dt * (16 + (i % 7) * 3);
        if (dustAt[i * 3] > 55) dustAt[i * 3] -= 110;
      }
      dustShape.attributes.position.needsUpdate = true;
    }

    // Homes grow and disappear smoothly; lights go out when the stock is empty
    const wanted = n.people > 0 ? Math.ceil(n.people / 100) : 0;
    homes.forEach((home, i) => {
      grown[i] += ((i < wanted ? 1 : 0) - grown[i]) * (calm ? 1 : Math.min(1, dt * 5));
      home.visible = grown[i] > 0.02;
      home.scale.setScalar(Math.max(0.001, grown[i] * home.userData.size));
    });
    glow.emissiveIntensity = n.stock > 0 ? look.lamp : 0;
    glow.color.set(n.stock > 0 ? '#ffcf7a' : '#4d3f3a');

    // Tanks and greenhouses
    levels.forEach((level, i) => {
      const part = clamp(n.stock / tankSize - i, 0, 1);
      level.visible = part > 0.004;
      level.scale.y = Math.max(0.001, part * TANK);
    });
    const count = clamp(Math.ceil(n.q.beta / 500), 1, 12);
    houses.forEach((house, i) => {
      const part = clamp(n.made / 500 - i, 0, 1);
      house.visible = i < count;
      house.material.color.copy(off).lerp(growing, part);
      house.material.emissiveIntensity = part * (0.2 + look.lamp * 0.4);
    });

    // People, and faint figures for those missing to reach the threshold
    const alive = Math.min(n.people, MOST);
    const all = Math.min(Math.max(alive, n.people < limit ? Math.ceil(limit) : 0), alive + 400);
    const big = 1 + 1.1 * (1 - clamp(Math.log(Math.max(all, 1) / 20) / Math.log(40), 0, 1)); // small crews are drawn larger
    for (let i = 0; i < all; i++) {
      const away = Math.sqrt(i + 0.5) * 0.52 * big, angle = i * 2.399963;
      const pace = i < alive ? walk * (0.5 + (i % 5) * 0.12) + i : i;
      const wide = Math.cos(angle) * away + Math.cos(pace) * 0.2 * big;
      const deep = 7.8 + Math.sin(angle) * away * 0.5 + Math.sin(pace) * 0.2 * big;
      move.position.set(wide, i < alive ? Math.abs(Math.sin(pace * 4)) * 0.05 * big : 0, deep);
      move.rotation.set(0, i < alive ? -pace : 0, 0);
      move.scale.setScalar(big * 0.92);
      move.updateMatrix();
      if (i < alive) crowd.setMatrixAt(i, move.matrix);
      else missing.setMatrixAt(i - alive, move.matrix);
    }
    crowd.count = alive;
    missing.count = all - alive;
    crowd.instanceMatrix.needsUpdate = missing.instanceMatrix.needsUpdate = true;

    // Supply ship: lands every 780 days and stays for half of the time
    const ships = ev.cargo > 0 || ev.crew > 0, phase = (n.day % 780) / 780;
    const landed = n.day >= 780 && phase < 0.5, landing = phase > 0.8;
    pad.visible = ships;
    ship.visible = ships && (landed || landing);
    ship.position.y = landing ? 0.1 + ((1 - phase) / 0.2) ** 1.6 * 26 : 0.1;
    flame.visible = landing;

    // Camera
    arrive += (1 - arrive) * Math.min(1, dt * 1.6);
    const sway = view.moved || calm ? 0 : Math.sin(time / 6000) * 0.16;
    const far = 40 * fit * view.zoom * (1 + (1 - arrive) * 0.9);
    const turn = view.turn + sway, tilt = view.tilt + clamp((fit - 1) * 0.2, 0, 0.24);
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * far, Math.sin(tilt) * far + 3.4, Math.cos(turn) * Math.cos(tilt) * far - 1);
    camera.lookAt(target);
    renderer.render(scene, camera);

    // Labels follow their objects
    labels[0].text.textContent = `1 tank = ${tankSize.toLocaleString('en-US')} kg`;
    labels[1].text.textContent = '1 greenhouse = 500 kg/day';
    labels[2].text.textContent = all > alive ? `1 figure = 1 person, faint figures are missing to reach ${limit.toFixed(2)}` : '1 figure = 1 person';
    for (const { text, at } of labels) {
      const p = at.clone().project(camera), half = text.offsetWidth / 2;
      const x = clamp((p.x * 0.5 + 0.5) * W, half + 8, W - half - 8), y = clamp((0.5 - p.y * 0.5) * H, 0, H - 22);
      text.style.transform = `translate(${x - half}px, ${y}px)`;
      text.style.visibility = p.z < 1 ? 'visible' : 'hidden';
    }
    hint.style.display = document.body.classList.contains('presenting') ? 'none' : '';
    canvas.setAttribute('aria-label', n.words);
  }
  requestAnimationFrame(frame);
}
