-- Sample venues for local tests (supabase/test) and trying the admin on a fresh project.
-- Fictional places: do NOT run this on the live Footy project. Real venues register themselves in admin.html.
insert into public.venues (name, district, address, amenities, rating, phone, whatsapp, map_url, lat, lon) values
 ('Demo Arena',    'Almaly',    '{"ru":"ул. Жарокова, 24/1","kz":"Жароков к-сі, 24/1","en":"Zharokov St 24/1"}',                                                      '{ch,fl,pk}', 4.8,  '+7 700 000 00 00', '77000000000', null, 43.242808, 76.900168),
 ('Demo Park',   'Bostandyk', '{"ru":"ул. Сатпаева, 16-18а","kz":"Сәтбаев к-сі, 16-18а","en":"Satpayev St 16-18a"}',                                              '{ch,fl}',    null, '+7 700 000 00 00', '77000000000', null, 43.2366, 76.939),
 ('Demo Stadium', 'Medeu',     '{"ru":"ул. Гоголя, 1Б","kz":"Гоголь к-сі, 1Б","en":"Gogol St 1B"}',                                                               '{ch,fl}',    null, '+7 700 000 00 00', '77000000000', null, 43.259175, 76.970385),
 ('Demo Campus',   'Bostandyk', '{"ru":"пр. Аль-Фараби, 71/20а, территория КазНУ","kz":"Әл-Фараби даңғ., 71/20а, ҚазҰУ аумағы","en":"Al-Farabi Ave 71/20a, KazNU campus"}', '{ch,fl,pk}', 4.7,  '+7 700 000 00 00', '77000000000', null, 43.219953, 76.926108);

insert into public.pitches (venue_id, name, format, indoor, open_hour, close_hour, price_morning, price_day, price_prime)
select v.id, p.name, p.format, p.indoor, p.o, p.c, p.m, p.d, p.pr
from (values
  ('Demo Arena',    'Поле 1', 5, false, 0, 24, 5000, 7000, 10000),
  ('Demo Park',   'Поле 1', 5, false, 9, 23, 5000, 7000, 10000),
  ('Demo Stadium', 'Поле 1', 5, false, 0, 24, 5000, 7000, 10000),
  ('Demo Campus',   'Поле 1', 5, false, 0, 24, 5000, 7000, 10000)
) as p(venue, name, format, indoor, o, c, m, d, pr)
join public.venues v on v.name = p.venue;
