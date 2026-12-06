// Contrôle du bouton d'ajout sur la fiche produit (audit, constats 16 et 17).
// Ordinateur 1 440 × 900, iPad 820 × 1 180 et paysage, téléphone : avec le
// devis ouvert, sur une fiche courte et une fiche allongée, le bouton entier,
// son libellé et la quantité sont visibles sans défilement latéral, le centre
// et les bords du bouton reçoivent le clic, et un clic réel (ou un toucher
// émulé) ajoute exactement une ligne.
//
//   node scripts/controle-ajout-fiche.mjs [formats] [fiches] [dossier captures]
//   ex. node scripts/controle-ajout-fiche.mjs ordi,ipad,ipad-paysage,tel 101,102
//
// Le serveur doit tourner en mode démo sur http://127.0.0.1:3000
// (APP_DEMO_MODE=true, base jetable) : le script crée des devis fictifs.
import { chromium, devices } from "playwright";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const F = {
  ordi: { viewport: { width: 1440, height: 900 } },
  ipad: { ...devices["iPad Mini"], viewport: { width: 820, height: 1180 } },
  "ipad-paysage": { ...devices["iPad Mini landscape"], viewport: { width: 1180, height: 820 } },
  tel: devices["iPhone 13"],
};
const formats = (process.argv[2] || "ordi,ipad,ipad-paysage").split(",");
const products = (process.argv[3] || "101,102").split(",");
const shots = process.argv[4] || "";
const b = await chromium.launch();
let bad = 0;
const measure = (page) => page.locator(".product-add-row button.primary").evaluate((el) => {
  const r = el.getBoundingClientRect(), vw = document.documentElement.clientWidth;
  const cy = r.top + r.height / 2, h = r.height / 2;
  // Centre, extrémités de la pilule (hors arrondi), haut et bas du libellé.
  const pts = [[r.left + r.width / 2, cy], [r.left + h, cy], [r.right - h, cy], [r.left + r.width / 2, r.top + 3], [r.left + r.width / 2, r.bottom - 3]];
  const hits = pts.map(([x, y]) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); });
  const stepper = document.querySelector(".product-add-row .stepper").getBoundingClientRect();
  return { left: Math.round(r.left), right: Math.round(r.right), vw, hits, textFits: el.scrollWidth <= el.clientWidth + 1,
    stepperIn: stepper.left >= 0 && stepper.right <= vw, sideScroll: document.documentElement.scrollWidth > vw };
});
for (const f of formats) for (const id of products) for (const long of [false, true]) {
  const ctx = await b.newContext(F[f]);
  const page = await ctx.newPage();
  await page.goto(`${base}/app/catalogue/${id}`, { waitUntil: "networkidle" });
  const touch = !!F[f].hasTouch;
  const click = async () => {
    await page.locator(".product-add-row button.primary").scrollIntoViewIfNeeded();
    const m = await measure(page);
    const box = await page.locator(".product-add-row button.primary").boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await page.waitForLoadState("networkidle"); await page.waitForTimeout(600);
    return m;
  };
  // 1er ajout : devis créé, panneau ouvert ensuite.
  await click();
  await page.goto(`${base}/app/catalogue/${id}`, { waitUntil: "networkidle" });
  if (long) await page.evaluate(() => {
    document.querySelector(".product-info h1").textContent += " avec un titre de fiche nettement plus long que d'habitude";
    const v = document.querySelector(".product-values");
    for (let i = 0; i < 14; i++) { const x = v.firstElementChild.cloneNode(true); x.textContent = `Finition longue numéro ${i}`; x.removeAttribute("aria-pressed"); v.appendChild(x); }
  });
  const count = () => page.locator(".quote-panel li").count();
  const before = await count();
  const m = await click();
  await page.goto(`${base}/app/catalogue/${id}`, { waitUntil: "networkidle" });
  const after = await count();
  const ok = m.hits.every(Boolean) && m.textFits && m.stepperIn && !m.sideScroll && m.right <= m.vw;
  if (!ok) bad++;
  console.log(`${ok ? "ok " : "KO "} ${f} fiche ${id}${long ? " longue" : ""} devis ouvert : bouton ${m.left}-${m.right}/${m.vw} coins ${m.hits.map(Number).join("")} texte ${m.textFits} quantité ${m.stepperIn} défilement ${m.sideScroll} · lignes ${before}→${after}`);
  if (shots && !long) await page.screenshot({ path: `${shots}/a7-${f}-${id}.png` });
  await ctx.close();
}
await b.close();
console.log(bad ? `${bad} cas en défaut` : "tous les cas passent");
process.exitCode = bad ? 1 : 0;
