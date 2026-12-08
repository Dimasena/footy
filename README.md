# pole.kz

Book football pitches in Almaty, like a cinema showtimes app but for 5×5, 7×7 and 11×11 pitches.
Kazakh, Russian and English. Works on phones and computers; can be added to the home screen like an app.

- **Customer site:** `index.html` (https://dimasena.github.io/pole-kz/)
- **Owner admin:** `admin.html` (https://dimasena.github.io/pole-kz/admin.html)

## Two modes

**Demo mode** (default, no setup): the 4 Olzha Sports venues (Олжа, Туран, Спартак, КазНУ) with sample bookings stored in the visitor's own browser.
The admin demo login is `demo@pole.kz` / `pole2026`. Bookings made on the customer site show up in the admin
in the same browser.

**Live mode:** real shared data in a Supabase database. Turn it on by filling in `js/config.js` (below).

## What's inside

| File | What it is |
|---|---|
| `index.html` | Customer site: days, filters, free hours, booking, "My bookings", find a booking by code |
| `admin.html` | Owner admin: day schedule per pitch, add phone/walk-in bookings, block time, mark played/no-show/cancel, bookings list, prices and hours, 7-day stats |
| `js/common.js` | Shared helpers: languages, Almaty time (UTC+5), prices |
| `js/store.js` | Data layer: the same functions for demo mode and Supabase |
| `js/config.js` | Your Supabase URL and public key |
| `supabase/schema.sql` | Database tables, security rules and booking functions |
| `supabase/seed.sql` | The 4 Olzha Sports venues. **Pitch format and prices (5 000 / 7 000 / 10 000 ₸) are placeholders: confirm them** |
| `supabase/test/run.mjs` | Tests for the database rules on a local Postgres (PGlite): `cd supabase/test && npm i && npm test` |
| `js/directory.js` | Other Almaty pitches from 2GIS, shown under the bookable ones with call / WhatsApp / map buttons. Rebuilt by `scrapers/build_directory.py` in the pole.kz data folder. To hide the list, delete the `<script src="js/directory.js">` line in `index.html` |

## Going live with Supabase (free plan)

1. Create an account at https://supabase.com (sign in with GitHub) and create a new project.
2. In the project, open **SQL Editor → New query**, paste all of `supabase/schema.sql`, click **Run**.
   Then do the same with `supabase/seed.sql`. If you set up the database before December 2026, just run
   `schema.sql` again: it is safe to re-run and adds the new columns.
3. Open **Project Settings → API**. Copy the **Project URL** and the **anon public** key into `js/config.js`.
4. Upload the change to GitHub. The site switches to live data within a minute or two.

### Adding a venue owner

1. The owner opens `admin.html`, clicks "Create account" and confirms their email.
2. In Supabase **SQL Editor**, link them to their venue:

   ```sql
   insert into public.venue_members (venue_id, user_id)
   select 1, id from auth.users where email = 'owner@example.com';
   ```

   (`1` is the venue's id from the `venues` table.)

## Using the pole.kz address

The site runs at https://dimasena.github.io/pole-kz/. To serve it at pole.kz instead of the current WordPress site:
add a `CNAME` file containing `pole.kz`, and at the domain registrar point pole.kz to GitHub Pages
(A records 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153). Do this only once the live
database is connected and prices are confirmed: it replaces the current site.

## How the data is protected

- Players never read the bookings table directly, so names and phone numbers stay private.
  They use database functions that return only taken time ranges, make a booking, or look up a
  booking by its code and phone number.
- Prices are calculated in the database, not in the browser.
- The database refuses two overlapping bookings on the same pitch, even if two people book at the same moment.
- One phone number can hold at most 3 upcoming online bookings, so nobody can block the whole schedule.
- Owners see and change only their own venues.

## Not done yet

- Online payments: only "pay at venue" is offered in live mode. Kaspi Pay or a card gateway comes next.
  After booking, the player gets a button to send the booking to the venue's WhatsApp.
- SMS or WhatsApp reminders and login by phone code.
- Kazakhstan's personal data law generally requires storing personal data on servers in Kazakhstan.
  Check with a lawyer before collecting real customer data at scale; you may need local hosting.
- Have a native speaker review the Kazakh text.
