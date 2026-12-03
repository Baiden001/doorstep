# DoorStep Shine website

A one-page mobile car wash booking site with an admin page for bookings.
Hosted on Vercel. No build step and no npm packages.

## Files
- `index.html`: the public site (booking form, map pin picker, privacy policy, terms)
- `admin/index.html`: the admin page at `/admin`, where bookings arrive
- `api/bookings.js`: saves bookings from the form and lets the admin list and update them
- `api/session.js`: admin sign in and sign out
- `api/settings.js`: prices, extras, opening days, service area and free time slots (admin can change them)
- `api/promos.js`: promo codes
- `api/leads.js`: business and fleet enquiries
- `api/_lib/catalog.js`: packages, vehicles, time slots and default settings
- `api/_lib/whatsapp.js`: automatic WhatsApp messages
- `api/_lib/promos.js`: promo code rules
- `manifest.webmanifest`, `admin/manifest.webmanifest`, `icons/`: lets people add the site and the admin to their home screen
- `api/_lib/util.js`: shared code (storage, password check, rate limits)
- `hero.jpg`, `favicon.svg`: images

## Set up on Vercel (one time, about 10 minutes)
1. Sign in at vercel.com → **Add New → Project** → import the `doorstep` GitHub repo.
   Framework preset: **Other**. Leave the build command empty. Deploy.
2. Turn on storage: open the project → **Storage** → **Create Database** →
   choose **Upstash for Redis** (free plan) → connect it to this project.
   Vercel adds the storage settings for you (`KV_REST_API_URL` and `KV_REST_API_TOKEN`).
3. Set the admin password: **Settings → Environment Variables** → add
   `ADMIN_PASSWORD` with a long password only you know.
4. **Deployments** → open the latest one → **⋯ → Redeploy**, so the new settings apply.
5. Open `https://<your-site>/admin`, sign in, and keep that tab or bookmark on your phone.
6. In `/admin` open **Settings** and set your **real prices and extras**, washes per time slot, the days
   you're closed, the loyalty reward and your service area. The prices in the code are placeholders.

Changing `ADMIN_PASSWORD` later (then redeploying) signs every device out.

## How bookings work
1. A customer picks a package and vehicle and sees the price straight away.
2. They pick a day and a time. Only open days and slots with space are shown, and
   "1 left" appears when a slot is nearly full.
3. They set a pin on the map and tap **Book my wash**. The booking is saved, the slot is held,
   and they get a reference like `DS-7KQ2MX`.
4. In `/admin` the booking shows up within 30 seconds, with a sound and a "New booking" message.
   The price is already filled in from your price list; change it if needed.
5. Tap **Mark confirmed**, then **On our way** when you leave, then **Mark done** after the wash.
   If automatic WhatsApp is on, each of these messages the customer for you. If not, use the green
   **WhatsApp** button to send a ready-written confirmation yourself.
6. **Cancel** frees the slot so someone else can book it.
7. **Export CSV** downloads all bookings for Excel or Google Sheets.

### Admin sections
- **Bookings**: the day-by-day list, with search, filters and CSV export.
- **Business**: enquiries from the "For businesses and fleets" form. Mark them Contacted, Won or Lost.
- **Promo codes**: create codes (percent or cedis off, optional limit and expiry), pause them, and
  copy a link like `https://<your-site>/?promo=LAUNCH20` that applies the code for the customer.
  Each code shows how often it was used and how much discount it gave.
- **Reports**: this week, last week, this month, last month or 90 days. Money earned, washes,
  average per wash, bookings still to come, cancellations, new vs returning customers, extras,
  and charts for packages, vehicles, busiest days, time slots, promo codes and business enquiries.
- **Settings**: see below.

### Settings (in `/admin`)
- **Prices** for each package and vehicle size, and whether to show them on the site.
- **Washes per time slot**: how many cars your team can do in one slot (default 2).
  Set it to 0 to stop bookings without closing the day.
- **Closed every week on** (for example Sunday) and **closed on these dates** (holidays).
- **Book up to … days ahead** (default 21).
- **Extras** customers can tick (engine bay, seat shampoo…), with prices. Add, rename or remove them.
- **Loyalty reward**: every Nth booking from the same phone number gets the package free
  (default 5; 0 turns it off). Extras and travel are still charged. Cancelling a booking takes it off the count.
- **Service area**: tap the map to set your base, then set the free travel distance, the furthest
  distance you go, and the travel fee. Customers see the area on the map and the fee in their total;
  pins beyond the furthest distance can't book online.

### For returning customers
Customers can tick **Remember my details on this phone**. Next time the form is already filled in
(name, phone, vehicle, map pin). This is stored only in their browser, never looked up by phone number.

