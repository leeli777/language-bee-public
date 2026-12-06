import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { resolve } from 'node:path';
const port = Number(process.env.SMOKE_PORT ?? 4182), origin = `http://127.0.0.1:${port}`;
const cases = [['watch-smoke.mjs', 'watch'], ['vocabulary-smoke.mjs', 'vocabulary'], ['themes-smoke.mjs', 'themes']];
const selected = process.argv.slice(2);
if (selected.some(name => !cases.some(([file]) => file === name))) throw new Error('Unknown browser smoke case');
// Own one loopback fixture server; never attach to a personal browser profile.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'tests/browser/vite.config.ts', '--port', String(port)], { stdio: 'inherit' });
let serverExited = false; server.on('exit', () => { serverExited = true; });
try {
  let ready = false;
  for (let i = 0; i < 100 && !serverExited; i++) {
    try { if ((await fetch(origin + '/tests/browser/index.html')).ok) { ready = true; break; } } catch {}
    await setTimeout(200);
  }
  if (!ready) throw new Error('Fixture server did not start');
  for (const [file, folder] of cases.filter(([file]) => !selected.length || selected.includes(file))) {
    const child = spawn(process.execPath, ['tests/browser/' + file], { stdio: 'inherit', env: { ...process.env, FIXTURE_ORIGIN: origin, SMOKE_OUTPUT: resolve(process.env.SMOKE_OUTPUT || 'artifacts/browser-smoke', folder) } });
    const code = await new Promise(resolve => child.on('exit', resolve));
    if (code !== 0) throw new Error(file + ' failed');
  }
} finally { if (!serverExited) server.kill('SIGTERM'); }
