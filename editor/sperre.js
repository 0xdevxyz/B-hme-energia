'use strict';
// Sperrliste fuer Dateien, die ein Besucher nie bekommen darf.
//
// Warum nicht einfach eine Namensliste: Express liefert in req.path die ROHE Form,
// express.static dekodiert aber selbst. "/conf%69g.json" ist fuer eine Namensliste ein
// anderer Name und fuer die Auslieferung config.json. Deshalb gilt hier:
//
//   0. Kodierte Schreibweise unreservierter Zeichen (Buchstaben, Ziffern, - . _) wird
//      abgelehnt. RFC 3986 sieht sie nicht vor, Browser und Suchmaschinen erzeugen sie nie;
//      es gibt sie nur in Umgehungsversuchen. "/index%2Ehtml" umginge ausserdem die
//      Seitenrouten und lieferte die rohe, nicht hydrierte Datei.
//   Danach wird der dekodierte Pfad geprueft (bis zu vier Stufen, falls ein Proxy oder ein
//   spaeterer Umbau ein weiteres Mal dekodiert), jedes Segment einzeln, und nach KIND der
//   Datei gesperrt, nicht nur nach festen Namen:
//
//   1. interne Daten: config.json, content.json, sessions.json, redirects.json,
//      llms-full.txt, reputation-checklist.md und alles, was mit diesen Namen beginnt
//      (config.json.1, content.json-20261001 ...); im Wurzelordner jede .json und .md
//   2. Punktdateien und Punktordner (.env, .git, .DS_Store); nur .well-known bleibt hier frei
//   3. Sicherungs- und Arbeitskopien: .bak .vor .orig .old .save .swp .tmp .copy ...,
//      "x copy.json", "x_bak.html", "x.html.1", "x~", "#x#", "x (1).json"
//   4. Dateitypen, die auf einer statischen Seite nie ausgeliefert werden sollen:
//      Skripte (php, sh, py ...), Datenbank- und Archivdateien (sql, zip, tar, log ...),
//      Schluessel und Konfigurationsformate (pem, key, ini, yml ...)
//
// Kommandozeile: "node editor/sperre.js <Kundenordner>" listet vorab, welche Dateien im
// Ordner die Sperre treffen wuerde (liest nur, aendert nichts). Damit faellt vor dem
// Ausrollen auf, wenn eine gewollte Datei mitgesperrt wuerde.

const INTERN = [
  'config.json', 'content.json', 'sessions.json', 'redirects.json',
  'llms-full.txt', 'reputation-checklist.md',
];
// Im Wurzelordner ist jede .json und .md intern (config, content, sessions, redirects,
// Notizen und ihre Kopien). Oeffentlich ist nur das Web-App-Manifest.
const OEFFENTLICHES_IN_WURZEL = new Set(['manifest.json']);
const FREIE_PUNKTORDNER = new Set(['.well-known']);

