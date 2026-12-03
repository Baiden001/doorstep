// /api/leads  (business and fleet enquiries)
//   POST              public: send an enquiry from the "For businesses" form
//   GET               admin:  list enquiries
//   PATCH  ?id=…      admin:  update status / note
//   DELETE ?id=…      admin:  delete
const crypto = require('crypto');
const { redis, pipeline, HttpError, send, readBody, handler, clientIp, rateLimit, requireAdmin } = require('./_lib/util');
const wa = require('./_lib/whatsapp');

const INDEX = 'leads';
const key = id => 'lead:' + id;
const FREQ = ['One-off', 'Weekly', 'Every two weeks', 'Monthly'];
const STATUSES = ['new', 'contacted', 'won', 'lost'];

function str(v, max, required, label) {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (required && !s) throw new HttpError(400, `Please add ${label}.`);
  if (s.length > max) throw new HttpError(400, `${label[0].toUpperCase() + label.slice(1)} is too long.`);
  return s;
}

function validId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{12}$/.test(id)) throw new HttpError(400, 'Bad id.');
  return id;
}

module.exports = handler({
  async POST(req, res) {
    const b = await readBody(req);
    if (b.website) return send(res, 201, { ok: true });
    if (!(await rateLimit('rl:lead:' + clientIp(req), 5, 3600)))
      throw new HttpError(429, 'Too many enquiries from this connection. Please call us.');
    const cars = Number(b.cars);
    if (!Number.isInteger(cars) || cars < 1 || cars > 1000) throw new HttpError(400, 'Please enter how many cars.');
    const phone = str(b.phone, 30, true, 'a phone number');
    if ((phone.match(/\d/g) || []).length < 9) throw new HttpError(400, 'Please check the phone number.');
    const email = str(b.email, 120, false, 'email');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Please check the email address.');
    const lead = {
      id: crypto.randomBytes(6).toString('hex'),
      createdAt: new Date().toISOString(),
      status: 'new',
      company: str(b.company, 120, true, 'the company name'),
      contact: str(b.contact, 120, true, 'a contact name'),
      phone,
      email,
      cars,
      frequency: FREQ.includes(b.frequency) ? b.frequency : 'One-off',
      location: str(b.location, 300, true, 'where the cars are'),
      notes: str(b.notes, 1000, false, 'notes'),
      adminNote: ''
    };
    await pipeline([['SET', key(lead.id), JSON.stringify(lead)], ['ZADD', INDEX, String(Date.now()), lead.id]]);
    if (wa.enabled() && process.env.OWNER_WHATSAPP) {
      await wa.notify('owner_alert', {
        ref: 'business', name: `${lead.company} (${lead.contact})`, package: 'Business enquiry',
        vehicle: `${lead.cars} car${lead.cars > 1 ? 's' : ''}, ${lead.frequency.toLowerCase()}`,
        day: new Date().toISOString().slice(0, 10), slot: 'call back', address: lead.location, phone: lead.phone
      });
    }
    send(res, 201, { ok: true });
  },

  async GET(req, res) {
    requireAdmin(req);
    const ids = await redis('ZRANGE', INDEX, '0', '499', 'REV');
    if (!ids.length) return send(res, 200, { leads: [] });
    const rows = await redis('MGET', ...ids.map(key));
    send(res, 200, { leads: rows.filter(Boolean).map(r => JSON.parse(r)) });
  },

  async PATCH(req, res) {
    requireAdmin(req);
    const id = validId(new URL(req.url, 'http://x').searchParams.get('id'));
    const b = await readBody(req);
    const raw = await redis('GET', key(id));
    if (!raw) throw new HttpError(404, 'Not found.');
    const cur = JSON.parse(raw);
    if ('status' in b) { if (!STATUSES.includes(b.status)) throw new HttpError(400, 'Bad status.'); cur.status = b.status; }
    if ('adminNote' in b) cur.adminNote = str(b.adminNote, 1000, false, 'note');
    cur.updatedAt = new Date().toISOString();
    await redis('SET', key(id), JSON.stringify(cur), 'XX');
    send(res, 200, { lead: cur });
  },

  async DELETE(req, res) {
    requireAdmin(req);
    const id = validId(new URL(req.url, 'http://x').searchParams.get('id'));
    await pipeline([['DEL', key(id)], ['ZREM', INDEX, id]]);
    send(res, 200, { ok: true });
  }
});
