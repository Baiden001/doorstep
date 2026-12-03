// /api/settings
//   GET  public: prices, opening days and which time slots are still free
//   PUT  admin:  change prices, washes per slot, closed days, booking window
const { pipeline, send, readBody, handler, requireAdmin, isAdmin, HttpError } = require('./_lib/util');
const { PACKAGES, VEHICLES, SLOTS, getSettings, saveSettings, todayIso, isClosed, slotStarted, slotKey } = require('./_lib/catalog');
const wa = require('./_lib/whatsapp');

async function publicView(s) {
  const days = [];
  for (let i = 0; i <= s.bookAheadDays; i++) days.push(todayIso(i));
  const counts = await pipeline(days.flatMap(d => SLOTS.map((_, si) => ['SCARD', slotKey(d, si)])));
  const availability = days.map((date, di) => {
    const closed = isClosed(s, date);
    return {
      date,
      closed,
      slots: SLOTS.map((sl, si) => {
        const booked = counts[di * SLOTS.length + si];
        const past = slotStarted(si, date);
        return { left: closed || past ? 0 : Math.max(0, s.capacity - booked), booked, past };
      })
    };
  });
  return {
    packages: PACKAGES,
    vehicles: VEHICLES,
    slots: SLOTS.map(x => x.label),
    prices: s.showPrices ? s.prices : null,
    addons: s.addons.map(a => ({ id: a.id, name: a.name, price: s.showPrices ? a.price : null })),
    loyaltyEvery: s.loyaltyEvery,
    area: s.area.on ? { name: s.area.name, lat: s.area.lat, lng: s.area.lng, freeKm: s.area.freeKm, maxKm: s.area.maxKm, travelFee: s.area.travelFee } : null,
    availability
  };
}

module.exports = handler({
  async GET(req, res) {
    const s = await getSettings();
    const out = await publicView(s);
    if (isAdmin(req)) out.admin = { ...s, whatsapp: wa.enabled(), owner: !!process.env.OWNER_WHATSAPP };
    send(res, 200, out);
  },

  // POST { action: 'test_whatsapp' } -> sends a test message to OWNER_WHATSAPP
  async POST(req, res) {
    requireAdmin(req);
    const b = await readBody(req);
    if (b.action !== 'test_whatsapp') throw new HttpError(400, 'Unknown action.');
    try { send(res, 200, { ok: true, to: await wa.testMessage() }); }
    catch (e) { throw new HttpError(400, e.message); }
  },

  async PUT(req, res) {
    requireAdmin(req);
    const s = await saveSettings(await readBody(req));
    send(res, 200, { admin: { ...s, whatsapp: wa.enabled(), owner: !!process.env.OWNER_WHATSAPP } });
  }
});
