-- pole.kz / Olzha Sports venues. Run once after schema.sql.
-- Addresses, hours and 2GIS links come from pole.kz and 2GIS.
-- CHECK BEFORE GOING LIVE: pitch format (5x5), indoor/outdoor and prices (5000 / 7000 / 10000 per hour)
-- are placeholders. Owners can change prices, hours and "shown to players" in admin.html -> Prices.
insert into public.venues (name, district, address, amenities, rating, phone, whatsapp, map_url, lat, lon) values
 ('Олжа',    'Almaly',    '{"ru":"ул. Жарокова, 24/1","kz":"Жароков к-сі, 24/1","en":"Zharokov St 24/1"}',                                                      '{ch,fl,pk}', 4.8,  '+7 700 800 22 30', '77008002230', 'https://2gis.kz/almaty/firm/70000001019046226', 43.242808, 76.900168),
 ('Туран',   'Bostandyk', '{"ru":"ул. Сатпаева, 16-18а","kz":"Сәтбаев к-сі, 16-18а","en":"Satpayev St 16-18a"}',                                              '{ch,fl}',    null, '+7 700 800 22 30', '77008002230', 'https://go.2gis.com/e4rw9', 43.2366, 76.939),
 ('Спартак', 'Medeu',     '{"ru":"ул. Гоголя, 1Б","kz":"Гоголь к-сі, 1Б","en":"Gogol St 1B"}',                                                               '{ch,fl}',    null, '+7 700 800 22 30', '77008002230', 'https://go.2gis.com/kuuz2e', 43.259175, 76.970385),
 ('КазНУ',   'Bostandyk', '{"ru":"пр. Аль-Фараби, 71/20а, территория КазНУ","kz":"Әл-Фараби даңғ., 71/20а, ҚазҰУ аумағы","en":"Al-Farabi Ave 71/20a, KazNU campus"}', '{ch,fl,pk}', 4.7,  '+7 700 800 22 30', '77008002230', 'https://go.2gis.com/vy6ji', 43.219953, 76.926108);

insert into public.pitches (venue_id, name, format, indoor, open_hour, close_hour, price_morning, price_day, price_prime)
select v.id, p.name, p.format, p.indoor, p.o, p.c, p.m, p.d, p.pr
from (values
  ('Олжа',    'Поле 1', 5, false, 0, 24, 5000, 7000, 10000),
  ('Туран',   'Поле 1', 5, false, 9, 23, 5000, 7000, 10000),
  ('Спартак', 'Поле 1', 5, false, 0, 24, 5000, 7000, 10000),
  ('КазНУ',   'Поле 1', 5, false, 0, 24, 5000, 7000, 10000)
) as p(venue, name, format, indoor, o, c, m, d, pr)
join public.venues v on v.name = p.venue;
