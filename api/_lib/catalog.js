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
  showPrices: true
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

// Each slot keeps a set of the booking refs that hold it (cancelled bookings are removed).
const slotKey = (day, idx) => `slot:${day}:${idx}`;

module.exports = {
  PACKAGES, VEHICLES, SLOTS, PLACES, DEFAULTS,
  getSettings, saveSettings, todayIso, weekday, isClosed, slotStarted, slotKey
};
