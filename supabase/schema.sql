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
  secret     uuid not null default gen_random_uuid(),   -- only the organizer has it; lets them cancel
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
alter table public.games enable row level security;         -- no policies: only the functions below touch these tables
alter table public.game_players enable row level security;

create or replace function public.public_games(p_from timestamptz, p_to timestamptz)
returns table (id uuid, place text, district text, lat numeric, lon numeric, venue_id bigint, starts_at timestamptz, minutes smallint,
               format smallint, slots smallint, price integer, level text, note text, org_name text, org_wa text,
               joined bigint, names text[], status text)
language sql stable security definer set search_path = public as $$
  select g.id, g.place, g.district, g.lat, g.lon, g.venue_id, g.starts_at, g.minutes, g.format, g.slots, g.price, g.level, g.note,
         split_part(g.org_name, ' ', 1), regexp_replace(g.org_phone, '\D', '', 'g'),
         (select count(*) from game_players gp where gp.game_id = g.id),
         (select array_agg(split_part(gp.name, ' ', 1) order by gp.created_at) from game_players gp where gp.game_id = g.id),
         g.status
  from games g
  where g.starts_at >= p_from and g.starts_at < p_to and p_to - p_from <= interval '32 days'
  order by g.starts_at;
$$;

create or replace function public.create_game(p_place text, p_district text, p_lat numeric, p_lon numeric, p_venue bigint,
  p_start timestamptz, p_minutes integer, p_format integer, p_slots integer, p_price integer, p_level text, p_note text,
  p_name text, p_phone text)
returns table (game_id uuid, game_secret uuid, player_secret uuid)
language plpgsql security definer set search_path = public as $$
declare g games; ps uuid; d text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
begin
  if length(trim(coalesce(p_name, ''))) = 0 or length(d) < 10 then raise exception 'bad_contact'; end if;
  if length(trim(coalesce(p_place, ''))) < 2 then raise exception 'bad_place'; end if;
  if p_start < now() then raise exception 'in_past'; end if;
  if p_start > now() + interval '30 days' then raise exception 'bad_start'; end if;
  if (select count(*) from games x where x.status = 'open' and x.starts_at > now()
        and right(regexp_replace(x.org_phone, '\D', '', 'g'), 10) = d) >= 3 then raise exception 'too_many'; end if;
  insert into games (place, district, lat, lon, venue_id, starts_at, minutes, format, slots, price, level, note, org_name, org_phone)
  values (left(trim(p_place), 120), p_district, p_lat, p_lon, p_venue, p_start, p_minutes, p_format, p_slots, p_price,
          coalesce(p_level, 'any'), left(coalesce(p_note, ''), 300), left(trim(p_name), 60), left(trim(p_phone), 30))
  returning * into g;
  insert into game_players (game_id, phone10, name, phone) values (g.id, d, g.org_name, g.org_phone) returning secret into ps;
  return query select g.id, g.secret, ps;
end;
$$;

create or replace function public.join_game(p_game uuid, p_name text, p_phone text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g games; s uuid; d text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
begin
  if length(trim(coalesce(p_name, ''))) = 0 or length(d) < 10 then raise exception 'bad_contact'; end if;
  select * into g from games where id = p_game for update;
  if not found or g.status <> 'open' then raise exception 'game_not_found'; end if;
  if g.starts_at < now() then raise exception 'in_past'; end if;
  if exists (select 1 from game_players where game_id = p_game and phone10 = d) then raise exception 'already_joined'; end if;
  if (select count(*) from game_players where game_id = p_game) >= g.slots then raise exception 'full'; end if;
  if (select count(*) from game_players gp join games x on x.id = gp.game_id
      where gp.phone10 = d and x.status = 'open' and x.starts_at > now()) >= 5 then raise exception 'too_many'; end if;
  insert into game_players (game_id, phone10, name, phone) values (p_game, d, left(trim(p_name), 60), left(trim(p_phone), 30)) returning secret into s;
  return s;
end;
$$;

create or replace function public.leave_game(p_secret uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from game_players gp using games g
  where gp.secret = p_secret and g.id = gp.game_id and g.starts_at > now()
    and gp.phone10 <> right(regexp_replace(g.org_phone, '\D', '', 'g'), 10);   -- the organizer cancels instead
  return found;
end;
$$;

create or replace function public.cancel_game(p_secret uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update games set status = 'cancelled' where secret = p_secret and status = 'open';
  return found;
end;
$$;

-- The organizer sees who joined, with phone numbers, to coordinate
create or replace function public.game_roster(p_secret uuid)
returns table (name text, phone text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select gp.name, gp.phone, gp.created_at from game_players gp join games g on g.id = gp.game_id
  where g.secret = p_secret order by gp.created_at;
$$;

grant execute on function public.public_games(timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.create_game(text, text, numeric, numeric, bigint, timestamptz, integer, integer, integer, integer, text, text, text, text) to anon, authenticated;
grant execute on function public.join_game(uuid, text, text) to anon, authenticated;
grant execute on function public.leave_game(uuid) to anon, authenticated;
grant execute on function public.cancel_game(uuid) to anon, authenticated;
grant execute on function public.game_roster(uuid) to anon, authenticated;

-- ---------- linking ----------
-- Owners sign up in admin.html and register their venue themselves; it appears to players once approved.
-- To make someone a Footy team member who approves venues:
--    insert into public.platform_admins (user_id) select id from auth.users where email = 'you@example.com';
