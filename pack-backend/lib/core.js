'use strict';
/* Living Cards — Pack Code core logic.
   Pure functions over an injected store + Stripe session fetcher, so the
   exact code that runs on Vercel is what the local test suite exercises.

   Store interface (async):
     get(key) -> string|null
     set(key, value) -> void
     setNX(key, value) -> boolean   (true if the key was free)
   Keys:
     code:<CODE>       JSON record {code,balance,pack,credits,stripe_session,email,created,sends:[{card_id,scene,at}],notes:[]}
     session:<cs_id>   -> CODE      (claim idempotency: one paid session mints at most one code)
     email:<sha256>    JSON array of CODEs (recovery index)
*/

const crypto = require('crypto');

/* The three live card payment links (verified in Stripe, Nov 8 2026):
   $1 each / 5 for $3 / 10 for $5 — "the prices are the prices." */
const PACK_BY_PAYMENT_LINK = {
  'plink_1UZ8dXHaye5ECVDCQGFoJjcV': { pack: 'single', credits: 1 },
  'plink_1UZ8dZHaye5ECVDCIlUX0bFk': { pack: 'five',   credits: 5 },
  'plink_1UZ8dbHaye5ECVDC2bGkbNUR': { pack: 'ten',    credits: 10 },
};
/* Cross-check by amount paid (cents) so a map typo can't mint free cards. */
const CREDITS_BY_AMOUNT = { 100: 1, 300: 5, 500: 10 };
/* First Class (Gary law): $1.50 each, sold singly, NEVER in bundles.
   A First Class purchase mints one scoped credit that only spends on
   First Class (lux*) scenes; regular pack credits can never spend there. */
const FIRSTCLASS_AMOUNT = 150;
function isFirstClassScene(scene){ return /^lux[a-z]+$/i.test(String(scene||'')); }
function scopeOf(rec){ return rec.scope || (rec.pack==='firstclass' ? 'firstclass' : 'regular'); }

