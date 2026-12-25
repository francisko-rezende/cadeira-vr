import { test, expect } from '@playwright/test';

// The AR mode runs against Meta's IWER emulator in a synthetic living room (`?emulate`,
// see src/emulate.js). The device stands 1.6 m above the floor; the 'local' reference
// space starts at the device, so the floor is at y ≈ -1.6.

const hint = (page) => page.locator('[data-hint]');
// The emulator draws its own canvas over the page, so real clicks on the AR controls
// would land on it; on a phone, WebXR's dom-overlay puts the controls on top instead.
const tap = (page, selector) => page.locator(selector).dispatchEvent('click');
const ar = (page, fn) => page.evaluate(fn);

// Hold a control until `check` passes (or time out), like a person watching the box.
// A fixed hold time doesn't work: with several emulated rooms rendering in parallel the
// page is so busy that the repeat timer only fires a few times.
async function holdUntil(page, action, check) {
  const btn = page.locator(`[data-action="${action}"]`);
  await btn.dispatchEvent('pointerdown');
  try {
    await check();
  } finally {
    await btn.dispatchEvent('pointerup');
  }
}

// The AR button only shows once the emulator is installed and the page script has run.
async function openEmulated(page) {
  await page.goto('./?emulate');
  await expect(page.locator('#ar-button')).toBeVisible();
}

async function startAr(page) {
  await openEmulated(page);
  await page.locator('#ar-button').click();
  await expect(page.locator('#ar-overlay')).toBeVisible();
  // Tilt the phone ~45° down so the floor search hits the floor.
  await ar(page, () => window.__xrDevice.quaternion.set(-0.38, 0, 0, 0.92));
  await expect(hint(page)).toContainText('Chão encontrado');
}

const boxPos = (page) => ar(page, () => {
  const { x, y, z } = window.__ar.box.position;
  return { x, y, z, yaw: window.__ar.box.rotation.y };
});
// The box moves on the next XR frame, and the emulator renders frames slowly and
// unevenly, so poll instead of reading once.
const box = (page, key) => expect.poll(async () => (await boxPos(page))[key], { timeout: 5000 });

test('without AR support, the page says so instead of showing the button', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#ar-unsupported')).toBeVisible();
  await expect(page.locator('#ar-button')).toBeHidden();
});

test('the box snaps to the detected floor, with a shadow under it', async ({ page }) => {
  await startAr(page);
  const { floorY, boxY, children } = await ar(page, () => ({
    floorY: window.__ar.floorY, boxY: window.__ar.box.position.y, children: window.__ar.box.children.length,
  }));
  expect(floorY).toBeCloseTo(-1.6, 1);
  expect(boxY).toBeCloseTo(floorY, 3);
  // buildBox: 1 fill + 12 edges; the 14th child is the contact shadow.
  expect(children).toBe(14);
});

test('follow mode keeps the box ahead; fixed mode leaves it in place', async ({ page }) => {
  await startAr(page);
  const start = await boxPos(page);
  // Box is 1.2 m (near edge) + half its length ahead, i.e. towards -z.
  expect(start.z).toBeLessThan(-1.2);

  await ar(page, () => { window.__xrDevice.position.z += 1; });
  await box(page, 'z').toBeGreaterThan(start.z + 0.95);
  const followed = await boxPos(page);
  expect(followed.z - start.z).toBeCloseTo(1, 1);

  await tap(page, '[data-mode="fixed"]');
  await ar(page, () => { window.__xrDevice.position.z += 1; });
  await expect(page.locator('[data-status]')).toContainText('a ~2,');
  const fixed = await boxPos(page);
  expect(fixed.z).toBeCloseTo(followed.z, 2);

  // Back to follow: the box must not jump.
  await tap(page, '[data-mode="follow"]');
  await page.waitForTimeout(300);
  const back = await boxPos(page);
  expect(back.z).toBeCloseTo(fixed.z, 2);
});

test('buttons move, rotate, raise and re-centre the box', async ({ page }) => {
  await startAr(page);
  const start = await boxPos(page);

  await holdUntil(page, 'forward', () => box(page, 'z').toBeLessThan(start.z - 0.1));
  await holdUntil(page, 'right', () => box(page, 'x').toBeGreaterThan(start.x + 0.1));
  await holdUntil(page, 'turnLeft', () => box(page, 'yaw').toBeGreaterThan(start.yaw + 0.1));
  await holdUntil(page, 'up', () => box(page, 'y').toBeGreaterThan(start.y + 0.05));

  await page.locator('[data-action="center"]').dispatchEvent('pointerdown');
  await page.locator('[data-action="center"]').dispatchEvent('pointerup');
  await box(page, 'x').toBeCloseTo(start.x, 2);
  await box(page, 'z').toBeCloseTo(start.z, 2);
});

