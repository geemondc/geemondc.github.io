# Living Cards — Pack Code Service

The smallest real backend for the card-pack code system. Zero dependencies
(Node's built-in `fetch` only). Built for **Vercel Functions + Upstash Redis
(Vercel KV)**, but the handlers are plain `(req, res)` functions — any host
that runs Node serverless functions and sets the env vars below can serve it.

## Endpoints (all JSON)

| Route | What it does |
|---|---|
| `POST /api/claim {session_id}` | Verifies the Stripe checkout session server-side (paid? one of the three pack links? amount matches?), then mints — or returns the already-minted — code bound to that session. Refresh-safe: one purchase = one code, forever. |
| `GET /api/balance?code=` | `{code, balance, pack}` — read-only, never ticks. |
| `POST /api/tick {code, card_id, scene}` | The ONLY place a credit moves. Dedupes by `card_id`: sharing the same finished card again never ticks twice. At zero → `402 pack_finished`. Offline-tolerant: the shop queues failed ticks and retries next visit. |
| `POST /api/recover {email}` | Shows the buyer's code(s) + balances for the email on their Stripe purchase. (v1 displays on the page — no email sending; codes are low-value bearer tokens and the buyer proved purchase-email knowledge.) |
| `POST /api/admin` (header `X-Admin-Key`) | `list` · `get` · `mint {credits, email?, note?}` (gifts, replacements, tests) · `adjust {code, delta}` · `disable {code}` (refund path → balance 0). |

## Data (Redis keys)

- `code:<CODE>` → `{code, balance, credits, pack, email, stripe_session, created, sends: [{card_id, scene, at}], disabled?, note?}`
- `session:<cs_id>` → code (claim idempotency)
- `email:<lowercased email>` → set of codes (recovery index)
- `codes:all` → set of every code (admin list)

## Environment (names only — values live in the host's secret store)

- `STRIPE_SECRET_KEY` — a **restricted** Stripe key with Checkout Sessions **read** permission. Never the full secret key, never committed.
- `ADMIN_KEY` — a long random string; Gary/Muse type it into `pack-admin.html`. Compared timing-safe.
- `KV_REST_API_URL`, `KV_REST_API_TOKEN` — auto-filled by Vercel when an Upstash/KV store is attached. (Or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`.)
- `PACK_ALLOW_MEMORY=1` — LOCAL TESTS ONLY. Production handlers refuse to boot without KV env (a memory store would wipe every code on restart).

## Guarantees the code enforces

- A balance is only ever born from a Stripe-verified paid session (or an
  admin mint) — the browser can never claim credits.
- Pack identity comes from the session's `payment_link` + an amount
  cross-check against the three known links:
  `plink_1UZ8dXHaye5ECVDCQGFoJjcV` ($1 → 1) ·
  `plink_1UZ8dZHaye5ECVDCIlUX0bFk` (5 for $3) ·
  `plink_1UZ8dbHaye5ECVDC2bGkbNUR` (10 for $5).
- Codes: `GEE-XXXX-XXXX`, alphabet excludes 0/O/1/I/L; input is normalized
  (case/dashes/spaces forgiven).
- CORS: only `geemondc.github.io`, `thelivingphotos.com`, and localhost.

## Tests

- `node test/run-tests.js` — 27 assertions over real HTTP against the
  production handlers with a field-accurate Stripe stub (shape verified
  against the live Stripe API on Nov 8, 2026): claim, double-claim,
  unpaid/wrong-product/garbage sessions, tick-to-zero, idempotent re-share,
  recovery, admin mint/adjust/disable/list, bad-key 401, CORS.
- `node test/serve-local.js` + `node test/browser-test.js` — the wired shop
  pages driven in headless Chromium through Gary's exact scenario
  (buy 10 → send 3 → 7 left; Love free; zero pauses; bad code refused).
  17/17, zero page errors.

## Deploy (one-time, ~10 minutes — see pack-code-system.md for the checklist)

1. Connect Vercel (Gary's tap) → import this folder as a project → attach a
   KV/Upstash store → set `STRIPE_SECRET_KEY` + `ADMIN_KEY` → deploy.
2. Put the deployed base URL in `living-cards-site/pack-config.js`
   (`window.PACK_API`) and push the shop — that single line is the switch.
3. Point the three Stripe payment links' after-payment redirect at
   `https://geemondc.github.io/living-cards-site/pack.html?session_id={CHECKOUT_SESSION_ID}`.
4. Copy the same five shop files to the thelivingphotos.com twin
   (web-upload route).
