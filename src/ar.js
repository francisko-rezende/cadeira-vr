import * as THREE from 'three';
import { buildBox } from './box.js';

const MOVE_STEP = 0.02;                  // metres per tick while a button is held
const TURN_STEP = THREE.MathUtils.degToRad(2);
const TICK_MS = 50;
const MIN_GAP = 0.2;                     // closest the box's near edge may get to the phone
const FLOOR_TOLERANCE = 0.1;             // hits this close to the known floor (m) refine it
const PHONE_HEIGHT = 1.3;                // floor guess (m below the phone) until the floor is detected
const DEFAULT_FOLLOW = { gap: 1.2, side: 0, yaw: 0 }; // near edge 1.2 m ahead, centred, square to you

export function webXrArSupported() {
  return navigator.xr?.isSessionSupported('immersive-ar').catch(() => false) ?? Promise.resolve(false);
}

// Soft dark patch under the box, so it reads as standing on the floor.
function contactShadow(w, l) {
  const pad = 0.25;
  const [pw, pl] = [w + pad * 2, l + pad * 2];
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.filter = 'blur(24px)';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const [mx, mz] = [(pad / pw) * 512, (pad / pl) * 512];
  ctx.fillRect(mx, mz, 512 - mx * 2, 512 - mz * 2);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(pw, pl),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0x000000, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.002;
  mesh.renderOrder = -1;
  return mesh;
}

// The overlay text is refreshed every frame; only touch the DOM when it really changes.
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

