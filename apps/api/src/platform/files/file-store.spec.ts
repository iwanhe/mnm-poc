import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BlobFileStore, DiskFileStore, type FileStore } from './file-store.js';

const content = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
let dir: string;
let server: BlobsServer;
let stores: Record<string, FileStore>;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mbms-files-'));
  server = new BlobsServer({ directory: join(dir, 'blobs'), token: 'lokal' });
  const { port } = await server.start();
  const edgeURL = `http://localhost:${port}`;
  stores = {
    folder: new DiskFileStore(join(dir, 'disk')),
    blob: new BlobFileStore(() =>
      getStore({ name: 'uji', siteID: 'situs', token: 'lokal', edgeURL, uncachedEdgeURL: edgeURL }),
    ),
  };
});

afterAll(async () => {
  await server.stop();
  await rm(dir, { recursive: true, force: true });
});

describe.each(['folder', 'blob'])('lampiran di %s', (kind) => {
  it('kembali persis sama, lalu hilang setelah dihapus', async () => {
    const store = stores[kind]!;
    const key = await store.save(content);
    expect(await store.read(key)).toEqual(content);
    await store.remove(key);
    await expect(store.read(key)).rejects.toThrow();
    await expect(store.remove(key)).resolves.toBeUndefined();
  });

  it('menolak nama yang bukan buatan sendiri', () => {
    expect(() => stores[kind]!.read('../rahasia')).toThrow('tidak sah');
    expect(() => stores[kind]!.remove('../rahasia')).toThrow('tidak sah');
  });
});

it('folder hanya berisi berkas yang disimpan', async () => {
  const key = await stores.folder!.save(content);
  expect(await readdir(join(dir, 'disk'))).toEqual([key]);
});
