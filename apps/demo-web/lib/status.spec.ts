import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { isWorking, remember } from './status.ts';

/** Runs `isWorking` against a small server with these answers. */
async function ask(answers: Record<string, [number, object]>) {
  const server = createServer((request, response) => {
    const [status, body] = answers[request.url ?? ''] ?? [404, {}];
    response.writeHead(status).end(JSON.stringify(body));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    return await isWorking(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

const health: [number, object] = [200, { database: 'up', redis: 'up' }];
const comparison: [number, object] = [200, { comparison: 'on time' }];

void test('works only when every part works', async () => {
  const good = { '/health': health, '/health/comparison': comparison };
  assert.equal(await ask(good), true);
  assert.equal(await ask({ ...good, '/health': [503, {}] }), false);
  assert.equal(await ask({ ...good, '/health/comparison': [503, {}] }), false);
  assert.equal(
    await ask({ ...good, '/health': [200, { redis: 'down' }] }),
    false,
  );
  assert.equal(await isWorking('http://127.0.0.1:1'), false); // API is gone
});

void test('many calls ask the API once in 10 seconds', async () => {
  let asked = 0;
  let time = 0;
  const check = remember(
    () => Promise.resolve(++asked === 1),
    () => time,
  );
  assert.deepEqual(await Promise.all([check(), check()]), [true, true]);
  time = 9_999;
  assert.equal(await check(), true);
  time = 10_000;
  assert.equal(await check(), false);
  assert.equal(asked, 2);
});