// Runs a WebXR AR session. The box starts a set distance in front of the phone, sits on
// the floor once hit-testing finds it, and is placed by hand with the on-screen buttons:
// it can follow the phone or stay fixed in the room. `overlay` holds those controls.
export async function startAr({ w, l, h, overlay }) {
  const $ = (sel) => overlay.querySelector(sel);
  const hint = $('[data-hint]');
  const status = $('[data-status]');
  const modeButtons = overlay.querySelectorAll('[data-mode]');

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  renderer.domElement.style.cssText = 'position:fixed;inset:0;pointer-events:none';
  document.body.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 3));
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 50);
  const box = buildBox(w, l, h);
  box.add(contactShadow(w, l));
  box.visible = false; // until the first pose places it
  scene.add(box);

  // Placement state. Follow mode: offsets relative to where the phone points.
  // Fixed mode: a position and heading in the room. Both share the floor height:
  // detected (or guessed) floor plus the hand adjustment from the up/down buttons.
  let mode = 'follow';
  const follow = { ...DEFAULT_FOLLOW };
  const fixed = { pos: new THREE.Vector3(), yaw: 0 };
  let floorY = null;        // detected floor; null until the first hit
  let guessY = null;        // used until then
  let lift = 0;             // up/down buttons
  let hitSource;            // undefined while starting, null if the device can't detect the floor

  const camPos = new THREE.Vector3();
  const camQuat = new THREE.Quaternion();
  const fwd = new THREE.Vector3(0, 0, -1);
  const right = new THREE.Vector3(1, 0, 0);
  const tmp = new THREE.Vector3();
  const camYaw = () => Math.atan2(-fwd.x, -fwd.z);

  function setMode(next) {
    if (next === mode) return;
    if (next === 'fixed') {
      fixed.pos.copy(box.position);
      fixed.yaw = box.rotation.y;
    } else {
      // Pick follow offsets that match where the box is now, so it doesn't jump. The gap is
      // negative when the box is beside or behind you; "centro" brings it back to the front.
      tmp.subVectors(fixed.pos, camPos).setY(0);
      follow.gap = tmp.dot(fwd) - l / 2;
      follow.side = tmp.dot(right);
      follow.yaw = fixed.yaw - camYaw();
    }
    mode = next;
    markMode();
  }
  function markMode() {
    modeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  }

  // Arrows: in follow mode they change the offsets; in fixed mode they move the box
  // in the direction the phone is facing right now.
  const actions = {
    forward: () => (mode === 'follow' ? (follow.gap += MOVE_STEP) : fixed.pos.addScaledVector(fwd, MOVE_STEP)),
    back: () => {
      if (mode === 'fixed') fixed.pos.addScaledVector(fwd, -MOVE_STEP);
      else if (follow.gap > MIN_GAP) follow.gap = Math.max(MIN_GAP, follow.gap - MOVE_STEP);
    },
    left: () => (mode === 'follow' ? (follow.side -= MOVE_STEP) : fixed.pos.addScaledVector(right, -MOVE_STEP)),
    right: () => (mode === 'follow' ? (follow.side += MOVE_STEP) : fixed.pos.addScaledVector(right, MOVE_STEP)),
    turnLeft: () => (mode === 'follow' ? (follow.yaw += TURN_STEP) : (fixed.yaw += TURN_STEP)),
    turnRight: () => (mode === 'follow' ? (follow.yaw -= TURN_STEP) : (fixed.yaw -= TURN_STEP)),
    up: () => { lift += MOVE_STEP / 2; },
    down: () => { lift -= MOVE_STEP / 2; },
    center: () => { Object.assign(follow, DEFAULT_FOLLOW); mode = 'follow'; markMode(); },
  };

  const cleanups = [];
  const on = (el, ev, fn) => { el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); };
  overlay.querySelectorAll('[data-action]').forEach((btn) => {
    const fn = actions[btn.dataset.action];
    let timer = null;
    const stop = () => { clearInterval(timer); timer = null; };
    on(btn, 'pointerdown', (e) => { e.preventDefault(); stop(); fn(); timer = setInterval(fn, TICK_MS); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on(btn, ev, stop);
    cleanups.push(stop);
  });
  modeButtons.forEach((b) => on(b, 'click', () => setMode(b.dataset.mode)));
  markMode();

  // Dev only: lets the Playwright tests read where the box is.
  if (import.meta.env.DEV) {
    window.__ar = { box, camPos, get floorY() { return floorY; }, get lift() { return lift; }, get mode() { return mode; } };
  }

  // Horizontal distance from the phone to the nearest point of the box, whichever side faces it.
  function distanceToBox() {
    const dx = camPos.x - box.position.x;
    const dz = camPos.z - box.position.z;
    const [cos, sin] = [Math.cos(box.rotation.y), Math.sin(box.rotation.y)];
    const alongWidth = Math.abs(dx * cos - dz * sin);
    const alongLength = Math.abs(dx * sin + dz * cos);
    return Math.hypot(Math.max(0, alongWidth - w / 2), Math.max(0, alongLength - l / 2));
  }

  // The floor is the lowest horizontal surface seen. Anything clearly above it is furniture.
  function updateFloor(frame, ref) {
    let y = Infinity;
    for (const hit of hitSource ? frame.getHitTestResults(hitSource) : []) {
      const m = hit.getPose(ref)?.transform.matrix;
      // Roughly horizontal, facing up, and clearly below the phone.
      if (m && m[5] >= 0.8 && m[13] <= camPos.y - 0.3) y = Math.min(y, m[13]);
    }
    if (y === Infinity) return;
    if (floorY === null) lift = 0;
    if (floorY === null || y < floorY - FLOOR_TOLERANCE) floorY = y; // first hit, or a table was found first
    else if (y <= floorY + FLOOR_TOLERANCE) floorY = THREE.MathUtils.lerp(floorY, y, 0.1); // smooth out noise
  }

  function hintText() {
    if (floorY === null && hitSource === null) return 'Este aparelho não detecta o chão. Use "subir" e "descer" até a caixa encostar nele.';
    if (floorY === null) return 'Procurando o chão: aponte o celular para o chão e mexa devagar.';
    if (mode === 'follow') return 'Chão encontrado. A caixa anda com você; "Fixar aqui" deixa ela parada.';
    return 'A caixa está parada. Ande em volta dela ou até a porta.';
  }

  function update(frame) {
    const ref = renderer.xr.getReferenceSpace();
    const pose = frame.getViewerPose(ref);
    if (!pose) return;
    const { position: p, orientation: o } = pose.transform;
    camPos.set(p.x, p.y, p.z);
    camQuat.set(o.x, o.y, o.z, o.w);
    tmp.set(0, 0, -1).applyQuaternion(camQuat).setY(0);
    // Looking straight down gives no useful heading: keep the last one.
    if (tmp.lengthSq() > 0.04) {
      fwd.copy(tmp.normalize());
      right.set(-fwd.z, 0, fwd.x);
    }
    guessY ??= camPos.y - PHONE_HEIGHT;

    updateFloor(frame, ref);

    if (mode === 'follow') {
      box.position.copy(camPos).addScaledVector(fwd, follow.gap + l / 2).addScaledVector(right, follow.side);
      box.rotation.y = camYaw() + follow.yaw;
    } else {
      box.position.copy(fixed.pos);
      box.rotation.y = fixed.yaw;
    }
    box.position.y = (floorY ?? guessY) + lift;
    box.visible = true;

    setText(hint, hintText());
    setText(status, `${Math.round(w * 100)} × ${Math.round(l * 100)} × ${Math.round(h * 100)} cm · a ~${distanceToBox().toFixed(1).replace('.', ',')} m de você`);
  }

  // Only draw inside XR frames. three also drives this callback from the page's own
  // requestAnimationFrame when the loop is (re)started; drawing there breaks the AR view.
  let failed = false;
  renderer.setAnimationLoop((_, frame) => {
    if (!frame || failed) return;
    try {
      update(frame);
    } catch (err) {
      // Keep the error on screen: otherwise the view just freezes with no clue why.
      failed = true;
      hint.textContent = `Erro: ${err.message}`;
      console.error(err);
    }
    renderer.render(scene, camera);
  });

  const cleanup = () => {
    renderer.setAnimationLoop(null);
    hitSource?.cancel();
    cleanups.forEach((fn) => fn());
    renderer.domElement.remove();
    renderer.dispose();
    overlay.hidden = true;
  };

  overlay.hidden = false;
  let session;
  let ended;
  // Aims the floor search ~30° below where the camera points, so it finds the floor
  // while the phone is held upright too.
  const setUp = async () => {
    await renderer.xr.setSession(session);
    hitSource = await session.requestHitTestSource?.({
      space: await session.requestReferenceSpace('viewer'),
      offsetRay: new XRRay({ x: 0, y: 0, z: 0 }, { x: 0, y: -0.6, z: -1 }),
    }).catch(() => null) ?? null;
  };
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      // Both optional: without hit-test the floor stays guessed (up/down still work),
      // without dom-overlay there are no controls, but the box still shows.
      optionalFeatures: ['hit-test', 'dom-overlay'],
      domOverlay: { root: overlay },
    });
    // Listen before the rest of the setup: the session can end while that is still running.
    ended = new Promise((resolve) => session.addEventListener('end', resolve, { once: true }));
    on($('[data-exit]'), 'click', () => session.end().catch(() => {}));
    await Promise.race([setUp(), ended]);
  } catch (err) {
    await session?.end().catch(() => {});
    cleanup();
    throw err;
  }

  await ended;
  cleanup();
}
