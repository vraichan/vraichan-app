// Serveur d'essai : sert les pages du suivi, relaie /rest/v1 vers PostgREST, joue la fonction suivi-depart et un faux service de notifications.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto"; import { pathToFileURL } from "node:url";
const site = process.argv[2], PORT = 8080, SECRET = "cle-d-essai-locale-de-32-caracteres-mini";
const { prevenir } = await import(pathToFileURL(path.join(site, "supabase/functions/suivi-depart/push.js")));
const cles = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const privee = await crypto.subtle.exportKey("jwk", cles.privateKey), publique = Buffer.from(await crypto.subtle.exportKey("raw", cles.publicKey)).toString("base64url");
export const jwt = (d) => { const c = [{ alg: "HS256", typ: "JWT" }, { exp: 4102444800, ...d }].map((x) => Buffer.from(JSON.stringify(x)).toString("base64url")).join("."); return c + "." + crypto.createHmac("sha256", SECRET).update(c).digest("base64url"); };
const notifs = []; let coupure = false, vitesse = 1;
const lire = (q) => new Promise((ok) => { const b = []; q.on("data", (x) => b.push(x)); q.on("end", () => ok(Buffer.concat(b))); });
const base = async (nom, corps, jeton) => (await fetch("http://127.0.0.1:3001/rpc/" + nom, { method: "POST", headers: { "Content-Type": "application/json", ...(jeton && { Authorization: "Bearer " + jeton }) }, body: JSON.stringify(corps) })).json();
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2" };
http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x"), H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
  const j = (o, s = 200) => { r.writeHead(s, { ...H, "Content-Type": "application/json" }); r.end(JSON.stringify(o)); };
  if (q.method === "OPTIONS") { r.writeHead(204, H); return r.end(); }
  if (u.pathname === "/essai/jwt") return j({ jwt: jwt({ role: "authenticated", sub: u.searchParams.get("sub") }) });
  if (u.pathname === "/essai/notifs") return j({ notifs, publique });
  if (u.pathname === "/essai/coupure") { coupure = u.searchParams.get("oui") === "1"; return j({ coupure }); }
  if (u.pathname === "/essai/vitesse") { vitesse = Number(u.searchParams.get("x")); return j({ vitesse }); }          // horloge du téléphone accélérée
  if (coupure && /^\/(rest|functions)\//.test(u.pathname)) return q.socket.destroy();     // comme une perte de réseau
  if (u.pathname === "/functions/v1/suivi-depart") {
    const { jeton } = JSON.parse(await lire(q)), a = await base("suivi_a_prevenir", { p_jeton: jeton }, jwt({ role: "service_role" }));
    const n = await prevenir(a, privee, publique, "mailto:essai@example.com", async (url, o) => { notifs.push({ url, entetes: o.headers }); return { ok: true }; });
    return j({ prevenus: n });
  }
  if (vitesse !== 1 && u.pathname === "/rest/v1/rpc/suivi_positions") {
    const c = JSON.parse(await lire(q)); c.p_points.forEach((p) => { p.age /= vitesse; }); return j(await base("suivi_positions", c));
  }
  if (u.pathname.startsWith("/rest/v1/")) {
    const h = { ...q.headers }; delete h.host; delete h.connection; if (!/^Bearer ey/.test(h.authorization || "")) delete h.authorization;
    const p = http.request({ host: "127.0.0.1", port: 3001, path: q.url.replace("/rest/v1", ""), method: q.method, headers: h }, (s) => { for (const k in s.headers) if (k.startsWith("access-control")) delete s.headers[k]; r.writeHead(s.statusCode, { ...s.headers, ...H }); s.pipe(r); });
    p.on("error", () => j({ message: "base" }, 502)); return q.pipe(p);
  }
  if (u.pathname === "/suivi/config.js") {
    r.writeHead(200, { "Content-Type": MIME[".js"] });
    return r.end(fs.readFileSync(path.join(site, "suivi/config.js"), "utf8").replace(/URL: "[^"]+"/, `URL: location.origin`).replace(/PAGE: "[^"]+"/, `PAGE: location.origin + "/suivi/"`).replace(/VAPID_PUBLIQUE: ""/, `VAPID_PUBLIQUE: "${publique}"`));
  }
  const f = path.join(site, path.normalize(u.pathname).replace(/\/$/, "/index.html"));
  if (!f.startsWith(site) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r);
}).listen(PORT, "0.0.0.0", () => console.log("prêt"));
