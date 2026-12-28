'use strict';
const crypto = require('crypto');
const { getStore } = require('../lib/store');
const { send, readJson, wrap } = require('./_util');

/* Hear My Voice Card storage (Dec 22, 2026).
   POST /api/voice {mime, dur, data(base64)} -> {code}
   GET  /api/voice?code=<20 hex>           -> {mime, dur, data}
   The code is unguessable and rides the card link (&v=); anyone with
   the link can hear it. The maker only uploads after the $1 pack gate
   passes. Size-capped to a 15-second voice note. */
const MAX_B64 = 600000; /* ~450KB of audio — generous for 15s */
module.exports = wrap(async (req, res) => {
  const store = getStore();
  if (req.method === 'POST') {
    const body = await readJson(req);
    const data = String(body.data || '');
    const mime = String(body.mime || '').slice(0, 60);
    const dur = Math.max(0, Math.min(15, Number(body.dur) || 0));
    if (!/^audio\//.test(mime)) return send(req, res, 422, { error: 'bad_mime' });
    if (!data || data.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(data)) {
      return send(req, res, 422, { error: 'bad_data' });
    }
    const code = crypto.randomBytes(10).toString('hex');
    await store.set('voice:' + code, JSON.stringify({ mime, dur, data, at: Date.now() }));
    return send(req, res, 200, { code });
  }
  if (req.method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const code = String(u.searchParams.get('code') || '').toLowerCase();
    if (!/^[a-f0-9]{20}$/.test(code)) return send(req, res, 422, { error: 'bad_code' });
    const raw = await store.get('voice:' + code);
    if (!raw) return send(req, res, 404, { error: 'not_found' });
    const v = JSON.parse(raw);
    return send(req, res, 200, { mime: v.mime, dur: v.dur, data: v.data });
  }
  return send(req, res, 405, { error: 'method' });
});
