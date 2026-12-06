// Data layer. Two backends behind one API (POLE.api):
//  - live: Supabase, when js/config.js has supabaseUrl and supabaseAnonKey
//  - demo: sample data kept in this browser's localStorage, so the site works with no setup
// Both pages (index.html and admin.html) share the demo data in the same browser,
// so a booking made on the customer site shows up in the admin.
(() => {
  const P = window.POLE, C = window.POLE_CONFIG || {};
  const live = !!(C.supabaseUrl && C.supabaseAnonKey && window.supabase);
  const sb = live ? window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey) : null;
  P.live = live;
  P.payments = live ? (C.payments || ["venue"]) : ["kaspi", "card", "venue"];

  const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
  const known = ["slot_taken", "in_past", "closed", "bad_contact", "bad_duration", "bad_start", "pitch_not_found", "bad_payment", "not_found"];
  const rpcErr = (error) => {
    const m = (error && (error.message || "")) || "";
    if (error && error.code === "23P01") fail("slot_taken");
    for (const k of known) if (m.includes(k)) fail(k);
    fail(m || "error");
  };

  // ---------- demo backend ----------
  const KEY = "pole-demo-v2";
  let mem = null;
  const VENUES = [
    { id: 1, name: "Arena Koktem", district: "Bostandyk", address: { en: "Timiryazev St 42", ru: "ул. Тимирязева, 42", kz: "Тимирязев к-сі, 42" }, amenities: ["ch", "sh", "bi", "pk"], rating: 4.8 },
    { id: 2, name: "Medeu Park", district: "Medeu", address: { en: "Dostyk Ave 210", ru: "пр. Достык, 210", kz: "Достық даңғ., 210" }, amenities: ["fl", "sh", "cf"], rating: 4.7 },
    { id: 3, name: "Sairan FC", district: "Auezov", address: { en: "Tole Bi St 285", ru: "ул. Толе би, 285", kz: "Төле би к-сі, 285" }, amenities: ["gr", "st", "ch", "fl"], rating: 4.9 },
    { id: 4, name: "Almaly Indoor", district: "Almaly", address: { en: "Zheltoksan St 118", ru: "ул. Желтоксан, 118", kz: "Желтоқсан к-сі, 118" }, amenities: ["ht", "sh", "bh"], rating: 4.6 },
    { id: 5, name: "Orbita", district: "Bostandyk", address: { en: "Mustafin St 19", ru: "ул. Мустафина, 19", kz: "Мұстафин к-сі, 19" }, amenities: ["fl", "pk"], rating: 4.5 },
    { id: 6, name: "Alatau Sport Hall", district: "Alatau", address: { en: "Raiymbek Ave 512", ru: "пр. Райымбека, 512", kz: "Райымбек даңғ., 512" }, amenities: ["ch", "bi"], rating: 4.4 },
    { id: 7, name: "Turksib Stadium", district: "Turksib", address: { en: "Sukhe-Bator St 8", ru: "ул. Сухэ-Батора, 8", kz: "Сүхэ-Батор к-сі, 8" }, amenities: ["st", "fl", "pk"], rating: 4.6 },
    { id: 8, name: "Nauryzbay Dome", district: "Nauryzbay", address: { en: "Kalkaman St 3", ru: "ул. Калкаман, 3", kz: "Қалқаман к-сі, 3" }, amenities: ["ht", "sh", "cf", "bh"], rating: 4.8 }
  ];
  const mk = (id, venue_id, name, format, indoor, base) => ({ id, venue_id, name, format, indoor, open_hour: 7, close_hour: 24, active: true,
    price_morning: Math.round(base * 0.8 / 500) * 500, price_day: base, price_prime: Math.round(base * 1.3 / 500) * 500 });
  const PITCHES = [
    mk(1, 1, "Поле 1", 5, true, 12000), mk(2, 1, "Поле 2", 5, true, 12000), mk(3, 2, "Поле 1", 7, false, 18000),
    mk(4, 3, "Поле 1", 11, false, 45000), mk(5, 4, "Поле 1", 5, true, 14000), mk(6, 5, "Поле 1", 7, false, 16000),
    mk(7, 6, "Поле 1", 5, true, 10000), mk(8, 7, "Поле 1", 11, false, 38000), mk(9, 8, "Поле 1", 7, true, 20000)
  ];
  const NAMES = ["Даулет", "Арман", "Айдос", "Нурлан", "Ерлан", "Тимур", "Санжар", "Руслан", "Алихан", "Диас", "Мейрам", "Асхат"];
  function rnd(seed) { let s = seed % 2147483647 || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  let codeN = 0;
  const newCode = () => "PL-" + String(100000 + Math.floor(Math.random() * 899999));
  function seed() {
    const r = rnd(20261206), today = P.today(), nowH = P.nowHour(), bookings = [];
    for (const p of PITCHES) for (let d = -7; d < 14; d++) {
      const day = P.addDays(today, d);
      let t = p.open_hour;
      while (t < p.close_hour) {
        const load = t >= 18 ? 0.68 : t < 10 ? 0.22 : 0.38;
        if (r() < load) {
          const dur = r() < 0.2 && t + 1.5 <= p.close_hour ? 1.5 : 1;
          const past = d < 0 || (d === 0 && t + dur <= nowH);
          const x = r(), src = x < 0.55 ? "app" : x < 0.9 ? "phone" : "walkin";
          const y = r(), status = past ? (y < 0.06 ? "no_show" : y < 0.1 ? "cancelled" : "completed") : "confirmed";
          bookings.push({ id: "d" + (++codeN), pitch_id: p.id, starts_at: P.iso(day, t), ends_at: P.iso(day, t + dur),
            code: "PL-" + String(100000 + Math.floor(r() * 899999)), customer_name: NAMES[Math.floor(r() * NAMES.length)],
            customer_phone: "+7 701 555 " + String(10 + Math.floor(r() * 89)) + " " + String(10 + Math.floor(r() * 89)),
            players: p.format * 2 + (r() < 0.5 ? 0 : 2), total: P.total(p, day, t, dur), payment: src === "app" ? (r() < 0.6 ? "kaspi" : "venue") : "venue",
            status, source: src, note: "", created_at: P.iso(P.addDays(day, -2), 12) });
          t += dur;
        } else t += 1;
      }
    }
    return { v: 2, venues: VENUES, pitches: PITCHES, bookings };
  }
  function db() {
    if (mem) return mem;
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.v === 2) return (mem = d); } catch (e) {}
    mem = seed(); save(); return mem;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) {} }
  const overlaps = (b, pitch_id, s, e) => b.pitch_id === pitch_id && b.status !== "cancelled" && b.starts_at < e && b.ends_at > s;
  const withPitches = v => ({ ...v, pitches: db().pitches.filter(p => p.venue_id === v.id) });
  const demoUser = () => { try { return sessionStorage.getItem("pole-demo-user"); } catch (e) { return mem && mem.user; } };

  const demo = {
    async venues() { return db().venues.map(withPitches).filter(v => v.pitches.some(p => p.active)); },
    async busy(from, to) { return db().bookings.filter(b => b.status !== "cancelled" && b.starts_at < to && b.ends_at > from).map(b => ({ pitch_id: b.pitch_id, starts_at: b.starts_at, ends_at: b.ends_at })); },
    async book(o) {
      const d = db(), p = d.pitches.find(x => x.id === o.pitch_id);
      if (!p) fail("pitch_not_found");
      if (!o.name.trim() || P.digits(o.phone).length < 10) fail("bad_contact");
      const s = o.starts_at, e = new Date(new Date(s).getTime() + o.minutes * 6e4).toISOString();
      if (new Date(s) < new Date()) fail("in_past");
      if (d.bookings.some(b => overlaps(b, p.id, s, e))) fail("slot_taken");
      const L = P.local(s), total = P.total(p, new Date(L.day), L.h, o.minutes / 60);
      const b = { id: "d" + Date.now(), pitch_id: p.id, starts_at: s, ends_at: e, code: newCode(), customer_name: o.name.trim(), customer_phone: o.phone,
        players: o.players, total, payment: o.payment, status: "confirmed", source: "app", note: "", created_at: new Date().toISOString() };
      d.bookings.push(b); save();
      return { booking_code: b.code, amount: total };
    },
    async lookup(code, phone) {
      const b = db().bookings.find(x => x.code === code && P.phone10(x.customer_phone) === P.phone10(phone));
      return b ? { ...b } : null;
    },
    async cancel(code, phone) {
      const b = db().bookings.find(x => x.code === code && P.phone10(x.customer_phone) === P.phone10(phone));
      if (!b || b.status !== "confirmed" || new Date(b.starts_at) - new Date() < 6 * 3600e3) return false;
      b.status = "cancelled"; save(); return true;
    },
    async session() { const u = demoUser(); return u ? { email: u } : null; },
    async signIn(email, pw) {
      if (email.trim().toLowerCase() !== "demo@pole.kz" || pw !== "pole2026") fail("bad_login");
      try { sessionStorage.setItem("pole-demo-user", "demo@pole.kz"); } catch (e) { db().user = "demo@pole.kz"; }
      return { email: "demo@pole.kz" };
    },
    async signUp() { fail("demo_signup"); },
    async signOut() { try { sessionStorage.removeItem("pole-demo-user"); } catch (e) {} if (mem) delete mem.user; },
    async myVenues() { return db().venues.filter(v => v.id <= 2).map(withPitches); },
    async bookings(pitchIds, from, to) { return db().bookings.filter(b => pitchIds.includes(b.pitch_id) && b.starts_at < to && b.ends_at > from).map(b => ({ ...b })).sort((a, b) => a.starts_at < b.starts_at ? -1 : 1); },
    async add(o) {
      const d = db();
      if (d.bookings.some(b => overlaps(b, o.pitch_id, o.starts_at, o.ends_at))) fail("slot_taken");
      const b = { id: "d" + Date.now(), code: newCode(), status: "confirmed", note: "", players: 10, payment: "venue", created_at: new Date().toISOString(), ...o };
      d.bookings.push(b); save(); return b;
    },
    async update(id, patch) {
      const d = db(), b = d.bookings.find(x => x.id === id); if (!b) fail("not_found");
      if (patch.status && patch.status !== "cancelled" && b.status === "cancelled" && d.bookings.some(x => x !== b && overlaps(x, b.pitch_id, b.starts_at, b.ends_at))) fail("slot_taken");
      Object.assign(b, patch); save(); return { ...b };
    },
    async savePitch(id, patch) { const p = db().pitches.find(x => x.id === id); Object.assign(p, patch); save(); return { ...p }; },
    reset() { mem = seed(); save(); }
  };

  // ---------- live backend (Supabase) ----------
  const L = {
    async venues() {
      const { data, error } = await sb.from("venues").select("id,name,district,address,amenities,rating,pitches(*)").eq("active", true).order("id");
      if (error) rpcErr(error);
      return data.map(v => ({ ...v, pitches: (v.pitches || []).filter(p => p.active).sort((a, b) => a.id - b.id) })).filter(v => v.pitches.length);
    },
    async busy(from, to) { const { data, error } = await sb.rpc("public_busy", { p_from: from, p_to: to }); if (error) rpcErr(error); return data; },
    async book(o) {
      const { data, error } = await sb.rpc("book", { p_pitch: o.pitch_id, p_start: o.starts_at, p_minutes: o.minutes, p_name: o.name, p_phone: o.phone, p_players: o.players, p_payment: o.payment });
      if (error) rpcErr(error); return data[0];
    },
    async lookup(code, phone) { const { data, error } = await sb.rpc("lookup_booking", { p_code: code, p_phone: phone }); if (error) rpcErr(error); return data[0] || null; },
    async cancel(code, phone) { const { data, error } = await sb.rpc("cancel_booking", { p_code: code, p_phone: phone }); if (error) rpcErr(error); return !!data; },
    async session() { const { data } = await sb.auth.getSession(); return data.session ? { email: data.session.user.email } : null; },
    async signIn(email, pw) { const { data, error } = await sb.auth.signInWithPassword({ email, password: pw }); if (error) fail("bad_login"); return { email: data.user.email }; },
    async signUp(email, pw) { const { error } = await sb.auth.signUp({ email, password: pw }); if (error) fail(error.message); return true; },
    async signOut() { await sb.auth.signOut(); },
    async myVenues() {
      const { data, error } = await sb.from("venue_members").select("venues(id,name,district,address,amenities,rating,pitches(*))");
      if (error) rpcErr(error);
      return data.map(r => r.venues).filter(Boolean).map(v => ({ ...v, pitches: (v.pitches || []).sort((a, b) => a.id - b.id) })).sort((a, b) => a.id - b.id);
    },
    async bookings(pitchIds, from, to) {
      const { data, error } = await sb.from("bookings").select("*").in("pitch_id", pitchIds).lt("starts_at", to).gt("ends_at", from).order("starts_at");
      if (error) rpcErr(error); return data;
    },
    async add(o) { const { data, error } = await sb.from("bookings").insert(o).select().single(); if (error) rpcErr(error); return data; },
    async update(id, patch) { const { data, error } = await sb.from("bookings").update(patch).eq("id", id).select().single(); if (error) rpcErr(error); return data; },
    async savePitch(id, patch) { const { data, error } = await sb.from("pitches").update(patch).eq("id", id).select().single(); if (error) rpcErr(error); return data; },
    reset() {}
  };

  P.api = live ? L : demo;
})();
