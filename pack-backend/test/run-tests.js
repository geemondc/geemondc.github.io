'use strict';
/* End-to-end test of the REAL api handlers over real HTTP.
   Only two things are faked, and they are faked honestly:
   - Stripe session fetch: stubbed with sessions in the exact field shape the
     live Stripe API returned when read through the connector on Nov 8 2026
     (payment_status / payment_link / amount_total / customer_details.email).
   - The store: the in-memory adapter (production uses Upstash REST instead).
   Everything else — routing, JSON, CORS, the tick math — is production code. */
process.env.PACK_ALLOW_MEMORY = '1';
process.env.ADMIN_KEY = 'test-admin-key';

const path = require('path');
const http = require('http');

/* Stub Stripe BEFORE api/claim.js loads (it destructures fetchSession). */
const SESSIONS = {
  'cs_test_TENPACK':  { payment_status: 'paid',   payment_link: 'plink_1UZ8dbHaye5ECVDC2bGkbNUR', amount_total: 500,  customer_details: { email: 'buyer@example.com' } },
  'cs_test_SINGLE':   { payment_status: 'paid',   payment_link: 'plink_1UZ8dXHaye5ECVDCQGFoJjcV', amount_total: 100,  customer_details: { email: 'one@example.com' } },
  'cs_test_UNPAID':   { payment_status: 'unpaid', payment_link: 'plink_1UZ8dbHaye5ECVDC2bGkbNUR', amount_total: 500,  customer_details: null },
  'cs_test_PHOTO':    { payment_status: 'paid',   payment_link: 'plink_1UWa1JHaye5ECVDCh7x8y9fe', amount_total: 1000, customer_details: { email: 'photo@example.com' } },
};
const stripePath = require.resolve('../lib/stripe');
require.cache[stripePath] = { id: stripePath, filename: stripePath, loaded: true,
  exports: { fetchSession: async (id) => (id in SESSIONS ? SESSIONS[id] : null) } };

const routes = {
  '/api/claim': require('../api/claim'),
  '/api/balance': require('../api/balance'),
  '/api/tick': require('../api/tick'),
  '/api/recover': require('../api/recover'),
  '/api/admin': require('../api/admin'),
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const h = routes[u.pathname];
  if (!h) { res.statusCode = 404; return res.end('{}'); }
  req.url = u.pathname + u.search;
  h(req, res);
});

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra ? JSON.stringify(extra) : ''); }
}
async function call(method, p, body, headers) {
  const r = await fetch('http://127.0.0.1:18777' + p, {
    method, headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => ({})) };
}

