import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from './browser.mjs';
import { compareRenderers } from './renderers.mjs';

await verify(async (page, checkPage) => {
  const slide = (id, value) => page.locator(`#${id}`).fill(String(value));
  const number = async id => parseFloat(await page.textContent(`#${id}`));
  const item = name => page.locator('#items button', { hasText: name }).click();
  // The recording has reached its end, so the scene stands still.
  const finished = () => page.waitForFunction(() => {
    const scrub = document.querySelector('#scrub');
    return !scrub.disabled && +scrub.value === 1 && !document.querySelector('#verdict').hidden;
  }, null, { timeout: 60000 });
  // Call after changing the object or design. That clears the old trial (scrubber disabled) and stays observable,
  // unlike the hidden verdict during playback, which one slow frame or reduced motion can skip.
  async function attempt(played = true) {
    await page.waitForSelector('#verdict', { state: 'hidden' });
    await page.waitForSelector('#scrub:disabled');
    await page.evaluate(() => {
      const button = document.querySelector('#play');
      window.sawPlayback = false;
      window.playback?.disconnect();
      window.playback = new MutationObserver(() => { window.sawPlayback ||= button.getAttribute('aria-label') === '멈춤'; });
      window.playback.observe(button, { attributes: true });
    });
    await page.click('#try');
    await finished();
    assert.equal(await page.evaluate(() => window.sawPlayback), played, '재생 여부');
    return page.textContent('#verdict strong');
  }

  // The opening trial really plays, and the scene is not blank.
  await finished();
  assert.equal(await page.textContent('#verdict strong'), '성공');
  assert.ok((await page.locator('#scene').screenshot()).length > 40000, '빈 3D 화면');
  await compareRenderers(page, '.view');

  // Same design, different object; same object, different design.
  await item('장갑 상자');
  assert.equal(await attempt(), '찌그러짐');
  await slide('curve', 10);
  await slide('thick', 13);
  await slide('friction', 1);
  assert.equal(await attempt(), '성공');

  await item('도자기 컵');
  await slide('gap', 70);
  assert.equal(await attempt(), '벌림 부족');
  await slide('gap', 88);
  await slide('force', 8);
  assert.equal(await attempt(), '떨어뜨림');
  assert.match(await page.textContent('#verdict span'), /마찰 한계/);
  await item('골프공');
  await slide('gap', 140);
  assert.equal(await attempt(), '닿지 않음');

  // Reduced motion goes straight to a new verdict without playing.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await slide('gap', 88);
  await slide('force', 20);
  assert.equal(await attempt(false), '성공');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // The generated solid decides the material figure.
  await page.click('#reset');
  await page.waitForFunction(() => document.querySelector('#range').textContent.endsWith('88 mm'));
  const base = await number('grams');
  await slide('length', 150);
  await page.waitForFunction(g => parseFloat(document.querySelector('#grams').textContent) > g + 15, base);
  const download = page.waitForEvent('download');
  await page.click('#stl');
  const stl = readFileSync(await (await download).path());
  assert.equal(stl.length, 84 + stl.readUInt32LE(80) * 50);
  assert.ok(stl.readUInt32LE(80) > 200);

  // A round, replayed with the same number, compares two designs and repeats exactly.
  await page.click('#reset');
  await page.selectOption('#repeats', '1');
  async function contest() {
    const records = await page.locator('#records tr').count();
    // Press skip the moment it appears: a short contest can end before an outside click arrives.
    await page.evaluate(() => {
      const skip = document.querySelector('#skip');
      new MutationObserver((_, observer) => {
        if (skip.hidden) return;
        observer.disconnect();
        skip.click();
      }).observe(skip, { attributes: true });
    });
    await page.click('#contest');
    await page.waitForFunction(n => document.querySelectorAll('#records tr').length === n + 1 &&
      !document.querySelector('#contest').disabled && !document.querySelector('#score').hidden, records, { timeout: 90000 });
    return page.textContent('#score');
  }
  const round = await page.textContent('#round');
  const first = await contest();
  assert.equal(await page.locator('#slots .runs button').count(), 5);
  assert.equal(await contest(), first);
  await slide('length', 140);
  await slide('force', 5);
  assert.notEqual(await contest(), first);
  assert.equal(await page.textContent('#round'), round);
  assert.equal(await page.locator('#records tr').count(), 3);
  await page.click('#new-round');
  assert.notEqual(await page.textContent('#round'), round);
  await page.locator('#records button').first().click();
  assert.equal(await page.textContent('#round'), round);

  await page.locator('#scene').focus();
  await page.reload();
  await checkPage();
  assert.equal(await page.locator('#records tr').count(), 3);
});
