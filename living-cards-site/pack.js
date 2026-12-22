/* Living Cards — Pack Gate (sender side only).
   A pack code is the buyer's wallet: no accounts, no passwords.
   Looking and previewing are always free. One finished card = one credit,
   ticked exactly once, at the moment the sender first shares that card.
   Receiving a card NEVER needs a code — this file loads only on shop pages. */
(function () {
  var API = (window.PACK_API || '').replace(/\/+$/, '');
  function live() { return !!API; }
  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    } catch (e) { return null; }
    return null;
  }
  function getCode() { return store('lc_pack_code') || ''; }
  /* Multi-pack wallet (Dec 22 2026, no-code pay trial): every purchase adds
     its code to an array so buying again never strands an old balance.
     The legacy single-code key stays as the most recent code for older
     pages. Customers never see or type these on the no-code flow. */
  function getCodes() {
    var out = [];
    try { out = JSON.parse(store('lc_pack_codes') || '[]'); } catch (e) { out = []; }
    if (!Array.isArray(out)) out = [];
    var legacy = getCode();
    if (legacy && out.indexOf(legacy) === -1) out.push(legacy);
    return out.map(function (c) { return String(c).toUpperCase(); })
      .filter(function (c, i, a) { return c && a.indexOf(c) === i; });
  }
  function setCodes(list) {
    var clean = (list || []).map(function (c) { return String(c).toUpperCase(); })
      .filter(function (c, i, a) { return c && a.indexOf(c) === i; });
    store('lc_pack_codes', JSON.stringify(clean));
    if (clean.length) store('lc_pack_code', clean[clean.length - 1]);
    return clean;
  }
  function addCode(c) {
    if (!c) return getCodes();
    var list = getCodes();
    var up = String(c).toUpperCase();
    if (list.indexOf(up) === -1) list.push(up);
    return setCodes(list);
  }
  function setCode(c) {
    if (!c) { store('lc_pack_code', null); return; }
    addCode(c);
  }
  function call(path, opts) {
    if (!live()) return Promise.reject({ error: 'pack_offline' });
    return fetch(API + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.message || j.error || ('http_' + r.status)); e.body = j; e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function balance(code) {
    return call('/api/balance?code=' + encodeURIComponent(code || getCode()));
  }
  /* Sum across every stored pack; unknown/dead codes count as zero so one
     bad entry never hides a good balance. */
  function balanceAll() {
    var codes = getCodes();
    if (!codes.length) return Promise.resolve({ balance: 0, codes: [] });
    return Promise.all(codes.map(function (c) {
      return balance(c).then(function (r) {
        return { code: c, balance: (r && typeof r.balance === 'number') ? r.balance : 0 };
      }).catch(function () { return { code: c, balance: 0 }; });
    })).then(function (rows) {
      return {
        balance: rows.reduce(function (s, r) { return s + r.balance; }, 0),
        codes: rows,
      };
    });
  }
  /* tick: one card, one credit, once. If the network fails mid-share we queue
     the tick and retry on the next visit — a buyer is never blocked by a
     hiccup, and the queue makes the count right as soon as we're back. */
  function tick(code, cardId, scene) {
    return call('/api/tick', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code || getCode(), card_id: cardId, scene: scene || null }),
    }).catch(function (e) {
      if (e && e.body && e.body.error === 'pack_finished') throw e;
      var q = [];
      try { q = JSON.parse(store('lc_pack_pending') || '[]'); } catch (err) {}
      if (!q.some(function (x) { return x.card_id === cardId; })) {
        q.push({ code: code || getCode(), card_id: cardId, scene: scene || null });
        store('lc_pack_pending', JSON.stringify(q));
      }
      return { queued: true };
    });
  }
  function flushPending() {
    if (!live()) return;
    var q = [];
    try { q = JSON.parse(store('lc_pack_pending') || '[]'); } catch (e) {}
    if (!q.length) return;
    store('lc_pack_pending', '[]');
    q.forEach(function (x) { tick(x.code, x.card_id, x.scene); });
  }
  function newCardId() {
    return 'card-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }
  window.PackGate = { live: live, getCode: getCode, setCode: setCode, getCodes: getCodes, addCode: addCode, balance: balance, balanceAll: balanceAll, tick: tick, flushPending: flushPending, newCardId: newCardId };
  if (document.readyState !== 'loading') flushPending();
  else document.addEventListener('DOMContentLoaded', flushPending);
})();
