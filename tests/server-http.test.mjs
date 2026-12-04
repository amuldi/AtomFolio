import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const storeDir = mkdtempSync(path.join(tmpdir(), 'atomfolio-http-'));
let child;
let base;

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [path.join(root, 'server/index.mjs'), '--static'], {
    cwd: storeDir,
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      ATOMFOLIO_STORE_DRIVER: 'file',
      ATOMFOLIO_LOCAL_DATA_PATH: path.join(storeDir, 'store.json'),
      DATABASE_URL: '',
      POSTGRES_URL: '',
    },
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => String(chunk).includes('listening') && resolve());
    child.on('exit', (code) => reject(new Error(`server exited with ${code}`)));
  });
});

after(() => {
  child?.kill();
  rmSync(storeDir, { recursive: true, force: true });
});

const post = (body) =>
  fetch(`${base}/api/portfolio/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

test('a malformed percent-encoded path gets a 400 and the server keeps running', async () => {
  for (const requestPath of ['/%E0%A4%A', '/api/portfolio/%E0%A4%A']) {
    assert.equal((await fetch(`${base}${requestPath}`)).status, 400, requestPath);
  }
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('invalid JSON is a client error', async () => {
  assert.equal((await post('{not json')).status, 400);
});

test('an oversized body is answered with 413', async () => {
  const response = await post(JSON.stringify({ text: 'a'.repeat(9 * 1024 * 1024) }));
  assert.equal(response.status, 413);
});
