'use strict';
const core = require('../lib/core');
const { getStore } = require('../lib/store');
const { send, readJson, adminOk, wrap } = require('./_util');

/* POST /api/admin (header X-Admin-Key) — Gary/Muse only.
   {action:'mint', credits, email, note} | {action:'adjust', code, set|delta}
   {action:'get', code} | {action:'list'} | {action:'disable', code} (balance -> 0, refund path) */
module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') return send(req, res, 405, { error: 'method' });
  if (!adminOk(req)) return send(req, res, 401, { error: 'unauthorized' });
  const b = await readJson(req);
  const store = getStore();
  let out;
  if (b.action === 'mint') out = await core.adminMint(store, b);
  else if (b.action === 'adjust') out = await core.adminAdjust(store, b);
  else if (b.action === 'disable') out = await core.adminAdjust(store, { code: b.code, set: 0 });
  else if (b.action === 'get') out = await core.adminGet(store, b.code);
  else if (b.action === 'list') out = await core.adminList(store);
  else out = { status: 400, body: { error: 'bad_action' } };
  send(req, res, out.status, out.body);
});
