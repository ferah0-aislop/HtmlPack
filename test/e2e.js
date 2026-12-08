// End-to-end check of a packed mdBook demo in headless Chromium.
// Usage: node test/e2e.js <packed.html> [screenshot-dir]   (needs: npm i playwright)
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const [file, shots] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  // External hosts (e.g. mdBook's Rust playground) may be offline; only site files must load.
  page.on('requestfailed', r => /^(file|blob|http:\/\/vfs\.invalid)/.test(r.url()) && errors.push('failed ' + r.url()));
  await page.goto('file://' + require('path').resolve(file));
  const f = () => page.frame({ url: /srcdoc/ }) || page.frames()[1];
  const h1 = async () => (await f().locator('main h1').first().textContent()).trim();
  await page.waitForTimeout(500);

  assert.equal(await h1(), 'Intro');
  assert.ok(await f().locator('#mdbook-sidebar a').count() >= 4, 'sidebar filled by toc.js');
  assert.ok(await f().evaluate(() => document.fonts.check('16px "Open Sans"')), 'web font loaded');
  if (shots) await page.screenshot({ path: shots + '/packed.png' });

  await f().locator('#mdbook-sidebar a', { hasText: 'Chapter 1' }).click();
  await page.waitForTimeout(300);
  assert.equal(await h1(), 'Chapter 1');
  assert.equal(await page.evaluate(() => location.hash), '#/chapter_1.html');
  assert.equal(await f().locator('main img').first().evaluate(i => i.naturalWidth), 16, 'image');
  assert.ok(await f().locator('code.hljs').count() > 0, 'highlight.js ran');

  await f().locator('main a', { hasText: 'nested' }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => location.hash), '#/sub/nested.html#sec');
  assert.equal(await h1(), 'Nested');

  await page.goBack();
  await page.waitForTimeout(300);
  assert.equal(await h1(), 'Chapter 1', 'back button');

  await f().locator('body').press('ArrowRight'); // book.js does location.href = next
  await page.waitForTimeout(300);
  assert.equal(await h1(), 'Nested', 'keyboard next chapter');

  await f().locator('body').press('s');
  await f().locator('#mdbook-searchbar').pressSequentially('banana') // mdBook searches on keyup, which fill() doesn't send;
  await page.waitForTimeout(500);
  const hit = f().locator('#mdbook-searchresults a').first();
  assert.match(await hit.textContent(), /Two/);
  await hit.click();
  await page.waitForTimeout(300);
  assert.equal(await h1(), 'Two', 'search result link');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('e2e ok');
})().catch(e => { console.error(e); process.exit(1); });
