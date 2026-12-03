// /api/bookings
//   POST              public: create a booking from the website form
//   GET               admin:  list bookings (newest 1000)
//   PATCH  ?ref=DS-…  admin:  update status / price / admin note, or { action: 'on_the_way' }
//   DELETE ?ref=DS-…  admin:  delete a booking
const crypto = require('crypto');
const { redis, pipeline, HttpError, send, readBody, handler, clientIp, rateLimit, requireAdmin } = require('./_lib/util');
const { PACKAGES, VEHICLES, SLOTS, PLACES, getSettings, todayIso, isClosed, slotStarted, slotKey } = require('./_lib/catalog');
const wa = require('./_lib/whatsapp');

const STATUSES = ['new', 'confirmed', 'done', 'cancelled'];
const INDEX = 'bookings'; // sorted set: ref -> created time (ms)
const key = ref => 'booking:' + ref;
const slotIndex = label => SLOTS.findIndex(s => s.label === label);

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

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRef() {
  const b = crypto.randomBytes(6);
  return 'DS-' + Array.from(b, x => ALPHA[x % ALPHA.length]).join('');
}

function validRef(ref) {
  if (typeof ref !== 'string' || !/^DS-[A-Z0-9]{6}$/.test(ref)) throw new HttpError(400, 'Bad booking reference.');
  return ref;
}

const addLog = (b, entries) => {
  const ok = entries.filter(Boolean);
  if (ok.length) b.messages = [...(b.messages || []), ...ok].slice(-20);
};

