'use strict';
const crypto = require('crypto');

const ORIGINS = [
  'https://geemondc.github.io',
  'https://thelivingphotos.com',
  'https://www.thelivingphotos.com',
];
function cors(req, res) {
  const o = req.headers.origin || '';
  if (ORIGINS.includes(o) || /^http:\/\/localhost(:\d+)?$/.test(o) || /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Key');
  res.setHeader('Vary', 'Origin');
}
function send(req, res, status, body) {
  cors(req, res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}
function adminOk(req) {
  const want = process.env.ADMIN_KEY || '';
  const got = req.headers['x-admin-key'] || '';
  if (!want || !got) return false;
  const a = Buffer.from(want), b = Buffer.from(String(got));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function wrap(handler) {
  return async (req, res) => {
    if (req.method === 'OPTIONS') { cors(req, res); res.statusCode = 204; return res.end(); }
    try { await handler(req, res); }
    catch (e) {
      if (process.env.PACK_DEBUG) console.error(e);
      send(req, res, 500, { error: 'server_error', message: 'Something went wrong on our side — try again in a moment.' });
    }
  };
}
module.exports = { cors, send, readJson, adminOk, wrap };
