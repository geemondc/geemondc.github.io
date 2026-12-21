/* Living Photos funnel analytics (Dec 21, 2026).
   Events: page_view, experience_click, personalize_click, checkout_start,
   payment_code_accepted, card_created, recipient_open, recipient_sendback_click,
   gallery_sample_open, one_minute_complete,
   thankyou_open, thankyou_photo_added, thankyou_shared, thankyou_downloaded.
   Aggregation (Gary approved Dec 21): each event also pings a public
   counter (Abacus, no account) under namespace 'thelivingphotos-funnel',
   so counts add up across all visitors. Read them at
   living-cards-site/lp-stats.html. Events also go to window.dataLayer,
   gtag() if a GA tag is ever added, and localStorage 'lp_events'.
   No personal data: never words, names, codes, or emails — only
   event, page, pick, pack. */
(function () {
  if (window.__lpAnalytics) return; window.__lpAnalytics = 1;
  function clean(v) { return String(v == null ? '' : v).slice(0, 80); }
  window.lpTrack = function (event, props) {
    try {
      var rec = { e: clean(event), t: new Date().toISOString(), p: location.pathname };
      if (props) for (var k in props) rec[k] = clean(props[k]);
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(Object.assign({ event: 'lp_' + rec.e }, rec));
      if (typeof window.gtag === 'function') window.gtag('event', 'lp_' + rec.e, rec);
      var a = [];
      try { a = JSON.parse(localStorage.getItem('lp_events') || '[]'); } catch (e) {}
      a.push(rec); if (a.length > 200) a = a.slice(-200);
      localStorage.setItem('lp_events', JSON.stringify(a));
      /* Aggregate across visitors: one counter ping per event (+pack/pick). */
      if (!/bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent || '')) {
        var keys = [rec.e];
        if (rec.pack) keys.push(rec.e + '_pack_' + rec.pack);
        if (rec.pick) keys.push(rec.e + '_pick_' + String(rec.pick).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40));
        keys.forEach(function (k) {
          try {
            fetch('https://abacus.jasoncameron.dev/hit/thelivingphotos-funnel/' + k,
              { mode: 'no-cors', keepalive: true, cache: 'no-store' }).catch(function () {});
          } catch (e) {}
        });
      }
      document.dispatchEvent(new CustomEvent('lp-track', { detail: rec }));
    } catch (e) {}
  };
  var q = new URLSearchParams(location.search);
  lpTrack('page_view', { ref: q.get('ref') || '', pick: q.get('pick') || q.get('scene') || '' });
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a');
    if (!a || !a.href) return;
    var href = a.href;
    if (href.indexOf('buy.stripe.com') >= 0) {
      var pack = /bsc07/.test(href) ? '5' : /bsc0b/.test(href) ? '10' : /bsc06/.test(href) ? '1' : 'other';
      lpTrack('checkout_start', { pack: pack });
    } else if (/envelopes\.html/.test(href)) {
      var m = href.match(/[?&](?:pick|scene)=([^&#]+)/);
      lpTrack('personalize_click', { pick: m ? decodeURIComponent(m[1]) : '', from: a.getAttribute('data-lp-from') || '' });
    } else if (a.classList.contains('door') && a.classList.contains('exp')) {
      lpTrack('experience_click', {});
    }
    var tagged = a.getAttribute('data-lp-event');
    if (tagged) lpTrack(tagged, { pick: a.getAttribute('data-lp-pick') || '' });
  }, true);
  /* Maker: a made card = payment path completed (code accepted or free card). */
  function watchMaker() {
    var result = document.getElementById('lcResult');
    if (result && window.MutationObserver) {
      var sent = false;
      new MutationObserver(function () {
        if (!result.hidden && !sent) { sent = true; lpTrack('card_created', {}); }
        if (result.hidden) sent = false;
      }).observe(result, { attributes: true, attributeFilter: ['hidden'] });
    }
    var msg = document.getElementById('lcPackMsg');
    if (msg && window.MutationObserver) {
      var last = '';
      new MutationObserver(function () {
        var t = msg.textContent || '';
        if (t !== last && /Pack found|cards? in your pack/.test(t)) lpTrack('payment_code_accepted', {});
        last = t;
      }).observe(msg, { childList: true, characterData: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchMaker);
  else watchMaker();
})();
