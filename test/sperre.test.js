'use strict';
// Lauf: node test/sperre.test.js
// Prueft editor/sperre.js ohne Server. Der Lauf gegen den echten Server steht in
// test/sperre-http.test.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { istGesperrt, pruefe } = require('../editor/sperre');

const gesperrt = [
  // feste Namen
  '/config.json', '/content.json', '/sessions.json', '/redirects.json', '/llms-full.txt',
  '/reputation-checklist.md', '/.env', '/.env.example',
  // Gross- und Mischschreibung (case-insensitive Dateisysteme: macOS, Windows)
  '/CONFIG.JSON', '/Config.Json', '/Content.JSON', '/LLMS-FULL.TXT', '/Reputation-Checklist.MD',
  // Sicherungen
  '/index.html.vor-complyo', '/index.html.vor-titel', '/config.json.vor-test', '/assets/css/base.css.vor-complyo',
  '/index.html.bak-kontaktformular-20260916-0818', '/index.html.bak-2026-09-16.1', '/index.html.bak2',
  '/index.html.bak', '/index.html.bak.gz', '/index.html.backup', '/index.html.bkp',
  '/index.html.orig', '/index.html.orig.txt', '/index.html.old', '/index.html.save', '/index.html.save1',
  '/index.html~', '/index.html.swp', '/.index.html.swp', '/#config.json#', '/x.vor-test', '/x.tmp', '/x.copy',
  '/INDEX.HTML.BAK-20260830',
  // Dokumentendung mit Zusatz
  '/index.html.1', '/index.html.2026', '/index.html.dist', '/index.html.new', '/index.html.pre-edit',
  '/robots.txt.1', '/assets/css/base.css.alt',
  // Kopiennamen
  '/index-bak.html', '/index_bak.html', '/index copy.html', '/index%20copy.html', '/index (1).html',
  '/Kopie von index.html', '/Copy of index.html', '/seite-copy-2.html',
  // Kopien der Datendateien (im Wurzelordner ist jede .json und .md intern)
  '/config copy.json', '/config-old.json', '/config_backup.json', '/config.old.json', '/config.json.1',
  '/config.json-20261001', '/config.json.2026-10-01', '/config.json.backup', '/content-neu.json',
  '/package.json', '/package-lock.json', '/README.md', '/notizen.md',
  // gefaehrliche Dateitypen
  '/wp-config.php', '/wp-config.php.bak', '/index.php', '/shell.php5', '/x.phtml', '/deploy.sh', '/x.py',
  '/dump.sql', '/dump.sql.gz', '/db.sqlite3', '/site.zip', '/site.tar.gz', '/backup.tgz', '/error.log', '/error.log.1',
  '/key.pem', '/id.key', '/docker-compose.yml', '/x.yaml', '/php.ini', '/Thumbs.db',
  // Punktdateien und -ordner
  '/.git/config', '/.git/HEAD', '/.DS_Store', '/.htaccess', '/.htpasswd', '/assets/.env', '/.gitignore',
  // Sicherungs- und Abhaengigkeitsordner
  '/backup/index.html', '/backups/config.json', '/x.bak/y.html', '/node_modules/express/package.json',
  // kodierte Umgehungsversuche (vorher 200)
  '/conf%69g.json', '/config%2Ejson', '/config%2ejson', '/%63onfig.json', '/con%74ent.json', '/sessions%2Ejson',
  '/llms-full%2Etxt', '/reputation-checklist%2Emd', '/index.html%2Evor-complyo', '/index.html.vor%2Dtitel',
  '/%2Eenv', '/assets/css/base.css%2Evor-complyo', '/index%2Ehtml', '/index.htm%6C', '/%43ONFIG.JSON',
  // doppelt und dreifach kodiert
  '/conf%2569g.json', '/config%252Ejson', '/%2563onfig.json', '/conf%252569g.json', '/%252e%252e/config.json',
  // Verzeichnisstufen, Rueckwaertspfade, Schraegstriche
  '/foo/..%2fconfig.json', '/foo/..%2Fconfig.json', '/assets/../config.json', '/a/../config.json',
  '/./config.json', '//config.json', '///config.json', '/%2fconfig.json', '/config.json/', '/config.json//',
  '/config.json/.', '/assets/%2e%2e/config.json', '/assets%2f..%2fconfig.json', '/a/../config copy.json',
  '/%2e%2e/config.json', '/%2e%2e%2fconfig.json',
  // Windows: Backslash, abschliessende Punkte und Leerzeichen, NTFS-Datenstrom
  '/%5Cconfig.json', '/\\config.json', '/x%5c..%5cconfig.json', '/assets%5c..%5cconfig.json', '/config.json.',
  '/config.json%20', '/config.json%20.', '/config.json::$DATA', '/config.json:x', '/config.json%3Ax',
  // Zusaetze am Namen
  '/config.json;x', '/config.json%09', '/config.json%0a', '/config.json%0d', '/config.json%00', '/config.json%00.png',
  '/x%00config.json',
  // Vollbreite und andere Unicode-Formen (NFKC)
  '/ｃonfig.json', '/config.ｊson', '/ＣＯＮＦＩＧ.ＪＳＯＮ',
  // kaputte Kodierung
  '/%E0%A4%A', '/%zz', '/config.json%', '/%C0%AE%C0%AE/config.json', '/%',
];
const frei = [
  '/', '/index.html', '/mittweida-nord', '/mittweida-nord.html', '/robots.txt', '/llms.txt', '/sitemap.xml',
  '/site.webmanifest', '/manifest.json', '/favicon.ico', '/assets/css/base.css', '/assets/css/fonts.css',
  '/assets/fonts/inter-latin-wght-normal.woff2', '/assets/js/gsap.min.js', '/assets/images/IMG_7374_DxO.jpg',
  '/assets/images/logo-zahnarzt-mittweida-benedix-hell.svg', '/oldtown.png', '/bold.css', '/tabak.html',
  '/assets/images/Zähne%20Üben.jpg', '/assets/images/Portrait%20Dr.%20med.%20dent.%20Georg%20Benedix%202026.jpg',
  '/assets/images/Portrait Dr. med. dent. Georg Benedix 2026.jpg',
  // Seitennamen, die Sicherungswoerter nur enthalten
  '/cloud-backup-loesung.html', '/cloud-backup', '/backup-service.html', '/copyright.html', '/copywriting.html',
  '/newsletter.html', '/seite.newsletter.html', '/vor-ort-termin.html', '/old-town.html', '/config.html', '/content-marketing.html',
  '/contentmarketing', '/konfiguration.html', '/sessions.html', '/altes-rathaus.html',
  // gueltige Doppelendungen
  '/assets/js/app.min.js', '/assets/js/app.min.js.map', '/assets/css/base.min.css.map', '/sitemap.xml.gz',
  '/assets/css/base.css.gz', '/seite.md.html', '/index.pl.html', '/photo.jpg.webp',
  // Dateien in Unterordnern: .json und .md sind dort nicht automatisch intern
  '/assets/data/preise.json', '/assets/docs/hinweise.md', '/blog/index.html', '/blog/ratgeber-1.html',
  // ein einzelnes % im Namen und erlaubte Kodierungen
  '/100%25.jpg', '/assets/images/a%20b.jpg', '/%7Efoo/bar.html', '/assets/images/%C3%A4.jpg', '/.well-known/security.txt',
  // Punkt-Ordner und Punkt-Segmente allein sind keine Dateien
  '/./index.html', '/a/../index.html',
];

