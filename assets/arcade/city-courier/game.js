import * as THREE from './vendor/three.module.min.js';

const $ = id => document.getElementById(id);
const world = $('world'), menu = $('menu'), map = $('map').getContext('2d');
const roads = [-120, -60, 0, 60, 120], boundary = 151;
const targets = [
  { x: 3, z: 0, name: 'Market Square' },
  { x: 120, z: -60, name: 'Harbor North' },
  { x: -60, z: -120, name: 'Studio Row' },
  { x: -120, z: 60, name: 'West Terminal' },
];
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8d9fc0);
scene.fog = new THREE.FogExp2(0x8d9fc0, .0032);
const camera = new THREE.PerspectiveCamera(61, 1, .1, 620);
const car = new THREE.Group(), wheels = [], buildings = [], traffic = [];
const pressed = new Set();
const temp = new THREE.Vector3(), lookout = new THREE.Vector3();
const unitBox = new THREE.BoxGeometry(), materials = new Map();
let renderer, audio, motor, gain, muted = true;
let heading = 0, speed = 0, mode = 'menu', stop = 0, clock = 95, elapsed = 0;
let lastTime = performance.now();

let seed = 2996;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

function material(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: .82 }));
  return materials.get(color);
}

function box(parent, x, y, z, width, height, depth, color) {
  const mesh = new THREE.Mesh(unitBox, material(color));
  mesh.position.set(x, y, z);
  mesh.scale.set(width, height, depth);
  parent.add(mesh);
  return mesh;
}

function buildCity() {
  scene.add(new THREE.HemisphereLight(0xffe8d3, 0x7289aa, 2.2));
  const sun = new THREE.DirectionalLight(0xffdfb3, 2.5);
  sun.position.set(-55, 70, 80);
  scene.add(sun);
  box(scene, 0, -.9, 0, 650, 1, 650, 0x355879);
  box(scene, 0, -.50, 0, 325, .65, 325, 0x8e9a91);
  const blocks = [-150, ...roads, 150];
  for (const r of roads) {
    box(scene, r, -.14, 0, 14, .12, 314, 0x263247);
    box(scene, 0, -.12, r, 314, .12, 14, 0x263247);
    for (let n = -149; n <= 149; n += 6) {
      if (roads.some(cross => Math.abs(n - cross) < 9)) continue;
      box(scene, r, -.047, n, .23, .024, 2.6, 0xeabe80);
      box(scene, n, -.039, r, 2.6, .024, .23, 0xeabe80);
    }
  }
  const tones = [0x6f8f9e, 0xa78583, 0x869ab6, 0x9c8fa1, 0xb7a893, 0x64858f];
  for (let x = 0; x < blocks.length - 1; x++) {
    for (let z = 0; z < blocks.length - 1; z++) {
      const cx = (blocks[x] + blocks[x + 1]) / 2, cz = (blocks[z] + blocks[z + 1]) / 2;
      const width = blocks[x + 1] - blocks[x] - 15, depth = blocks[z + 1] - blocks[z] - 15;
      box(scene, cx, -.03, cz, width, .23, depth, 0x9eaaa1);
      if ((x + z * 2) % 6 === 0) {
        box(scene, cx, .08, cz, width - 1, .12, depth - 1, 0x607d68);
        for (const dx of [-.25, .25]) {
          const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(2.25, 1), material(0x355f57));
          leaf.position.set(cx + width * dx, 3, cz);
          scene.add(leaf);
          box(scene, leaf.position.x, 1.1, cz, .35, 2.2, .35, 0x52403a);
        }
        continue;
      }
      const w = Math.max(7, width - 5 - random() * Math.min(width / 3, 7));
      const d = Math.max(7, depth - 5 - random() * Math.min(depth / 3, 7));
      const h = 7 + random() * 28, tone = tones[Math.floor(random() * tones.length)];
      buildings.push({ x: cx, z: cz, w, d });
      box(scene, cx, h / 2, cz, w, h, d, tone);
      box(scene, cx, h, cz, w + .4, .52, d + .4, 0x3d4e67);
      box(scene, cx - .17 * w, h + .8, cz, w * .23, 1.55, d * .18, 0x566981);
      for (let level = 3; level < h - 1; level += 3.3) {
        const windowColor = random() > .45 ? 0xe2bd82 : 0x364963;
        for (const side of [-1, 1]) {
          box(scene, cx + side * w / 2, level, cz, .11, .74, d * .78, windowColor);
          box(scene, cx, level, cz + side * d / 2, w * .78, .74, .11, windowColor);
        }
      }
    }
  }
}

