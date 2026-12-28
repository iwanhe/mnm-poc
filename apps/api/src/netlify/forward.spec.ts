import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { forward } from './forward.js';

let server: Server | undefined;
afterEach(() => server?.close());

async function listen(answer: Parameters<typeof createServer>[1]): Promise<number> {
  server = createServer(answer!);
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
}
const url = 'https://demo.contoh.id/api/v1/items?q=a%20b&page=2';

describe('forward', () => {
  it('meneruskan metode, alamat, isi, dan asal request apa adanya', async () => {
    let seen: IncomingMessage | undefined;
    let body = '';
    const port = await listen((req, res) => {
      seen = req;
      req.on('data', (part) => (body += part)).on('end', () => res.end('ok'));
    });
    const response = await forward(
      new Request(url, {
        method: 'POST',
        body: '{"nama":"Lém"}',
        headers: {
          cookie: 'sesi=1; lain=2',
          'content-type': 'application/json',
          'x-forwarded-for': '1.1.1.1',
        },
      }),
      '203.0.113.7',
      port,
    );
    expect(await response.text()).toBe('ok');
    expect(seen).toMatchObject({ method: 'POST', url: '/api/v1/items?q=a%20b&page=2' });
    expect(seen!.headers).toMatchObject({
      cookie: 'sesi=1; lain=2',
      'x-forwarded-for': '203.0.113.7',
    });
    expect(body).toBe('{"nama":"Lém"}');
  });

  it('mengembalikan status, berkas biner, dan setiap cookie', async () => {
    const bytes = Buffer.from([0, 255, 10, 128]);
    const port = await listen((_, res) => {
      res.writeHead(201, { 'set-cookie': ['a=1; HttpOnly', 'b=2'], 'x-jenis': 'uji' });
      res.end(bytes);
    });
    const response = await forward(new Request(url), '::1', port);
    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toEqual(['a=1; HttpOnly', 'b=2']);
    expect(response.headers.get('x-jenis')).toBe('uji');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  });

  it('menerima jawaban tanpa isi', async () => {
    const port = await listen((_, res) => res.writeHead(204).end());
    const response = await forward(new Request(url, { method: 'POST' }), '::1', port);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });
});
