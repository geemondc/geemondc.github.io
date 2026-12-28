'use strict';
/* Browser-level end-to-end (headless Chromium via playwright-core).
   Drives the REAL wired shop page + REAL pack pages against the local
   backend (production handlers, stubbed Stripe, memory store).
   Scenario = Gary's: buy 10, use 3 today, 7 saved; then the edges. */
const { chromium } = require('/home/hatch/workspace/sky-drifter-466b-work/node_modules/playwright-core');
const API = 'http://127.0.0.1:18777';
const SHOP = 'http://127.0.0.1:18778';
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra ? String(extra).slice(0, 300) : ''); }
}
async function api(method, p, body, headers) {
  const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  /* Claim a 10-pack through the real claim endpoint first (Stripe stub). */
  const claim = await api('POST', '/api/claim', { session_id: 'cs_test_TENPACK' });
  const CODE = claim.body.code;
  check('setup: claimed 10-pack code', claim.status === 200 && claim.body.balance === 10, JSON.stringify(claim.body));

  const browser = await chromium.launch({
    executablePath: '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--use-gl=swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  console.log('— PACK PAGE (buyer lands here after paying) —');
  await page.goto(SHOP + '/pack.html?session_id=cs_test_SINGLE', { waitUntil: 'networkidle' });
  await page.waitForSelector('#ready:not([hidden])', { timeout: 8000 });
  const shownCode = await page.textContent('#codeOut');
  const shownBal = await page.textContent('#balOut');
  check('pack page shows a GEE code', /^GEE-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(shownCode.trim()), shownCode);
  check('pack page shows "1 card left"', /1 card left/.test(shownBal), shownBal);
  await page.screenshot({ path: '/tmp/packtest/shot-pack-page.png' });
  const stored = await page.evaluate(() => localStorage.getItem('lc_pack_code'));
  check('browser remembers the claimed code', stored === shownCode.trim(), stored);
  /* Recovery on the same page */
  await page.fill('#recEmail', 'buyer@example.com');
  await page.click('#recBtn');
  await page.waitForFunction(() => document.querySelector('#recOut').textContent.includes('left'), null, { timeout: 8000 });
  const recText = await page.textContent('#recOut');
  check('email finder returns the 10-pack code', recText.includes(CODE), recText);

  console.log('— MAKER FORM: paid card ticks once per card —');
  await page.goto(SHOP + '/index.html#sendcard', { waitUntil: 'networkidle' });
  await page.click('#introGate .intro-catch'); /* the store's welcome gate — tap to step inside, like a visitor */
  await page.waitForFunction(() => document.querySelector('#introGate').classList.contains('gone'), null, { timeout: 8000 });
  await page.evaluate(() => localStorage.setItem('lc_pack_code', '')); // start clean-ish; form will use typed code
  await page.click('.lc-scene[data-scene="birthday"]');
  await page.waitForSelector('#lcPack:not([hidden])');
  check('picking a paid scene reveals the pack field', true);
  await page.fill('#lcPackCode', CODE);
  await page.fill('#lcTo', 'Maria');
  await page.fill('#lcFrom', 'Tom');
  await page.click('#lcMake');
  await page.waitForSelector('#lcResult:not([hidden])', { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('#lcPackMsg').textContent.includes('uses 1 when you send'), null, { timeout: 8000 });
  let bal = await api('GET', '/api/balance?code=' + CODE);
  check('making + previewing does NOT tick (still 10)', bal.body.balance === 10, JSON.stringify(bal.body));
  await page.click('#lcCopy');
  await page.waitForFunction(() => document.querySelector('#lcPackMsg').textContent.includes('Sent'), null, { timeout: 8000 });
  bal = await api('GET', '/api/balance?code=' + CODE);
  check('first share ticks 10 -> 9', bal.body.balance === 9, JSON.stringify(bal.body));
  const msgAfterCopy = await page.textContent('#lcPackMsg');
  check('"9 cards left" shown to the sender', /9 cards left/.test(msgAfterCopy), msgAfterCopy);
  await page.click('#lcWa');
  await sleep(600);
  bal = await api('GET', '/api/balance?code=' + CODE);
  check('sharing the same card again (WhatsApp) does NOT tick', bal.body.balance === 9, JSON.stringify(bal.body));
  /* Two more cards today: Gary's 3-used / 7-saved */
  for (const who of ['Ana', 'Luis']) {
    await page.fill('#lcTo', who);
    await page.click('#lcMake');
    await page.waitForFunction(() => document.querySelector('#lcPackMsg').textContent.includes('uses 1 when you send'), null, { timeout: 8000 });
    await page.click('#lcCopy');
    await page.waitForFunction(() => document.querySelector('#lcPackMsg').textContent.includes('Sent'), null, { timeout: 8000 });
  }
  bal = await api('GET', '/api/balance?code=' + CODE);
  check('after 3 cards today: exactly 7 left', bal.body.balance === 7, JSON.stringify(bal.body));
  await page.screenshot({ path: '/tmp/packtest/shot-maker-sent.png' });

  console.log('— FREE LOVE CARD: never gated, never ticks —');
  await page.click('.lc-scene[data-scene="biglove"]');
  const packHidden = await page.$eval('#lcPack', (el) => el.hidden);
  check('pack field hides again for the Love card', packHidden === true);
  await page.fill('#lcTo', 'Sofia');
  await page.click('#lcMake');
  await page.waitForSelector('#lcResult:not([hidden])');
  await page.click('#lcCopy');
  await sleep(600);
  bal = await api('GET', '/api/balance?code=' + CODE);
  check('Love card sent free — balance still 7', bal.body.balance === 7, JSON.stringify(bal.body));

  console.log('— ZERO BALANCE: sends pause, kindly —');
  const one = await api('POST', '/api/admin', { action: 'mint', credits: 1, email: 'edge@example.com' }, { 'X-Admin-Key': 'test-admin-key' });
  const ONE = one.body.code;
  await page.click('.lc-scene[data-scene="birthday"]');
  await page.fill('#lcPackCode', ONE);
  await page.fill('#lcTo', 'Edge');
  await page.click('#lcMake');
  await page.waitForFunction(() => document.querySelector('#lcPackMsg').textContent.includes('uses 1 when you send'), null, { timeout: 8000 });
  await page.click('#lcCopy');
  await page.waitForFunction(() => document.querySelector('#lcPackMsg').textContent.includes('Sent'), null, { timeout: 8000 });
  let zb = await api('GET', '/api/balance?code=' + ONE);
  check('single-card pack now at 0', zb.body.balance === 0, JSON.stringify(zb.body));
  const resultWasVisible = await page.$eval('#lcResult', (el) => !el.hidden);
  await page.fill('#lcTo', 'EdgeTwo');
  await page.click('#lcMake');
  await sleep(800);
  const finMsg = await page.textContent('#lcPackMsg');
  check('at zero, Make is paused with the friendly finished message', /finished/.test(finMsg), finMsg);
  await page.screenshot({ path: '/tmp/packtest/shot-zero.png' });

  console.log('— BAD CODE: no card is made —');
  await page.fill('#lcPackCode', 'GEE-ZZZZ-ZZZZ');
  await page.click('#lcMake');
  await sleep(800);
  const badMsg = await page.textContent('#lcPackMsg');
  check('unknown code refused with a plain message', /do not recognize/.test(badMsg), badMsg);

  check('no page errors through the whole run', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(`\nBROWSER RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('DRIVER ERROR', e); process.exit(1); });
