// Draws the source images for app icons and splash screens from the Footy logo, then @capacitor/assets makes every size.
import sharp from "sharp";
const logo = (x, y, w) => { const h = w * 256 / 384, s = w / 384;
  return `<g transform="translate(${x},${y}) scale(${s})"><rect width="384" height="256" rx="28" fill="#c6f24e"/><path d="M192 0v256M0 72h56v112H0M384 72h-56v112h56" stroke="#14532d" stroke-width="20" fill="none"/><circle cx="192" cy="128" r="52" stroke="#14532d" stroke-width="20" fill="none"/></g>`; };
const svg = (W, H, inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#14532d"/>${inner}</svg>`);
const word = (cx, y, size) => `<text x="${cx}" y="${y}" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="${size}" fill="#ffffff" letter-spacing="2">Footy</text>`;
await sharp(svg(1024, 1024, logo(152, 256, 720))).png().toFile("assets/icon-only.png");
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${logo(272, 352, 480)}</svg>`)).png().toFile("assets/icon-foreground.png");
await sharp(svg(1024, 1024, "")).png().toFile("assets/icon-background.png");
for (const f of ["splash.png", "splash-dark.png"]) await sharp(svg(2732, 2732, logo(1066, 1066, 600) + word(1366, 1620, 150))).png().toFile("assets/" + f);
console.log("assets/ ready");
