// Local test of supabase/schema.sql + seed.sql on PGlite (Postgres in WebAssembly), no Supabase account needed.
//   cd supabase/test && npm i @electric-sql/pglite && node run.mjs
// Stubs the bits Supabase provides (auth.users, auth.uid(), anon/authenticated roles), then checks
// booking rules, prices, privacy and owner access.
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFileSync } from "node:fs";

const dir = new URL("..", import.meta.url);
const schema = readFileSync(new URL("schema.sql", dir), "utf8");
const seed = readFileSync(new URL("seed.sql", dir), "utf8");
const db = new PGlite({ extensions: { btree_gist } });

let pass = 0, fail = 0;
const ok = (cond, name, extra = "") => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin;
  grant usage on schema auth to anon, authenticated;
`);
await db.exec(schema);
await db.exec(schema); // must be safe to run twice
await db.exec(seed);
await db.exec(`
  grant usage on schema public to anon, authenticated;
  -- table grants come from schema.sql itself
`);

const asAnon = () => db.exec(`reset role; set request.jwt.claim.sub = ''; set role anon;`);
const asUser = (id) => db.exec(`reset role; set request.jwt.claim.sub = '${id}'; set role authenticated;`);
const asAdmin = () => db.exec(`reset role; set request.jwt.claim.sub = '';`);

// Almaty is UTC+5. Day n from today at local hour h -> ISO instant
const at = (n, h) => { const now = new Date(Date.now() + 5 * 3600e3); const d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + n); return new Date(d + h * 3600e3 - 5 * 3600e3).toISOString(); };
const isWeekend = n => { const now = new Date(Date.now() + 5 * 3600e3); const wd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + n)).getUTCDay(); return wd === 0 || wd === 6; };
let weekday = 2; while (isWeekend(weekday)) weekday++;

// ---------- players (anon) ----------
await asAnon();
const ven = await db.query(`select v.name, v.phone, v.whatsapp, v.map_url, count(p.id)::int pitches from venues v join pitches p on p.venue_id = v.id group by v.id order by v.id`);
ok(ven.rows.length === 4 && ven.rows.every(r => r.pitches === 1 && r.whatsapp === "77000000000"), "anon sees 4 venues with contacts", ven.rows.map(r => r.name).join(", "));
const olzha = (await db.query(`select p.id from pitches p join venues v on v.id = p.venue_id where v.name = 'Demo Arena'`)).rows[0].id;
const turan = (await db.query(`select p.id from pitches p join venues v on v.id = p.venue_id where v.name = 'Demo Park'`)).rows[0].id;

let ph = 10;
const book = (pitch, start, mins, name = "Арман", phone = `+7 701 111 22 ${ph++}`) =>
  db.query(`select * from book($1, $2, $3, $4, $5, 10, 'venue')`, [pitch, start, mins, name, phone]);

const b1 = (await book(olzha, at(weekday, 12), 90, "Арман", "+7 701 111 22 33")).rows[0];
ok(b1 && /^FT-\d{6}$/.test(b1.booking_code), "booking returns a code", b1 && b1.booking_code);
ok(b1.amount === 10500, "price 1.5 h weekday day rate = 10 500", String(b1.amount));
const b2 = (await book(olzha, at(weekday, 18), 60)).rows[0];
ok(b2.amount === 10000, "evening hour is prime = 10 000", String(b2.amount));
const b3 = (await book(olzha, at(weekday, 9.5), 60)).rows[0];
ok(b3.amount === 6000, "09:30-10:30 = half morning + half day = 6 000", String(b3.amount));

ok((await err(`select * from book($1,$2,60,'X','+77011112233',10,'venue')`, [olzha, at(weekday, 13)]))?.includes("slot_taken"), "overlapping booking refused");
ok((await err(`select * from book($1,$2,60,'X','+77011112233',10,'venue')`, [olzha, at(-1, 13)]))?.includes("in_past"), "past time refused");
ok((await err(`select * from book($1,$2,45,'X','+77011112233',10,'venue')`, [olzha, at(weekday, 15)]))?.includes("bad_duration"), "45 minutes refused");
ok((await err(`select * from book($1,$2,60,'X','+77011112233',10,'venue')`, [olzha, at(weekday, 15.25)]))?.includes("bad_start"), "start at :15 refused");
ok((await err(`select * from book($1,$2,60,'X','+77011112233',10,'venue')`, [turan, at(weekday, 23)]))?.includes("closed"), "Туран closed at 23:00");
ok((await err(`select * from book($1,$2,60,'X','+77011112233',10,'venue')`, [turan, at(weekday, 8)]))?.includes("closed"), "Туран closed at 08:00");
ok((await book(olzha, at(weekday, 3), 60)).rows[0].amount === 5000, "24h Олжа bookable at 03:00");
ok((await err(`select * from book($1,$2,60,'','12',10,'venue')`, [olzha, at(weekday, 16)]))?.includes("bad_contact"), "missing name/phone refused");
ok((await err(`select * from book($1,$2,60,'X','+77011112233',10,'venue')`, [olzha, at(40, 16)]))?.includes("bad_start"), "more than 30 days ahead refused");

const direct = await err(`select count(*) from bookings`);
ok(direct && direct.includes("permission denied"), "anon cannot read the bookings table (names/phones private)");
ok(!!(await err(`insert into bookings (pitch_id, starts_at, ends_at) values ($1, $2, $3)`, [olzha, at(weekday, 20), at(weekday, 21)])), "anon cannot insert bookings directly");
const busy = await db.query(`select * from public_busy($1, $2)`, [at(0, 0), at(14, 0)]);
ok(busy.rows.length >= 4 && !("customer_phone" in busy.rows[0]), "public_busy shows taken times only", String(busy.rows.length));

const lk = await db.query(`select * from lookup_booking($1, $2)`, [b1.booking_code.toLowerCase(), "8 (701) 111-22-33"]);
ok(lk.rows.length === 1 && lk.rows[0].total === 10500, "lookup by code + phone in another format");
ok((await db.query(`select * from lookup_booking($1, $2)`, [b1.booking_code, "+7 702 000 00 00"])).rows.length === 0, "lookup with wrong phone finds nothing");
ok((await db.query(`select cancel_booking($1, $2) c`, [b1.booking_code, "+77011112233"])).rows[0].c === true, "player cancels >6 h ahead");
ok((await book(olzha, at(weekday, 12), 60)).rows.length === 1, "cancelled time can be booked again");

// anti-spam: 3 upcoming online bookings per phone
for (const h of [6, 7, 8]) await book(turan, at(weekday + 1, h + 3), 60, "Спам", "+7 777 000 00 01");
ok((await err(`select * from book($1,$2,60,'Спам','8 777 000 00 01',10,'venue')`, [turan, at(weekday + 1, 15)]))?.includes("too_many"), "4th upcoming booking on one phone refused");

// booking soon (within 6 h) cannot be cancelled by the player
const nowL = new Date(Date.now() + 5 * 3600e3), soonH = nowL.getUTCHours() + 1 + (nowL.getUTCMinutes() >= 30 ? 1 : 0.5);
if (soonH <= 23) { // a booking may not run past midnight
  const soon = (await book(olzha, at(0, soonH), 60)).rows[0];
  ok((await db.query(`select cancel_booking($1, $2) c`, [soon.booking_code, "+77011112233"])).rows[0].c === false, "player cannot cancel <6 h ahead");
}

// ---------- owners ----------
await asAdmin();
const owner = "11111111-1111-1111-1111-111111111111", stranger = "22222222-2222-2222-2222-222222222222";
await db.query(`insert into auth.users values ($1, 'owner@pole.kz'), ($2, 'other@x.kz')`, [owner, stranger]);
await db.query(`insert into venue_members (venue_id, user_id) select id, $1 from venues where name = 'Demo Arena'`, [owner]);

await asUser(owner);
const own = await db.query(`select customer_name, customer_phone from bookings`);
ok(own.rows.length > 0 && own.rows.every(r => r.customer_phone), "owner reads own venue bookings with phones", String(own.rows.length));
ok((await db.query(`update pitches set price_day = 8000 where id = $1 returning id`, [olzha])).rows.length === 1, "owner changes own prices");
ok((await db.query(`update pitches set price_day = 1 where id = $1 returning id`, [turan])).rows.length === 0, "owner cannot change another venue's prices");
const add = await db.query(`insert into bookings (pitch_id, starts_at, ends_at, customer_name, source) values ($1, $2, $3, 'По телефону', 'phone') returning code`, [olzha, at(weekday, 20), at(weekday, 21)]);
ok(add.rows.length === 1, "owner adds a phone booking");
ok((await err(`insert into bookings (pitch_id, starts_at, ends_at, source) values ($1, $2, $3, 'blocked')`, [olzha, at(weekday, 20.5), at(weekday, 21.5)]))?.length > 0, "owner booking overlapping another is refused");
ok(!!(await err(`insert into bookings (pitch_id, starts_at, ends_at, source) values ($1, $2, $3, 'phone')`, [turan, at(weekday, 20), at(weekday, 21)])), "owner cannot add bookings at another venue");

await asUser(stranger);
ok((await db.query(`select count(*)::int n from bookings`)).rows[0].n === 0, "unlinked account sees no bookings");
ok((await db.query(`select count(*)::int n from venue_members`)).rows[0].n === 0, "unlinked account sees no memberships");

await asAnon();
const priced = (await book(olzha, at(weekday, 14), 60)).rows[0];
ok(priced.amount === 8000, "new price used for the next booking", String(priced.amount));

// ---------- v3: every pitch bookable, Footy team manages all, bookings wait for confirmation ----------
await asAnon();
const pend = (await db.query(`select status from bookings where code = $1`, [priced.booking_code]).catch(() => ({ rows: [] }))).rows;
ok(pend.length === 0, "anon still cannot read bookings");
await asAdmin();
ok((await db.query(`select status from bookings where code = $1`, [priced.booking_code])).rows[0].status === "pending", "online booking starts as pending");
const founder = "33333333-3333-3333-3333-333333333333";
await db.query(`insert into auth.users values ($1, 'team@footy.kz')`, [founder]);
await db.query(`insert into platform_admins values ($1)`, [founder]);
// a catalogue venue: size, type and prices not known yet
const cv = (await db.query(`insert into venues (name, district, address, phone, active, status) values ('Каталог Поле', 'Auezov', '{"ru":"ул. Тест, 1"}', '+7 701 000 11 22', true, 'live') returning id`)).rows[0].id;
const cp = (await db.query(`insert into pitches (venue_id, name, open_hour, close_hour, price_morning, price_day, price_prime) values ($1, 'Поле 1', 8, 24, 0, 0, 0) returning id, format, indoor`, [cv])).rows[0];
ok(cp.format === null && cp.indoor === null, "pitch size and type may be unknown");
await asAnon();
const cb = (await db.query(`select * from book($1,$2,60,'Игрок','+7 701 555 00 01',10,'venue')`, [cp.id, at(weekday, 19)])).rows[0];
ok(cb && cb.amount === 0, "pitch with no prices is bookable online (price on request)", cb && String(cb.amount));
ok((await db.query(`select status from lookup_booking($1, $2)`, [cb.booking_code, "+77015550001"])).rows[0].status === "pending", "player sees the booking as pending");
await asUser(owner);
ok((await db.query(`select count(*)::int n from bookings b join pitches p on p.id = b.pitch_id where p.venue_id = $1`, [cv])).rows[0].n === 0, "owner of another venue cannot see it");
await asUser(founder);
ok((await db.query(`select count(*)::int n from venues`)).rows[0].n >= 5, "Footy team sees every venue");
ok((await db.query(`update bookings set status = 'confirmed' where pitch_id = $1 returning id`, [cp.id])).rows.length === 1, "Footy team confirms a booking at any venue");
ok((await db.query(`update pitches set format = 7, indoor = true, price_day = 9000 where id = $1 returning id`, [cp.id])).rows.length === 1, "Footy team sets size, type and price at any venue");
await asAnon();
ok((await db.query(`select status from lookup_booking($1, $2)`, [cb.booking_code, "+77015550001"])).rows[0].status === "confirmed", "player sees the booking confirmed");
ok((await db.query(`select cancel_booking($1, $2) c`, [cb.booking_code, "+77015550001"])).rows[0].c === true, "player can cancel a confirmed booking >6 h ahead");
const pb = (await db.query(`select * from book($1,$2,60,'Игрок','+7 701 555 00 02',10,'venue')`, [cp.id, at(weekday, 20)])).rows[0];
ok((await db.query(`select cancel_booking($1, $2) c`, [pb.booking_code, "+77015550002"])).rows[0].c === true, "player can cancel a pending booking");
await asUser(owner);
ok(!!(await err(`select add_pitch($1, 5, false)`, [cv])), "owner cannot add pitches to someone else's venue");
ok(!!(await db.query(`select add_pitch(v.id, null, null) id from venues v where v.name = 'Demo Arena'`)).rows[0].id, "owner adds a pitch with size not set");
ok(!!(await err(`select create_venue('x','Auezov','','+77010001122','',null,null,null,1,5,false,8,23,0,0,0)`)), "self-registration is gone");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
