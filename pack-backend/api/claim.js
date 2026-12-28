'use strict';
const core = require('../lib/core');
const { getStore } = require('../lib/store');
const { fetchSession } = require('../lib/stripe');
const { send, readJson, wrap } = require('./_util');

/* POST /api/claim {session_id} — a paid Stripe checkout becomes one pack code.
   Idempotent: the same session always returns the same code. */
module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') return send(req, res, 405, { error: 'method' });
  const { session_id } = await readJson(req);
  const out = await core.claim(getStore(), fetchSession, session_id);
  send(req, res, out.status, out.body);
});
