import { getStore } from '@netlify/blobs';
import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { BlobFileStore, DiskFileStore, FileStore } from './file-store.js';

@Global()
@Module({
  providers: [
    {
      provide: FileStore,
      inject: [APP_CONFIG],
      useFactory: ({ uploadStore, uploadDir }: AppConfig): FileStore =>
        uploadStore === 'disk'
          ? new DiskFileStore(uploadDir)
          : new BlobFileStore(() => getStore('lampiran')),
    },
  ],
  exports: [FileStore],
})
export class FilesModule {}
