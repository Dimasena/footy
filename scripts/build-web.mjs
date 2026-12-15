// Copies the Footy website (../site) into www/ for the app, with libraries bundled instead of loaded from CDNs.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
const site = new URL("../../site/", import.meta.url), www = new URL("../www/", import.meta.url), nm = new URL("../node_modules/", import.meta.url);
rmSync(www, { recursive: true, force: true }); mkdirSync(www);
for (const f of ["index.html", "admin.html", "privacy.html", "terms.html", "legal.css", "icon-180.png", "icon-512.png", "icon.svg", "js"]) cpSync(new URL(f, site), new URL(f, www), { recursive: true });
mkdirSync(new URL("js/vendor/", www), { recursive: true });
cpSync(new URL("@supabase/supabase-js/dist/umd/supabase.js", nm), new URL("js/vendor/supabase.js", www));
for (const f of ["leaflet.js", "leaflet.css", "images"]) cpSync(new URL("leaflet/dist/" + f, nm), new URL("js/vendor/" + f, www), { recursive: true });
const swaps = [
  ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js", "js/vendor/supabase.js"],
  ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "js/vendor/leaflet.css"],
  ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "js/vendor/leaflet.js"],
];
for (const f of ["index.html", "admin.html", "privacy.html", "terms.html"]) {
  let s = readFileSync(new URL(f, www), "utf8");
  for (const [a, b] of swaps) s = s.split(a).join(b);
  s = s.replace(/<html lang="([a-z]+)">/, '<html lang="$1" class="native" data-theme="dark">');   // app look: the site's dark theme + app layout
  if (!s.includes('class="native"')) throw new Error(f + ": <html> tag not found");
  s = s.replace(/<link rel="manifest"[^>]*>\n?/g, "");      // the app does not need the web install manifest
  if (/https:\/\/(cdn\.jsdelivr|unpkg)/.test(s.replace(/rel="preconnect" href="[^"]*"/g, ""))) throw new Error(f + " still loads a library from a CDN");
  writeFileSync(new URL(f, www), s);
}
if (!existsSync(new URL("js/config.js", www))) throw new Error("js/config.js missing");
console.log("www/ ready from ../site");
