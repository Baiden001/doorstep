# DoorStep Shine website

A static one-page booking site. No build step and no server code.

## Files
- `index.html`: the whole site (booking form, map pin picker, privacy policy, terms)
- `hero.jpg`: the top photo
- `favicon.svg`: the browser tab icon

## Put it online with Vercel (free)
1. Sign in at vercel.com.
2. Add New → Project → choose this folder (drag and drop it, or push it to a GitHub repo and import that repo).
3. Framework preset: "Other". No build command. Output directory: the folder itself.
4. Deploy. You get a link like `doorstep-shine.vercel.app`.
5. Optional: Settings → Domains → add your own domain (e.g. doorstepshine.com) and follow the DNS steps.

## How bookings work
Customers fill in the form and set a pin on the map. The site writes a WhatsApp message to 0558387768
with their details and a Google Maps link to the pin. Nothing is stored on the website itself.

## Map
The map uses OpenStreetMap (free, no key). Search and address lookup use OpenStreetMap's Nominatim
service, limited to Ghana. Nominatim is meant for light use; if the site gets busy, switch to a paid
geocoding service (Google Maps Platform, Mapbox, or LocationIQ).
