const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  fs = require("fs");
// All browser requests are intercepted. Only synthetic bookings and test identities are used.
const site = require("node:path").resolve(__dirname, "..");
const operator = "operator@example.test";
const fixtureHash = require("node:crypto")
  .createHash("sha256")
  .update(operator)
  .digest("hex");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const mode of ["operator", "otherAdmin", "owner", "demo"]) {
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      const errors = [];
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.log(e.message);
      });
      p.setDefaultTimeout(4500);
      const email = mode === "otherAdmin" ? "other@example.test" : operator,
        admin = mode !== "owner";
      const venues = Array.from({ length: 47 }, (_, i) => ({
        id: i + 1,
        name: "Arena " + (i + 1),
        active: true,
        status: "live",
        pitches: [
          {
            name: "Pitch 1",
            id: 101 + i,
            active: true,
            open_hour: 8,
            close_hour: 24,
            format: 5,
          },
        ],
      }));
      const time = (d) => new Date(Date.now() + 86400000 * d).toISOString();
      const bookings = Array.from({ length: 505 }, (_, i) => ({
        id: "id" + i,
        pitch_id: 101 + (i % 47),
        starts_at: time(i === 46 ? 25 : i === 0 ? 0 : -600 + i),
        ends_at: time((i === 46 ? 25 : i === 0 ? 0 : -600 + i) + 1 / 24),
        customer_name: "Test " + i,
        customer_phone: "77000000000",
        code: "FT-" + i,
        status: i === 46 ? "pending" : "confirmed",
        total: 5000,
        source: "app",
        payment: "venue",
        players: 10,
      })).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      let updates = [],
        pages = 0;
      await p.addInitScript(
        ({ email }) => {
          const timer = window.setInterval;
          window.setInterval = (fn, ms, ...args) =>
            ms === 30000 && String(fn).includes("loadBookings")
              ? ((window.pollNow = fn), 0)
              : timer(fn, ms, ...args);
          const user = {
            email,
            email_confirmed_at: new Date().toISOString(),
            id: "1234",
          };
          localStorage.setItem(
            "sb-test-auth-token",
            JSON.stringify({
              user,
              expires_at: Math.floor(Date.now() / 1000) + 5000,
              access_token: "dummy",
              refresh_token: "dummy",
            })
          );
        },
        { email }
      );
      await p.route("**/*", async (r) => {
        const u = new URL(r.request().url()),
          x = u.pathname,
          q = u.searchParams;
        if (u.hostname === "localhost") {
          if (x === "/js/config.js")
            return r.fulfill({
              contentType: "text/javascript",
              body: 'window.POLE_CONFIG={supabaseUrl:"https://test.supabase.co",supabaseAnonKey:"dummy"}',
            });
          // Substitute a synthetic operator fingerprint only in the browser fixture.
          if (x === "/js/store.js") {
            const js = fs.readFileSync(site + x, "utf8");
            const body = js.replace(
              /"[a-f0-9]{64}"/,
              JSON.stringify(fixtureHash)
            );
            assert.notEqual(body, js);
            return r.fulfill({ contentType: "text/javascript", body });
          }
          if (fs.existsSync(site + x)) return r.fulfill({ path: site + x });
        }
        if (u.hostname === "cdn.jsdelivr.net")
          return r.fulfill({
            path:
              __dirname +
              "/node_modules/@supabase/supabase-js/dist/umd/supabase.js",
          });
        if (u.hostname !== "test.supabase.co") return r.abort();
        let json;
        if (x.endsWith("/user")) json = { email, email_confirmed_at: time(-1) };
        else if (x.endsWith("/is_platform_admin")) json = admin;
        else if (x.endsWith("/venues")) json = venues;
        else if (x.endsWith("/venue_members")) json = [{ venues: venues[0] }];
        else if (x.endsWith("/bookings")) {
          if (r.request().method() === "PATCH") {
            let id = q.get("id").slice(3);
            updates.push(id);
            json = Object.assign(
              bookings.find((b) => b.id === id),
              r.request().postDataJSON()
            );
          } else {
            let ids = q.get("pitch_id").slice(4, -1).split(",").map(Number);
            if (mode !== "operator" && ids.length !== 1)
              errors.push("unexpected combined request");
            let offset = Number(q.get("offset"));
            pages++;
            json = bookings
              .filter(
                (b) =>
                  ids.includes(b.pitch_id) &&
                  (!q.has("starts_at") ||
                    b.starts_at < q.get("starts_at").slice(3)) &&
                  (!q.has("ends_at") || b.ends_at > q.get("ends_at").slice(3))
              )
              .slice(offset, offset + Number(q.get("limit")));
          }
        } else throw Error(x);
        return r.fulfill({ json });
      });
      await p.goto(
        "https://localhost/admin.html" +
          (mode === "demo" ? "?demo" : "") +
          "#list"
      );
      await p.locator("#v-list").waitFor({ state: "visible" });
      const count = () => p.locator("#listBox tbody tr").count();
      assert.equal(
        await p.locator("#venueSel option[value=all]").count(),
        mode === "operator" ? 1 : 0
      );
      if (mode === "operator") {
        assert.equal(await count(), 505);
        assert.equal(pages, 2);
        for (const l of ["ru", "kz", "en"]) {
          await p.locator("#lang2 [data-l=" + l + "]").click();
          console.log(
            l,
            await p.locator("#venueSel option:checked").innerText(),
            await p
              .locator("#listBox .scroll")
              .evaluate((e) => e.scrollWidth - e.clientWidth)
          );
          assert(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth
            )
          );
        }
        await p.fill("#q", "Arena 47");
        assert.equal(await count(), 10);
        await p.selectOption("#stFilter", "pending");
        assert.equal(await count(), 1);
        await p.click("tr[data-b=id46]");
        assert((await p.innerText("#panel")).includes("Arena 47"));
        await p.fill("#m_ctotal", "8500");
        await p.click("[data-st=confirmed]");
        await p.waitForSelector("#sheet.open", { state: "hidden" });
        assert.deepEqual(updates, ["id46"]);
        assert.equal(await count(), 0);
        await p.fill("#q", "");
        await p.selectOption("#stFilter", "all");
        await p.selectOption("#venueSel", "47");
        assert.equal(await count(), 10);
        await p.selectOption("#venueSel", "all");
        await p.click("[data-r=today]");
        assert.equal(await count(), 1);
        await p.click("#tabbar [data-tab=sched]");
        assert.equal(await p.inputValue("#venueSel"), "47");
        await p.setViewportSize({ width: 1300, height: 850 });
        await p.click("#tabs [data-tab=list]");
        assert.equal(await p.inputValue("#venueSel"), "all");
        await p.click("[data-r=all]");
        assert.equal(await count(), 505);
        await p.click("#tabs [data-tab=sched]");
        bookings.push({
          ...bookings.at(-1),
          id: "incoming",
          status: "pending",
          pitch_id: 102,
          starts_at: time(26),
          ends_at: time(26.05),
        });
        await p.evaluate(() => window.pollNow());
        assert((await p.innerText("#toast")).includes("Arena 2"));
        await p.click("#toast");
        assert.equal(await count(), 506);
        await p.click("tr[data-b=incoming]");
        await p.click("[data-st=cancelled]");
        await p.click("[data-st=cancelled]");
        await p.waitForSelector("#sheet.open", { state: "hidden" });
        assert.deepEqual(updates, ["id46", "incoming"]);
        assert.equal(bookings.at(-1).status, "cancelled");
      } else assert.equal(await p.locator("[data-r=all]").count(), 0);
      const nav = mode === "operator" ? "#tabs" : "#tabbar";
      await p.click(nav + " [data-tab=prices]");
      const cards = p.locator("#venueCards [data-venue]");
      if (mode === "operator") {
        assert.equal(await cards.count(), 47);
        assert.equal(await p.inputValue("#venueSel"), "all");
        await p.setViewportSize({ width: 390, height: 844 });
        for (const lang of ["ru", "kz", "en"]) {
          await p.click("#lang2 [data-l=" + lang + "]");
          assert(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth
            )
          );
          assert.equal(await cards.count(), 47);
        }
        await p.fill("#venueSearch", "Arena 47");
        assert.equal(await cards.count(), 1);
        await cards.first().click();
        assert.equal(await p.inputValue("#venueSel"), "47");
        assert.equal(await p.innerText("#cfSub"), "Arena 47");
        await p.fill("#c_address", "Draft");
        await p.evaluate(() => window.pollNow());
        assert.equal(await p.inputValue("#c_address"), "Draft");
        await p.click("#backVenues");
        assert.equal(await cards.count(), 1);
        await p.fill("#venueSearch", "");
        await p.selectOption("#venueSel", "2");
        assert.equal(await p.innerText("#cfSub"), "Arena 2");
        await p.selectOption("#venueSel", "all");
        assert.equal(await cards.count(), 47);
        await p.click("#tabbar [data-tab=list]");
        assert.equal(await p.inputValue("#venueSel"), "all");
      } else {
        assert.equal(await cards.count(), 0);
        assert.equal(await p.locator("#venueSel option[value=all]").count(), 0);
        assert(await p.isVisible("#venueEditor"));
        assert(!(await p.isVisible("#backVenues")));
      }
      assert.deepEqual(errors, []);
      console.log(mode, "OK");
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
