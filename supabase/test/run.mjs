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
  -- stand-ins for Supabase's pg_net and Vault: requests are recorded, never sent
  create schema net;
  create table net.calls (id bigserial primary key, method text, url text, body jsonb, params jsonb);
  create table net._http_response (id bigint primary key, status_code int, content text);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ insert into net.calls (method, url, body) values ('POST', url, body) returning id $$;
  create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ insert into net.calls (method, url, params) values ('GET', url, params) returning id $$;
  create schema vault;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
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
if (soonH < 24) {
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

// ---------- v2: owner signup with approval ----------
await asAdmin();
const founder = "33333333-3333-3333-3333-333333333333", newOwner = "44444444-4444-4444-4444-444444444444";
await db.query(`insert into auth.users values ($1, 'team@footy.kz'), ($2, 'new@arena.kz')`, [founder, newOwner]);
await db.query(`insert into platform_admins values ($1)`, [founder]);
await asUser(newOwner);
const nv = (await db.query(`select create_venue('Новая Арена','Auezov','ул. Тестовая 1','+7 701 000 11 22','8 701 000 11 22',43.2,76.9,null,2,7,true,8,23,6000,9000,14000) id`)).rows[0].id;
ok(!!nv, "owner registers a venue with 2 pitches");
ok((await db.query(`select count(*)::int n from pitches where venue_id = $1`, [nv])).rows[0].n === 2, "both pitches created and visible to the owner");
await db.query(`update venues set active = true, status = 'live', phone = '+7 701 999 99 99' where id = $1`, [nv]);
const after = (await db.query(`select active, status, phone from venues where id = $1`, [nv])).rows[0];
ok(after.active === false && after.status === "pending" && after.phone === "+7 701 999 99 99", "owner edits contacts but cannot publish own venue");
ok(!!(await err(`select set_venue_status($1, 'live')`, [nv])), "owner cannot approve their own venue");
ok((await db.query(`select count(*)::int n from admin_venues()`)).rows[0].n === 0, "non-team user sees no venue applications");
const np = (await db.query(`select id from pitches where venue_id = $1 order by id limit 1`, [nv])).rows[0].id;
await asAnon();
ok((await db.query(`select count(*)::int n from venues where id = $1`, [nv])).rows[0].n === 0, "pending venue hidden from players");
ok((await err(`select * from book($1,$2,60,'X','+77015550000',10,'venue')`, [np, at(weekday, 12)]))?.includes("pitch_not_found"), "pending venue cannot be booked online");
await asUser(founder);
const apps = (await db.query(`select * from admin_venues() where status = 'pending'`)).rows;
ok(apps.length === 1 && apps[0].owner_email === "new@arena.kz" && Number(apps[0].pitch_count) === 2, "team sees the application with owner email");
ok((await db.query(`select set_venue_status($1, 'live') ok`, [nv])).rows[0].ok === true, "team approves the venue");
await asAnon();
ok((await db.query(`select * from book($1,$2,60,'Игрок','+7 701 555 00 01',14,'venue')`, [np, at(weekday, 19)])).rows[0].amount === 14000, "approved venue takes online bookings at its prices");
await asUser(newOwner);
ok(!!(await db.query(`select add_pitch($1, 5, false) id`, [nv])).rows[0].id, "owner adds a third pitch");
ok(!!(await err(`select add_pitch($1, 5, false)`, [1])), "owner cannot add pitches to someone else's venue");

// ---------- v2: pickup games ----------
await asAnon();
const g = (await db.query(`select * from create_game('Новая Арена, поле 1','Auezov',43.2,76.9,$1,$2,90,7,14,2500,'mid','Берите тёмную форму','Ерлан Б','+7 702 100 00 01')`, [nv, at(weekday, 20)])).rows[0];
ok(g && g.game_id && g.game_secret, "organizer opens a game");
const pub = (await db.query(`select * from public_games($1, $2)`, [at(0, 0), at(14, 0)])).rows;
ok(pub.length === 1 && Number(pub[0].joined) === 1 && pub[0].org_name === "Ерлан" && !("org_phone" in pub[0]) && !("secret" in pub[0]), "public list: 1 player, first name only, no secret");
const j1 = (await db.query(`select join_game($1, 'Дамир К', '8 702 200 00 02') s`, [g.game_id])).rows[0].s;
ok(!!j1, "player joins");
ok((await err(`select join_game($1, 'Дамир', '+7 702 200 00 02')`, [g.game_id]))?.includes("already_joined"), "same phone cannot join twice");
for (let i = 3; i <= 14; i++) await db.query(`select join_game($1, 'P${i}', '+7 702 300 00 ${10 + i}')`, [g.game_id]);
const late = (await db.query(`select join_game($1, 'Late Comer', '+7 702 400 00 99') s`, [g.game_id])).rows[0].s;
ok(!!late, "15th player goes on the waitlist (game of 14 is full)");
const pub2 = (await db.query(`select joined, names from public_games($1, $2)`, [at(0, 0), at(14, 0)])).rows[0];
ok(Number(pub2.joined) === 14 && pub2.names[1] === "Дамир", "count and names update");
{ const st = (await db.query(`select * from my_status(array[$1, $2]::uuid[])`, [late, g.game_secret])).rows;
  const p = st.find(r => r.role === "player"), o = st.find(r => r.role === "org");
  ok(p && p.waiting === true && p.pos === 1 && o && o.game_id === g.game_id && /^[0-9a-f]{16}$/.test(o.tg_code) && o.tg === false, "my_status: waitlist #1, organizer's game and Telegram code"); }
const pubW = (await db.query(`select joined, waiting from public_games($1, $2)`, [at(0, 0), at(14, 0)])).rows[0];
ok(Number(pubW.joined) === 14 && Number(pubW.waiting) === 1, "public list counts squad and waitlist apart");
ok((await db.query(`select leave_game($1) ok`, [j1])).rows[0].ok === true, "player leaves with their secret");
ok((await db.query(`select waiting from my_status(array[$1]::uuid[])`, [late])).rows[0].waiting === false, "first on the waitlist moves into the squad");
ok((await db.query(`select leave_game($1) ok`, [g.player_secret])).rows[0].ok === false, "organizer cannot leave (must cancel)");
ok((await db.query(`select count(*)::int n from game_roster($1)`, [g.game_secret])).rows[0].n === 14, "organizer sees roster with phones");
ok((await db.query(`select count(*)::int n from game_roster($1)`, [j1])).rows[0].n === 0, "a player secret does not open the roster");
ok(!!(await err(`select count(*) from game_players`)), "anon cannot read players table directly");
{ const e = await err(`select * from create_game('Поле X',null,null,null,null,$1,60,5,10,0,'any','','A','+7 702 100 00 01')`, [at(-1, 20)]); ok(e?.includes("in_past"), "game in the past refused", e); }
for (const h of [10, 11]) await db.query(`select * from create_game('Поле',null,null,null,null,$1,60,5,10,0,'any','','Ерлан','+7 702 100 00 01')`, [at(weekday, h)]);
ok((await err(`select * from create_game('Поле',null,null,null,null,$1,60,5,10,0,'any','','Ерлан','+7 702 100 00 01')`, [at(weekday, 12)]))?.includes("too_many"), "4th open game per organizer refused");
ok((await db.query(`select cancel_game($1) ok`, [g.game_secret])).rows[0].ok === true, "organizer cancels the game");
ok((await err(`select join_game($1, 'Z', '+7 702 500 00 01')`, [g.game_id]))?.includes("game_not_found"), "cannot join a cancelled game");

// ---------- v3: Telegram + weekly games ----------
await asAnon();
ok(!!(await err(`select tg_send('1', 'spam')`)), "site cannot send Telegram messages");
ok(!!(await err(`select count(*) from tg_users`)), "site cannot read Telegram links");
ok(!!(await err(`select footy_tick()`)), "site cannot run the background job");
await asAdmin();
ok((await db.query(`select count(*)::int n from net.calls`)).rows[0].n === 0, "no token: nothing is sent");
await db.exec(`insert into vault.decrypted_secrets values ('tg_token', '123:TEST'); update tg_config set channel = '@footy_test', bot = 'FootyTestBot';`);
await asAnon();
const wg = (await db.query(`select * from create_game('Арена <Тест>','Bostandyk',null,null,null,$1,90,5,4,2000,'any','','Асель','+7 705 000 00 01', true)`, [at(weekday, 21)])).rows[0];
await asAdmin();
const post = (await db.query(`select * from net.calls where method = 'POST' order by id desc limit 1`)).rows[0];
ok(post && post.url === "https://api.telegram.org/bot123:TEST/sendMessage" && post.body.chat_id === "@footy_test" && post.body.text.includes("каждую неделю")
   && post.body.text.includes("Арена &lt;Тест&gt;") && post.body.reply_markup.inline_keyboard[0][0].url.endsWith("#game=" + wg.game_id), "new game is posted to the channel", post && post.body.text.replace(/\n/g, " | "));
// organizer links Telegram through the bot
const code = (await db.query(`select tg_code from my_status(array[$1]::uuid[])`, [wg.game_secret])).rows[0].tg_code;
await db.query(`select footy_tick()`);
const get1 = (await db.query(`select * from net.calls where method = 'GET' order by id desc limit 1`)).rows[0];
ok(get1 && get1.url.endsWith("/getUpdates") && get1.params.offset === "0", "tick asks Telegram for new messages");
await db.query(`insert into net._http_response values ($1, 200, $2)`, [get1.id, JSON.stringify({ ok: true, result: [
  { update_id: 500, message: { chat: { id: 4242, type: "private" }, text: "/start " + code } },
  { update_id: 501, message: { chat: { id: -100, type: "group" }, text: "/start " + code } }] })]);
await db.query(`select footy_tick()`);
ok((await db.query(`select chat::text from tg_users where phone10 = '7050000001'`)).rows[0]?.chat === "4242", "/start <code> links the organizer's phone to their chat");
ok((await db.query(`select params from net.calls where method = 'GET' order by id desc limit 1`)).rows[0].params.offset === "502", "next poll skips handled messages");
const sent = async () => (await db.query(`select body from net.calls where method = 'POST' order by id desc limit 1`)).rows[0].body;
ok((await sent()).chat_id === "4242" && (await sent()).text.includes("включены"), "bot confirms the link");
await asAnon();
const wp = [];
for (let i = 1; i <= 4; i++) wp.push((await db.query(`select join_game($1, $2, $3) s`, [wg.game_id, "Игрок" + i, "+7 705 100 00 0" + i])).rows[0].s);
await asAdmin();
{ const b = await sent(); ok(b.chat_id === "4242" && b.text.startsWith("⏳ Игрок4 в листе ожидания"), "organizer is told about joins and the waitlist", b.text.split("\n")[0]); }
ok((await db.query(`select (select linked from (select tg from my_status(array[$1]::uuid[])) x(linked))`, [wg.game_secret])).rows[0].linked === true, "my_status shows Telegram linked");
// the waitlisted player links too, then someone leaves
const c4 = (await db.query(`select tg_code from my_status(array[$1]::uuid[])`, [wp[3]])).rows[0].tg_code;
await db.query(`select footy_tg_handle(777, $1)`, ["/start " + c4]);
await asAnon(); await db.query(`select leave_game($1)`, [wp[0]]); await asAdmin();
{ const m = (await db.query(`select body from net.calls where method = 'POST' order by id desc limit 2`)).rows.map(r => r.body);
  ok(m.some(b => b.chat_id === "777" && b.text.startsWith("✅ Освободилось место")), "promoted player gets a Telegram message");
  ok(m.some(b => b.chat_id === "4242" && b.text.includes("Из очереди в состав: Игрок4")), "organizer is told who moved up"); }
// weekly: once the game has started, next week's game opens
await db.query(`update games set starts_at = now() - interval '10 minutes', created_at = now() - interval '2 days' where id = $1`, [wg.game_id]);
await db.query(`select footy_tick()`);
{ const nw = (await db.query(`select * from games where secret = $1 order by starts_at`, [wg.game_secret])).rows;
  ok(nw.length === 2 && nw[1].weekly && nw[1].series === wg.game_id && new Date(nw[1].starts_at) - new Date(nw[0].starts_at) === 7 * 864e5, "weekly game reopens 7 days later");
  const pl = (await db.query(`select count(*)::int n from game_players where game_id = $1`, [nw[1].id])).rows[0].n;
  ok(pl === 1, "new week starts with just the organizer");
  ok((await db.query(`select count(*)::int n from net.calls where method = 'POST' and body->>'chat_id' = '777' and body->>'text' like '🔁%'`)).rows[0].n === 1, "last week's linked players are invited");
  await db.query(`select footy_tick()`);
  ok((await db.query(`select count(*)::int n from games where secret = $1`, [wg.game_secret])).rows[0].n === 2, "no double roll");
  await asAnon();
  const st = (await db.query(`select game_id from my_status(array[$1]::uuid[])`, [wg.game_secret])).rows[0];
  ok(st.game_id === nw[1].id, "organizer's link follows to the new week");
  ok((await db.query(`select count(*)::int n from game_roster($1)`, [wg.game_secret])).rows[0].n === 1, "roster shows the new week");
  ok((await db.query(`select cancel_game($1) ok`, [wg.game_secret])).rows[0].ok === true, "organizer cancels the series");
  await asAdmin();
  ok((await db.query(`select count(*)::int n from games where secret = $1 and weekly`, [wg.game_secret])).rows[0].n === 0, "cancel stops the weekly series"); }
// reminder 3 h before
await asAnon();
const rg = (await db.query(`select * from create_game('Поле Р',null,null,null,null,$1,60,5,10,0,'any','','Асель','+7 705 000 00 01')`, [at(weekday, 22)])).rows[0];
await asAdmin();
await db.query(`update games set starts_at = now() + interval '2 hours', created_at = now() - interval '1 day' where id = $1`, [rg.game_id]);
await db.query(`select footy_tick()`);
ok((await db.query(`select count(*)::int n from net.calls where method = 'POST' and body->>'chat_id' = '4242' and body->>'text' like '⏰%'`)).rows[0].n === 1, "reminder sent 3 h before");
await db.query(`select footy_tick()`);
ok((await db.query(`select count(*)::int n from net.calls where method = 'POST' and body->>'text' like '⏰%'`)).rows[0].n === 1, "reminder sent once");
await db.query(`select footy_tg_handle(4242, '/stop')`);
ok((await db.query(`select count(*)::int n from tg_users where chat = 4242`)).rows[0].n === 0, "/stop unlinks");
await db.exec(`update vault.decrypted_secrets set decrypted_secret = ''`);
await asAnon();
ok(!!(await db.query(`select join_game($1, 'Без бота', '+7 705 900 00 01') s`, [rg.game_id])).rows[0].s, "joining works with Telegram off");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
