// Essai de l'appli Chauffeur sur un téléphone Android simulé : départ, écran éteint, autre appli, veille profonde, coupure de réseau, arrivée.
import assert from "node:assert/strict"; import { execFileSync } from "node:child_process"; import fs from "node:fs";
const B = "http://127.0.0.1:8080", APK = process.argv[2], IMG = process.argv[3] || "images"; fs.mkdirSync(IMG, { recursive: true });
let n = 0; const ok = (nom, v) => { assert.ok(v, nom); n++; console.log("ok  " + nom); };
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1e8 }), sh = (c) => adb("shell", c), attendre = (s) => new Promise((r) => setTimeout(r, s * 1000));
const photo = (nom) => fs.writeFileSync(`${IMG}/${nom}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 }));
const jwt = (await (await fetch(B + "/essai/jwt?sub=00000000-0000-0000-0000-000000000001")).json()).jwt;
const f = async (nom, c, j) => (await fetch(`${B}/rest/v1/rpc/${nom}`, { method: "POST", headers: { "Content-Type": "application/json", ...(j && { Authorization: "Bearer " + j }) }, body: JSON.stringify(c) })).json();
const [l] = await f("suivi_creer", { p: { commande_id: "20000000-0000-0000-0000-00000000000a", client_nom: "Quincaillerie Essai A", client_tel: "07 00 00 00 01", chargement: "30 t de ciment", destination: "Riviera Palmeraie", chauffeur_nom: "Koffi Essai", camion: "1234 AB 01", dest_lat: 5.36, dest_lng: -3.965 } }, jwt);
const voir = () => f("suivi_client_voir", { p_jeton: l.jeton_client });
async function toucher(texte, essais = 15) {
  for (let i = 0; i < essais; i++) {
    let x = ""; try { sh("uiautomator dump /sdcard/v.xml >/dev/null 2>&1"); x = sh("cat /sdcard/v.xml"); } catch {}
    const m = [...x.matchAll(/<node [^>]*>/g)].map((k) => k[0]).find((k) => k.includes(texte) && !k.includes('bounds="[0,0][0,0]"'));
    if (m) { const [, a, b, c, d] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m).map(Number); sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`); return; }
    if (i === essais - 1) { photo("introuvable"); console.log([...x.matchAll(/ text="([^"]+)"/g)].map((k) => k[1]).join(" | ")); }
    await attendre(2);
  }
  throw new Error("texte introuvable à l'écran : " + texte);
}
let pas = 0; const avancer = async (k, s = 16) => { for (let i = 0; i < k; i++) { pas++; adb("emu", "geo", "fix", String(-4.165 + pas * .008), String(5.418 - pas * .0025)); await attendre(s); } };
const nb = async () => (await voir()).trace.length;

adb("install", "-r", "-g", APK); sh("settings put global stay_on_while_plugged_in 0"); sh("dumpsys battery unplug"); sh("wm dismiss-keyguard");
adb("emu", "geo", "fix", "-4.165", "5.418");
sh(`am start -W -a android.intent.action.VIEW -d vraichanchauffeur://livraison/${l.jeton_chauffeur} com.vraichan.chauffeur`); await attendre(6); photo("1-ouverture");
ok("avant l'accord : rien n'est partagé", (await voir()).statut === "prevue");
await toucher("accepte de partager"); await toucher("Je démarre la livraison"); let v; for (let i = 0; i < 20 && (v = await voir()).statut !== "en_route"; i++) await attendre(1);
ok("départ enregistré depuis l'appli", v.statut === "en_route"); await avancer(2); photo("2-en-route"); ok("positions reçues, appli ouverte", (await nb()) >= 1);
const service = () => sh("dumpsys activity services com.vraichan.chauffeur");
ok("service au premier plan, avec sa notification", /isForeground=true/.test(service()));

let a = await nb(); sh("input keyevent KEYCODE_SLEEP"); await attendre(3); ok("écran éteint", /mWakefulness=(Asleep|Dozing)/.test(sh("dumpsys power"))); await avancer(4);
let b = await nb(); console.log(`    écran éteint : ${b - a} positions reçues sur 4`); ok("écran éteint : le partage continue", b - a >= 3 && /mWakefulness=(Asleep|Dozing)/.test(sh("dumpsys power")));

// Veille légère : arrive écran éteint, même en roulant. Veille profonde : seulement téléphone posé sans bouger longtemps, le GPS est alors coupé par Android.
sh("dumpsys deviceidle enable"); console.log("    " + sh("dumpsys deviceidle force-idle light").trim()); a = await nb(); await avancer(3); b = await nb(); console.log(`    veille légère forcée : ${b - a} positions reçues sur 3 (${sh("dumpsys deviceidle get light").trim()})`); ok("veille légère : le partage continue", b - a >= 2);
sh("dumpsys deviceidle unforce"); console.log("    " + sh("dumpsys deviceidle force-idle deep").trim()); a = await nb(); await avancer(2); console.log(`    veille profonde forcée : ${(await nb()) - a} positions reçues sur 2 (${sh("dumpsys deviceidle get deep").trim()})`);
// Le camion repart : on simule le mouvement que le téléphone détecte.
sh("dumpsys deviceidle unforce"); console.log("    mouvement : " + sh("dumpsys deviceidle motion").trim() + " " + sh("dumpsys deviceidle get deep").trim()); await attendre(5); a = await nb(); await avancer(3); b = await nb(); console.log(`    après la veille profonde : ${b - a} positions reçues sur 3`); ok("le camion repart après une longue immobilité : le partage reprend seul", b - a >= 1);

sh("input keyevent KEYCODE_WAKEUP"); sh("wm dismiss-keyguard"); sh("am start -W -a android.settings.SETTINGS"); a = await nb(); await avancer(2); ok("autre appli ouverte : le partage continue", (await nb()) - a >= 1);

sh("svc wifi disable"); sh("svc data disable"); await attendre(3); a = await nb(); await avancer(3); ok("sans réseau : rien n'arrive", (await nb()) === a);
sh("svc wifi enable"); sh("svc data enable"); for (let i = 0; i < 45 && (await nb()) - a < 3; i++) await attendre(2); b = await nb(); console.log(`    réseau revenu : ${b - a} positions rattrapées sur 3`); ok("réseau revenu : le trajet est rattrapé", b - a >= 2);

sh("am start -W -n com.vraichan.chauffeur/.MainActivity"); await attendre(4); photo("3-retour"); await toucher("Livraison terminée"); await attendre(1); await toucher("Appuyez encore"); await attendre(4);
v = await voir(); ok("arrivée enregistrée", v.statut === "livree"); ok("position effacée", v.lat === null && v.trace.length === 0); photo("4-arrivee");
ok("le service est arrêté", !/isForeground=true/.test(service())); await avancer(1); ok("plus rien ne part après l'arrivée", (await voir()).lat === null);
console.log(`\nAndroid ${sh("getprop ro.build.version.release").trim()} : ${n} vérifications, 0 échec`);
