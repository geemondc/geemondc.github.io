'use strict';
const core = require('../lib/core');
const { getStore } = require('../lib/store');
const { send, readJson, wrap } = require('./_util');

/* POST /api/recover {email} — lost code: the email you paid with is the key. */
module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') return send(req, res, 405, { error: 'method' });
  const { email } = await readJson(req);
  const out = await core.recover(getStore(), email);
  send(req, res, out.status, out.body);
});
