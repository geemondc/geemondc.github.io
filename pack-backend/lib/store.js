'use strict';
/* Store adapters.
   Production: Upstash Redis over its REST API — this is what Vercel KV /
   Upstash-for-Vercel provisions. Env names accepted:
     KV_REST_API_URL + KV_REST_API_TOKEN        (Vercel KV)
     UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN  (Upstash direct)
   Local/tests: in-memory Map store (never used in production — the handler
   refuses to boot without KV env so a deploy can never silently run volatile). */

function upstashStore() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  async function cmd(...args) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!r.ok) throw new Error('store_http_' + r.status);
    const j = await r.json();
    if (j.error) throw new Error('store_' + j.error);
    return j.result;
  }
  return {
    async get(k) { return cmd('GET', k); },
    async set(k, v) { await cmd('SET', k, v); },
    async setNX(k, v) { return (await cmd('SET', k, v, 'NX')) === 'OK'; },
  };
}

function memoryStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async set(k, v) { m.set(k, v); },
    async setNX(k, v) { if (m.has(k)) return false; m.set(k, v); return true; },
    _map: m,
  };
}

let _mem = null;
function getStore() {
  const s = upstashStore();
  if (s) return s;
  if (process.env.PACK_ALLOW_MEMORY === '1') { if (!_mem) _mem = memoryStore(); return _mem; }
  throw new Error('No store configured: set KV_REST_API_URL/KV_REST_API_TOKEN (Vercel KV / Upstash).');
}

module.exports = { getStore, memoryStore, upstashStore };