for (const p of gesperrt) assert.strictEqual(istGesperrt(p), true, 'muss gesperrt sein: ' + p + ' (Grund: "' + pruefe(p) + '")');
for (const p of frei) assert.strictEqual(istGesperrt(p), false, 'muss frei sein: ' + p + ' (Grund: "' + pruefe(p) + '")');

// Nicht-Strings und Leeres duerfen nicht werfen
for (const p of [undefined, null, '', 0]) assert.strictEqual(istGesperrt(p), false);

// Laufzeit: lange Eingaben (Header sind auf 16 KB begrenzt) duerfen keine quadratische Zeit brauchen
for (const lang of ['/' + ' '.repeat(16000) + 'x', '/' + '%20'.repeat(5000) + 'x', '/' + '.'.repeat(16000), '/x.sql' + '.1'.repeat(8000), '/' + 'a/'.repeat(8000) + 'x', '/' + 'x (1)'.repeat(3000)]) {
  const t0 = Date.now();
  istGesperrt(lang);
  assert.ok(Date.now() - t0 < 150, 'zu langsam fuer Eingabe der Laenge ' + lang.length + ': ' + (Date.now() - t0) + ' ms');
}

// Gegenprobe gegen die echten Kundenordner im Repo: gesperrt werden nur die gewollten
// internen Dateien und Punktdateien, nie eine Seite, ein Bild, eine Schrift oder ein Skript.
const clients = path.join(__dirname, '..', 'clients');
let dateien = 0;
const getroffen = [];
(function geh(dir, rel) {
  if (!fs.existsSync(dir)) return; // Repo ohne clients/-Ordner
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel + '/' + e.name;
    if (e.isDirectory()) { geh(path.join(dir, e.name), r); continue; }
    if (!e.isFile()) continue;
    dateien++;
    const roh = r.split('/').map(encodeURIComponent).join('/');
    const grund = pruefe(roh);
    if (grund) getroffen.push([r, grund]);
  }
})(clients, '');
for (const [r, grund] of getroffen) {
  assert.ok(/^(intern: (config|content|sessions|redirects|llms-full|reputation)|punktdatei: )/.test(grund) || /^intern: [a-z.-]+(txt|md|json)$/.test(grund),
    'unerwartet gesperrte Kundendatei: ' + r + ' (' + grund + ')');
  assert.ok(!/\.(html|css|js|png|jpe?g|webp|svg|woff2?|ico|xml)$/.test(r) || /^punktdatei/.test(grund), 'Seite oder Asset gesperrt: ' + r);
}

console.log('sperre.test.js ok: %d gesperrt, %d frei, %d Kundendateien geprueft (%d gesperrt wie gewollt)',
  gesperrt.length, frei.length, dateien, getroffen.length);
