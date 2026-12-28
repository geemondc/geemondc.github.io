'use strict';
/* DEV ONLY — local stand-in for the deployed service, for browser tests.
   Same production handlers; Stripe stubbed (field shape verified live);
   in-memory store. Never deployed. Port 18777. */
process.env.PACK_ALLOW_MEMORY = '1';
process.env.ADMIN_KEY = 'test-admin-key';
const http = require('http');
const SESSIONS = {
  'cs_test_TENPACK': { payment_status: 'paid', payment_link: 'plink_1UZ8dbHaye5ECVDC2bGkbNUR', amount_total: 500, customer_details: { email: 'buyer@example.com' } },
  'cs_test_SINGLE':  { payment_status: 'paid', payment_link: 'plink_1UZ8dXHaye5ECVDCQGFoJjcV', amount_total: 100, customer_details: { email: 'one@example.com' } },
};
const stripePath = require.resolve('../lib/stripe');
require.cache[stripePath] = { id: stripePath, filename: stripePath, loaded: true,
  exports: { fetchSession: async (id) => (id in SESSIONS ? SESSIONS[id] : null) } };
const routes = {
  '/api/claim': require('../api/claim'), '/api/balance': require('../api/balance'),
  '/api/tick': require('../api/tick'), '/api/recover': require('../api/recover'),
  '/api/admin': require('../api/admin'), '/api/voice': require('../api/voice'),
};
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const h = routes[u.pathname];
  if (!h) { res.statusCode = 404; return res.end('{}'); }
  req.url = u.pathname + u.search;
  h(req, res);
}).listen(18777, () => console.log('pack test server on 18777'));