test('Sair ends the session and cleans up', async ({ page }) => {
  await startAr(page);
  await tap(page, '[data-exit]');
  await expect(page.locator('#ar-overlay')).toBeHidden();
  await expect(page.locator('body > canvas')).toHaveCount(0);
  await expect(page.locator('#ar-button')).toBeEnabled();
});

// Replaces what the floor search finds with one horizontal surface at `window.__surfaceY`,
// and counts the frames that have seen it.
const fakeSurface = (page, y) => page.evaluate((surfaceY) => {
  window.__surfaceY = surfaceY;
  window.__framesSeen = 0;
  XRFrame.prototype.getHitTestResults = () => {
    window.__framesSeen += 1;
    return [{ getPose: () => ({ transform: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, window.__surfaceY, -1, 1] } }) }];
  };
}, y);
const framesSeen = (page) => expect.poll(() => ar(page, () => window.__framesSeen), { timeout: 15_000 });

test('furniture does not lift the box off the floor', async ({ page }) => {
  await startAr(page);
  await fakeSurface(page, -0.85);
  await framesSeen(page).toBeGreaterThan(30);
  expect((await boxPos(page)).y).toBeCloseTo(-1.6, 1);
});

test('a table found before the floor is replaced by the floor', async ({ page }) => {
  await openEmulated(page);
  await fakeSurface(page, -0.85);
  await page.locator('#ar-button').click();
  await expect(hint(page)).toContainText('Chão encontrado');
  await box(page, 'y').toBeCloseTo(-0.85, 2);
  await ar(page, () => { window.__surfaceY = -1.6; });
  await box(page, 'y').toBeCloseTo(-1.6, 2);
});

test('AR is unavailable while the sizes are invalid', async ({ page }) => {
  await openEmulated(page);
  await page.locator('#w').fill('500');
  await expect(page.locator('#ar-button')).toBeDisabled();
  await expect(page.locator('#ar-simple')).toBeDisabled();
  await page.locator('#w').fill('70');
  await page.locator('#ar-button').click();
  await expect(page.locator('[data-status]')).toContainText('80 × 103 × 96 cm'); // 70 + 5 cm per hand
});

test('beside a fixed box, the distance is to its side, and following it does not make it jump', async ({ page }) => {
  await startAr(page);
  await tap(page, '[data-mode="fixed"]');
  // Stand 1 m from the long side: the default box is 0.74 m wide.
  await ar(page, () => {
    const { box, camPos } = window.__ar;
    window.__xrDevice.position.x += box.position.x + 0.37 + 1 - camPos.x;
    window.__xrDevice.position.z += box.position.z - camPos.z;
  });
  await expect(page.locator('[data-status]')).toContainText('a ~1,0 m');

  const before = await boxPos(page);
  await tap(page, '[data-mode="follow"]');
  await page.waitForTimeout(300);
  const after = await boxPos(page);
  expect(after.x).toBeCloseTo(before.x, 2);
  expect(after.z).toBeCloseTo(before.z, 2);
});

test('without floor detection, the hint points to the height buttons', async ({ page }) => {
  await openEmulated(page);
  await ar(page, () => {
    XRSession.prototype.requestHitTestSource = () => Promise.reject(new DOMException('no hit-test', 'NotSupportedError'));
  });
  await page.locator('#ar-button').click();
  await expect(hint(page)).toContainText('não detecta o chão');
});

test('the page recovers when the session ends while AR is starting', async ({ page }) => {
  await openEmulated(page);
  await ar(page, () => {
    XRSession.prototype.requestHitTestSource = async function () {
      await this.end();
      throw new DOMException('session ended', 'InvalidStateError');
    };
    window.__sawOverlay = false;
    new MutationObserver(() => { window.__sawOverlay = true; })
      .observe(document.getElementById('ar-overlay'), { attributes: true, attributeFilter: ['hidden'] });
  });
  await page.locator('#ar-button').click();
  await expect.poll(() => ar(page, () => window.__sawOverlay)).toBe(true);
  await expect(page.locator('#ar-overlay')).toBeHidden();
  await expect(page.locator('#ar-button')).toBeEnabled();
});
