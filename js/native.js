// Only does something inside the Footy iOS/Android app (Capacitor). On the website it is a no-op.
(function () {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  const Pl = C.Plugins || {};
  document.documentElement.classList.add("native", "native-" + C.getPlatform());

  // Calls, WhatsApp, 2GIS routes and other sites open in their own apps, not inside Footy
  const openOut = url => {
    if (Pl.AppLauncher) Pl.AppLauncher.openUrl({ url }).catch(() => { location.href = url; });
    else location.href = url;
  };
  // One language button: the app shows only the current language, a tap moves to the next one.
  document.addEventListener("click", e => {
    const on = e.target.closest && e.target.closest(".lang button.on"); if (!on) return;
    const all = [...on.parentNode.querySelectorAll("button")], next = all[(all.indexOf(on) + 1) % all.length];
    if (next === on) return;
    e.preventDefault(); e.stopImmediatePropagation(); next.click();
  }, true);
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    const href = a.getAttribute("href");
    if (/^(tel:|mailto:|sms:|whatsapp:|dgis:)/i.test(href) || (/^https?:/i.test(a.href) && new URL(a.href).host !== location.host)) {
      e.preventDefault();
      if (Pl.Haptics) Pl.Haptics.impact({ style: "LIGHT" }).catch(() => {});
      openOut(a.href);
    }
  }, true);

  // Android back button: close an open sheet, then owner page -> players page, then other tab -> first tab, then leave.
  // (WebView's own history is not reliable here: after opening admin.html it still reports canGoBack = false.)
  if (Pl.App) Pl.App.addListener("backButton", () => {
    if (document.querySelector(".sheet.open")) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return; }
    if (/admin\.html$/.test(location.pathname)) { location.href = "index.html"; return; }
    const h = location.hash.slice(1);
    if (h && h !== "find") { location.hash = "find"; return; }
    Pl.App.exitApp();
  });

  // Status bar colours are set natively (SystemBars config + MainActivity), not from here.
  if (Pl.SplashScreen) window.addEventListener("load", () => Pl.SplashScreen.hide().catch(() => {}));
})();
