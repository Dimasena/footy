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

  if (Pl.StatusBar) {
    Pl.StatusBar.setStyle({ style: "DARK" }).catch(() => {});   // light text on the green header
    if (C.getPlatform() === "android") Pl.StatusBar.setBackgroundColor({ color: "#14532d" }).catch(() => {});
  }
  if (Pl.SplashScreen) window.addEventListener("load", () => Pl.SplashScreen.hide().catch(() => {}));
})();
