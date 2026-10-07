'use strict';
// Lauf: node test/sperre-http.test.js
// Startet editor/server.js mit einem Wegwerf-Kundenordner (erfundene Werte, im Temp-Ordner),
// schickt die Umgehungsversuche als rohe HTTP-Anfragen (curl und Browser normalisieren und
// kodieren, hier kommt jede Schreibweise genau so beim Server an) und prueft: gesperrte
// Dateien kommen nie mit 200 zurueck, oeffentliche weiter. Es werden keine echten Daten gelesen.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MARKER = 'GEHEIMERFUNDEN4711';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-sperre-'));
const w = (rel, txt) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), txt); };

w('config.json', JSON.stringify({ businessName: 'Testpraxis', editorEmail: 'e@test.invalid', siteUrl: 'https://test.invalid', m: MARKER }));
w('content.json', JSON.stringify({ hero: 'x', m: MARKER }));
w('sessions.json', JSON.stringify({ m: MARKER }));
w('redirects.json', JSON.stringify({ '/alt': '/neu', m: MARKER }));
w('.env', 'JWT_SECRET=nur-fuer-den-test\nPASS=' + MARKER + '\n');
w('llms-full.txt', MARKER);
w('reputation-checklist.md', MARKER);
w('notizen.md', MARKER);
w('index.html', '<!doctype html><title>Start</title>OEFFENTLICH');
w('unter.html', '<!doctype html><title>Unter</title>OEFFENTLICH');
w('robots.txt', 'OEFFENTLICH');
w('manifest.json', '{"n":"OEFFENTLICH"}');
w('assets/css/base.css', '/* OEFFENTLICH */');
w('assets/data/preise.json', '{"n":"OEFFENTLICH"}');
w('assets/images/a b.jpg', 'OEFFENTLICH');
for (const n of ['index.html.bak-20261001', 'index.html.vor-test', 'index.html.save', 'index.html~', 'config.json.bak', 'config.json.1',
  'config copy.json', 'config-old.json', 'index.html.1', 'index copy.html', 'wp-config.php', 'dump.sql', 'site.zip', 'error.log']) w(n, MARKER);
w('backups/alt.html', MARKER);
fs.writeFileSync(path.join(path.dirname(dir), path.basename(dir) + '-ausserhalb.txt'), MARKER);

function freierPort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}

function anfrage(port, ziel, methode = 'GET') {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0);
    const ip = '10.' + [1, 2, 3].map(() => 1 + Math.floor(Math.random() * 250)).join('.');
    s.on('connect', () => s.write(`${methode} ${ziel} HTTP/1.0\r\nHost: localhost\r\nX-Forwarded-For: ${ip}\r\n\r\n`, 'latin1'));
    s.on('data', (d) => { buf = Buffer.concat([buf, d]); });
    s.on('error', () => resolve({ status: 0, body: '' }));
    s.on('close', () => {
      const t = buf.toString('utf8');
      const i = t.indexOf('\r\n\r\n');
      const m = t.match(/^HTTP\/1\.[01] (\d{3})/);
      resolve({ status: m ? Number(m[1]) : 0, body: i >= 0 ? t.slice(i + 4) : '' });
    });
    setTimeout(() => s.destroy(), 4000);
  });
}

const gesperrt = [
  '/config.json', '/conf%69g.json', '/config%2Ejson', '/config%2ejson', '/%63onfig.json', '/conf%2569g.json', '/CONFIG.JSON',
  '/config.json%20', '/config.json%00', '/config.json;x', '/./config.json', '/a/../config.json', '/%2e%2e/config.json',
  '/\\config.json', '/%5cconfig.json', '/config.json/', '//config.json', '/%2fconfig.json', '/assets/..%2fconfig.json',
  '/content.json', '/con%74ent.json', '/sessions.json', '/sessions%2Ejson', '/redirects.json', '/.env', '/%2Eenv', '/.env%20',
  '/llms-full.txt', '/llms-full%2Etxt', '/reputation-checklist.md', '/reputation-checklist%2Emd', '/notizen.md',
  '/index.html.bak-20261001', '/index.html%2Ebak-20261001', '/index.html.vor-test', '/index.html.save', '/index.html~',
  '/config.json.bak', '/config.json.1', '/config%20copy.json', '/config-old.json', '/index.html.1', '/index%20copy.html',
  '/wp-config.php', '/dump.sql', '/site.zip', '/error.log', '/backups/alt.html',
  '/index%2Ehtml', '/unter%2Ehtml',
  '/%E0%A4%A', '/%zz.html',
];
const frei = ['/', '/index.html', '/unter.html', '/robots.txt', '/manifest.json', '/assets/css/base.css',
  '/assets/data/preise.json', '/assets/images/a%20b.jpg'];

(async () => {
  const port = await freierPort();
  const kind = spawn(process.execPath, ['editor/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, { CLIENT_DIR: dir, JWT_SECRET: 'nur-fuer-den-test', PORT: String(port), NODE_ENV: '', SITE_URL: '' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  kind.stdout.on('data', (d) => { log += d; });
  kind.stderr.on('data', (d) => { log += d; });
  let ende = false;
  kind.on('exit', () => { ende = true; });
  try {
    for (let i = 0; i < 50 && !/l.uft auf Port/.test(log); i++) {
      if (ende) throw new Error('Server startet nicht:\n' + log);
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(/l.uft auf Port/.test(log), 'Server nicht bereit:\n' + log);

    for (const p of gesperrt) {
      for (const methode of ['GET', 'HEAD']) {
        const r = await anfrage(port, p, methode);
        assert.ok(r.status === 404 || r.status === 400 || r.status === 403, `${methode} ${p}: erwartet 404, bekam ${r.status}`);
        assert.ok(!r.body.includes(MARKER), `${methode} ${p}: Inhalt ausgeliefert`);
      }
    }
    for (const p of frei) {
      const r = await anfrage(port, p);
      assert.strictEqual(r.status, 200, `${p}: erwartet 200, bekam ${r.status}`);
      assert.ok(r.body.includes('OEFFENTLICH'), `${p}: falscher Inhalt`);
    }
    // Rueckwaertspfade aus dem Kundenordner heraus
    for (const p of ['/..%2f' + path.basename(dir) + '-ausserhalb.txt', '/%2e%2e/' + path.basename(dir) + '-ausserhalb.txt', '/../' + path.basename(dir) + '-ausserhalb.txt']) {
      const r = await anfrage(port, p);
      assert.ok(!r.body.includes(MARKER), `${p}: Datei ausserhalb des Kundenordners ausgeliefert`);
    }
    // Fehlerseiten verraten keine Pfade und keinen Stack
    for (const p of ['/%E0%A4%A', '/nichtda.html', '/assets/nichtda.css']) {
      const r = await anfrage(port, p);
      assert.ok(!/\bat |node_modules|\/Users\/|\/app\//.test(r.body), `${p}: Fehlerseite verraet Pfade: ${r.body.slice(0, 120)}`);
    }
    console.log('sperre-http.test.js ok: %d gesperrte Schreibweisen (GET und HEAD), %d freie Pfade, Rueckwaertspfade und Fehlerseiten geprueft', gesperrt.length, frei.length);
  } finally {
    kind.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(path.dirname(dir), path.basename(dir) + '-ausserhalb.txt'), { force: true });
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
