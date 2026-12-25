// Parcours complet dans un navigateur, avec une livraison et des positions fictives :
// VRAICHAN prépare, le chauffeur part, le client est prévenu et suit, coupure de réseau, pause, arrivée.
// Usage : node parcours.mjs [dossier des images]
import assert from "node:assert/strict"; import fs from "node:fs"; import { createRequire } from "node:module"; import crypto from "node:crypto";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const B = "http://127.0.0.1:8080", SORTIE = process.argv[2]; if (SORTIE) fs.mkdirSync(SORTIE, { recursive: true });
let n = 0; const ok = (nom, v) => { assert.ok(v, nom); n++; console.log("ok  " + nom); };
const TUILE = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e7ecdf"/><path d="M0 0H256M0 0V256M0 128H256M128 0V256" stroke="#d3dccb" stroke-width="2"/><text x="10" y="248" font-family="Arial" font-size="11" fill="#9aa890">fond de carte d\'essai</text></svg>');
// Trajet fictif de l'ouest d'Abidjan vers la Riviera (positions inventées)
const P = [[5.4180, -4.1650], [5.4150, -4.1500], [5.4090, -4.1330], [5.4010, -4.1180], [5.3920, -4.1010], [5.3850, -4.0830], [5.3800, -4.0640], [5.3760, -4.0440], [5.3725, -4.0240], [5.3690, -4.0040], [5.3650, -3.9850], [5.3625, -3.9730], [5.3610, -3.9665]];
const DEST = [5.3600, -3.9650];
const nav = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: process.env.CHROMIUM ? ["--no-sandbox"] : [] });
async function telephone(opt = {}) {
  const c = await nav.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Africa/Abidjan",
    userAgent: "Mozilla/5.0 (Linux; Android 13; TECNO) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", ...opt });
  await c.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: TUILE }));
  if (process.env.SUPABASE_JS) await c.route("https://cdn.jsdelivr.net/**", (r) => r.fulfill({ contentType: "text/javascript", path: process.env.SUPABASE_JS }));
  const p = await c.newPage(); p.erreurs = []; p.on("pageerror", (e) => p.erreurs.push(String(e))); return p;
}
let img = 0; const photo = async (nom, ...ps) => { if (!SORTIE) return; img++; for (const [k, p] of ps) await p.screenshot({ path: `${SORTIE}/${String(img).padStart(2, "0")}-${nom}-${k}.png` }); };
const texte = (p, s) => p.locator(s).innerText();

