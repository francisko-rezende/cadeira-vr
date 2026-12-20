import * as THREE from 'three';
import { buildBox } from './box.js';

const MOVE_STEP = 0.02;                  // metres per tick while a button is held
const TURN_STEP = THREE.MathUtils.degToRad(2);
const TICK_MS = 50;
const MIN_GAP = 0.2;                     // closest the box's near edge may get to the phone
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
  let hitSource = null;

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
      // Pick follow offsets that match where the box is now, so it doesn't jump.
      tmp.subVectors(fixed.pos, camPos).setY(0);
      follow.gap = Math.max(MIN_GAP, tmp.dot(fwd) - l / 2);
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
    back: () => (mode === 'follow' ? (follow.gap = Math.max(MIN_GAP, follow.gap - MOVE_STEP)) : fixed.pos.addScaledVector(fwd, -MOVE_STEP)),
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

    for (const hit of hitSource ? frame.getHitTestResults(hitSource) : []) {
      const m = hit.getPose(ref)?.transform.matrix;
      // Roughly horizontal surfaces clearly below the phone: the floor, not a table top.
      if (!m || m[5] < 0.8 || m[13] > camPos.y - 0.3) continue;
      const y = m[13];
      // Jump to a clearly lower surface (a table was found first); otherwise smooth out noise.
      if (floorY === null) lift = 0;
      floorY = floorY === null || y < floorY - 0.1 ? y : THREE.MathUtils.lerp(floorY, y, 0.1);
      break;
    }

    if (mode === 'follow') {
      box.position.copy(camPos).addScaledVector(fwd, follow.gap + l / 2).addScaledVector(right, follow.side);
      box.rotation.y = camYaw() + follow.yaw;
    } else {
      box.position.copy(fixed.pos);
      box.rotation.y = fixed.yaw;
    }
    box.position.y = (floorY ?? guessY) + lift;
    box.visible = true;

    if (floorY === null) hint.textContent = 'Procurando o chão: aponte o celular para o chão e mexa devagar.';
    else if (mode === 'follow') hint.textContent = 'Chão encontrado. A caixa anda com você; "Fixar aqui" deixa ela parada.';
    else hint.textContent = 'A caixa está parada. Ande em volta dela ou até a porta.';
    tmp.subVectors(box.position, camPos).setY(0);
    const gap = Math.max(0, tmp.length() - l / 2);
    status.textContent = `${Math.round(w * 100)} × ${Math.round(l * 100)} × ${Math.round(h * 100)} cm · a ~${gap.toFixed(1).replace('.', ',')} m de você`;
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
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      // Both optional: without hit-test the floor stays guessed (up/down still work),
      // without dom-overlay there are no controls, but the box still shows.
      optionalFeatures: ['hit-test', 'dom-overlay'],
      domOverlay: { root: overlay },
    });
    await renderer.xr.setSession(session);
    // Aim the floor search ~30° below where the camera points, so it finds the floor
    // while the phone is held upright too.
    hitSource = await session.requestHitTestSource?.({
      space: await session.requestReferenceSpace('viewer'),
      offsetRay: new XRRay({ x: 0, y: 0, z: 0 }, { x: 0, y: -0.6, z: -1 }),
    }).catch(() => null);
  } catch (err) {
    await session?.end().catch(() => {});
    cleanup();
    throw err;
  }
  on($('[data-exit]'), 'click', () => session.end());

  return new Promise((resolve) => {
    session.addEventListener('end', () => { cleanup(); resolve(); }, { once: true });
  });
}