/* No 0/O/1/I/L — a code you can read over the phone without spelling pain. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function genCode(rng) {
  const rand = rng || ((n) => crypto.randomBytes(n));
  const pick = () => ALPHABET[rand(1)[0] % ALPHABET.length];
  const group = () => Array.from({ length: 4 }, pick).join('');
  return 'GEE-' + group() + '-' + group();
}
function normalizeCode(raw) {
  if (!raw) return '';
  const flat = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^GEE/, '');
  if (!/^[A-Z0-9]{8}$/.test(flat)) return '';
  return 'GEE-' + flat.slice(0, 4) + '-' + flat.slice(4);
}
function emailKey(email) {
  return 'email:' + crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex');
}

async function readRecord(store, code) {
  const raw = await store.get('code:' + code);
  return raw ? JSON.parse(raw) : null;
}
async function writeRecord(store, rec) {
  await store.set('code:' + rec.code, JSON.stringify(rec));
}
async function registerCode(store, code) {
  const raw = await store.get('codes:all');
  const arr = raw ? JSON.parse(raw) : [];
  if (!arr.includes(code)) { arr.push(code); await store.set('codes:all', JSON.stringify(arr.slice(-2000))); }
}
async function indexEmail(store, email, code) {
  if (!email) return;
  const k = emailKey(email);
  const raw = await store.get(k);
  const arr = raw ? JSON.parse(raw) : [];
  if (!arr.includes(code)) { arr.push(code); await store.set(k, JSON.stringify(arr)); }
}

function publicView(rec) {
  return { code: rec.code, balance: rec.balance, pack: rec.pack, credits: rec.credits, scope: scopeOf(rec), created: rec.created };
}

/* ---- claim: a paid Stripe session becomes exactly one code ---- */
async function claim(store, fetchSession, sessionId) {
  if (!sessionId || !/^cs_(live|test)_[A-Za-z0-9]+$/.test(sessionId)) {
    return { status: 400, body: { error: 'bad_session', message: 'That checkout reference does not look right.' } };
  }
  const prior = await store.get('session:' + sessionId);
  if (prior) {
    const rec = await readRecord(store, prior);
    if (rec) return { status: 200, body: { ...publicView(rec), already: true } };
  }
  const s = await fetchSession(sessionId);
  if (!s) return { status: 404, body: { error: 'session_not_found', message: 'We could not find that purchase in Stripe.' } };
  if (s.payment_status !== 'paid') {
    return { status: 402, body: { error: 'not_paid', message: 'Stripe shows this checkout has not been paid yet.' } };
  }
  let byLink = PACK_BY_PAYMENT_LINK[s.payment_link] || null;
  const byAmount = CREDITS_BY_AMOUNT[s.amount_total] || null;
  if (!byLink && s.amount_total === FIRSTCLASS_AMOUNT) {
    byLink = { pack: 'firstclass', credits: 1, scope: 'firstclass' };
  }
  if (!byLink || (byLink.scope !== 'firstclass' && byLink.credits !== byAmount)) {
    return { status: 422, body: { error: 'not_a_card_pack', message: 'That purchase was not one of the Living Card packs.' } };
  }
  /* Reserve the session first (setNX) so two racing claims can't mint twice. */
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = genCode();
    const rec = {
      code, balance: byLink.credits, pack: byLink.pack, credits: byLink.credits, scope: byLink.scope || 'regular',
      stripe_session: sessionId,
      email: (s.customer_details && s.customer_details.email) || null,
      created: new Date().toISOString(), sends: [], notes: [],
    };
    const reserved = await store.setNX('session:' + sessionId, code);
    if (!reserved) {
      const winner = await store.get('session:' + sessionId);
      const wrec = winner && await readRecord(store, winner);
      if (wrec) return { status: 200, body: { ...publicView(wrec), already: true } };
      return { status: 409, body: { error: 'claim_in_progress', message: 'Your code is being prepared — refresh in a few seconds.' } };
    }
    const codeFree = await store.setNX('code:' + code, JSON.stringify(rec));
    if (codeFree) { await indexEmail(store, rec.email, code); await registerCode(store, code); return { status: 200, body: publicView(rec) }; }
    /* Code collision (astronomically rare): the session reservation points at a
       code another record owns — overwrite the reservation with a fresh try. */
    await store.set('session:' + sessionId, code); // keep pointer; loop retries with new code below
    // fallthrough: try again with a different code, reservation updated next pass
    const fix = genCode();
    rec.code = fix;
    await store.set('code:' + fix, JSON.stringify(rec));
    await store.set('session:' + sessionId, fix);
    await indexEmail(store, rec.email, fix);
    return { status: 200, body: publicView(rec) };
  }
  return { status: 500, body: { error: 'mint_failed', message: 'Something jammed while making your code — contact us and we will sort it by hand.' } };
}

/* ---- balance: free to look, always ---- */
async function balance(store, codeRaw) {
  const code = normalizeCode(codeRaw);
  const rec = code && await readRecord(store, code);
  if (!rec) return { status: 404, body: { error: 'code_not_found', message: 'We do not recognize that code. Check the letters and try again.' } };
  return { status: 200, body: publicView(rec) };
}