function buildCar(parent, color, detailed = false) {
  box(parent, 0, .78, 0, 2.05, .73, 4.05, color);
  box(parent, 0, 1.26, -.23, 1.56, .52, 1.84, 0x1e304b);
  box(parent, 0, 1.55, -.26, 1.49, .09, 1.29, color);
  for (const side of [-1, 1]) {
    box(parent, side * .67, .79, 2.04, .45, .22, .08, 0xffe8a7);
    box(parent, side * .67, .78, -2.04, .45, .22, .08, 0xff5461);
    for (const end of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.43, .43, .31, 12), material(0x161923));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.04, .39, end * 1.35);
      parent.add(wheel);
      if (detailed) wheels.push(wheel);
    }
  }
}

buildCity();
const staticBoxes = Map.groupBy(scene.children.filter(child => child.geometry === unitBox), child => child.material);
for (const [surface, boxes] of staticBoxes) {
  const batch = new THREE.InstancedMesh(unitBox, surface, boxes.length);
  boxes.forEach((box, index) => {
    box.updateMatrix();
    batch.setMatrixAt(index, box.matrix);
    scene.remove(box);
  });
  batch.instanceMatrix.needsUpdate = true;
  scene.add(batch);
}
buildCar(car, 0xe26b39, true);
scene.add(car);
const ring = new THREE.Mesh(new THREE.TorusGeometry(4.1, .21, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffce78 }));
ring.rotation.x = Math.PI / 2;
const flare = new THREE.Mesh(new THREE.CylinderGeometry(.32, .50, 13, 12), new THREE.MeshBasicMaterial({ color: 0xffce78, transparent: true, opacity: .46 }));
scene.add(ring, flare);

for (let i = 0; i < 8; i++) {
  const group = new THREE.Group(), alongX = i % 2 === 0, dir = i % 4 < 2 ? 1 : -1;
  buildCar(group, [0x81a8cf, 0xefd5a1, 0x95c4b2, 0xb99cc4][i % 4]);
  group.rotation.y = alongX ? dir * Math.PI / 2 : dir === 1 ? 0 : Math.PI;
  scene.add(group);
  traffic.push({ group, alongX, dir, lane: roads[i % roads.length] + dir * 3, at: -145 + i * 39, pace: 8 + random() * 4 });
}

function reset() {
  car.position.set(3, .12, -38);
  heading = 0;
  speed = 0;
  car.rotation.y = heading;
  camera.position.set(3, 8, -55);
  lookout.set(3, 1.2, -26);
}

function updateMission() {
  $('count').textContent = stop + ' / ' + targets.length;
  const destination = mode === 'shift' ? targets[stop] : null;
  ring.visible = flare.visible = !!destination;
  if (destination) {
    ring.position.set(destination.x, .16, destination.z);
    flare.position.set(destination.x, 6.6, destination.z);
    $('task').textContent = destination.name;
    $('detail').textContent = 'Ease off the gas and stop in the gold ring.';
  } else if (mode === 'free') {
    $('task').textContent = 'Free drive';
    $('detail').textContent = 'Explore the district at your own pace.';
  }
}

function start(nextMode) {
  mode = nextMode;
  stop = 0;
  clock = 95;
  $('time').textContent = nextMode === 'shift' ? '95 s' : '—';
  $('message').textContent = 'Take four deliveries across the waterfront district before your shift ends, or explore at your own pace.';
  reset();
  updateMission();
  menu.close();
  if (!muted) audio?.resume().catch(() => {});
}

