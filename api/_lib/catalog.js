// Packages, vehicles, time slots and the business settings the admin can change.
const { redis, HttpError } = require('./util');

const PACKAGES = ['Basic Wash', 'Full Valet', 'Premium Shine'];
const VEHICLES = ['Saloon / hatchback', 'SUV / 4x4', 'Pickup / van'];
// start = hour the slot begins (Ghana time = UTC). A slot can't be booked for today once it has started.
const SLOTS = [
  { label: 'Morning (8am – 11am)', start: 8 },
  { label: 'Midday (11am – 2pm)', start: 11 },
  { label: 'Afternoon (2pm – 5pm)', start: 14 }
];
const PLACES = ['Home', 'Office', 'Other'];

// Placeholder prices: change them in /admin -> Settings before launch.
const DEFAULTS = {
  prices: {
    'Basic Wash':    { 'Saloon / hatchback': 50,  'SUV / 4x4': 70,  'Pickup / van': 90 },
    'Full Valet':    { 'Saloon / hatchback': 100, 'SUV / 4x4': 130, 'Pickup / van': 160 },
    'Premium Shine': { 'Saloon / hatchback': 180, 'SUV / 4x4': 230, 'Pickup / van': 280 }
  },
  capacity: 2,          // washes per time slot
  closedWeekdays: [],   // 0 = Sunday … 6 = Saturday
  closedDates: [],      // 'YYYY-MM-DD'
  bookAheadDays: 21,
  showPrices: true,
  // Extras customers can tick in the form (placeholder prices).
  addons: [
    { id: 'engine', name: 'Engine bay clean', price: 50 },
    { id: 'seats', name: 'Seat shampoo', price: 120 },
    { id: 'odour', name: 'Odour treatment', price: 60 },
    { id: 'scent', name: 'Air freshener', price: 15 }
  ],
  // Every Nth booking from the same phone number gets the package free (0 = off).
  loyaltyEvery: 5,
  // Service area: a circle around a base point. Off until set in /admin.
  area: { on: false, name: 'Accra', lat: 5.6037, lng: -0.187, freeKm: 10, maxKm: 25, travelFee: 20 }
};

const SETTINGS_KEY = 'settings';

async function getSettings() {
  let saved = {};
  try { saved = JSON.parse((await redis('GET', SETTINGS_KEY)) || '{}'); } catch { saved = {}; }
  const s = { ...DEFAULTS, ...saved };
  // make sure every package/vehicle has a price even if the catalogue grows
  const prices = {};
  for (const p of PACKAGES) {
    prices[p] = {};
    for (const v of VEHICLES) {
      const n = saved.prices?.[p]?.[v];
      prices[p][v] = Number.isFinite(n) ? n : DEFAULTS.prices[p][v];
    }
  }
  s.prices = prices;
  s.area = { ...DEFAULTS.area, ...(saved.area || {}) };
  return s;
}

