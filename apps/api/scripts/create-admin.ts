import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { databaseUrls } from '../src/platform/config/database-urls.ts';
import { organizationId } from '../src/platform/config/organization-id.ts';
import { createFirstAdmin } from './create-first-admin.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const { values } = parseArgs({
  options: {
    username: { type: 'string', default: 'admin' },
    name: { type: 'string', default: 'Administrator' },
    'org-code': { type: 'string', default: 'MNM' },
    'org-name': { type: 'string', default: 'PT Multisarana Niaga Mandiri' },
  },
});

try {
  const password = await createFirstAdmin(databaseUrls(process.env).migration, {
    organizationId: organizationId(process.env),
    organizationCode: values['org-code'],
    organizationName: values['org-name'],
    username: values.username.trim().toLowerCase(),
    displayName: values.name,
  });
  console.log(`Username           : ${values.username.trim().toLowerCase()}`);
  console.log(`Password sementara : ${password}`);
  console.log('Password ini hanya ditampilkan sekali dan wajib diganti saat login pertama.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
