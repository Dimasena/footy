-- Sample venues and pitches so the live site has something to show.
-- These are made up: replace them with the real venues you sign up
-- (or delete them: delete from public.venues;  -- also removes their pitches and bookings).
insert into public.venues (name, district, address, amenities, rating) values
 ('Arena Koktem',      'Bostandyk', '{"en":"Timiryazev St 42","ru":"ул. Тимирязева, 42","kz":"Тимирязев к-сі, 42"}',   '{ch,sh,bi,pk}', 4.8),
 ('Medeu Park',        'Medeu',     '{"en":"Dostyk Ave 210","ru":"пр. Достык, 210","kz":"Достық даңғ., 210"}',        '{fl,sh,cf}',    4.7),
 ('Sairan FC',         'Auezov',    '{"en":"Tole Bi St 285","ru":"ул. Толе би, 285","kz":"Төле би к-сі, 285"}',       '{gr,st,ch,fl}', 4.9),
 ('Almaly Indoor',     'Almaly',    '{"en":"Zheltoksan St 118","ru":"ул. Желтоксан, 118","kz":"Желтоқсан к-сі, 118"}', '{ht,sh,bh}',    4.6),
 ('Orbita',            'Bostandyk', '{"en":"Mustafin St 19","ru":"ул. Мустафина, 19","kz":"Мұстафин к-сі, 19"}',       '{fl,pk}',       4.5),
 ('Alatau Sport Hall', 'Alatau',    '{"en":"Raiymbek Ave 512","ru":"пр. Райымбека, 512","kz":"Райымбек даңғ., 512"}',  '{ch,bi}',       4.4),
 ('Turksib Stadium',   'Turksib',   '{"en":"Sukhe-Bator St 8","ru":"ул. Сухэ-Батора, 8","kz":"Сүхэ-Батор к-сі, 8"}',  '{st,fl,pk}',    4.6),
 ('Nauryzbay Dome',    'Nauryzbay', '{"en":"Kalkaman St 3","ru":"ул. Калкаман, 3","kz":"Қалқаман к-сі, 3"}',           '{ht,sh,cf,bh}', 4.8);

insert into public.pitches (venue_id, name, format, indoor, price_morning, price_day, price_prime)
select v.id, p.name, p.format, p.indoor, p.m, p.d, p.pr
from (values
  ('Arena Koktem',      'Поле 1', 5,  true,  9500,  12000, 15500),
  ('Arena Koktem',      'Поле 2', 5,  true,  9500,  12000, 15500),
  ('Medeu Park',        'Поле 1', 7,  false, 14500, 18000, 23500),
  ('Sairan FC',         'Поле 1', 11, false, 36000, 45000, 58500),
  ('Almaly Indoor',     'Поле 1', 5,  true,  11000, 14000, 18000),
  ('Orbita',            'Поле 1', 7,  false, 13000, 16000, 21000),
  ('Alatau Sport Hall', 'Поле 1', 5,  true,  8000,  10000, 13000),
  ('Turksib Stadium',   'Поле 1', 11, false, 30500, 38000, 49500),
  ('Nauryzbay Dome',    'Поле 1', 7,  true,  16000, 20000, 26000)
) as p(venue, name, format, indoor, m, d, pr)
join public.venues v on v.name = p.venue;
