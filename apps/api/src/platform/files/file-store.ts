import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Store } from '@netlify/blobs';
import { isUUID } from 'class-validator';

/** Berkas di luar folder web, jadi hanya bisa diambil lewat API yang memeriksa hak aksesnya. */
export abstract class FileStore {
  /** Nama di penyimpanan selalu acak; nama aslinya hanya dicatat di database. */
  async save(content: Buffer): Promise<string> {
    const key = randomUUID();
    await this.write(key, content);
    return key;
  }

  read(key: string): Promise<Buffer> {
    return this.load(checked(key));
  }

  remove(key: string): Promise<void> {
    return this.erase(checked(key));
  }

  protected abstract write(key: string, content: Buffer): Promise<void>;
  protected abstract load(key: string): Promise<Buffer>;
  protected abstract erase(key: string): Promise<void>;
}

function checked(key: string): string {
  if (!isUUID(key)) throw new Error('Nama berkas tidak sah');
  return key;
}

export class DiskFileStore extends FileStore {
  constructor(private readonly dir: string) {
    super();
  }

  protected async write(key: string, content: Buffer): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, key), content, { flag: 'wx', mode: 0o600 });
  }

  protected load(key: string): Promise<Buffer> {
    return readFile(join(this.dir, key));
  }

  protected async erase(key: string): Promise<void> {
    await rm(join(this.dir, key), { force: true });
  }
}

/** Untuk Netlify, yang tidak punya folder tetap. */
export class BlobFileStore extends FileStore {
  /** Store baru bisa dibuka saat ada request, karena kuncinya diberikan Netlify per request. */
  constructor(private readonly open: () => Store) {
    super();
  }

  protected async write(key: string, content: Buffer): Promise<void> {
    const { modified } = await this.open().set(key, new Uint8Array(content).buffer, {
      onlyIfNew: true,
    });
    if (!modified) throw new Error('Nama berkas sudah dipakai');
  }

  protected async load(key: string): Promise<Buffer> {
    const content = await this.open().get(key, { type: 'arrayBuffer', consistency: 'strong' });
    if (!content) throw new Error('Berkas tidak ada di penyimpanan');
    return Buffer.from(content);
  }

  protected erase(key: string): Promise<void> {
    return this.open().delete(key);
  }
}
