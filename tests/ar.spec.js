import { test, expect } from '@playwright/test';

// The AR mode runs against Meta's IWER emulator in a synthetic living room (`?emulate`,
// see src/emulate.js). The device stands 1.6 m above the floor; the 'local' reference
// space starts at the device, so the floor is at y ≈ -1.6.

const hint = (page) => page.locator('[data-hint]');
// The emulator draws its own canvas over the page, so real clicks on the AR controls
// would land on it; on a phone, WebXR's dom-overlay puts the controls on top instead.
const tap = (page, selector) => page.locator(selector).dispatchEvent('click');
const ar = (page, fn) => page.evaluate(fn);

async function hold(page, action, ms) {
  const btn = page.locator(`[data-action="${action}"]`);
  await btn.dispatchEvent('pointerdown');
  await page.waitForTimeout(ms);
  await btn.dispatchEvent('pointerup');
  // The box moves on the next XR frame; the emulator renders frames slowly.
  await page.waitForTimeout(400);
}

async function startAr(page) {
  await page.goto('./?emulate');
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
  await page.waitForTimeout(300);
  const followed = await boxPos(page);
  expect(followed.z - start.z).toBeCloseTo(1, 1);

  await tap(page, '[data-mode="fixed"]');
  await ar(page, () => { window.__xrDevice.position.z += 1; });
  await page.waitForTimeout(300);
  const fixed = await boxPos(page);
  expect(fixed.z).toBeCloseTo(followed.z, 2);
  await expect(page.locator('[data-status]')).toContainText('a ~2,');

  // Back to follow: the box must not jump.
  await tap(page, '[data-mode="follow"]');
  await page.waitForTimeout(300);
  const back = await boxPos(page);
  expect(back.z).toBeCloseTo(fixed.z, 2);
});

test('buttons move, rotate, raise and re-centre the box', async ({ page }) => {
  await startAr(page);
  const start = await boxPos(page);

  await hold(page, 'forward', 500);
  expect((await boxPos(page)).z).toBeLessThan(start.z - 0.1);

  await hold(page, 'right', 500);
  expect((await boxPos(page)).x).toBeGreaterThan(start.x + 0.1);

  await hold(page, 'turnLeft', 500);
  expect((await boxPos(page)).yaw).toBeGreaterThan(start.yaw + 0.1);

  await hold(page, 'up', 500);
  expect((await boxPos(page)).y).toBeGreaterThan(start.y + 0.05);

  await hold(page, 'center', 50);
  await page.waitForTimeout(200);
  const centred = await boxPos(page);
  expect(centred.x).toBeCloseTo(start.x, 2);
  expect(centred.z).toBeCloseTo(start.z, 2);
});

test('Sair ends the session and cleans up', async ({ page }) => {
  await startAr(page);
  await tap(page, '[data-exit]');
  await expect(page.locator('#ar-overlay')).toBeHidden();
  await expect(page.locator('body > canvas')).toHaveCount(0);
  await expect(page.locator('#ar-button')).toBeEnabled();
});
