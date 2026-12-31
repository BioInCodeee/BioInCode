// tests/cdp-port.mjs — el arnés habla con el Chrome que acaba de lanzar, nunca
// con otro que ya escuche en el puerto (un Chrome huérfano de una ejecución
// anterior hacía fallar tests al azar: otras opciones y otro perfil).

import http from 'node:http';
import { execFile } from 'node:child_process';
import { findChrome } from './lib/env.mjs';

if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }

// depuradores falsos en todos los puertos libres del rango que usaba el arnés
const fake = [];
for (let port = 9700; port < 9900; port++) {
  const s = http.createServer((q, r) => r.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:1/ajeno' })));
  await new Promise((ok) => { s.once('error', ok); s.listen(port, '127.0.0.1', () => { fake.push(s); ok(); }); });
}

// en un proceso hijo: connect() sale con SKIP si no conecta, y aquí eso es un fallo
const hijo = `const { connect } = await import(${JSON.stringify(new URL('./lib/cdp.mjs', import.meta.url).href)});
const c = await connect({ url: 'about:blank', chromeArgs: ['--user-agent=ql-propio'] });
process.stdout.write(await c.ev('navigator.userAgent')); c.kill(); process.exit(0);`;
const out = await new Promise((done) => execFile(process.execPath, ['--input-type=module', '-e', hijo], { timeout: 90000 }, (e, so) => done(String(so).trim())));
fake.forEach((s) => s.close());
const ok = out === 'ql-propio';

console.log((ok ? '  ✓ ' : '  ✗ ') + 'el Chrome conectado es el recién lanzado' + (ok ? '' : '  → ' + out.slice(0, 80)));
console.log('\nRESULTADO: ' + (ok ? 'PASS' : 'FAIL'));
process.exit(ok ? 0 : 1);