// Eindeutige Sicherungswoerter, als Endungs-Token mit Punkt davor (".bak-2026", ".vor-test",
// ".bak2", ".orig.txt"). Danach darf kein Buchstabe folgen, damit ".copyright" oder
// ".newsletter" nicht treffen.
const PUNKT_WORT = /\.(bak|bkp|backup|bck|vor|orig|old|save|swp|swo|tmp|temp|copy|kopie|sicherung)(?![a-z])/;
// Mit Trennzeichen davor, nur am Ende des Namensstamms ("config copy.json", "index_bak.html",
// "seite-copy-2.html"), damit Seiten wie "cloud-backup-loesung" frei bleiben.
const TRENN_WORT = /[ _-](bak|bkp|bck|copy|kopie|sicherung)(?:[ _-]?\d+)?(?=\.[^.]+$|$)/;
const KOPIE_VON = /^(copy of|kopie von) /;
const DUPLIKAT_NUMMER = / \(\d+\)(\.|$)/; // "datei (1).json" (Browser, Finder)
// Dokumenttyp mit weiterer Endung dahinter ("index.html.1", "robots.txt.2026"): eine Kopie,
// ausser die letzte Endung ist selbst ein echtes Format (.min.js, .md.html, .js.map, .css.gz).
const DOKUMENT_DANACH = /\.(html?|css|m?js|json|txt|md|xml|svg|csv|webmanifest)\.[^.]+/;
const ECHTE_LETZTE_ENDUNG = /\.(map|gz|br|html?|css|m?js|json|txt|xml|svg|png|jpe?g|webp|avif|gif)$/;
// Dateitypen, die auf einer statischen Seite nie ausgeliefert werden sollen. Dahinter sind
// nur Archiv- und Zaehlerendungen erlaubt ("dump.sql.gz", "x.log.1", "x.tar.gz").
const NIE_AUSLIEFERN = /\.(php[0-9]?|phtml|phps|pl|py|rb|sh|bash|cgi|aspx?|jsp|sql|sqlite3?|db|dump|log|zip|tar|tgz|rar|7z|bz2|xz|pem|key|p12|pfx|ini|conf|cfg|ya?ml|toml)(\.(gz|bz2|xz|zip|z|\d+))*$/;
// Ordnernamen, hinter denen nur Sicherungen oder Abhaengigkeiten liegen.
const SPERR_ORDNER = new Set(['backup', 'backups', 'sicherung', 'sicherungen', 'node_modules']);
// RFC 3986: Buchstaben, Ziffern, "-", ".", "_" gehoeren nicht kodiert. "~" bleibt erlaubt,
// weil aeltere Programme es als %7E schreiben.
const KODIERT_UNRESERVIERT = /%(3[0-9]|4[1-9a-f]|5[0-9a]|6[1-9a-f]|7[0-9a]|2[de]|5f)/i;

// Schneidet Zeichen vom Ende ab, in linearer Zeit. Ein regulaerer Ausdruck wie /[\s.]+$/ braucht bei
// langen Leerzeichenketten quadratische Zeit (16000 Leerzeichen: 277 ms je Anfrage).
function ohneEnde(s, zeichen) {
  let e = s.length;
  while (e > 0 && zeichen.test(s[e - 1])) e--;
  return s.slice(0, e);
}
const LEER = /\s/;
const LEER_ODER_PUNKT = /[\s.]/;

