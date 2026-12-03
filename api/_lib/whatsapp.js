// Automatic WhatsApp messages through the WhatsApp Business Cloud API (Meta).
// Turned on by setting WHATSAPP_TOKEN and WHATSAPP_PHONE_ID in Vercel.
// Messages a business starts must use templates approved in WhatsApp Manager;
// the template names and their {{1}}, {{2}}… fields are listed in README.md.

const TOKEN = () => process.env.WHATSAPP_TOKEN;
const PHONE_ID = () => process.env.WHATSAPP_PHONE_ID;
const VERSION = () => process.env.WHATSAPP_API_VERSION || 'v23.0';
const LANG = () => process.env.WHATSAPP_TEMPLATE_LANG || 'en';

const enabled = () => !!(TOKEN() && PHONE_ID());

// Ghana numbers: 024 123 4567 -> 233241234567
function toWaNumber(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = '233' + d.slice(1);
  if (d.length === 9) d = '233' + d;
  return d;
}

function niceDay(iso) {
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}
const cedi = n => (n == null || n === '' ? 'to be confirmed' : 'GH₵' + Number(n).toLocaleString('en-GB', { maximumFractionDigits: 2 }));
const first = name => String(name || '').trim().split(/\s+/)[0] || 'there';

// Each event -> template name (overridable in Vercel) and the ordered body fields.
const EVENTS = {
  received: {
    template: () => process.env.WA_TPL_RECEIVED || 'booking_received',
    params: b => [first(b.name), b.ref, b.package, niceDay(b.day), b.slot]
  },
  confirmed: {
    template: () => process.env.WA_TPL_CONFIRMED || 'booking_confirmed',
    params: b => [first(b.name), b.package, niceDay(b.day), b.slot, cedi(b.price), b.ref]
  },
  on_the_way: {
    template: () => process.env.WA_TPL_ON_THE_WAY || 'on_the_way',
    params: b => [first(b.name), b.ref]
  },
  done: {
    template: () => process.env.WA_TPL_DONE || 'wash_done',
    params: b => [first(b.name), b.package, cedi(b.price)]
  },
  cancelled: {
    template: () => process.env.WA_TPL_CANCELLED || 'booking_cancelled',
    params: b => [first(b.name), b.ref, niceDay(b.day)]
  },
  // Sent to the owner (OWNER_WHATSAPP) when a booking comes in.
  owner_alert: {
    template: () => process.env.WA_TPL_OWNER || 'new_booking_alert',
    params: b => [b.name, b.package + ', ' + b.vehicle, niceDay(b.day) + ', ' + b.slot, b.address, b.phone]
  }
};

async function sendTemplate(to, event, booking) {
  const ev = EVENTS[event];
  const res = await fetch(`https://graph.facebook.com/${VERSION()}/${PHONE_ID()}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN(), 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: ev.template(),
        language: { code: LANG() },
        components: [{ type: 'body', parameters: ev.params(booking).map(t => ({ type: 'text', text: String(t).slice(0, 900) })) }]
      }
    })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || 'WhatsApp error ' + res.status);
  return j.messages?.[0]?.id || '';
}

// Sends the message for `event` to the customer and returns a log entry.
// Never throws: a failed message must not break a booking.
async function notify(event, booking) {
  if (!enabled()) return null;
  const at = new Date().toISOString();
  try {
    const to = event === 'owner_alert' ? toWaNumber(process.env.OWNER_WHATSAPP) : toWaNumber(booking.phone);
    if (!to) return null;
    await sendTemplate(to, event, booking);
    return { event, at, ok: true };
  } catch (e) {
    console.error('WhatsApp', event, booking.ref, e.message);
    return { event, at, ok: false, error: String(e.message).slice(0, 200) };
  }
}

// Sends Meta's ready-made "hello_world" template to the owner, to check the connection.
async function testMessage() {
  if (!enabled()) throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_ID are not set in Vercel.');
  const to = toWaNumber(process.env.OWNER_WHATSAPP);
  if (!to) throw new Error('Set OWNER_WHATSAPP in Vercel to your own number first.');
  const res = await fetch(`https://graph.facebook.com/${VERSION()}/${PHONE_ID()}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN(), 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || 'WhatsApp error ' + res.status);
  return to;
}

module.exports = { enabled, notify, toWaNumber, EVENTS, testMessage };
