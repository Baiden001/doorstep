// /api/bookings
//   POST              public: create a booking from the website form
//   GET               admin:  list bookings (newest 1000)
//   PATCH  ?ref=DS-…  admin:  update status / price / admin note
//   DELETE ?ref=DS-…  admin:  delete a booking
const crypto = require('crypto');
const { redis, pipeline, HttpError, send, readBody, handler, clientIp, rateLimit, requireAdmin } = require('./_lib/util');

const PACKAGES = ['Basic Wash', 'Full Valet', 'Premium Shine'];
const VEHICLES = ['Saloon / hatchback', 'SUV / 4x4', 'Pickup / van'];
const SLOTS = ['Morning (8am – 11am)', 'Midday (11am – 2pm)', 'Afternoon (2pm – 5pm)'];
const PLACES = ['Home', 'Office', 'Other'];
const STATUSES = ['new', 'confirmed', 'done', 'cancelled'];

const INDEX = 'bookings'; // sorted set: ref -> created time (ms)
const key = ref => 'booking:' + ref;

function str(v, max, required, label) {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (required && !s) throw new HttpError(400, `Please add ${label}.`);
  if (s.length > max) throw new HttpError(400, `${label[0].toUpperCase() + label.slice(1)} is too long.`);
  return s;
}

function oneOf(v, list, label) {
  if (!list.includes(v)) throw new HttpError(400, `Please choose ${label}.`);
  return v;
}

function todayIso(offsetDays = 0) {
  // Ghana is UTC+0 all year, so UTC dates match local dates.
  return new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRef() {
  const b = crypto.randomBytes(6);
  return 'DS-' + Array.from(b, x => ALPHA[x % ALPHA.length]).join('');
}

function validRef(ref) {
  if (typeof ref !== 'string' || !/^DS-[A-Z0-9]{6}$/.test(ref)) throw new HttpError(400, 'Bad booking reference.');
  return ref;
}

module.exports = handler({
  async POST(req, res) {
    const b = await readBody(req);
    // Honeypot: real people never see or fill this field.
    if (b.website) return send(res, 201, { ref: newRef() });

    if (!(await rateLimit('rl:book:' + clientIp(req), 8, 3600)))
      throw new HttpError(429, 'Too many bookings from this connection. Please call or WhatsApp us.');

    const day = str(b.day, 10, true, 'a day');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < todayIso(-1) || day > todayIso(120))
      throw new HttpError(400, 'Please choose a day within the next few months.');

    const lat = Number(b.lat), lng = Number(b.lng);
    const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

    const phone = str(b.phone, 30, true, 'your phone number');
    if ((phone.match(/\d/g) || []).length < 9) throw new HttpError(400, 'Please check your phone number.');

    const booking = {
      status: 'new',
      createdAt: new Date().toISOString(),
      package: oneOf(b.package, PACKAGES, 'a package'),
      vehicle: oneOf(b.vehicle, VEHICLES, 'a vehicle'),
      name: str(b.name, 120, true, 'your name'),
      phone,
      day,
      slot: oneOf(b.slot, SLOTS, 'a time'),
      place: PLACES.includes(b.place) ? b.place : 'Other',
      address: str(b.address, 300, true, 'your location'),
      lat: hasPin ? +lat.toFixed(6) : null,
      lng: hasPin ? +lng.toFixed(6) : null,
      landmark: str(b.landmark, 300, false, 'directions'),
      gps: str(b.gps, 30, false, 'GhanaPost GPS').toUpperCase(),
      notes: str(b.notes, 1000, false, 'notes'),
      price: null,
      adminNote: ''
    };

    for (let i = 0; i < 5; i++) {
      const ref = newRef();
      const ok = await redis('SET', key(ref), JSON.stringify({ ref, ...booking }), 'NX');
      if (ok === 'OK') {
        await redis('ZADD', INDEX, String(Date.now()), ref);
        return send(res, 201, { ref });
      }
    }
    throw new HttpError(500, 'Could not save booking. Please try again.');
  },

  async GET(req, res) {
    requireAdmin(req);
    const refs = await redis('ZRANGE', INDEX, '0', '999', 'REV');
    if (!refs.length) return send(res, 200, { bookings: [] });
    const rows = await redis('MGET', ...refs.map(key));
    const bookings = rows.filter(Boolean).map(r => JSON.parse(r));
    send(res, 200, { bookings });
  },

  async PATCH(req, res) {
    requireAdmin(req);
    const ref = validRef(new URL(req.url, 'http://x').searchParams.get('ref'));
    const b = await readBody(req);
    const raw = await redis('GET', key(ref));
    if (!raw) throw new HttpError(404, 'Booking not found.');
    const cur = JSON.parse(raw);

    if ('status' in b) cur.status = oneOf(b.status, STATUSES, 'a status');
    if ('price' in b) {
      if (b.price === null || b.price === '') cur.price = null;
      else {
        const p = Number(b.price);
        if (!Number.isFinite(p) || p < 0 || p > 100000) throw new HttpError(400, 'Price must be a number.');
        cur.price = Math.round(p * 100) / 100;
      }
    }
    if ('adminNote' in b) cur.adminNote = str(b.adminNote, 1000, false, 'note');
    cur.updatedAt = new Date().toISOString();

    await redis('SET', key(ref), JSON.stringify(cur), 'XX');
    send(res, 200, { booking: cur });
  },

  async DELETE(req, res) {
    requireAdmin(req);
    const ref = validRef(new URL(req.url, 'http://x').searchParams.get('ref'));
    await pipeline([['DEL', key(ref)], ['ZREM', INDEX, ref]]);
    send(res, 200, { ok: true });
  }
});
