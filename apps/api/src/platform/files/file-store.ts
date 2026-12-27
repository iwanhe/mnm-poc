import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';

/** Berkas di luar folder web, jadi hanya bisa diambil lewat API yang memeriksa hak aksesnya. */
@Injectable()
export class FileStore {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** Nama di penyimpanan selalu acak; nama aslinya hanya dicatat di database. */
  async save(content: Buffer): Promise<string> {
    const key = randomUUID();
    await mkdir(this.config.uploadDir, { recursive: true });
    await writeFile(this.pathOf(key), content, { flag: 'wx', mode: 0o600 });
    return key;
  }

  read(key: string): Promise<Buffer> {
    return readFile(this.pathOf(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  private pathOf(key: string): string {
    if (!isUUID(key)) throw new Error('Nama berkas tidak sah');
    return join(this.config.uploadDir, key);
  }
}
