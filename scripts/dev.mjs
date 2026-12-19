import { spawn } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('..', import.meta.url)));
const locks = resolve(root, 'node_modules/.vite/lock');
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

async function existingServer() {
  for (const file of await readdir(locks).catch(() => [])) {
    if (!file.endsWith('.json')) continue;
    let record;
    try {
      record = JSON.parse(await readFile(resolve(locks, file), 'utf8'));
      if (record.command !== 'dev' || !samePath(await realpath(record.root), root) ||
        !Number.isSafeInteger(record.pid) || record.pid < 1) continue;
      process.kill(record.pid, 0);
    } catch (error) {
      if (!record || error.code !== 'EPERM') continue;
    }
    const address = record.urls?.local?.[0];
    if (typeof address === 'string' && /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}\/$/.test(address)) {
      return { address, pid: record.pid };
    }
  }
}

async function main() {
  const running = await existingServer();
  if (running) {
    try {
      const response = await fetch(new URL('auth/sign-in', running.address), { signal: AbortSignal.timeout(8000) });
      if (response.ok && (await response.text()).includes('Imla Farm Management System')) {
        console.log('Imla is already running at ' + running.address);
        return;
      }
    } catch {
      // Keep the existing process under its owner's control.
    }
    console.error('An Imla dev process is still running at ' + running.address + ' (PID ' + running.pid + ').');
    console.error('If it is still starting, give it a moment. If it is stuck, stop it in its terminal with Ctrl+C and rerun npm run dev.');
    process.exitCode = 1;
    return;
  }

  const child = spawn(process.execPath, [
    resolve(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5174', '--configLoader', 'native',
    ...process.argv.slice(2)
  ], { cwd: root, stdio: 'inherit' });
  child.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
}

await main();