// 1. VRAICHAN prépare la livraison
const eq = await telephone({ viewport: { width: 1100, height: 900 }, isMobile: false, deviceScaleFactor: 1 });
const { jwt } = await (await fetch(B + "/essai/jwt?sub=00000000-0000-0000-0000-000000000001")).json();
await eq.goto(B + "/suivi/equipe.html"); await eq.waitForSelector("#v-connexion:not(.cache)"); ok("page équipe fermée sans connexion", !(await eq.isVisible("#v-gestion")));
await eq.evaluate((j) => localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: j, refresh_token: "x", token_type: "bearer", expires_in: 1e9, expires_at: 4102444800, user: { id: "00000000-0000-0000-0000-000000000001" } })), jwt);
await eq.reload(); await eq.waitForSelector("#v-gestion:not(.cache)");
await eq.selectOption("#commande", "20000000-0000-0000-0000-00000000000a");
ok("la commande remplit le client et le chargement", (await eq.inputValue("#client_nom")) === "Quincaillerie Essai A" && (await eq.inputValue("#chargement")).includes("30 t"));
await eq.fill("#chauffeur_nom", "Koffi Essai"); await eq.fill("#chauffeur_tel", "05 00 00 00 09"); await eq.fill("#camion", "1234 AB 01"); await eq.fill("#position", "n'importe quoi");
await eq.click("#f button[type=submit]"); ok("position de chantier illisible signalée", (await texte(eq, "#m")).includes("illisible"));
await eq.fill("#position", DEST.join(", ")); await eq.click("#f button[type=submit]"); await eq.waitForSelector("text=Livraison prête");
const ligne = eq.locator("#t tr").first(), hrefChauffeur = decodeURIComponent(await ligne.locator("a", { hasText: "Lien au chauffeur" }).getAttribute("href")), lienChauffeur = /(http\S+chauffeur\.html#[0-9a-f]{32})/.exec(hrefChauffeur)[1];
const lienClient = await ligne.locator("a", { hasText: "Voir la carte" }).getAttribute("href");
ok("message WhatsApp du chauffeur prêt pour son numéro", hrefChauffeur.startsWith("https://wa.me/2250500000009?text=Bonjour Koffi Essai"));
if (SORTIE) await eq.screenshot({ path: SORTIE + "/00-equipe.png" });

// 2. Le client ouvre son lien avant le départ et demande à être prévenu
const cl = await telephone(); await cl.addInitScript(() => {            // faux service de notifications du téléphone
  window.Notification = class { static permission = "default"; static async requestPermission() { this.permission = "granted"; return "granted"; } };
  PushManager.prototype.subscribe = async (o) => { window.__cle = o.applicationServerKey.length; return { endpoint: "https://fcm.googleapis.com/fcm/send/essai-telephone-1" }; };
});
await cl.goto(lienClient); await cl.waitForSelector("text=Votre livraison se prépare"); ok("avant le départ : pas de carte", !(await cl.isVisible("#carte")));
await cl.click("#prevenir"); await cl.waitForSelector("text=C'est noté"); ok("clé de notification au bon format", (await cl.evaluate(() => window.__cle)) === 65);

// 3. Le chauffeur : refus de la localisation, puis départ
const refus = await telephone(); await refus.goto(lienChauffeur); await refus.waitForSelector("text=Bonjour Koffi"); ok("bouton de départ bloqué sans l'accord", await refus.isDisabled("#partir"));
await refus.check("#accord"); await refus.click("#partir"); await refus.waitForSelector("#erreur:not(.cache)"); ok("localisation refusée : pas de faux départ", (await texte(refus, "#erreur")).includes("refuse de donner la position"));
const ch = await telephone({ permissions: ["geolocation"], geolocation: { latitude: P[0][0], longitude: P[0][1], accuracy: 9 } });
await fetch(B + "/essai/vitesse?x=9.5"); await ch.clock.install(); await ch.goto(lienChauffeur); await ch.waitForSelector("text=Bonjour Koffi"); await photo("avant", ["chauffeur", ch], ["client", cl]);
await ch.check("#accord"); await ch.click("#partir"); await ch.waitForSelector("h1:has-text('En route')");
await ch.waitForFunction(() => document.getElementById("envoi").textContent.includes("Position envoyée"));
const wa = decodeURIComponent(await ch.getAttribute("#prevenir", "href")); ok("message WhatsApp du client : bon numéro, son lien, pas celui du chauffeur", wa.startsWith("https://wa.me/2250700000001?text=Bonjour Quincaillerie Essai A") && wa.includes(lienClient) && !wa.includes("chauffeur.html"));

// 4. Le client est prévenu
let nt; for (let i = 0; i < 20 && !(nt = await (await fetch(B + "/essai/notifs")).json()).notifs.length; i++) await new Promise((r) => setTimeout(r, 200));
ok("notification de départ envoyée une fois", nt.notifs.length === 1 && nt.notifs[0].url.endsWith("essai-telephone-1"));
{ const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(nt.notifs[0].entetes.Authorization), [h, c, s] = t.split("."), brut = Buffer.from(k, "base64url");
  const cle = await crypto.subtle.importKey("raw", brut, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  ok("signature de la notification valable", await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, cle, Buffer.from(s, "base64url"), Buffer.from(h + "." + c)) && JSON.parse(Buffer.from(c, "base64url")).aud === "https://fcm.googleapis.com"); }
await ch.request.post(B + "/functions/v1/suivi-depart", { data: { jeton: lienChauffeur.slice(-32) } }); ok("pas de deuxième notification", (await (await fetch(B + "/essai/notifs")).json()).notifs.length === 1);

const rafraichir = async () => { await cl.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await cl.waitForTimeout(500); };
const pos = () => cl.evaluate(() => { const m = document.querySelector(".camion").closest(".leaflet-marker-icon"); return m && m.getBoundingClientRect().x; });
const avancer = async (i) => { await ch.context().setGeolocation({ latitude: P[i][0], longitude: P[i][1], accuracy: 9 }); await ch.waitForTimeout(700); await ch.clock.runFor(16000); await ch.waitForTimeout(500); };
await rafraichir(); await cl.waitForSelector("text=Votre camion est en route"); ok("le client voit la carte", await cl.isVisible("#carte .camion")); await photo("depart", ["chauffeur", ch], ["client", cl]);

// 5. Le camion avance
let x0 = await pos(); const kms = [];
for (let i = 1; i <= 5; i++) { await avancer(i); await rafraichir(); kms.push(parseFloat((/environ ([\d,]+) km/.exec(await texte(cl, "#texte")) || [])[1]?.replace(",", "."))); await photo("route", ["chauffeur", ch], ["client", cl]); }
ok("le camion avance sur la carte du client", (await pos()) > x0 && kms.every((k, i) => !i || k < kms[i - 1])); console.log("    km restants vus par le client : " + kms.join(" > "));

// 6. Coupure de réseau : rien n'est perdu
await fetch(B + "/essai/coupure?oui=1"); for (let i = 6; i <= 8; i++) await avancer(i);
ok("hors réseau : le chauffeur garde ses positions", JSON.parse(await ch.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("vraichan_file"))))).length >= 3); await photo("coupure", ["chauffeur", ch], ["client", cl]);
await fetch(B + "/essai/coupure?oui=0"); await ch.evaluate(() => dispatchEvent(new Event('online'))); await ch.waitForTimeout(800); await rafraichir();
{ const e = await cl.request.post(B + "/rest/v1/rpc/suivi_client_voir", { data: { p_jeton: lienClient.slice(-32) } }).then((r) => r.json()); const o = e.trace.map((t) => P.findIndex((p) => p[0] === t[0])); console.log("    trajet reçu : " + o.join(" ")); ok("réseau revenu : les positions prises pendant la coupure sont là, dans l'ordre", e.lat === P[8][0] && [2, 3, 4, 5, 6, 7, 8].every((i) => o.includes(i)) && o.every((x, i) => !i || x >= o[i - 1])); } await photo("rattrapage", ["chauffeur", ch], ["client", cl]);