function cleanSettings(b) {
  const out = {};
  if (b.prices) {
    out.prices = {};
    for (const p of PACKAGES) {
      out.prices[p] = {};
      for (const v of VEHICLES) {
        const raw = b.prices?.[p]?.[v];
        const n = raw === null || raw === '' || raw === undefined ? NaN : Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 100000) throw new HttpError(400, `Check the price for ${p}, ${v}.`);
        out.prices[p][v] = Math.round(n * 100) / 100;
      }
    }
  }
  if ('capacity' in b) {
    const c = Number(b.capacity);
    if (!Number.isInteger(c) || c < 0 || c > 50) throw new HttpError(400, 'Washes per slot must be a whole number from 0 to 50.');
    out.capacity = c;
  }
  if ('closedWeekdays' in b) {
    if (!Array.isArray(b.closedWeekdays)) throw new HttpError(400, 'Bad closed days.');
    out.closedWeekdays = [...new Set(b.closedWeekdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  }
  if ('closedDates' in b) {
    if (!Array.isArray(b.closedDates) || b.closedDates.length > 200) throw new HttpError(400, 'Bad closed dates.');
    const today = todayIso();
    out.closedDates = [...new Set(b.closedDates.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today))].sort();
  }
  if ('bookAheadDays' in b) {
    const n = Number(b.bookAheadDays);
    if (!Number.isInteger(n) || n < 1 || n > 90) throw new HttpError(400, 'Booking window must be 1 to 90 days.');
    out.bookAheadDays = n;
  }
  if ('showPrices' in b) out.showPrices = !!b.showPrices;
  if ('addons' in b) {
    if (!Array.isArray(b.addons) || b.addons.length > 12) throw new HttpError(400, 'Up to 12 extras.');
    const seen = new Set();
    out.addons = b.addons.map(a => {
      const name = String(a?.name || '').trim().slice(0, 40);
      const price = Number(a?.price);
      if (!name) throw new HttpError(400, 'Every extra needs a name.');
      if (a?.price === '' || a?.price == null || !Number.isFinite(price) || price < 0 || price > 100000) throw new HttpError(400, `Check the price for ${name}.`);
      let id = String(a.id || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'extra';
      while (seen.has(id)) id += 'x';
      seen.add(id);
      return { id, name, price: Math.round(price * 100) / 100 };
    });
  }
  if ('loyaltyEvery' in b) {
    const n = Number(b.loyaltyEvery);
    if (!Number.isInteger(n) || n < 0 || n > 50) throw new HttpError(400, 'Loyalty must be a whole number from 0 (off) to 50.');
    out.loyaltyEvery = n;
  }
  if ('area' in b) {
    const a = b.area || {};
    const num = (v, lo, hi, label) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, `Check ${label}.`); return n; };
    out.area = {
      on: !!a.on,
      name: String(a.name || '').trim().slice(0, 40),
      lat: num(a.lat, -90, 90, 'the area centre'),
      lng: num(a.lng, -180, 180, 'the area centre'),
      freeKm: num(a.freeKm, 0, 500, 'the free travel distance'),
      maxKm: num(a.maxKm, 0.5, 500, 'the furthest distance'),
      travelFee: num(a.travelFee, 0, 10000, 'the travel fee')
    };
    if (out.area.freeKm > out.area.maxKm) throw new HttpError(400, 'The free distance must be smaller than the furthest distance.');
  }
  return out;
}

async function saveSettings(patch) {
  const cur = await getSettings();
  const next = { ...cur, ...cleanSettings(patch) };
  await redis('SET', SETTINGS_KEY, JSON.stringify(next));
  return next;
}

// ---------- dates (Ghana is UTC+0 all year) ----------
function todayIso(offsetDays = 0) {
  return new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);
}
function weekday(iso) {
  return new Date(iso + 'T12:00:00Z').getUTCDay();
}
function isClosed(s, iso) {
  return s.closedWeekdays.includes(weekday(iso)) || s.closedDates.includes(iso);
}
function slotStarted(slotIdx, iso) {
  return iso === todayIso() && new Date().getUTCHours() >= SLOTS[slotIdx].start;
}

// ---------- distance and price ----------
function distanceKm(aLat, aLng, bLat, bLng) {
  const R = 6371, r = x => x * Math.PI / 180;
  const dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Works out the price of a booking. The website shows the same sums; this one is the one that counts.
function priceBooking(s, { pkg, vehicle, addonIds = [], km = null, loyaltyFree = false, promo = null }) {
  const base = s.prices[pkg][vehicle];
  const addons = s.addons.filter(a => addonIds.includes(a.id));
  const addonTotal = addons.reduce((t, a) => t + a.price, 0);
  const travel = s.area.on && km != null && km > s.area.freeKm ? s.area.travelFee : 0;
  const loyalty = loyaltyFree ? base : 0;
  const discountable = base + addonTotal - loyalty;
  let promoOff = 0;
  if (promo) promoOff = promo.type === 'percent' ? Math.round(discountable * promo.value) / 100 : Math.min(discountable, promo.value);
  const total = Math.max(0, Math.round((base + addonTotal + travel - loyalty - promoOff) * 100) / 100);
  return { base, addons, addonTotal, travel, loyalty, promoOff, total };
}

// Each slot keeps a set of the booking refs that hold it (cancelled bookings are removed).
const slotKey = (day, idx) => `slot:${day}:${idx}`;

module.exports = {
  PACKAGES, VEHICLES, SLOTS, PLACES, DEFAULTS,
  getSettings, saveSettings, todayIso, weekday, isClosed, slotStarted, slotKey, distanceKm, priceBooking
};
