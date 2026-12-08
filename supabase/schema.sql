-- pole.kz database for Supabase (Postgres).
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
  code            text not null unique default ('PL-' || (100000 + floor(random() * 899999))::int),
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
  select * into pt from pitches where id = p_pitch and active;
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

-- ---------- linking an owner to their venue ----------
-- 1. The owner opens admin.html and creates an account with their email.
-- 2. You run (with their email and venue id):
--    insert into public.venue_members (venue_id, user_id)
--    select 1, id from auth.users where email = 'owner@example.com';