module.exports = handler({
  async POST(req, res) {
    const b = await readBody(req);
    // Honeypot: real people never see or fill this field.
    if (b.website) return send(res, 201, { ref: newRef() });

    if (!(await rateLimit('rl:book:' + clientIp(req), 8, 3600)))
      throw new HttpError(429, 'Too many bookings from this connection. Please call or WhatsApp us.');

    const settings = await getSettings();

    const day = str(b.day, 10, true, 'a day');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < todayIso() || day > todayIso(settings.bookAheadDays))
      throw new HttpError(400, 'Please choose one of the days shown.');
    if (isClosed(settings, day)) throw new HttpError(409, "Sorry, we're closed that day. Please choose another day.");

    const slot = oneOf(b.slot, SLOTS.map(s => s.label), 'a time');
    const si = slotIndex(slot);
    if (slotStarted(si, day)) throw new HttpError(409, 'That time has already started today. Please choose a later time.');

    const lat = Number(b.lat), lng = Number(b.lng);
    const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

    const phone = str(b.phone, 30, true, 'your phone number');
    if ((phone.match(/\d/g) || []).length < 9) throw new HttpError(400, 'Please check your phone number.');

    const pkg = oneOf(b.package, PACKAGES, 'a package');
    const vehicle = oneOf(b.vehicle, VEHICLES, 'a vehicle');
    const quote = settings.prices[pkg][vehicle];

    const booking = {
      status: 'new',
      createdAt: new Date().toISOString(),
      package: pkg,
      vehicle,
      name: str(b.name, 120, true, 'your name'),
      phone,
      day,
      slot,
      place: PLACES.includes(b.place) ? b.place : 'Other',
      address: str(b.address, 300, true, 'your location'),
      lat: hasPin ? +lat.toFixed(6) : null,
      lng: hasPin ? +lng.toFixed(6) : null,
      landmark: str(b.landmark, 300, false, 'directions'),
      gps: str(b.gps, 30, false, 'GhanaPost GPS').toUpperCase(),
      notes: str(b.notes, 1000, false, 'notes'),
      quote,
      price: quote,
      adminNote: '',
      messages: []
    };

    let ref = '';
    for (let i = 0; i < 5 && !ref; i++) {
      const r = newRef();
      if ((await redis('SET', key(r), JSON.stringify({ ref: r, ...booking }), 'NX')) === 'OK') ref = r;
    }
    if (!ref) throw new HttpError(500, 'Could not save booking. Please try again.');

    // Hold the slot. If two people grab the last place at once, the later one is turned back.
    const sk = slotKey(day, si);
    const [, taken] = await pipeline([['SADD', sk, ref], ['SCARD', sk], ['EXPIRE', sk, String(200 * 86400)]]);
    if (taken > settings.capacity) {
      await pipeline([['SREM', sk, ref], ['DEL', key(ref)]]);
      throw new HttpError(409, 'Sorry, that time just filled up. Please choose another time.');
    }
    await redis('ZADD', INDEX, String(Date.now()), ref);

    const saved = { ref, ...booking };
    if (wa.enabled()) {
      const logs = await Promise.all([wa.notify('received', saved), process.env.OWNER_WHATSAPP ? wa.notify('owner_alert', saved) : null]);
      addLog(saved, logs);
      if (saved.messages.length) await redis('SET', key(ref), JSON.stringify(saved), 'XX');
    }
    send(res, 201, { ref, quote });
  },

  async GET(req, res) {
    requireAdmin(req);
    const refs = await redis('ZRANGE', INDEX, '0', '999', 'REV');
    if (!refs.length) return send(res, 200, { bookings: [], whatsapp: wa.enabled() });
    const rows = await redis('MGET', ...refs.map(key));
    const bookings = rows.filter(Boolean).map(r => JSON.parse(r));
    send(res, 200, { bookings, whatsapp: wa.enabled() });
  },

  async PATCH(req, res) {
    requireAdmin(req);
    const ref = validRef(new URL(req.url, 'http://x').searchParams.get('ref'));
    const b = await readBody(req);
    const raw = await redis('GET', key(ref));
    if (!raw) throw new HttpError(404, 'Booking not found.');
    const cur = JSON.parse(raw);
    const before = cur.status;
    const sk = slotKey(cur.day, slotIndex(cur.slot));

    if ('price' in b) {
      if (b.price === null || b.price === '') cur.price = null;
      else {
        const p = Number(b.price);
        if (!Number.isFinite(p) || p < 0 || p > 100000) throw new HttpError(400, 'Price must be a number.');
        cur.price = Math.round(p * 100) / 100;
      }
    }
    if ('adminNote' in b) cur.adminNote = str(b.adminNote, 1000, false, 'note');
    if ('status' in b) cur.status = oneOf(b.status, STATUSES, 'a status');

    // Cancelling frees the slot; reopening takes it back (the admin may go over capacity).
    if (before !== 'cancelled' && cur.status === 'cancelled') await redis('SREM', sk, ref);
    if (before === 'cancelled' && cur.status !== 'cancelled') await redis('SADD', sk, ref);

    const logs = [];
    const silent = b.silent === true;
    if (!silent && before !== cur.status) {
      if (cur.status === 'confirmed' && before === 'new') logs.push(await wa.notify('confirmed', cur));
      if (cur.status === 'done') logs.push(await wa.notify('done', cur));
      if (cur.status === 'cancelled') logs.push(await wa.notify('cancelled', cur));
    }
    if (b.action === 'on_the_way') {
      if (!wa.enabled()) throw new HttpError(400, 'Automatic WhatsApp is not set up.');
      cur.onTheWayAt = new Date().toISOString();
      logs.push(await wa.notify('on_the_way', cur));
    }
    addLog(cur, logs);
    cur.updatedAt = new Date().toISOString();

    await redis('SET', key(ref), JSON.stringify(cur), 'XX');
    send(res, 200, { booking: cur, sent: logs.filter(Boolean) });
  },

  async DELETE(req, res) {
    requireAdmin(req);
    const ref = validRef(new URL(req.url, 'http://x').searchParams.get('ref'));
    const raw = await redis('GET', key(ref));
    const cmds = [['DEL', key(ref)], ['ZREM', INDEX, ref]];
    if (raw) { const c = JSON.parse(raw); cmds.push(['SREM', slotKey(c.day, slotIndex(c.slot)), ref]); }
    await pipeline(cmds);
    send(res, 200, { ok: true });
  }
});
