// Qui voit quoi : chaque règle est essayée contre une vraie base PostgreSQL et PostgREST, comme chez Supabase.
import assert from "node:assert/strict";
const B = "http://127.0.0.1:8080";
const jwt = async (n) => (await (await fetch(`${B}/essai/jwt?sub=00000000-0000-0000-0000-${n.padStart(12, "0")}`)).json()).jwt;
const gerant = await jwt("1"), A = await jwt("a"), Bn = await jwt("b");
async function http(m, ch, corps, j) { const r = await fetch(B + "/rest/v1/" + ch, { method: m, headers: { "Content-Type": "application/json", ...(j && { Authorization: "Bearer " + j }) }, body: corps && JSON.stringify(corps) }); const t = await r.text(); return { s: r.status, d: t ? JSON.parse(t) : null }; }
const f = (n, c, j) => http("POST", "rpc/" + n, c, j);
let n = 0; const ok = (nom, v) => { assert.ok(v, nom); n++; console.log("ok  " + nom); };
const creer = async (x = {}) => (await f("suivi_creer", { p: { client_nom: "Awa Essai", client_tel: "07 00 00 00 01", chauffeur_nom: "Koffi Essai", ...x } }, gerant)).d[0];

for (const [q, j] of [["visiteur", null], ["client A", A]]) {
  ok(q + " ne peut pas créer une livraison", (await f("suivi_creer", { p: { client_nom: "x", chauffeur_nom: "y" } }, j)).s >= 400);
  for (const t of ["suivi_livraisons", "suivi_points", "suivi_abonnes"]) {
    const r = await http("GET", t, null, j); ok(q + " ne lit rien dans " + t, r.s >= 400 || r.d.length === 0);
    ok(q + " n'écrit pas dans " + t, (await http("POST", t, {}, j)).s >= 400);
  }
  for (const [p, c] of [["suivi_menage", {}], ["suivi_a_prevenir", { p_jeton: "x" }], ["suivi_terminer", { p_id: "20000000-0000-0000-0000-00000000000a", p_statut: "livree" }]]) ok(q + " n'appelle pas " + p, (await f(p, c, j)).s >= 400);
}
const a = await creer({ commande_id: "20000000-0000-0000-0000-00000000000a" }), b = await creer({ commande_id: "20000000-0000-0000-0000-00000000000b", client_nom: "Ben" });
ok("visiteur ne voit pas suivi_livraisons même avec des livraisons", (await http("GET", "suivi_livraisons")).s >= 400);
ok("client A connecté ne lit pas la table", (await http("GET", "suivi_livraisons", null, A)).d.length === 0);
ok("l'équipe lit les livraisons", (await http("GET", "suivi_livraisons", null, gerant)).d.length >= 2);
ok("client A connecté voit sa livraison seulement", JSON.stringify((await f("suivi_mes_livraisons", {}, A)).d.map((x) => x.reference)) === '["ESSAI-001"]');
ok("client B connecté voit sa livraison seulement", JSON.stringify((await f("suivi_mes_livraisons", {}, Bn)).d.map((x) => x.reference)) === '["ESSAI-002"]');
ok("visiteur n'a pas « mes livraisons »", (await f("suivi_mes_livraisons", {})).s >= 400);

const voirA = async () => (await f("suivi_client_voir", { p_jeton: a.jeton_client })).d;
ok("lien du client : sa livraison", (await voirA()).reference === "ESSAI-001");
ok("un lien inventé ne donne rien", (await f("suivi_client_voir", { p_jeton: "0".repeat(32) })).d === null);
ok("le lien du client n'ouvre pas la page du chauffeur", (await f("suivi_chauffeur_voir", { p_jeton: a.jeton_client })).d === null);
ok("le lien du client ne démarre rien", (await f("suivi_demarrer", { p_jeton: a.jeton_client, p_accord: true })).s >= 400);
const brut = JSON.stringify(await voirA()); ok("le client ne reçoit ni le lien du chauffeur ni un numéro", !brut.includes(a.jeton_chauffeur) && !brut.includes("07 00"));

