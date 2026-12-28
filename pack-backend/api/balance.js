'use strict';
const core = require('../lib/core');
const { getStore } = require('../lib/store');
const { send, wrap } = require('./_util');

/* GET /api/balance?code=GEE-XXXX-XXXX — looking is always free. */
module.exports = wrap(async (req, res) => {
  if (req.method !== 'GET') return send(req, res, 405, { error: 'method' });
  const u = new URL(req.url, 'http://x');
  const out = await core.balance(getStore(), u.searchParams.get('code'));
  send(req, res, out.status, out.body);
});
