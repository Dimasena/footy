-- Footy database for Supabase (Postgres).
-- Run this whole file once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Then run seed.sql for sample venues, and link owners as shown at the end of this file.
-- All local times are Almaty time, UTC+5.

create extension if not exists btree_gist;

-- ---------- tables ----------
create table if not exists public.venues (
  id          bigint generated always as identity primary key,
  name        text not null,
  district    text not null,                       -- key such as 'Bostandyk' (translated in the site)
  address     jsonb not null default '{}'::jsonb,  -- {"kz": "...", "ru": "...", "en": "..."}
  amenities   text[] not null default '{}',        -- keys: ch sh bi pk fl cf gr st ht bh
  rating      numeric(2,1),
  phone       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.pitches (
  id             bigint generated always as identity primary key,
  venue_id       bigint not null references public.venues on delete cascade,
  name           text not null default 'Поле 1',
  format         smallint not null check (format in (5, 7, 11)),
  indoor         boolean not null default false,
  open_hour      smallint not null default 7  check (open_hour between 0 and 23),
  close_hour     smallint not null default 24 check (close_hour between 1 and 24),
  price_morning  integer not null check (price_morning >= 0),  -- before 10:00 on weekdays, per hour
  price_day      integer not null check (price_day >= 0),      -- 10:00-18:00 on weekdays
  price_prime    integer not null check (price_prime >= 0),    -- after 18:00 and all weekend
  active         boolean not null default true,
  check (close_hour > open_hour)
);

-- Which logged-in users manage which venue
create table if not exists public.venue_members (
  venue_id  bigint not null references public.venues on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  role      text not null default 'owner' check (role in ('owner', 'staff')),
  primary key (venue_id, user_id)
);

create table if not exists public.bookings (
  id              uuid primary key default gen_random_uuid(),
  pitch_id        bigint not null references public.pitches on delete cascade,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  code            text not null unique default ('FT-' || (100000 + floor(random() * 899999))::int),
  customer_name   text not null default '',
  customer_phone  text not null default '',
  players         smallint not null default 10 check (players between 1 and 40),
  total           integer not null default 0 check (total >= 0),
  payment         text not null default 'venue' check (payment in ('venue', 'kaspi', 'card')),
  status          text not null default 'confirmed' check (status in ('confirmed', 'completed', 'no_show', 'cancelled')),
  source          text not null default 'app' check (source in ('app', 'phone', 'walkin', 'blocked')),
  note            text not null default '',
  created_at      timestamptz not null default now(),
  check (ends_at > starts_at),
  -- The database itself refuses two live bookings that overlap on one pitch.
  constraint no_double_booking exclude using gist (pitch_id with =, tstzrange(starts_at, ends_at) with &&) where (status <> 'cancelled')
);

-- Columns added after the first version (safe to run again on an existing database)
alter table public.venues add column if not exists whatsapp text;   -- digits only, e.g. 77008002230
alter table public.venues add column if not exists map_url  text;   -- 2GIS link
alter table public.venues add column if not exists lat numeric(9,6);  -- map position
alter table public.venues add column if not exists lon numeric(9,6);

create index if not exists bookings_pitch_time on public.bookings (pitch_id, starts_at);
create index if not exists pitches_venue on public.pitches (venue_id);

-- ---------- helpers ----------
create or replace function public.is_member(p_venue bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from venue_members where venue_id = p_venue and user_id = auth.uid());
$$;

create or replace function public.pitch_member(p_pitch bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pitches p join venue_members m on m.venue_id = p.venue_id
                 where p.id = p_pitch and m.user_id = auth.uid());
$$;

-- Price of the half hour starting at t (per-hour price / 2). Same rule as POLE.rate in js/common.js.
create or replace function public.slot_price(p public.pitches, t timestamptz) returns integer
language sql stable as $$
  select case
    when extract(hour from l) >= 18 or extract(isodow from l) in (6, 7) then p.price_prime
    when extract(hour from l) < 10 then p.price_morning
    else p.price_day end / 2
  from (select (t at time zone 'UTC') + interval '5 hours' as l) x;
$$;

-- ---------- row level security ----------
alter table public.venues enable row level security;
alter table public.pitches enable row level security;
alter table public.venue_members enable row level security;
alter table public.bookings enable row level security;

drop policy if exists venues_read on public.venues;
create policy venues_read on public.venues for select using (active or public.is_member(id));
drop policy if exists venues_edit on public.venues;
create policy venues_edit on public.venues for update using (public.is_member(id)) with check (public.is_member(id));

drop policy if exists pitches_read on public.pitches;
create policy pitches_read on public.pitches for select using (active or public.is_member(venue_id));
drop policy if exists pitches_edit on public.pitches;
create policy pitches_edit on public.pitches for update using (public.is_member(venue_id)) with check (public.is_member(venue_id));

drop policy if exists members_read_own on public.venue_members;
create policy members_read_own on public.venue_members for select using (user_id = auth.uid());

-- Players never read the bookings table directly (it holds names and phones).
-- They use public_busy(), book(), lookup_booking() and cancel_booking() below.
drop policy if exists bookings_owner_read on public.bookings;
create policy bookings_owner_read on public.bookings for select using (public.pitch_member(pitch_id));
drop policy if exists bookings_owner_insert on public.bookings;
create policy bookings_owner_insert on public.bookings for insert with check (public.pitch_member(pitch_id));
drop policy if exists bookings_owner_update on public.bookings;
create policy bookings_owner_update on public.bookings for update using (public.pitch_member(pitch_id)) with check (public.pitch_member(pitch_id));

-- Table access for the site's API keys. Row level security above still decides which rows each person sees.
-- (Written out so it works even if "Grant API access to new tables automatically" was off when the project was made.)
grant usage on schema public to anon, authenticated;
grant select on public.venues, public.pitches to anon, authenticated;
grant update on public.venues, public.pitches to authenticated;
grant select on public.venue_members to authenticated;
grant select, insert, update on public.bookings to authenticated;

-- ---------- functions the customer site calls ----------

-- Taken time ranges, without any personal data
create or replace function public.public_busy(p_from timestamptz, p_to timestamptz)
returns table (pitch_id bigint, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.pitch_id, b.starts_at, b.ends_at
  from bookings b
  where b.status <> 'cancelled' and b.starts_at < p_to and b.ends_at > p_from
    and p_to - p_from <= interval '16 days';
$$;

-- Make a booking. The price is worked out here, never trusted from the browser.
create or replace function public.book(p_pitch bigint, p_start timestamptz, p_minutes integer,
  p_name text, p_phone text, p_players integer, p_payment text)
returns table (booking_code text, amount integer)
language plpgsql security definer set search_path = public as $$
declare
  pt pitches;
  v_total integer := 0;
  t timestamptz;
  lh numeric;
  v_code text;
begin
  select p.* into pt from pitches p join venues v on v.id = p.venue_id where p.id = p_pitch and p.active and v.active;
  if not found then raise exception 'pitch_not_found'; end if;
  if p_minutes not in (60, 90, 120) then raise exception 'bad_duration'; end if;
  if p_start < now() then raise exception 'in_past'; end if;
  if p_start > now() + interval '30 days' then raise exception 'bad_start'; end if;
  if extract(second from p_start) <> 0 or extract(minute from p_start)::int % 30 <> 0 then raise exception 'bad_start'; end if;
  lh := extract(hour from (p_start at time zone 'UTC') + interval '5 hours') + extract(minute from p_start) / 60.0;
  if lh < pt.open_hour or lh + p_minutes / 60.0 > pt.close_hour then raise exception 'closed'; end if;
  if length(trim(coalesce(p_name, ''))) = 0 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 10 then
    raise exception 'bad_contact';
  end if;
  if p_payment not in ('venue', 'kaspi', 'card') then raise exception 'bad_payment'; end if;
  -- Anti-spam: at most 3 upcoming online bookings per phone number
  if (select count(*) from bookings b
      where b.source = 'app' and b.status = 'confirmed' and b.ends_at > now()
        and right(regexp_replace(b.customer_phone, '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)) >= 3 then
    raise exception 'too_many';
  end if;

  t := p_start;
  while t < p_start + make_interval(mins => p_minutes) loop
    v_total := v_total + slot_price(pt, t);
    t := t + interval '30 minutes';
  end loop;

  begin
    insert into bookings (pitch_id, starts_at, ends_at, customer_name, customer_phone, players, total, payment, source)
    values (p_pitch, p_start, p_start + make_interval(mins => p_minutes), left(trim(p_name), 80), left(trim(p_phone), 30),
            greatest(1, least(coalesce(p_players, 10), 40)), v_total, p_payment, 'app')
    returning bookings.code into v_code;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  return query select v_code, v_total;
end;
$$;

-- A player looks up their own booking with its code and phone number.
-- Phones match on their last 10 digits, so 8 701... and +7 701... are the same number.
create or replace function public.lookup_booking(p_code text, p_phone text)
returns table (code text, pitch_id bigint, starts_at timestamptz, ends_at timestamptz, players smallint,
               total integer, payment text, status text)
language sql stable security definer set search_path = public as $$
  select b.code, b.pitch_id, b.starts_at, b.ends_at, b.players, b.total, b.payment, b.status
  from bookings b
  where b.code = upper(trim(p_code))
    and right(regexp_replace(b.customer_phone, '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
$$;

-- Free cancellation up to 6 hours before kickoff
create or replace function public.cancel_booking(p_code text, p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update bookings b set status = 'cancelled'
  where b.code = upper(trim(p_code))
    and right(regexp_replace(b.customer_phone, '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
    and b.status = 'confirmed'
    and b.starts_at > now() + interval '6 hours';
  return found;
end;
$$;

revoke all on function public.book(bigint, timestamptz, integer, text, text, integer, text) from public;
grant execute on function public.book(bigint, timestamptz, integer, text, text, integer, text) to anon, authenticated;
grant execute on function public.public_busy(timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.lookup_booking(text, text) to anon, authenticated;
grant execute on function public.cancel_booking(text, text) to anon, authenticated;


-- ======================================================================
-- v2: Footy marketplace — owner signup with approval, pickup games
-- ======================================================================
alter table public.bookings alter column code set default ('FT-' || (100000 + floor(random() * 899999))::int);
alter table public.venues add column if not exists status text not null default 'live';
alter table public.venues drop constraint if exists venues_status_check;
alter table public.venues add constraint venues_status_check check (status in ('pending', 'live', 'rejected'));
alter table public.venues add column if not exists gis_id text;
alter table public.venues add column if not exists created_by uuid;

-- People who approve new venues (the Footy team)
create table if not exists public.platform_admins (user_id uuid primary key references auth.users on delete cascade);
alter table public.platform_admins enable row level security;
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;
grant execute on function public.is_platform_admin() to authenticated;

-- Owners may edit their venue, but only the Footy team can publish it, hide it or change its rating
create or replace function public.venues_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_platform_admin() then
    new.active := old.active; new.status := old.status; new.rating := old.rating; new.created_by := old.created_by;
  end if;
  return new;
end;
$$;
drop trigger if exists venues_guard on public.venues;
create trigger venues_guard before update on public.venues for each row execute function public.venues_guard();

-- An owner registers a venue. It stays hidden from players until the Footy team approves it.
create or replace function public.create_venue(p_name text, p_district text, p_address text, p_phone text, p_whatsapp text,
  p_lat numeric, p_lon numeric, p_gis text, p_count integer, p_format integer, p_indoor boolean,
  p_open integer, p_close integer, p_morning integer, p_day integer, p_prime integer)
returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; i integer;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from venues where created_by = auth.uid()) >= 5 then raise exception 'too_many'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 10 then raise exception 'bad_contact'; end if;
  if p_count not between 1 and 10 or p_format not in (5, 7, 11) or p_open not between 0 and 23 or p_close not between 1 and 24 or p_close <= p_open then raise exception 'bad_input'; end if;
  insert into venues (name, district, address, phone, whatsapp, lat, lon, gis_id, amenities, active, status, created_by)
  values (left(trim(p_name), 80), coalesce(nullif(p_district, ''), 'Almaly'), jsonb_build_object('ru', left(trim(coalesce(p_address, '')), 160)),
          left(trim(p_phone), 30), nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), ''), p_lat, p_lon, nullif(p_gis, ''), '{}', false, 'pending', auth.uid())
  returning id into v_id;
  insert into venue_members (venue_id, user_id, role) values (v_id, auth.uid(), 'owner');
  for i in 1..p_count loop
    insert into pitches (venue_id, name, format, indoor, open_hour, close_hour, price_morning, price_day, price_prime)
    values (v_id, 'Поле ' || i, p_format, p_indoor, p_open, p_close, greatest(p_morning, 0), greatest(p_day, 0), greatest(p_prime, 0));
  end loop;
  return v_id;
end;
$$;
grant execute on function public.create_venue(text, text, text, text, text, numeric, numeric, text, integer, integer, boolean, integer, integer, integer, integer, integer) to authenticated;

-- Venues waiting for approval, with the owner's email (Footy team only)
create or replace function public.admin_venues()
returns table (id bigint, name text, district text, address jsonb, phone text, whatsapp text, status text, active boolean,
               created_at timestamptz, owner_email text, pitch_count bigint)
language sql stable security definer set search_path = public as $$
  select v.id, v.name, v.district, v.address, v.phone, v.whatsapp, v.status, v.active, v.created_at,
         (select u.email::text from auth.users u where u.id = v.created_by),
         (select count(*) from pitches p where p.venue_id = v.id)
  from venues v where is_platform_admin() order by (v.status = 'pending') desc, v.created_at desc;
$$;
grant execute on function public.admin_venues() to authenticated;

create or replace function public.set_venue_status(p_venue bigint, p_status text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('pending', 'live', 'rejected') then raise exception 'bad_input'; end if;
  update venues set status = p_status, active = (p_status = 'live') where id = p_venue;
  return found;
end;
$$;
grant execute on function public.set_venue_status(bigint, text) to authenticated;

-- An owner adds one more pitch, copying the prices and hours of their first one
create or replace function public.add_pitch(p_venue bigint, p_format integer, p_indoor boolean) returns bigint
language plpgsql security definer set search_path = public as $$
declare f pitches; v_id bigint; n integer;
begin
  if not is_member(p_venue) then raise exception 'forbidden'; end if;
  if p_format not in (5, 7, 11) then raise exception 'bad_input'; end if;
  select count(*) into n from pitches where venue_id = p_venue;
  if n >= 12 then raise exception 'too_many'; end if;
  select * into f from pitches where venue_id = p_venue order by id limit 1;
  insert into pitches (venue_id, name, format, indoor, open_hour, close_hour, price_morning, price_day, price_prime)
  values (p_venue, 'Поле ' || (n + 1), p_format, p_indoor, coalesce(f.open_hour, 8), coalesce(f.close_hour, 24),
          coalesce(f.price_morning, 0), coalesce(f.price_day, 0), coalesce(f.price_prime, 0))
  returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.add_pitch(bigint, integer, boolean) to authenticated;
grant update (name) on public.pitches to authenticated;

-- ---------- pickup games: one person opens a game, others join and split the cost ----------
create table if not exists public.games (
  id         uuid primary key default gen_random_uuid(),
  secret     uuid not null default gen_random_uuid(),   -- only the organizer has it; lets them cancel (shared by every week of a weekly game)
  place      text not null,
  district   text,
  lat        numeric(9,6),
  lon        numeric(9,6),
  venue_id   bigint references public.venues on delete set null,
  starts_at  timestamptz not null,
  minutes    smallint not null default 60 check (minutes between 30 and 240),
  format     smallint not null check (format between 3 and 11),
  slots      smallint not null check (slots between 2 and 30),     -- players in total, organizer included
  price      integer not null default 0 check (price between 0 and 100000),  -- per player
  level      text not null default 'any' check (level in ('any', 'easy', 'mid', 'pro')),
  note       text not null default '',
  org_name   text not null,
  org_phone  text not null,
  status     text not null default 'open' check (status in ('open', 'cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists games_time on public.games (starts_at);
create table if not exists public.game_players (
  game_id    uuid not null references public.games on delete cascade,
  phone10    text not null,
  name       text not null,
  phone      text not null,
  secret     uuid not null default gen_random_uuid(),   -- lets this player leave
  created_at timestamptz not null default now(),
  primary key (game_id, phone10)
);
-- v3: waitlist, weekly games, Telegram codes
alter table public.game_players add column if not exists waiting boolean not null default false;   -- on the waitlist, not in the squad yet
alter table public.game_players add column if not exists tg_code text not null default substr(md5(random()::text || clock_timestamp()::text), 1, 16);
alter table public.games add column if not exists weekly   boolean not null default false;  -- a new game is opened for next week once this one starts
alter table public.games add column if not exists series   uuid;                            -- id of the first game of a weekly series
alter table public.games add column if not exists rolled   boolean not null default false;  -- next week's game already opened
alter table public.games add column if not exists reminded boolean not null default false;  -- Telegram reminder sent
alter table public.games add column if not exists tg_code  text not null default substr(md5(random()::text || clock_timestamp()::text), 1, 16);
create index if not exists games_secret on public.games (secret);
create index if not exists games_tg on public.games (tg_code);
create index if not exists game_players_secret on public.game_players (secret);
create index if not exists game_players_tg on public.game_players (tg_code);
alter table public.games enable row level security;         -- no policies: only the functions below touch these tables
alter table public.game_players enable row level security;

-- ---------- Telegram: game posts to a public channel + personal alerts from the bot ----------
-- Stays silent until the bot token is saved in Supabase Vault (see README):
--    select vault.create_secret('<token from @BotFather>', 'tg_token');
--    update public.tg_config set channel = '@your_channel', bot = 'YourBot';
do $$ begin create extension if not exists pg_net;  exception when others then raise notice 'pg_net not available: Telegram stays off'; end $$;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: no weekly games or Telegram polling'; end $$;
create table if not exists public.tg_config (
  id          boolean primary key default true check (id),
  channel     text,                                                   -- '@footy_almaty' or a numeric chat id; empty = no channel posts
  bot         text,                                                   -- bot username, without @
  site_url    text not null default 'https://dimasena.github.io/footy/',
  next_update bigint not null default 0,                              -- getUpdates offset
  pending_req bigint,                                                 -- pg_net request id of the last getUpdates
  pending_at  timestamptz
);
insert into public.tg_config (id) values (true) on conflict do nothing;
create table if not exists public.tg_users (                          -- phone -> Telegram chat, linked by the person via /start <code>
  phone10   text primary key,
  chat      bigint not null,
  linked_at timestamptz not null default now()
);
create table if not exists public.tg_log (id bigserial primary key, at timestamptz not null default now(), chat text, body text, req bigint);
alter table public.tg_config enable row level security;   -- no policies: never readable from the site
alter table public.tg_users  enable row level security;
alter table public.tg_log    enable row level security;

create or replace function public.tg_token() returns text
language plpgsql stable security definer set search_path = public as $$
declare t text;
begin
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''tg_token'' limit 1' into t;
  return nullif(trim(t), '');
exception when others then return null;
end;
$$;
create or replace function public.tg_esc(s text) returns text language sql immutable as
  $$ select replace(replace(replace(coalesce(s, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') $$;
create or replace function public.tg_chat(p_phone10 text) returns text language sql stable security definer set search_path = public as
  $$ select chat::text from tg_users where phone10 = p_phone10 $$;
create or replace function public.phone10(s text) returns text language sql immutable as
  $$ select right(regexp_replace(coalesce(s, ''), '\D', '', 'g'), 10) $$;

-- Never raises: a Telegram problem must not break joining or cancelling a game
create or replace function public.tg_send(p_chat text, p_text text, p_url text default null, p_btn text default null) returns void
language plpgsql security definer set search_path = public as $$
declare tok text; body jsonb; rid bigint;
begin
  if coalesce(p_chat, '') = '' or p_text is null then return; end if;
  tok := tg_token();
  body := jsonb_build_object('chat_id', p_chat, 'text', p_text, 'parse_mode', 'HTML', 'disable_web_page_preview', true);
  if p_url is not null then
    body := body || jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard',
      jsonb_build_array(jsonb_build_array(jsonb_build_object('text', coalesce(p_btn, 'Открыть'), 'url', p_url)))));
  end if;
  if tok is not null then
    execute 'select net.http_post(url := $1, body := $2, headers := ''{"Content-Type": "application/json"}''::jsonb)'
      into rid using 'https://api.telegram.org/bot' || tok || '/sendMessage', body;
  end if;
  insert into tg_log (chat, body, req) values (p_chat, p_text, rid);
exception when others then
  raise notice 'tg_send failed: %', sqlerrm;
end;
$$;

-- "Вт, 09.12 20:00–21:30 · 7×7" in Almaty time
create or replace function public.tg_when(p_start timestamptz, p_minutes integer) returns text language sql immutable as $$
  select (array['Вс','Пн','Вт','Ср','Чт','Пт','Сб'])[extract(dow from l)::int + 1] || ', ' || to_char(l, 'DD.MM HH24:MI') || '–' ||
         to_char(l + make_interval(mins => p_minutes), 'HH24:MI')
  from (select (p_start at time zone 'UTC') + interval '5 hours' as l) x
$$;
create or replace function public.tg_game(g public.games) returns text language sql stable set search_path = public as $$
  select '<b>' || tg_esc(g.place) || '</b>' || chr(10) || tg_when(g.starts_at, g.minutes) || ' · ' || g.format || '×' || g.format
$$;
create or replace function public.tg_url(g public.games) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select site_url from tg_config), 'https://dimasena.github.io/footy/') || '#game=' || g.id
$$;

-- Channel post for a new game
create or replace function public.tg_post_game(g public.games) returns void
language plpgsql security definer set search_path = public as $$
declare ch text; n int;
begin
  select channel into ch from tg_config;
  if coalesce(ch, '') = '' then return; end if;
  select count(*) into n from game_players where game_id = g.id and not waiting;
  perform tg_send(ch,
    '⚽ Новая игра' || case when g.weekly then ' · каждую неделю' else '' end || chr(10) || tg_game(g) || chr(10) ||
    case g.level when 'easy' then 'Новички' when 'mid' then 'Средний уровень' when 'pro' then 'Сильные' else 'Любой уровень' end || ' · ' ||
    case when g.price > 0 then replace(to_char(g.price, 'FM999,999'), ',', ' ') || ' ₸ с игрока' else 'бесплатно' end || chr(10) ||
    '👥 ' || n || ' из ' || g.slots || ', нужно ещё ' || (g.slots - n) ||
    case when g.note <> '' then chr(10) || '📝 ' || tg_esc(g.note) else '' end,
    tg_url(g), 'Записаться');
end;
$$;

drop function if exists public.public_games(timestamptz, timestamptz);   -- v3 added columns
create function public.public_games(p_from timestamptz, p_to timestamptz)
returns table (id uuid, place text, district text, lat numeric, lon numeric, venue_id bigint, starts_at timestamptz, minutes smallint,
               format smallint, slots smallint, price integer, level text, note text, org_name text, org_wa text,
               joined bigint, names text[], status text, waiting bigint, weekly boolean, series uuid)
language sql stable security definer set search_path = public as $$
  select g.id, g.place, g.district, g.lat, g.lon, g.venue_id, g.starts_at, g.minutes, g.format, g.slots, g.price, g.level, g.note,
         split_part(g.org_name, ' ', 1), regexp_replace(g.org_phone, '\D', '', 'g'),
         (select count(*) from game_players gp where gp.game_id = g.id and not gp.waiting),
         (select array_agg(split_part(gp.name, ' ', 1) order by gp.created_at) from game_players gp where gp.game_id = g.id and not gp.waiting),
         g.status,
         (select count(*) from game_players gp where gp.game_id = g.id and gp.waiting),
         g.weekly, coalesce(g.series, g.id)
  from games g
  where g.starts_at >= p_from and g.starts_at < p_to and p_to - p_from <= interval '32 days'
  order by g.starts_at;
$$;

drop function if exists public.create_game(text, text, numeric, numeric, bigint, timestamptz, integer, integer, integer, integer, text, text, text, text);
create or replace function public.create_game(p_place text, p_district text, p_lat numeric, p_lon numeric, p_venue bigint,
  p_start timestamptz, p_minutes integer, p_format integer, p_slots integer, p_price integer, p_level text, p_note text,
  p_name text, p_phone text, p_weekly boolean default false)
returns table (game_id uuid, game_secret uuid, player_secret uuid)
language plpgsql security definer set search_path = public as $$
declare g games; ps uuid; d text := phone10(p_phone);
begin
  if length(trim(coalesce(p_name, ''))) = 0 or length(d) < 10 then raise exception 'bad_contact'; end if;
  if length(trim(coalesce(p_place, ''))) < 2 then raise exception 'bad_place'; end if;
  if p_start < now() then raise exception 'in_past'; end if;
  if p_start > now() + interval '30 days' then raise exception 'bad_start'; end if;
  if (select count(*) from games x where x.status = 'open' and x.starts_at > now() and phone10(x.org_phone) = d) >= 3 then raise exception 'too_many'; end if;
  insert into games (place, district, lat, lon, venue_id, starts_at, minutes, format, slots, price, level, note, org_name, org_phone, weekly)
  values (left(trim(p_place), 120), p_district, p_lat, p_lon, p_venue, p_start, p_minutes, p_format, p_slots, p_price,
          coalesce(p_level, 'any'), left(coalesce(p_note, ''), 300), left(trim(p_name), 60), left(trim(p_phone), 30), coalesce(p_weekly, false))
  returning * into g;
  update games set series = g.id where id = g.id;
  insert into game_players (game_id, phone10, name, phone) values (g.id, d, g.org_name, g.org_phone) returning secret into ps;
  perform tg_post_game(g);
  return query select g.id, g.secret, ps;
end;
$$;

-- When the game is full the player goes on the waitlist (up to 10) and moves up automatically when someone leaves
create or replace function public.join_game(p_game uuid, p_name text, p_phone text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g games; s uuid; d text := phone10(p_phone); n int; w boolean := false;
begin
  if length(trim(coalesce(p_name, ''))) = 0 or length(d) < 10 then raise exception 'bad_contact'; end if;
  select * into g from games where id = p_game for update;
  if not found or g.status <> 'open' then raise exception 'game_not_found'; end if;
  if g.starts_at < now() then raise exception 'in_past'; end if;
  if exists (select 1 from game_players where game_id = p_game and phone10 = d) then raise exception 'already_joined'; end if;
  select count(*) into n from game_players where game_id = p_game and not waiting;
  if n >= g.slots then
    if (select count(*) from game_players where game_id = p_game and waiting) >= 10 then raise exception 'full'; end if;
    w := true;
  end if;
  if (select count(*) from game_players gp join games x on x.id = gp.game_id
      where gp.phone10 = d and x.status = 'open' and x.starts_at > now()) >= 5 then raise exception 'too_many'; end if;
  insert into game_players (game_id, phone10, name, phone, waiting) values (p_game, d, left(trim(p_name), 60), left(trim(p_phone), 30), w) returning secret into s;
  perform tg_send(tg_chat(phone10(g.org_phone)),
    case when w then '⏳ ' || tg_esc(trim(p_name)) || ' в листе ожидания' else '➕ ' || tg_esc(trim(p_name)) || ' записался' end ||
    ' · ' || tg_esc(trim(p_phone)) || chr(10) || tg_game(g) || chr(10) || 'Состав: ' || (n + case when w then 0 else 1 end) || ' из ' || g.slots,
    tg_url(g), 'Открыть игру');
  return s;
end;
$$;

create or replace function public.leave_game(p_secret uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare gp game_players; g games; nx game_players; n int;
begin
  select p.* into gp from game_players p join games x on x.id = p.game_id
  where p.secret = p_secret and x.starts_at > now() and p.phone10 <> phone10(x.org_phone);   -- the organizer cancels instead
  if not found then return false; end if;
  select * into g from games where id = gp.game_id for update;
  delete from game_players where game_id = gp.game_id and phone10 = gp.phone10;
  if not gp.waiting then
    select * into nx from game_players where game_id = g.id and waiting order by created_at limit 1;
    if nx.phone10 is not null then
      update game_players set waiting = false where game_id = g.id and phone10 = nx.phone10;
      perform tg_send(tg_chat(nx.phone10), '✅ Освободилось место — вы в составе!' || chr(10) || tg_game(g), tg_url(g), 'Открыть игру');
    end if;
  end if;
  select count(*) into n from game_players where game_id = g.id and not waiting;
  perform tg_send(tg_chat(phone10(g.org_phone)),
    '➖ ' || tg_esc(gp.name) || case when gp.waiting then ' ушёл из листа ожидания' else ' вышел из игры' end ||
    case when nx.phone10 is not null then chr(10) || '⬆️ Из очереди в состав: ' || tg_esc(nx.name) else '' end ||
    chr(10) || tg_game(g) || chr(10) || 'Состав: ' || n || ' из ' || g.slots,
    tg_url(g), 'Открыть игру');
  return true;
end;
$$;

-- Cancels the upcoming game and stops a weekly series
create or replace function public.cancel_game(p_secret uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare g games; r record; any_ boolean := false;
begin
  for g in update games set status = 'cancelled', weekly = false
           where secret = p_secret and status = 'open' and starts_at + make_interval(mins => minutes) > now() returning * loop
    any_ := true;
    for r in select phone10 from game_players where game_id = g.id and phone10 <> phone10(g.org_phone) loop
      perform tg_send(tg_chat(r.phone10), '❌ Игра отменена организатором' || chr(10) || tg_game(g));
    end loop;
  end loop;
  update games set weekly = false where secret = p_secret and weekly;
  return any_;
end;
$$;

-- The organizer sees who joined (latest week for weekly games), with phone numbers, to coordinate
drop function if exists public.game_roster(uuid);   -- v3 added the waiting column
create function public.game_roster(p_secret uuid)
returns table (name text, phone text, created_at timestamptz, waiting boolean)
language sql stable security definer set search_path = public as $$
  select gp.name, gp.phone, gp.created_at, gp.waiting from game_players gp
  where gp.game_id = (select g.id from games g where g.secret = p_secret order by g.starts_at desc limit 1)
  order by gp.waiting, gp.created_at;
$$;

-- What the browser needs about the games it remembers: current week's game for an organizer,
-- squad / waitlist place for a player, and the code that links Telegram alerts.
create or replace function public.my_status(p_secrets uuid[])
returns table (key uuid, game_id uuid, role text, waiting boolean, pos integer, tg_code text, tg boolean)
language sql stable security definer set search_path = public as $$
  select s, x.id, 'org', false, 0, x.tg_code, exists (select 1 from tg_users u where u.phone10 = phone10(x.org_phone))
  from unnest(p_secrets[1:50]) s
  cross join lateral (select * from games g where g.secret = s order by g.starts_at desc limit 1) x
  union all
  select s, gp.game_id, 'player', gp.waiting,
         case when gp.waiting then (select count(*)::int from game_players w where w.game_id = gp.game_id and w.waiting and w.created_at <= gp.created_at) else 0 end,
         gp.tg_code, exists (select 1 from tg_users u where u.phone10 = gp.phone10)
  from unnest(p_secrets[1:50]) s join game_players gp on gp.secret = s;
$$;

-- ---------- background work, every 20 seconds (pg_cron) ----------
-- Weekly games: once a game starts, open the same game a week later and invite last week's players
create or replace function public.footy_roll_weekly() returns integer
language plpgsql security definer set search_path = public as $$
declare g games; ng games; st timestamptz; k int := 0; r record;
begin
  for g in select * from games where weekly and status = 'open' and not rolled and starts_at < now() for update skip locked loop
    st := g.starts_at + interval '7 days';
    while st < now() + interval '1 hour' loop st := st + interval '7 days'; end loop;
    update games set rolled = true where id = g.id;
    insert into games (secret, place, district, lat, lon, venue_id, starts_at, minutes, format, slots, price, level, note, org_name, org_phone, weekly, series)
    values (g.secret, g.place, g.district, g.lat, g.lon, g.venue_id, st, g.minutes, g.format, g.slots, g.price, g.level, g.note,
            g.org_name, g.org_phone, true, coalesce(g.series, g.id))
    returning * into ng;
    insert into game_players (game_id, phone10, name, phone) values (ng.id, phone10(ng.org_phone), ng.org_name, ng.org_phone);
    perform tg_post_game(ng);
    for r in select phone10 from game_players where game_id = g.id and phone10 <> phone10(g.org_phone) loop
      perform tg_send(tg_chat(r.phone10), '🔁 Открыта запись на следующую игру' || chr(10) || tg_game(ng), tg_url(ng), 'Записаться');
    end loop;
    k := k + 1;
  end loop;
  return k;
end;
$$;

-- Reminder 3 hours before kickoff to everyone in the squad who linked Telegram
create or replace function public.footy_remind() returns integer
language plpgsql security definer set search_path = public as $$
declare g games; r record; k int := 0;
begin
  for g in update games set reminded = true
           where status = 'open' and not reminded and starts_at > now() and starts_at <= now() + interval '3 hours'
             and created_at < starts_at - interval '3 hours'
           returning * loop
    for r in select phone10, phone10 = phone10(g.org_phone) org from game_players where game_id = g.id and not waiting loop
      perform tg_send(tg_chat(r.phone10), '⏰ Скоро игра' || chr(10) || tg_game(g) ||
        case when r.org then '' else chr(10) || 'Не сможете прийти — выйдите из игры на сайте, чтобы место занял другой.' end,
        tg_url(g), 'Открыть игру');
      k := k + 1;
    end loop;
  end loop;
  return k;
end;
$$;

-- One message to the bot: /start <code> links the phone behind the code to this chat; /stop unlinks
create or replace function public.footy_tg_handle(p_chat bigint, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare code text; ph text; ch text;
begin
  select channel into ch from tg_config;
  code := substring(p_text from '^/start\s+([a-f0-9]{16})\s*$');
  if code is not null then
    select phone10(org_phone) into ph from games where tg_code = code limit 1;
    if ph is null then select phone10 into ph from game_players where tg_code = code limit 1; end if;
    if ph is null then perform tg_send(p_chat::text, 'Ссылка устарела. Откройте игру на сайте Footy и нажмите «Уведомления в Telegram» ещё раз.'); return; end if;
    insert into tg_users (phone10, chat) values (ph, p_chat)
      on conflict (phone10) do update set chat = excluded.chat, linked_at = now();
    perform tg_send(p_chat::text, '✅ Уведомления Footy включены.' || chr(10) ||
      'Напишу, когда кто-то записался или вышел, когда вы прошли из очереди в состав, если игру отменили, и за 3 часа до начала.' || chr(10) ||
      'Выключить: /stop');
  elsif p_text ~ '^/stop' then
    delete from tg_users where chat = p_chat;
    perform tg_send(p_chat::text, 'Уведомления выключены. Включить снова — кнопка «Уведомления в Telegram» на сайте.');
  else
    perform tg_send(p_chat::text, 'Это бот Footy ⚽ — футбол в Алматы.' || chr(10) ||
      'Запишитесь в игру или создайте свою на сайте и нажмите «Уведомления в Telegram» — я буду присылать новости по вашей игре.' ||
      case when coalesce(ch, '') like '@%' then chr(10) || 'Все новые игры: ' || ch else '' end,
      (select site_url from tg_config), 'Открыть Footy');
  end if;
end;
$$;

-- Reads bot messages with getUpdates: one request per tick, its answer is processed on the next tick
create or replace function public.footy_tg_poll() returns void
language plpgsql security definer set search_path = public as $$
declare cfg tg_config; tok text := tg_token(); st int; body text; u jsonb; nxt bigint; rid bigint;
begin
  if tok is null then return; end if;
  select * into cfg from tg_config for update;
  nxt := cfg.next_update;
  if cfg.pending_req is not null then
    execute 'select status_code, content from net._http_response where id = $1' into st, body using cfg.pending_req;
    if st is null and cfg.pending_at > now() - interval '2 minutes' then return; end if;   -- answer not back yet
    if st = 200 then
      for u in select * from jsonb_array_elements(body::jsonb -> 'result') loop
        nxt := greatest(nxt, (u ->> 'update_id')::bigint + 1);
        if u -> 'message' ->> 'text' is not null and u -> 'message' -> 'chat' ->> 'type' = 'private' then
          begin
            perform footy_tg_handle((u -> 'message' -> 'chat' ->> 'id')::bigint, u -> 'message' ->> 'text');
          exception when others then raise notice 'tg message failed: %', sqlerrm;
          end;
        end if;
      end loop;
    end if;
  end if;
  execute 'select net.http_get(url := $1, params := $2)' into rid
    using 'https://api.telegram.org/bot' || tok || '/getUpdates',
          jsonb_build_object('offset', nxt::text, 'timeout', '0', 'allowed_updates', '["message"]');
  update tg_config set next_update = nxt, pending_req = rid, pending_at = now();
end;
$$;

create or replace function public.footy_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  begin perform footy_roll_weekly(); exception when others then raise notice 'roll: %', sqlerrm; end;
  begin perform footy_remind();      exception when others then raise notice 'remind: %', sqlerrm; end;
  begin perform footy_tg_poll();     exception when others then raise notice 'poll: %', sqlerrm; end;
  delete from tg_log where at < now() - interval '14 days';
end;
$$;
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    execute $q$ select cron.schedule('footy-tick', '20 seconds', 'select public.footy_tick()') $q$;
  end if;
exception when others then raise notice 'cron schedule failed: %', sqlerrm;
end $$;

-- Internal helpers: not callable from the site (Supabase grants new functions to anon by default)
revoke execute on function public.tg_token(), public.tg_send(text, text, text, text), public.tg_chat(text),
  public.tg_post_game(public.games), public.tg_url(public.games), public.footy_roll_weekly(), public.footy_remind(),
  public.footy_tg_handle(bigint, text), public.footy_tg_poll(), public.footy_tick() from public;
do $$ begin
  execute 'revoke execute on function public.tg_token(), public.tg_send(text, text, text, text), public.tg_chat(text),
    public.tg_post_game(public.games), public.tg_url(public.games), public.footy_roll_weekly(), public.footy_remind(),
    public.footy_tg_handle(bigint, text), public.footy_tg_poll(), public.footy_tick() from anon, authenticated';
exception when undefined_object then null;
end $$;

grant execute on function public.public_games(timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.create_game(text, text, numeric, numeric, bigint, timestamptz, integer, integer, integer, integer, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.join_game(uuid, text, text) to anon, authenticated;
grant execute on function public.leave_game(uuid) to anon, authenticated;
grant execute on function public.cancel_game(uuid) to anon, authenticated;
grant execute on function public.game_roster(uuid) to anon, authenticated;
grant execute on function public.my_status(uuid[]) to anon, authenticated;

-- ---------- linking ----------
-- Owners sign up in admin.html and register their venue themselves; it appears to players once approved.
-- To make someone a Footy team member who approves venues:
--    insert into public.platform_admins (user_id) select id from auth.users where email = 'you@example.com';
