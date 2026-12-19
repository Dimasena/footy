// Who runs Footy, shown on the legal pages and in the site footer.
window.FOOTY = {
  operator: { ru: "Dilman Nurdila", kz: "Dilman Nurdila", en: "Dilman Nurdila" },
  email: "hello@footy.kz"
};
FOOTY.mailLink = `<a href="mailto:${FOOTY.email}">${FOOTY.email}</a>`;

// Draws a legal page (privacy.html, terms.html) in the chosen language, with the kz/ru/en switch.
// DOC[lang] = { title, upd(date), back, html(operatorName) }
FOOTY.renderLegal = (DOC, UPDATED) => {
  const P = window.POLE, $ = id => document.getElementById(id);
  let L = P.lang();
  const draw = () => {
    const d = DOC[L];
    document.documentElement.lang = L === "kz" ? "kk" : L;
    document.title = "Footy — " + d.title;
    $("h1").textContent = d.title;
    $("upd").textContent = d.upd(UPDATED[L]);
    $("doc").innerHTML = d.html(P.esc(FOOTY.operator[L])) + `<a class="back" href="index.html">${d.back}</a>`;
    $("lang").innerHTML = P.LANGS.map(l => `<button type="button" data-l="${l}" class="${l === L ? "on" : ""}">${{ kz: "Қаз", ru: "Рус", en: "Eng" }[l]}</button>`).join("");
  };
  $("lang").addEventListener("click", e => {
    const b = e.target.closest("button[data-l]"); if (!b) return;
    L = b.dataset.l; P.setLang(L); draw();
  });
  draw();
};
