// Shared helpers for the API functions. Files under api/_lib are not exposed as routes.
const crypto = require('crypto');

// ---------- Redis (Upstash REST API, no npm package needed) ----------
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...cmd) {
  const [r] = await pipeline([cmd]);
  return r;
}

async function pipeline(cmds) {
  if (!REDIS_URL || !REDIS_TOKEN) throw new HttpError(503, 'Booking storage is not set up yet.');
  const res = await fetch(REDIS_URL.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!res.ok) throw new HttpError(502, 'Storage error ' + res.status);
  const out = await res.json();
  return out.map(x => {
    if (x.error) throw new HttpError(502, 'Storage error: ' + x.error);
    return x.result;
  });
}

// ---------- HTTP helpers ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
    if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString() || '{}');
    return req.body;
  }
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 20000) throw new HttpError(413, 'Too large');
  }
  try { return JSON.parse(raw || '{}'); } catch { throw new HttpError(400, 'Bad JSON'); }
}

function handler(methods) {
  return async (req, res) => {
    try {
      const fn = methods[req.method];
      if (!fn) return send(res, 405, { error: 'Method not allowed' }, { Allow: Object.keys(methods).join(', ') });
      await fn(req, res);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      send(res, status, { error: status >= 500 && !e.status ? 'Server error' : e.message });
    }
  };
}

function clientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  return (Array.isArray(xf) ? xf[0] : (xf || '')).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

// Fixed-window rate limit: at most `max` hits per `windowSec` for this key.
async function rateLimit(key, max, windowSec) {
  const [n] = await pipeline([['INCR', key], ['EXPIRE', key, String(windowSec), 'NX']]);
  return n <= max;
}

// ---------- Admin session (signed cookie) ----------
const COOKIE = 'ds_admin';
const SESSION_DAYS = 30;

function secret() {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) throw new HttpError(503, 'ADMIN_PASSWORD is not set in Vercel.');
  // Changing ADMIN_PASSWORD (or SESSION_SECRET) logs every device out.
  return (process.env.SESSION_SECRET || '') + '|' + pw;
}

function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('base64url');
}

function makeSession() {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const v = String(exp);
  return `${COOKIE}=${v}.${sign(v)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
}

function clearSession() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function isAdmin(req) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!m) return false;
  const [v, sig] = m[1].split('.');
  if (!v || !sig || !(Number(v) > Date.now())) return false;
  const good = sign(v);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}

function requireAdmin(req) {
  if (!isAdmin(req)) throw new HttpError(401, 'Please sign in.');
}

function passwordMatches(given) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD || '').digest();
  return !!process.env.ADMIN_PASSWORD && crypto.timingSafeEqual(a, b);
}

module.exports = {
  redis, pipeline, HttpError, send, readBody, handler, clientIp, rateLimit,
  makeSession, clearSession, isAdmin, requireAdmin, passwordMatches
};