// 7. Pause
await ch.click("#pause"); await ch.waitForSelector("h1:has-text('en pause')"); const av = await cl.request.post(B + "/rest/v1/rpc/suivi_client_voir", { data: { p_jeton: lienClient.slice(-32) } }).then((r) => r.json());
await avancer(9); const ap = await cl.request.post(B + "/rest/v1/rpc/suivi_client_voir", { data: { p_jeton: lienClient.slice(-32) } }).then((r) => r.json()); ok("en pause : aucune position ne part", av.position_le === ap.position_le && ap.en_pause);
await rafraichir(); ok("le client est informé de la pause", (await texte(cl, "#texte")).includes("en pause")); await ch.click("#pause"); await ch.waitForSelector("h1:has-text('En route')");

// 8. Arrivée
for (let i = 10; i < P.length; i++) { await avancer(i); await rafraichir(); await photo("fin", ["chauffeur", ch], ["client", cl]); }
ok("à l'approche : « Votre camion arrive »", (await texte(cl, "#titre")) === "Votre camion arrive");
await ch.click("#livrer"); ok("un seul appui ne termine pas la livraison", (await texte(ch, "#livrer")).includes("Appuyez encore")); await ch.click("#livrer"); await ch.waitForSelector("text=Livraison terminée");
await rafraichir(); await cl.waitForSelector("text=Votre livraison est arrivée"); ok("arrivée : la carte disparaît chez le client", !(await cl.isVisible("#carte"))); await photo("arrivee", ["chauffeur", ch], ["client", cl]);
await avancer(3); const fin = await cl.request.post(B + "/rest/v1/rpc/suivi_client_voir", { data: { p_jeton: lienClient.slice(-32) } }).then((r) => r.json()); ok("après l'arrivée : le partage est vraiment arrêté", fin.lat === null && fin.trace.length === 0);

// 9. Autres cas
const au = await telephone(); await au.goto(B + "/suivi/#" + "0".repeat(32)); await au.waitForSelector("text=Ce lien ne correspond à aucune livraison"); ok("lien inventé : rien à voir", !(await au.isVisible("#carte")));
await cl.goto(B + "/suivi/"); await cl.waitForTimeout(300); ok("sans lien : la liste de ses livraisons sur ce téléphone", (await texte(cl, "#liste")).includes("ESSAI-001"));
await au.goto(B + "/suivi/"); await au.fill("#lien", "http://x/suivi/#123"); await au.click("#ouvrir"); ok("lien collé incomplet : signalé", (await texte(au, "#texte")).includes("pas complet"));
await au.fill("#lien", lienClient); await au.click("#ouvrir"); await au.waitForSelector("text=Votre livraison est arrivée"); ok("lien collé : ouvre la livraison", true);
for (const [k, p] of Object.entries({ eq, cl, ch, au, refus })) ok("aucune erreur de page (" + k + ")", (console.log(p.erreurs.join("\n")), p.erreurs.length === 0));
const debord = await ch.evaluate(() => document.documentElement.scrollWidth <= innerWidth); ok("la page tient sur un téléphone", debord);
await nav.close(); console.log(`\n${n} vérifications, 0 échec`);
