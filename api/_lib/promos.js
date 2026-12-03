// Promo codes. Stored in the Redis hash "promos" (code -> JSON); uses are counted in "promo_used:<code>".
const { redis, HttpError } = require('./util');
const { todayIso } = require('./catalog');

const HASH = 'promos';
const usedKey = code => 'promo_used:' + code;

function normCode(c) {
  return String(c || '').trim().toUpperCase().replace(/\s+/g, '');
}

async function listPromos() {
  const flat = (await redis('HGETALL', HASH)) || [];
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(JSON.parse(flat[i + 1]));
  if (!out.length) return out;
  const used = await redis('MGET', ...out.map(p => usedKey(p.code)));
  out.forEach((p, i) => { p.used = Number(used[i]) || 0; });
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

async function getPromo(code) {
  const raw = await redis('HGET', HASH, normCode(code));
  return raw ? JSON.parse(raw) : null;
}

// Returns the promo if it can be used right now, or throws a customer-friendly error.
async function validPromo(code) {
  const c = normCode(code);
  if (!c) return null;
  const p = await getPromo(c);
  if (!p || !p.active) throw new HttpError(400, `The code ${c} isn't valid.`);
  if (p.expires && p.expires < todayIso()) throw new HttpError(400, `The code ${c} has expired.`);
  if (p.maxUses) {
    const used = Number(await redis('GET', usedKey(c))) || 0;
    if (used >= p.maxUses) throw new HttpError(400, `The code ${c} has been fully used.`);
  }
  return p;
}

// Counts one use; undoes it and refuses if that went over the limit.
async function claimPromo(p) {
  const n = await redis('INCR', usedKey(p.code));
  if (p.maxUses && n > p.maxUses) {
    await redis('DECR', usedKey(p.code));
    throw new HttpError(409, `The code ${p.code} has just been fully used.`);
  }
}

async function releasePromo(code) {
  if (code) await redis('DECR', usedKey(normCode(code)));
}

function cleanPromo(b) {
  const code = normCode(b.code);
  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw new HttpError(400, 'Codes are 3–20 letters or numbers, no spaces.');
  const type = b.type === 'amount' ? 'amount' : 'percent';
  const value = Number(b.value);
  if (!Number.isFinite(value) || value <= 0 || (type === 'percent' && value > 100) || value > 100000)
    throw new HttpError(400, type === 'percent' ? 'Percent must be 1–100.' : 'Enter the amount off in cedis.');
  const maxUses = b.maxUses === '' || b.maxUses == null ? 0 : Number(b.maxUses);
  if (!Number.isInteger(maxUses) || maxUses < 0) throw new HttpError(400, 'Max uses must be a whole number (0 = no limit).');
  const expires = b.expires ? String(b.expires) : '';
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw new HttpError(400, 'Bad expiry date.');
  return { code, type, value, maxUses, expires, active: b.active !== false, note: String(b.note || '').trim().slice(0, 80) };
}

async function savePromo(b) {
  const p = cleanPromo(b);
  const cur = await getPromo(p.code);
  p.createdAt = cur?.createdAt || new Date().toISOString();
  await redis('HSET', HASH, p.code, JSON.stringify(p));
  return p;
}

async function deletePromo(code) {
  await redis('HDEL', HASH, normCode(code));
}

const promoLabel = p => (p.type === 'percent' ? `${p.value}% off` : `GH₵${p.value} off`);

module.exports = { normCode, listPromos, validPromo, claimPromo, releasePromo, savePromo, deletePromo, promoLabel };