const pts = (...l) => l.map(([age, lat, lng]) => ({ age, lat, lng, p: 8 }));
ok("aucune position avant le départ", (await f("suivi_positions", { p_jeton: a.jeton_chauffeur, p_points: pts([0, 5.4, -4.1]) })).d === "fini" && (await voirA()).lat === null);
ok("pas de départ sans l'accord du chauffeur", (await f("suivi_demarrer", { p_jeton: a.jeton_chauffeur, p_accord: false })).s >= 400 && (await voirA()).statut === "prevue");
await f("suivi_demarrer", { p_jeton: a.jeton_chauffeur, p_accord: true });
const dep = (await voirA()).parti_le; await f("suivi_demarrer", { p_jeton: a.jeton_chauffeur, p_accord: true });
ok("un deuxième appui sur « démarrer » ne change pas l'heure", (await voirA()).parti_le === dep);
await f("suivi_positions", { p_jeton: a.jeton_chauffeur, p_points: pts([20, 5.40, -4.10], [5, 5.41, -4.09]) });
let v = await voirA(); ok("position la plus récente montrée, trajet dans l'ordre", v.lat === 5.41 && v.trace.length === 2 && v.trace[0][0] === 5.4);
await f("suivi_positions", { p_jeton: a.jeton_chauffeur, p_points: pts([60, 5.39, -4.11]) });
v = await voirA(); ok("un point en retard ne fait pas reculer le camion", v.lat === 5.41 && v.trace.length === 3);
await f("suivi_positions", { p_jeton: a.jeton_chauffeur, p_points: pts([4000, 6, -5], [0, 500, 0]) });
ok("points d'avant le départ ou impossibles refusés", (await voirA()).trace.length === 3);
ok("la livraison B ne voit rien de A", (await f("suivi_client_voir", { p_jeton: b.jeton_client })).d.lat === null);
ok("seulement les points nouveaux", (await f("suivi_client_voir", { p_jeton: a.jeton_client, p_depuis: v.position_le })).d.trace.length === 0);

await f("suivi_pause", { p_jeton: a.jeton_chauffeur, p_pause: true });
ok("en pause : position refusée", (await f("suivi_positions", { p_jeton: a.jeton_chauffeur, p_points: pts([0, 5.5, -4]) })).d === "pause" && (await voirA()).en_pause && (await voirA()).lat === 5.41);
await f("suivi_pause", { p_jeton: a.jeton_chauffeur, p_pause: false });

ok("adresse de notification étrangère refusée", (await f("suivi_me_prevenir", { p_jeton: a.jeton_client, p_adresse: "https://exemple.com/x" })).s >= 400);
ok("fausse adresse ressemblante refusée", (await f("suivi_me_prevenir", { p_jeton: a.jeton_client, p_adresse: "https://fcm.googleapis.com.exemple.com/x" })).s >= 400);

ok("arrivée", (await f("suivi_livrer", { p_jeton: a.jeton_chauffeur })).d === "livree");
v = await voirA(); ok("après l'arrivée : plus de position ni de trajet", v.statut === "livree" && v.lat === null && v.trace.length === 0);
ok("après l'arrivée : positions refusées", (await f("suivi_positions", { p_jeton: a.jeton_chauffeur, p_points: pts([0, 5.5, -4]) })).d === "fini");
ok("positions effacées de la base", (await http("GET", "suivi_livraisons?id=eq." + a.id, null, gerant)).d[0].lat === null);
ok("une livraison finie ne redémarre pas", (await f("suivi_demarrer", { p_jeton: a.jeton_chauffeur, p_accord: true })).s >= 400);

if (process.env.PGURL) {                                    // temps dépassé : on avance l'horloge de la livraison B
  const { execFileSync } = await import("node:child_process"); const sql = (q) => execFileSync("psql", ["-qAt", process.env.PGURL + "/suivi_essai", "-c", q]).toString().trim();
  await f("suivi_demarrer", { p_jeton: b.jeton_chauffeur, p_accord: true }); await f("suivi_positions", { p_jeton: b.jeton_chauffeur, p_points: pts([0, 5.3, -4]) });
  sql(`update suivi_livraisons set expire_le = now() - interval '1 minute' where id='${b.id}'`);
  v = (await f("suivi_client_voir", { p_jeton: b.jeton_client })).d; ok("temps dépassé : le client ne voit plus la position", v.statut === "expiree" && v.lat === null);
  ok("temps dépassé : positions refusées", (await f("suivi_positions", { p_jeton: b.jeton_chauffeur, p_points: pts([0, 5.3, -4]) })).d === "fini");
  await creer(); ok("points effacés au ménage suivant", sql(`select count(*) from suivi_points`) === "0");
}
console.log(`\n${n} vérifications, 0 échec`);