### Add to home screen
On Android (Chrome) use the menu → **Add to Home screen** / **Install app**; on iPhone (Safari) tap
Share → **Add to Home Screen**. Do this on `/admin` on your own phone to get a "Bookings" app icon.

## Automatic WhatsApp messages (optional)
Uses Meta's WhatsApp Business Platform (Cloud API). Meta charges per message after a free allowance;
check current prices for Ghana in Meta's pricing page.

**What gets sent**
| When | Template name | Fields in order |
|---|---|---|
| Customer books | `booking_received` | {{1}} first name, {{2}} ref, {{3}} package, {{4}} day, {{5}} time |
| You tap Mark confirmed | `booking_confirmed` | {{1}} first name, {{2}} package, {{3}} day, {{4}} time, {{5}} price, {{6}} ref |
| You tap On our way | `on_the_way` | {{1}} first name, {{2}} ref |
| You tap Mark done | `wash_done` | {{1}} first name, {{2}} package, {{3}} price |
| You tap Cancel | `booking_cancelled` | {{1}} first name, {{2}} ref, {{3}} day |
| New booking (to you) | `new_booking_alert` | {{1}} name, {{2}} package and vehicle, {{3}} day and time, {{4}} location, {{5}} phone |

**Setup**
1. Create a Meta Business account and a WhatsApp Business app at developers.facebook.com
   (Create App → Business → add **WhatsApp**).
2. Add your business phone number. If 055 838 7768 already uses the WhatsApp Business app, Meta
   may let you connect it and keep using the app ("coexistence"); otherwise use a separate number.
3. In **WhatsApp Manager → Message templates**, create the six templates above, category **Utility**,
   language **English**. Example wording:
   - `booking_received`: Hi {{1}}, thanks for booking with DoorStep Shine! Ref {{2}}: {{3}} on {{4}}, {{5}}. We'll confirm shortly.
   - `booking_confirmed`: Hi {{1}}, your {{2}} is confirmed for {{4}} on {{3}}. Price: {{5}}. Ref {{6}}. See you then!
   - `on_the_way`: Hi {{1}}, our team is on the way to wash your car now. Ref {{2}}.
   - `wash_done`: Hi {{1}}, your {{2}} is done. Total: {{3}}. Thank you for choosing DoorStep Shine!
   - `booking_cancelled`: Hi {{1}}, your booking {{2}} for {{3}} has been cancelled. Reply here to rebook.
   - `new_booking_alert`: New booking: {{1}}, {{2}}, {{3}}, at {{4}}. Phone {{5}}.
4. Create a **permanent access token** (Business Settings → System users → add a user with
   access to the WhatsApp account → Generate token with `whatsapp_business_messaging`).
5. In Vercel → Settings → Environment Variables, add:
   - `WHATSAPP_TOKEN`: the permanent token
   - `WHATSAPP_PHONE_ID`: the **Phone number ID** shown in the WhatsApp API setup page
   - `OWNER_WHATSAPP`: your number, e.g. `0558387768`, to get the new-booking alert (optional)
   - Optional: `WHATSAPP_TEMPLATE_LANG` (default `en`), `WHATSAPP_API_VERSION` (default `v23.0`),
     and `WA_TPL_RECEIVED`, `WA_TPL_CONFIRMED`, `WA_TPL_ON_THE_WAY`, `WA_TPL_DONE`,
     `WA_TPL_CANCELLED`, `WA_TPL_OWNER` if you named the templates differently.
6. Redeploy. **Settings** in `/admin` shows whether automatic WhatsApp is on. Tap
   **Send a test message to my WhatsApp**: it sends Meta's ready-made "Hello World" template to
   `OWNER_WHATSAPP`, so you can check the connection before your own templates are approved.
   Each booking lists the messages sent (or why one failed).

A failed message never stops a booking. Until WhatsApp is set up, the admin page shows the manual
green WhatsApp button instead.

If storage isn't set up or is down, the form falls back to sending the booking on WhatsApp,
so no customer is turned away.

## Protection
- Only someone with the admin password can see bookings. Sign-in lasts 30 days per device
  and is limited to 10 attempts per 15 minutes.
- The public can only add bookings, at most 8 per hour from one connection, and a hidden
  field catches simple spam bots.

## Map
The map uses OpenStreetMap (free, no key). Search and address lookup use OpenStreetMap's Nominatim
service, limited to Ghana. Nominatim is meant for light use; if the site gets busy, switch to a paid
geocoding service (Google Maps Platform, Mapbox, or LocationIQ).