// Liefert den Grund als Text ("intern: config.json"), leer wenn der Name frei ist.
function pruefeName(roh, istLetztes, istWurzel) {
  const n = roh.normalize('NFKC').toLowerCase();
  if (/^\.+$/.test(ohneEnde(n, LEER))) return ''; // ".", ".." und Punktketten
  // Windows und SMB verwerfen abschliessende Punkte und Leerzeichen, NTFS kennt
  // Datenstroeme ("config.json::$DATA"). Auf dem Linux-Image wirkt das nicht, kostet aber
  // nichts und haelt die Sperre unabhaengig vom Dateisystem.
  const kandidaten = new Set([n, ohneEnde(n, LEER_ODER_PUNKT), ohneEnde(n.split(':')[0], LEER_ODER_PUNKT)]);
  for (const name of kandidaten) {
    if (!name) continue;
    if (name.startsWith('.')) {
      if (!FREIE_PUNKTORDNER.has(name)) return 'punktdatei: ' + name;
      continue;
    }
    for (const i of INTERN) if (name.startsWith(i)) return 'intern: ' + i;
    if (istWurzel && istLetztes && /\.(json|md)$/.test(name) && !OEFFENTLICHES_IN_WURZEL.has(name)) {
      return 'intern: ' + name.match(/\.(json|md)$/)[0] + ' im Wurzelordner';
    }
    if (!istLetztes && SPERR_ORDNER.has(name)) return 'sicherungsordner: ' + name;
    if (/^#.*#$/.test(name)) return 'sicherung: Editor-Autosave';
    if (name.endsWith('~')) return 'sicherung: ~';
    if (PUNKT_WORT.test(name)) return 'sicherung: ' + name.match(PUNKT_WORT)[0];
    if (TRENN_WORT.test(name) || KOPIE_VON.test(name) || DUPLIKAT_NUMMER.test(name)) return 'sicherung: Kopiename';
    if (DOKUMENT_DANACH.test(name) && !ECHTE_LETZTE_ENDUNG.test(name)) return 'sicherung: Dokumentendung mit Zusatz';
    if (NIE_AUSLIEFERN.test(name)) return 'dateityp: ' + name.match(NIE_AUSLIEFERN)[1];
  }
  return '';
}

function pruefeStufe(pfad) {
  if (/[\u0000-\u001f\u007f]/.test(pfad)) return 'steuerzeichen';
  const segmente = pfad.split(/[\\/]+/).filter(Boolean);
  // Wirksamer Pfad nach dem Zusammenfassen von "." und "..": nur er entscheidet, ob eine
  // Datei im Wurzelordner liegt.
  const wirksam = [];
  for (const s of segmente) {
    if (s === '.') continue;
    if (s === '..') { wirksam.pop(); continue; }
    wirksam.push(s);
  }
  const istWurzel = wirksam.length === 1;
  for (let i = 0; i < segmente.length; i++) {
    const letztes = i === segmente.length - 1;
    const grund = pruefeName(segmente[i], letztes, istWurzel && letztes);
    if (grund) return grund;
  }
  return '';
}

// rohPfad: der Pfad so, wie er im Request steht (req.path, noch kodiert).
function pruefe(rohPfad) {
  let pfad = String(rohPfad || '');
  if (KODIERT_UNRESERVIERT.test(pfad)) return 'kodierte Schreibweise unreservierter Zeichen';
  for (let stufe = 1; stufe <= 4; stufe++) {
    let dek;
    try {
      dek = decodeURIComponent(pfad);
    } catch {
      // Schon die erste Dekodierung kaputt: nie raten, nicht ausliefern. Ab der zweiten
      // Stufe ist ein einzelnes "%" im Dateinamen moeglich ("100%25.jpg"), das ist kein Fehler.
      return stufe === 1 ? 'kaputte Kodierung' : '';
    }
    const grund = pruefeStufe(dek);
    if (grund) return grund;
    if (dek === pfad) break;
    pfad = dek;
  }
  return '';
}

function istGesperrt(rohPfad) {
  return pruefe(rohPfad) !== '';
}

module.exports = { istGesperrt, pruefe, INTERN };

// ---- Kommandozeile: Vorabpruefung eines Kundenordners ----
if (require.main === module) {
  const fs = require('fs');
  const path = require('path');
  const wurzel = path.resolve(process.argv[2] || '');
  if (!process.argv[2] || !fs.existsSync(wurzel) || !fs.statSync(wurzel).isDirectory()) {
    console.error('Aufruf: node editor/sperre.js <Kundenordner>');
    process.exit(2);
  }
  const treffer = [];
  let dateien = 0;
  (function geh(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel + '/' + e.name;
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === '.git') { treffer.push([r + '/', 'ordner wird nicht durchsucht']); continue; }
        geh(path.join(dir, e.name), r);
      } else if (e.isFile()) {
        dateien++;
        const grund = pruefe(r.split('/').map(encodeURIComponent).join('/'));
        if (grund) treffer.push([r, grund]);
      }
    }
  })(wurzel, '');
  // Erwartet gesperrt sind nur die Dateien selbst, nicht ihre Kopien ("config.json.bak" gehoert
  // aus dem Ordner verschoben und steht deshalb unter "Zu pruefen").
  const ERWARTET = new Set(INTERN.concat(['.env', '.env.example', '.ds_store', '.gitignore']));
  const erwartet = ([r]) => ERWARTET.has(r.split('/').pop().toLowerCase());
  const erwartetListe = treffer.filter(erwartet);
  const pruefen = treffer.filter((t) => !erwartet(t));
  console.log(`${wurzel}: ${dateien} Dateien, ${treffer.length} von der Sperre getroffen`);
  console.log(`\nErwartet gesperrt (interne Dateien, .env): ${erwartetListe.length}`);
  for (const [r, g] of erwartetListe) console.log(`  ${r}  (${g})`);
  console.log(`\nZu pruefen (Sicherungen, Kopien, Dateitypen, andere Punktdateien, .json und .md im Wurzelordner): ${pruefen.length}`);
  for (const [r, g] of pruefen) console.log(`  ${r}  (${g})`);
  console.log(pruefen.length === 0
    ? '\nNichts Unerwartetes: Sicherungskopien liegen nicht im Ordner, keine gewollte Datei wird mitgesperrt.'
    : '\nJede Zeile oben ist entweder eine Sicherung (aus dem Ordner verschieben) oder eine gewollte Datei, die mitgesperrt wuerde (vor dem Ausrollen melden).');
}