function finish() {
  const complete = stop === targets.length;
  $('message').textContent = complete ? 'Shift complete. All four packages delivered.' :
    'Time is up. You delivered ' + stop + ' of ' + targets.length + ' packages.';
  mode = 'menu';
  speed = 0;
  ring.visible = flare.visible = false;
  if (complete && audio?.state === 'running') playChime();
  menu.showModal();
}

function move(dt) {
  for (const item of traffic) {
    item.at += item.pace * item.dir * dt;
    if (item.at > 154) item.at = -154;
    if (item.at < -154) item.at = 154;
    item.group.position.set(item.alongX ? item.at : item.lane, .12, item.alongX ? item.lane : item.at);
  }
  if (mode === 'menu') return;
  const steer = Number(pressed.has('left')) - Number(pressed.has('right'));
  const thrust = Number(pressed.has('forward')) - Number(pressed.has('brake'));
  if (thrust) speed += thrust * (thrust * speed < 0 ? 28 : 12) * dt;
  else speed *= Math.exp(-.67 * dt);
  if (pressed.has('handbrake')) speed *= Math.exp(-5.5 * dt);
  speed = THREE.MathUtils.clamp(speed, -8, 27);
  heading += steer * Math.min(Math.abs(speed) / 5, 1) * Math.sign(speed) * dt * 1.92;
  const dx = Math.sin(heading), dz = Math.cos(heading);
  const x = THREE.MathUtils.clamp(car.position.x + dx * speed * dt, -boundary, boundary);
  const z = THREE.MathUtils.clamp(car.position.z + dz * speed * dt, -boundary, boundary);
  const hitsBlock = (x, z) => buildings.some(b => Math.abs(x - b.x) < b.w / 2 + 1.25 && Math.abs(z - b.z) < b.d / 2 + 1.25);
  if (!hitsBlock(x, car.position.z)) car.position.x = x;
  else speed *= -.24;
  if (!hitsBlock(car.position.x, z)) car.position.z = z;
  else speed *= -.24;
  car.rotation.y = heading;
  for (const wheel of wheels) wheel.rotateY(speed * dt / .43);
  if (mode === 'shift') {
    clock -= dt;
    $('time').textContent = Math.ceil(Math.max(0, clock)) + ' s';
    const destination = targets[stop];
    const distance = Math.hypot(car.position.x - destination.x, car.position.z - destination.z);
    const guidance = Math.round(distance) + ' m · Stop inside the gold ring.';
    if ($('detail').textContent !== guidance) $('detail').textContent = guidance;
    if (clock <= 0) finish();
    else if (Math.abs(speed) < 5 && distance < 4.75) {
      stop++;
      if (stop === targets.length) {
        $('count').textContent = stop + ' / ' + targets.length;
        finish();
      } else {
        playChime();
        updateMission();
      }
    }
  }
  $('speed').textContent = Math.round(Math.abs(speed) * 3.6) + ' km/h';
}

function drawMap() {
  const scale = .49, midpoint = 84;
  map.clearRect(0, 0, 168, 168);
  map.strokeStyle = '#536783';
  map.lineWidth = 5;
  for (const r of roads) {
    const v = midpoint + r * scale;
    map.beginPath();
    map.moveTo(v, 7); map.lineTo(v, 161);
    map.moveTo(7, v); map.lineTo(161, v);
    map.stroke();
  }
  if (mode === 'shift' && targets[stop]) {
    const target = targets[stop];
    map.beginPath();
    map.arc(midpoint + target.x * scale, midpoint + target.z * scale, 5, 0, 2 * Math.PI);
    map.fillStyle = '#ffc777'; map.fill();
  }
  map.save();
  map.translate(midpoint + car.position.x * scale, midpoint + car.position.z * scale);
  map.rotate(-heading);
  map.beginPath(); map.moveTo(0, 7); map.lineTo(-5, -4); map.lineTo(5, -4);
  map.closePath(); map.fillStyle = '#65f5ef'; map.fill(); map.restore();
}

