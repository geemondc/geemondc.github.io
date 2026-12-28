'use strict';
const core = require('../lib/core');
const { getStore } = require('../lib/store');
const { send, readJson, wrap } = require('./_util');

/* POST /api/tick {code, card_id, scene} — one finished card, one credit,
   exactly once per card_id. Previews and page views never reach this. */
module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') return send(req, res, 405, { error: 'method' });
  const { code, card_id, scene } = await readJson(req);
  const out = await core.tick(getStore(), code, card_id, scene);
  send(req, res, out.status, out.body);
});
