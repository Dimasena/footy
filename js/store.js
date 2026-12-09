// Data layer. Two backends behind one API (POLE.api):
//  - live: Supabase, when js/config.js has supabaseUrl and supabaseAnonKey
//  - demo: sample data kept in this browser's localStorage, so the site works with no setup
// Both pages (index.html and admin.html) share the demo data in the same browser,
// so a booking made on the customer site shows up in the admin.
(() => {
  const P = window.POLE, C = window.POLE_CONFIG || {};
  // Demo can also be opened on top of the real database ("?demo" or the demo buttons): fictional venues,
  // bookings kept only in this browser, so players and owners can try online booking and the owner dashboard.
  let forced = false;
  try { if (/[?&]demo\b/.test(location.search)) sessionStorage.setItem("footy-demo", "1"); forced = sessionStorage.getItem("footy-demo") === "1"; } catch (e) {}
  const hasDb = !!(C.supabaseUrl && C.supabaseAnonKey && window.supabase);
  const live = hasDb && !forced;
  const sb = live ? window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey) : null;
  P.live = live;
  P.canDemo = hasDb && !forced;   // a real database is connected, so demo is opt-in
  P.demoOn = forced;              // demo was opted into (can be left)
  P.setDemo = on => {
    try {
      if (on) { sessionStorage.setItem("footy-demo", "1"); sessionStorage.setItem("pole-demo-user", "demo@footy.kz"); sessionStorage.removeItem("pole-demo-out"); }
      else { sessionStorage.removeItem("footy-demo"); sessionStorage.removeItem("pole-demo-user"); sessionStorage.removeItem("pole-demo-out"); }
    } catch (e) {}
    try { history.scrollRestoration = "manual"; } catch (e) {} scrollTo(0, 0);   // open the new mode from the top
    if (location.search) location.replace(location.pathname + location.hash);   // drop ?demo
    else location.reload();
  };
  P.payments = live ? (C.payments || ["venue"]) : ["kaspi", "card", "venue"];

  const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
  const known = ["forbidden", "not_signed_in", "bad_input", "slot_taken", "in_past", "closed", "bad_contact", "bad_duration", "bad_start", "pitch_not_found", "bad_payment", "not_found", "too_many"];
  const rpcErr = (error) => {
    const m = (error && (error.message || "")) || "";
    if (error && error.code === "23P01") fail("slot_taken");
    for (const k of known) if (m.includes(k)) fail(k);
    fail(m || "error");
  };

  // ---------- demo backend ----------
  const KEY = "footy-demo-v6";
  let mem = null;
  // Fictional sample venues for demo mode only (no database configured).
  const PHONE = "+7 700 000 00 00", WA = "77000000000";
  const VENUES = [
    { id: 1, name: "Demo Arena", district: "Almaly", address: { en: "Sample St 1", ru: "ул. Примерная, 1", kz: "Үлгі к-сі, 1" }, amenities: ["ch", "fl", "pk"], rating: 4.8, phone: PHONE, whatsapp: WA, lat: 43.2428, lon: 76.9001, status: "live", active: true },
    { id: 2, name: "Demo Park", district: "Bostandyk", address: { en: "Sample Ave 2", ru: "пр. Примерный, 2", kz: "Үлгі даңғ., 2" }, amenities: ["ch", "fl"], rating: null, phone: PHONE, whatsapp: WA, lat: 43.2366, lon: 76.939, status: "live", active: true }
  ];
  const mk = (id, venue_id, name, format, indoor, open_hour, close_hour) => ({ id, venue_id, name, format, indoor, open_hour, close_hour, active: true,
    price_morning: 5000, price_day: 7000, price_prime: 10000 });
  const PITCHES = [
    mk(1, 1, "№1", 5, false, 0, 24), mk(2, 1, "№2", 7, true, 0, 24), mk(3, 2, "№1", 5, false, 9, 23)
  ];
  const NAMES = ["Даулет", "Арман", "Айдос", "Нурлан", "Ерлан", "Тимур", "Санжар", "Руслан", "Алихан", "Диас", "Мейрам", "Асхат"];
  function rnd(seed) { let s = seed % 2147483647 || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  let codeN = 0;
  const newCode = () => "FT-" + String(100000 + Math.floor(Math.random() * 899999));
  function seed() {
    const r = rnd(20261206), today = P.today(), nowH = P.nowHour(), bookings = [];
    for (const p of PITCHES) for (let d = -7; d < 14; d++) {
      const day = P.addDays(today, d);
      let t = p.open_hour;
      while (t < p.close_hour) {
        const load = t >= 18 ? 0.68 : t < 7 ? 0.08 : t < 10 ? 0.22 : 0.38;
        if (r() < load) {
          const dur = r() < 0.2 && t + 1.5 <= p.close_hour ? 1.5 : 1;
          const past = d < 0 || (d === 0 && t + dur <= nowH);
          const x = r(), src = x < 0.55 ? "app" : x < 0.9 ? "phone" : "walkin";
          const y = r(), status = past ? (y < 0.06 ? "no_show" : y < 0.1 ? "cancelled" : "completed") : "confirmed";
          bookings.push({ id: "d" + (++codeN), pitch_id: p.id, starts_at: P.iso(day, t), ends_at: P.iso(day, t + dur),
            code: "FT-" + String(100000 + Math.floor(r() * 899999)), customer_name: NAMES[Math.floor(r() * NAMES.length)],
            customer_phone: "+7 701 555 " + String(10 + Math.floor(r() * 89)) + " " + String(10 + Math.floor(r() * 89)),
            players: p.format * 2 + (r() < 0.5 ? 0 : 2), total: P.total(p, day, t, dur), payment: src === "app" ? (r() < 0.6 ? "kaspi" : "venue") : "venue",
            status, source: src, note: "", created_at: P.iso(P.addDays(day, -2), 12) });
          t += dur;
        } else t += 1;
      }
    }
    return { v: 6, venues: VENUES, pitches: PITCHES, bookings };
  }
  function db() {
    if (mem) return mem;
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.v === 6) return (mem = d); } catch (e) {}
    mem = seed(); save(); return mem;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) {} }
  const overlaps = (b, pitch_id, s, e) => b.pitch_id === pitch_id && b.status !== "cancelled" && b.starts_at < e && b.ends_at > s;
  const withPitches = v => ({ ...v, pitches: db().pitches.filter(p => p.venue_id === v.id) });
  const demoUser = () => { try { return sessionStorage.getItem("pole-demo-user"); } catch (e) { return mem && mem.user; } };

  const demo = {
    async venues() { return db().venues.filter(v => v.active).map(withPitches).filter(v => v.pitches.some(p => p.active)); },
    async busy(from, to) { return db().bookings.filter(b => b.status !== "cancelled" && b.starts_at < to && b.ends_at > from).map(b => ({ pitch_id: b.pitch_id, starts_at: b.starts_at, ends_at: b.ends_at })); },
    async book(o) {
      const d = db(), p = d.pitches.find(x => x.id === o.pitch_id);
      if (!p) fail("pitch_not_found");
      if (!o.name.trim() || P.digits(o.phone).length < 10) fail("bad_contact");
      const s = o.starts_at, e = new Date(new Date(s).getTime() + o.minutes * 6e4).toISOString();
      if (new Date(s) < new Date()) fail("in_past");
      if (d.bookings.some(b => overlaps(b, p.id, s, e))) fail("slot_taken");
      if (d.bookings.filter(b => b.source === "app" && b.status === "confirmed" && b.ends_at > new Date().toISOString() && P.phone10(b.customer_phone) === P.phone10(o.phone)).length >= 3) fail("too_many");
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
    async session() {
      let u = demoUser();
      // demo opened on purpose: go straight into the sample owner dashboard (unless they just signed out of it)
      if (!u && forced) { let out = null; try { out = sessionStorage.getItem("pole-demo-out"); } catch (e) {} if (!out) { try { sessionStorage.setItem("pole-demo-user", "demo@footy.kz"); } catch (e) {} u = "demo@footy.kz"; } }
      return u ? { email: u } : null;
    },
    async signIn(email, pw) {
      if (email.trim().toLowerCase() !== "demo@footy.kz" || pw !== "footy2026") fail("bad_login");
      try { sessionStorage.setItem("pole-demo-user", "demo@footy.kz"); } catch (e) { db().user = "demo@footy.kz"; }
      return { email: "demo@footy.kz" };
    },
    async signUp() { fail("demo_signup"); },
    async signOut() { try { sessionStorage.removeItem("pole-demo-user"); sessionStorage.setItem("pole-demo-out", "1"); } catch (e) {} if (mem) delete mem.user; },
    async myVenues() { return db().venues.map(withPitches); },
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

    // owners and the Footy team (demo)
    async isAdmin() { return true; },
    async createVenue(o) {
      const d = db(), id = Math.max(...d.venues.map(v => v.id)) + 1;
      d.venues.push({ id, name: o.name, district: o.district, address: { ru: o.address }, amenities: [], rating: null, phone: o.phone, whatsapp: P.digits(o.whatsapp), lat: o.lat, lon: o.lon, status: "pending", active: false });
      let pid = Math.max(...d.pitches.map(p => p.id));
      for (let i = 1; i <= o.count; i++) d.pitches.push({ id: ++pid, venue_id: id, name: "Поле " + i, format: o.format, indoor: o.indoor, open_hour: o.open, close_hour: o.close, active: true, price_morning: o.morning, price_day: o.day, price_prime: o.prime });
      save(); return id;
    },
    async addPitch(venue, format, indoor) { const d = db(), f = d.pitches.find(p => p.venue_id === venue), n = d.pitches.filter(p => p.venue_id === venue).length;
      const p = { ...f, id: Math.max(...d.pitches.map(p => p.id)) + 1, name: "Поле " + (n + 1), format, indoor }; d.pitches.push(p); save(); return p.id; },
    async saveVenue(id, patch) { const v = db().venues.find(x => x.id === id); Object.assign(v, patch); save(); return { ...v }; },
    async adminVenues() { return db().venues.map(v => ({ ...v, owner_email: "demo@footy.kz", pitch_count: db().pitches.filter(p => p.venue_id === v.id).length })).sort((a, b) => (b.status === "pending") - (a.status === "pending")); },
    async setVenueStatus(id, st) { const v = db().venues.find(x => x.id === id); v.status = st; v.active = st === "live"; save(); return true; },
    reset() { mem = seed(); save(); }
  };

  // ---------- live backend (Supabase) ----------
  const L = {
    async venues() {
      const { data, error } = await sb.from("venues").select("id,name,district,address,amenities,rating,phone,whatsapp,map_url,lat,lon,pitches(*)").eq("active", true).order("id");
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
    async signUp(email, pw) { const { error } = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) ? "https://dimasena.github.io/footy/admin.html" : location.href.split("#")[0].split("?")[0] } }); if (error) fail(error.message); return true; },
    async signOut() { await sb.auth.signOut(); },
    async myVenues() {
      const { data, error } = await sb.from("venue_members").select("venues(id,name,district,address,amenities,rating,phone,whatsapp,map_url,lat,lon,status,active,pitches(*))");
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

    async isAdmin() { const { data } = await sb.rpc("is_platform_admin"); return !!data; },
    async createVenue(o) {
      const { data, error } = await sb.rpc("create_venue", { p_name: o.name, p_district: o.district, p_address: o.address, p_phone: o.phone, p_whatsapp: o.whatsapp || "",
        p_lat: o.lat ?? null, p_lon: o.lon ?? null, p_gis: o.gis || null, p_count: o.count, p_format: o.format, p_indoor: o.indoor, p_open: o.open, p_close: o.close,
        p_morning: o.morning, p_day: o.day, p_prime: o.prime });
      if (error) rpcErr(error); return data;
    },
    async addPitch(venue, format, indoor) { const { data, error } = await sb.rpc("add_pitch", { p_venue: venue, p_format: format, p_indoor: indoor }); if (error) rpcErr(error); return data; },
    async saveVenue(id, patch) { const { data, error } = await sb.from("venues").update(patch).eq("id", id).select().single(); if (error) rpcErr(error); return data; },
    async adminVenues() { const { data, error } = await sb.rpc("admin_venues"); if (error) rpcErr(error); return data; },
    async setVenueStatus(id, st) { const { data, error } = await sb.rpc("set_venue_status", { p_venue: id, p_status: st }); if (error) rpcErr(error); return !!data; },
    reset() {}
  };

  P.api = live ? L : demo;
})();