function frame(now) {
  const dt = Math.min(.05, (now - lastTime) / 1000);
  lastTime = now;
  elapsed += dt;
  move(dt);
  const follow = 1 - Math.exp(-4.9 * dt), dx = Math.sin(heading), dz = Math.cos(heading);
  temp.set(car.position.x - dx * 15, 8.8, car.position.z - dz * 15);
  for (let fraction = .9; fraction > .25; fraction -= .13) {
    const x = THREE.MathUtils.lerp(car.position.x, temp.x, fraction);
    const z = THREE.MathUtils.lerp(car.position.z, temp.z, fraction);
    if (buildings.some(b => Math.abs(x - b.x) < b.w / 2 + .5 && Math.abs(z - b.z) < b.d / 2 + .5)) {
      temp.x = x + dx * 2.5;
      temp.z = z + dz * 2.5;
      break;
    }
  }
  camera.position.lerp(temp, follow);
  temp.set(car.position.x + dx * 8, 1.3, car.position.z + dz * 8);
  lookout.lerp(temp, follow);
  camera.lookAt(lookout);
  if (ring.visible) ring.scale.setScalar(1 + Math.sin(elapsed * 3) * .07);
  if (audio?.state === 'running') {
    motor.frequency.setTargetAtTime(35 + Math.abs(speed) * 4, audio.currentTime, .06);
    gain.gain.setTargetAtTime(muted || mode === 'menu' ? 0 : .028, audio.currentTime, .08);
  }
  renderer.render(scene, camera);
  drawMap();
}

function playChime() {
  if (muted || audio?.state !== 'running') return;
  for (const [offset, frequency] of [[0, 440], [.10, 660]]) {
    const tone = audio.createOscillator(), volume = audio.createGain();
    const t = audio.currentTime + offset;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(.08, t);
    volume.gain.exponentialRampToValueAtTime(.001, t + .26);
    tone.connect(volume).connect(audio.destination);
    tone.start(t); tone.stop(t + .27);
  }
}

const keyMap = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'handbrake' };
window.addEventListener('keydown', e => {
  if (menu.open || e.target instanceof HTMLButtonElement && e.code === 'Space') return;
  if (e.code === 'KeyR') reset();
  const key = keyMap[e.code];
  if (!key) return;
  e.preventDefault();
  pressed.add(key);
});
window.addEventListener('keyup', e => pressed.delete(keyMap[e.code]));
window.addEventListener('blur', () => pressed.clear());
document.querySelectorAll('[data-drive]').forEach(button => {
  button.addEventListener('pointerdown', event => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pressed.add(button.dataset.drive);
    button.setAttribute('data-pressed', '');
  });
  const release = () => {
    pressed.delete(button.dataset.drive);
    button.removeAttribute('data-pressed');
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, release);
});
$('start').addEventListener('click', () => start('shift'));
$('free').addEventListener('click', () => start('free'));
$('reset').addEventListener('click', reset);
$('sound').addEventListener('click', async () => {
  if (!audio) {
    audio = new AudioContext();
    motor = audio.createOscillator();
    gain = audio.createGain();
    motor.type = 'triangle';
    gain.gain.value = 0;
    motor.connect(gain).connect(audio.destination);
    motor.start();
  }
  muted = !muted;
  try { if (!muted) await audio.resume(); } catch { muted = true; }
  $('sound').setAttribute('aria-pressed', String(!muted));
  $('sound').textContent = muted ? 'Sound off' : 'Sound on';
});
menu.addEventListener('cancel', event => event.preventDefault());

function resize() {
  camera.aspect = world.clientWidth / Math.max(1, world.clientHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(world.clientWidth, world.clientHeight, false);
}

reset();
menu.showModal();
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  world.appendChild(renderer.domElement);
  resize();
  screen.orientation?.addEventListener('change', resize);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pressed.clear(); });
  renderer.setAnimationLoop(frame);
} catch {
  $('error').hidden = false;
  $('error').textContent = 'This game needs WebGL 2. Try a browser with hardware acceleration enabled.';
  $('start').disabled = $('free').disabled = true;
}
