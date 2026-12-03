# DoorStep Shine website

A one-page mobile car wash booking site with an admin page for bookings.
Hosted on Vercel. No build step and no npm packages.

## Files
- `index.html`: the public site (booking form, map pin picker, privacy policy, terms)
- `admin/index.html`: the admin page at `/admin`, where bookings arrive
- `api/bookings.js`: saves bookings from the form and lets the admin list and update them
- `api/session.js`: admin sign in and sign out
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

Changing `ADMIN_PASSWORD` later (then redeploying) signs every device out.

## How bookings work
1. A customer fills in the form and sets a pin on the map, then taps **Book my wash**.
2. The booking is saved and they get a reference like `DS-7KQ2MX`. They can also send it on WhatsApp.
3. In `/admin` the booking shows up within 30 seconds, with a sound and a "New booking" message.
4. Enter the price and tap **WhatsApp confirm** to send the customer a ready-written confirmation,
   then **Mark confirmed**. After the wash, tap **Mark done**.
5. **Export CSV** downloads all bookings for Excel or Google Sheets.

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
