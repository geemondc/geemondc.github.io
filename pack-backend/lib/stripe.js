'use strict';
/* Stripe session verification — the ONLY way a code is born from a purchase.
   The browser's word is never trusted: the backend fetches the checkout
   session from Stripe with the secret key and reads payment_status,
   payment_link, amount_total and customer_details.email off Stripe's record.
   Key: STRIPE_SECRET_KEY env (a RESTRICTED key with Checkout Sessions read
   is enough). Never committed, never logged. */
async function fetchSession(sessionId) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY not set');
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sessionId), {
    headers: { Authorization: 'Bearer ' + key },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('stripe_http_' + r.status);
  const s = await r.json();
  return {
    payment_status: s.payment_status,
    payment_link: s.payment_link || null,
    amount_total: s.amount_total,
    customer_details: s.customer_details || null,
  };
}
module.exports = { fetchSession };
