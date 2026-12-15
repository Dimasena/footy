# Footy

Football in Almaty: every pitch on one map, and online booking at venues that join.
Static site on GitHub Pages + Supabase (Postgres).

- **Players:** `index.html` (https://dimasena.github.io/footy/)
  - *Поля*: venues on online booking (free hours, book, split the cost) and every other Almaty pitch from 2GIS
    with call / WhatsApp / route buttons, on a list or a map, sorted by distance.
  - *Мои брони*: bookings on this phone; find a booking from another phone by code + phone.
- **Venues:** `admin.html` (https://dimasena.github.io/footy/admin.html)
  - An owner creates an account, adds the venue (or picks it from the 2GIS catalogue), and it goes to review.
  - Schedule, phone bookings, walk-ins, closed hours, weekly repeat bookings, statuses (played / no-show / cancelled),
    bookings list with search, prices and hours per pitch, contacts, extra pitches, 7-day stats.
  - New online bookings pop up as a banner with a sound and a system notification (checked every 30 s while the admin is open).
  - Footy team accounts (table `platform_admins`) also get the *Заявки* tab to approve or hide venues.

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
| `supabase/test/run.mjs` | 59 checks of the database rules on PGlite (Postgres in WebAssembly) |

## Rules the database enforces

- No double booking (exclusion constraint); prices are computed in the database, never trusted from the browser.
- Players read no names or phones of others; they use functions (`public_busy`, `book`, `lookup_booking`, `cancel_booking`').
- At most 3 upcoming online bookings per phone.
- Free cancellation up to 6 hours before kickoff.
- New venues are hidden until a Footy team member approves them; owners cannot publish their own venue.

## Running the tests

```
cd supabase/test && npm i && node run.mjs
```

## Setup on a new Supabase project

1. SQL Editor → run `supabase/schema.sql`.
2. Authentication → URL configuration: Site URL `https://dimasena.github.io/footy/admin.html`, redirect `https://dimasena.github.io/footy/**`.
3. Make yourself an approver: `insert into public.platform_admins (user_id) select id from auth.users where email = 'you@example.com';`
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