/* ---- tick: one finished card = one credit, exactly once per card ---- */
async function tick(store, codeRaw, cardId, scene) {
  const code = normalizeCode(codeRaw);
  if (!cardId || typeof cardId !== 'string' || cardId.length > 80) {
    return { status: 400, body: { error: 'bad_card', message: 'Missing card reference.' } };
  }
  const rec = code && await readRecord(store, code);
  if (!rec) return { status: 404, body: { error: 'code_not_found', message: 'We do not recognize that code.' } };
  if (rec.sends.some((x) => x.card_id === cardId)) {
    /* Same card shared again (copy AND text it) — never double-charged. */
    return { status: 200, body: { ...publicView(rec), ticked: false, duplicate: true } };
  }
  const fcScene = isFirstClassScene(scene);
  if (scopeOf(rec) === 'firstclass' && !fcScene) {
    return { status: 422, body: { error: 'wrong_scope', message: 'That credit is for a First Class card.', ...publicView(rec) } };
  }
  if (scopeOf(rec) !== 'firstclass' && fcScene) {
    return { status: 422, body: { error: 'wrong_scope', message: 'First Class cards are $1.50 each and are not part of the bundles.', ...publicView(rec) } };
  }
  if (rec.balance <= 0) {
    return { status: 402, body: { error: 'pack_finished', message: 'Your pack is finished.', ...publicView(rec) } };
  }
  rec.balance -= 1;
  rec.sends.push({ card_id: cardId, scene: scene || null, at: new Date().toISOString() });
  await writeRecord(store, rec);
  return { status: 200, body: { ...publicView(rec), ticked: true } };
}

/* ---- recover: the email you paid with is the key ---- */
async function recover(store, email) {
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email).trim())) {
    return { status: 400, body: { error: 'bad_email', message: 'Enter the email you used at checkout.' } };
  }
  const raw = await store.get(emailKey(email));
  const codes = raw ? JSON.parse(raw) : [];
  const out = [];
  for (const c of codes) { const r = await readRecord(store, c); if (r) out.push(publicView(r)); }
  if (!out.length) return { status: 404, body: { error: 'no_pack_for_email', message: 'No pack is registered to that email. Codes are also shown right after checkout — check your Stripe receipt email address.' } };
  return { status: 200, body: { codes: out } };
}

/* ---- admin: mint / adjust / list (key checked by the handler) ---- */
async function adminMint(store, { credits, email, note }) {
  const n = parseInt(credits, 10);
  if (!n || n < 1 || n > 1000) return { status: 400, body: { error: 'bad_credits' } };
  const code = genCode();
  const rec = { code, balance: n, pack: 'manual', credits: n, stripe_session: null,
    email: email || null, created: new Date().toISOString(), sends: [], notes: note ? [String(note)] : [] };
  await store.set('code:' + code, JSON.stringify(rec));
  await indexEmail(store, email, code);
  await registerCode(store, code);
  return { status: 200, body: publicView(rec) };
}
async function adminGet(store, codeRaw) {
  const code = normalizeCode(codeRaw);
  const rec = code && await readRecord(store, code);
  if (!rec) return { status: 404, body: { error: 'code_not_found' } };
  return { status: 200, body: rec };
}
async function adminList(store) {
  const raw = await store.get('codes:all');
  const codes = raw ? JSON.parse(raw) : [];
  const out = [];
  for (const c of codes.slice(-500)) {
    const r = await readRecord(store, c);
    if (r) out.push({ code: r.code, balance: r.balance, pack: r.pack, credits: r.credits,
      stripe_session: r.stripe_session, email: r.email, created: r.created, sends: r.sends.length });
  }
  return { status: 200, body: { codes: out.reverse() } };
}
async function adminAdjust(store, { code: codeRaw, set, delta }) {
  const code = normalizeCode(codeRaw);
  const rec = code && await readRecord(store, code);
  if (!rec) return { status: 404, body: { error: 'code_not_found' } };
  if (set !== undefined && set !== null) rec.balance = Math.max(0, parseInt(set, 10) || 0);
  else if (delta !== undefined && delta !== null) rec.balance = Math.max(0, rec.balance + (parseInt(delta, 10) || 0));
  else return { status: 400, body: { error: 'nothing_to_adjust' } };
  await writeRecord(store, rec);
  return { status: 200, body: publicView(rec) };
}

module.exports = { PACK_BY_PAYMENT_LINK, CREDITS_BY_AMOUNT, FIRSTCLASS_AMOUNT, isFirstClassScene, genCode, normalizeCode, claim, balance, tick, recover, adminMint, adminAdjust, adminGet, adminList, readRecord };
