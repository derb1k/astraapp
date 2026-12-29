import { after, before } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const dir = await mkdtemp(join(tmpdir(), 'astra-test-'));
export const database = process.env.TEST_DATABASE_URL || '';
const server = spawn(process.execPath, [fileURLToPath(new URL('../dist/index.js', import.meta.url))], {
  env: { ...process.env, BOT_TOKEN: '', DEV_MODE: '1', PORT: '0', DATABASE_URL: database },
  cwd: dir, stdio: ['ignore', 'pipe', 'inherit'],
});
export let url;
before(async () => {
  for await (const chunk of server.stdout) {
    const match = chunk.toString().match(/FoodiePet API: (http:\/\/127\.0\.0\.1:\d+)/);
    if (match) { url = match[1]; return; }
  }
  throw Error('API did not start');
}, { timeout: 20000 });

after(async () => {
  if (server.exitCode === null && server.signalCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
  await rm(dir, { recursive: true, force: true });
});