(async () => {
  await new Promise((r) => server.listen(18777, r));
  console.log('— CLAIM —');
  let c = await call('POST', '/api/claim', { session_id: 'cs_test_TENPACK' });
  check('paid 10-pack claim returns 200', c.status === 200, c);
  check('code format GEE-XXXX-XXXX', /^GEE-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c.body.code || ''), c.body);
  check('starting balance is 10', c.body.balance === 10, c.body);
  const code = c.body.code;
  let c2 = await call('POST', '/api/claim', { session_id: 'cs_test_TENPACK' });
  check('same session again = same code (no double mint)', c2.body.code === code && c2.body.balance === 10, c2.body);
  let cs1 = await call('POST', '/api/claim', { session_id: 'cs_test_SINGLE' });
  check('paid single claim = balance 1, different code', cs1.body.balance === 1 && cs1.body.code !== code, cs1.body);
  check('unpaid session refused 402', (await call('POST', '/api/claim', { session_id: 'cs_test_UNPAID' })).status === 402);
  check('non-pack purchase refused 422', (await call('POST', '/api/claim', { session_id: 'cs_test_PHOTO' })).status === 422);
  check('garbage session id refused 400', (await call('POST', '/api/claim', { session_id: 'hello' })).status === 400);
  check('unknown session 404', (await call('POST', '/api/claim', { session_id: 'cs_test_NOPE99' })).status === 404);

  console.log('— BALANCE —');
  let b = await call('GET', '/api/balance?code=' + encodeURIComponent(code));
  check('balance reads 10', b.status === 200 && b.body.balance === 10, b.body);
  check('lowercase/undashed code still resolves', (await call('GET', '/api/balance?code=' + encodeURIComponent(code.replace(/-/g, '').toLowerCase()))).body.balance === 10);
  check('unknown code 404', (await call('GET', '/api/balance?code=GEE-ZZZZ-ZZZZ')).status === 404);

  console.log('— TICK (the Gary scenario: buy 10, use 3 today, save 7) —');
  let t1 = await call('POST', '/api/tick', { code, card_id: 'card-1', scene: 'birthday' });
  check('first send ticks 10 -> 9', t1.body.ticked === true && t1.body.balance === 9, t1.body);
  let t1b = await call('POST', '/api/tick', { code, card_id: 'card-1', scene: 'birthday' });
  check('sharing the SAME card again does not tick', t1b.body.ticked === false && t1b.body.balance === 9, t1b.body);
  await call('POST', '/api/tick', { code, card_id: 'card-2', scene: 'wedding' });
  let t3 = await call('POST', '/api/tick', { code, card_id: 'card-3', scene: 'christmas' });
  check('after 3 cards today: 7 left', t3.body.balance === 7, t3.body);
  let mid = await call('GET', '/api/balance?code=' + code);
  check('balance endpoint agrees: 7 left', mid.body.balance === 7, mid.body);
  for (let i = 4; i <= 10; i++) await call('POST', '/api/tick', { code, card_id: 'card-' + i, scene: 'birthday' });
  let zero = await call('GET', '/api/balance?code=' + code);
  check('pack fully used: 0 left', zero.body.balance === 0, zero.body);
  let over = await call('POST', '/api/tick', { code, card_id: 'card-11', scene: 'birthday' });
  check('send at zero refused 402 pack_finished', over.status === 402 && over.body.error === 'pack_finished', over.body);

  console.log('— RECOVER —');
  let rec = await call('POST', '/api/recover', { email: 'buyer@example.com' });
  check('buyer email finds the code', rec.status === 200 && rec.body.codes.some((x) => x.code === code), rec.body);
  check('stranger email 404', (await call('POST', '/api/recover', { email: 'nobody@example.com' })).status === 404);

  console.log('— ADMIN —');
  check('admin without key 401', (await call('POST', '/api/admin', { action: 'mint', credits: 5 })).status === 401);
  let m = await call('POST', '/api/admin', { action: 'mint', credits: 20, email: 'gift@example.com', note: 'test gift' }, { 'X-Admin-Key': 'test-admin-key' });
  check('admin mint 20 works', m.status === 200 && m.body.balance === 20, m.body);
  let adj = await call('POST', '/api/admin', { action: 'adjust', code: m.body.code, delta: -5 }, { 'X-Admin-Key': 'test-admin-key' });
  check('admin adjust -5 -> 15', adj.body.balance === 15, adj.body);
  let lst = await call('POST', '/api/admin', { action: 'list' }, { 'X-Admin-Key': 'test-admin-key' });
  check('admin list shows minted + claimed codes with purchase refs', lst.body.codes.length >= 3 && lst.body.codes.some((x) => x.code === code && x.stripe_session === 'cs_test_TENPACK'), lst.body.codes && lst.body.codes.length);
  let gt = await call('POST', '/api/admin', { action: 'get', code }, { 'X-Admin-Key': 'test-admin-key' });
  check('admin get returns full record (sends counted)', gt.body.sends && gt.body.sends.length === 10, gt.body.sends && gt.body.sends.length);
  let dis = await call('POST', '/api/admin', { action: 'disable', code: m.body.code }, { 'X-Admin-Key': 'test-admin-key' });
  check('admin disable (refund path) -> 0', dis.body.balance === 0, dis.body);

  console.log('— CORS —');
  const pre = await fetch('http://127.0.0.1:18777/api/balance', { method: 'OPTIONS', headers: { Origin: 'https://geemondc.github.io' } });
  check('shop origin allowed', pre.headers.get('access-control-allow-origin') === 'https://geemondc.github.io', pre.headers.get('access-control-allow-origin'));

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
