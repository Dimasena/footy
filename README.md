# Footy

Football in Almaty: every pitch on one map, and booking requests for every listed venue.
Static site on GitHub Pages + Supabase (Postgres).

- **Players:** `index.html` (https://dimasena.github.io/footy/)
  - Browse venues on a map or list, see availability and request a booking. The owner confirms the request and can enter the agreed price.
  - Find a booking by code and phone number or use *Мои брони* on the same device.
- **Venue dashboard** ([admin.html](https://dimasena.github.io/footy/admin.html))
  - Footy provisions accounts. Owners sign in with their short login and manage their venue's schedule, bookings, prices, hours and statistics.
  - Team admins can switch venues. The designated verified operator also gets [All venues](https://dimasena.github.io/footy/admin.html#list) in Bookings, with all dates, venue search and pending requests first. The same operator gets a searchable [Venue overview](https://dimasena.github.io/footy/admin.html#prices). Select a card to edit a single venue and use the back button to return to the results. Schedule and statistics follow the individual venue selection.
  - The operator's dashboard checks all venues for new requests every 30 seconds while open with no dialog active. Other accounts check the selected venue.
  - The operator fingerprint in `js/store.js` selects the interface. Supabase row-level security controls access to the data. Keep private account details outside the repository.

Without a database (empty `js/config.js`) both pages run in demo mode with sample data in the browser.
Demo admin login: `demo@footy.kz` / `footy2026`.

## Files

| File | What it is |
|---|---|
| `index.html`, `admin.html` | The two pages (HTML, CSS and JS inline) |
| `privacy.html`, `terms.html`, `legal.css` | Privacy policy and terms of use (kz/ru/en) |
| `js/legal.js` | Who runs Footy (owner's name, contact email), used by the legal pages and the footer |
| `js/common.js` | Shared helpers: Almaty time (UTC+5), prices, phone formatting, translations of districts |
| `js/store.js` | Data layer: Supabase when configured, otherwise demo data in localStorage |
| `js/config.js` | Supabase URL + anon key, payment methods, optional 2GIS map key |
| `js/directory.js` | Almaty pitches from 2GIS (not on online booking). Rebuilt by `scrapers/build_directory.py` in the data folder |
| `supabase/schema.sql` | Whole database: tables, row level security, booking functions. Safe to run again |
| `supabase/seed.sql` | Fictional sample venues for local tests only. Do not run on the live project |
| `supabase/test/run.mjs` | 47 checks of the database rules on PGlite (Postgres in WebAssembly) |

## Rules the database enforces

- No double booking (exclusion constraint); prices are computed in the database, never trusted from the browser.
- Players read no names or phones of others; they use functions (`public_busy`, `book`, `lookup_booking`, `cancel_booking`').
- At most 3 upcoming online bookings per phone.
- Free cancellation up to 6 hours before kickoff.
- Venue owners cannot self-register or publish venues.

## Running the tests

```
cd supabase/test && npm i && node run.mjs
```

Run the combined bookings browser test from the site root with Chrome installed. It uses mocked Supabase responses and a synthetic operator identity.

```
cd tests
npm install --ignore-scripts
npm test
```

## Setup on a new Supabase project

1. SQL Editor → run `supabase/schema.sql`.
2. Authentication → URL configuration: Site URL `https://dimasena.github.io/footy/admin.html`, redirect `https://dimasena.github.io/footy/**`.
3. Assign a trusted platform administrator: `insert into public.platform_admins (user_id) select id from auth.users where email = 'you@example.com';`
4. Put the project URL and anon key in `js/config.js`.

## Using the footy.kz domain

Buy footy.kz at a .kz registrar. Then add a `CNAME` file containing `footy.kz` to this repo, and at the registrar
point footy.kz to GitHub Pages (A records 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153).
In Supabase, add `https://footy.kz/**` to the redirect URLs.

## Not done yet

- Pickup games (with waitlist, weekly games and Telegram alerts) were built and then removed to keep the start simple;
  the code is in git history before the commit "Remove pickup games".

- Online payment (Kaspi Pay needs a merchant account), Telegram alerts for venue owners about new bookings,
  photos and reviews of venues.
