import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A tiny stand-in for the provider's "create order" call. */
export async function startProviderStub() {
  const orders = new Map<string, string>();
  const stub = {
    url: '',
    orders,
    calls: 0,
    mode: 'ok' as 'ok' | 'error' | 'timeout',
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      stub.calls++;
      if (stub.mode === 'error') {
        res.writeHead(503).end();
        return;
      }
      const { reference } = JSON.parse(Buffer.concat(chunks).toString()) as {
        reference: string;
      };
      const id = orders.get(reference) ?? `provider-${orders.size + 1}`;
      orders.set(reference, id);
      // In timeout mode the order exists, but the reply never comes.
      if (stub.mode === 'ok') {
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id }));
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  stub.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return stub;
}

export type ProviderStub = Awaited<ReturnType<typeof startProviderStub>>;
