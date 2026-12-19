// Shared helpers for the customer site and the owner admin.
// All times are Almaty time (UTC+5). A "day" is a Date at 00:00 UTC whose
// UTC fields stand for the Almaty calendar date, so the site behaves the same
// whatever time zone the visitor's phone is set to.
window.POLE = window.POLE || {};
(() => {
  const P = window.POLE;
  P.TZ = 5;
  P.LANGS = ["kz", "ru", "en"];
  P.dow = {
    en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    ru: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
    kz: ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сб"]
  };
  P.mon = {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    ru: ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"],
    kz: ["қаң", "ақп", "нау", "сәу", "мам", "мау", "шіл", "там", "қыр", "қаз", "қар", "жел"]
  };
  P.DN = {
    Bostandyk: { en: "Bostandyk", ru: "Бостандыкский", kz: "Бостандық" },
    Medeu: { en: "Medeu", ru: "Медеуский", kz: "Медеу" },
    Auezov: { en: "Auezov", ru: "Ауэзовский", kz: "Әуезов" },
    Almaly: { en: "Almaly", ru: "Алмалинский", kz: "Алмалы" },
    Alatau: { en: "Alatau", ru: "Алатауский", kz: "Алатау" },
    Turksib: { en: "Turksib", ru: "Турксибский", kz: "Түрксіб" },
    Nauryzbay: { en: "Nauryzbay", ru: "Наурызбайский", kz: "Наурызбай" },
    Zhetysu: { en: "Zhetysu", ru: "Жетысуский", kz: "Жетісу" }
  };
  P.distWord = { en: x => x + " district", ru: x => x + " район", kz: x => x + " ауданы" };
  P.AM = {
    ch: { en: "Changing rooms", ru: "Раздевалки", kz: "Киім ауыстыратын бөлме" },
    sh: { en: "Showers", ru: "Душ", kz: "Душ" },
    bi: { en: "Bibs", ru: "Манишки", kz: "Манишкалар" },
    pk: { en: "Parking", ru: "Парковка", kz: "Тұрақ" },
    fl: { en: "Floodlights", ru: "Освещение", kz: "Прожекторлар" },
    cf: { en: "Café", ru: "Кафе", kz: "Кафе" },
    gr: { en: "Natural grass", ru: "Натуральный газон", kz: "Табиғи шөп" },
    st: { en: "Stands", ru: "Трибуны", kz: "Трибуналар" },
    ht: { en: "Heated", ru: "Отопление", kz: "Жылытылған" },
    bh: { en: "Ball hire", ru: "Аренда мячей", kz: "Доп жалға беру" }
  };

  P.esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  P.tg = n => Math.round(n).toLocaleString("ru-RU").replace(/ /g, " ") + " ₸";
  P.hh = h => String(Math.floor(h) % 24).padStart(2, "0") + (h % 1 ? ":30" : ":00");
  P.span = (h, dur) => P.hh(h) + "–" + P.hh(h + dur);
  P.digits = s => String(s || "").replace(/\D/g, "");
  P.phone10 = s => P.digits(s).slice(-10);
  P.fmtPhone = s => { const d = P.phone10(s); return d.length === 10 ? `+7 ${d.slice(0,3)} ${d.slice(3,6)} ${d.slice(6,8)} ${d.slice(8)}` : String(s || ""); };
  // Owner logins: Footy gives each pitch a short login; it is an email on a reserved domain that can never receive mail
  P.OWNER_DOMAIN = "footy.invalid";
  P.ownerEmail = v => { v = String(v || "").trim().toLowerCase(); return !v || v.includes("@") ? v : v + "@" + P.OWNER_DOMAIN; };
  P.ownerLogin = e => String(e || "").replace("@" + P.OWNER_DOMAIN, "");
  P.tel = s => { const d = P.phone10(s); return d.length === 10 ? "+7" + d : P.digits(s); };

  P.lang = () => { try { const s = localStorage.getItem("pole-lang"); if (P.LANGS.includes(s)) return s; } catch (e) {} return "ru"; };
  P.setLang = l => { try { localStorage.setItem("pole-lang", l); } catch (e) {} };

  // Almaty clock
  P.nowAlmaty = () => new Date(Date.now() + P.TZ * 3600e3);
  P.today = () => { const t = P.nowAlmaty(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())); };
  P.addDays = (d, n) => new Date(d.getTime() + n * 864e5);
  P.days = (from, n) => [...Array(n)].map((_, i) => P.addDays(from, i));
  P.nowHour = () => { const t = P.nowAlmaty(); return t.getUTCHours() + t.getUTCMinutes() / 60; };
  // day + hour (Almaty) -> ISO instant
  P.iso = (day, h) => new Date(day.getTime() + h * 3600e3 - P.TZ * 3600e3).toISOString();
  // ISO instant -> {day (ms), h}
  P.local = iso => {
    const d = new Date(new Date(iso).getTime() + P.TZ * 3600e3);
    return { day: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), h: d.getUTCHours() + d.getUTCMinutes() / 60 };
  };
  P.dLong = (d, L) => P.dow[L][d.getUTCDay()] + " " + d.getUTCDate() + " " + P.mon[L][d.getUTCMonth()];

  // Price for the half hour starting at h on day, same rule as slot_price() in schema.sql
  P.rate = (pitch, day, h) => {
    const wd = day.getUTCDay();
    if (h >= 18 || wd === 0 || wd === 6) return pitch.price_prime;
    if (h < 10) return pitch.price_morning;
    return pitch.price_day;
  };
  P.isPrime = (day, h) => h >= 18 || day.getUTCDay() === 0 || day.getUTCDay() === 6;
  P.priced = pitch => (pitch.price_morning || 0) + (pitch.price_day || 0) + (pitch.price_prime || 0) > 0;   // 0 everywhere = price on request
  P.total = (pitch, day, h, dur) => { let s = 0; for (let x = 0; x < dur; x += 0.5) s += P.rate(pitch, day, h + x) / 2; return s; };
})();
