import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';

/** Hanya berlaku untuk satu sambungan, jadi tidak ikut diteruskan. */
const PER_CONNECTION = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade'];
const NO_BODY = [204, 304];

/** Meneruskan request Netlify ke server NestJS yang berjalan di proses yang sama. */
export async function forward(request: Request, ip: string, port: number): Promise<Response> {
  const body = Buffer.from(await request.arrayBuffer());
  const headers: Record<string, string> = Object.fromEntries(request.headers);
  for (const name of PER_CONNECTION) delete headers[name];
  // Isian dari luar dibuang. API memakai alamat ini untuk membatasi percobaan login.
  headers['x-forwarded-for'] = ip;
  headers['content-length'] = String(body.length);
  const { pathname, search } = new URL(request.url);

  return new Promise((resolve, reject) => {
    httpRequest(
      { host: '127.0.0.1', port, method: request.method, path: pathname + search, headers },
      (response) => {
        const answer = new Headers();
        for (const [name, values] of Object.entries(response.headersDistinct)) {
          if (PER_CONNECTION.includes(name)) continue;
          for (const value of values ?? []) answer.append(name, value);
        }
        const status = response.statusCode!;
        const empty = NO_BODY.includes(status) || request.method === 'HEAD';
        if (empty) response.resume();
        resolve(
          new Response(empty ? null : (Readable.toWeb(response) as ReadableStream), {
            status,
            headers: answer,
          }),
        );
      },
    )
      .on('error', reject)
      .end(body);
  });
}
