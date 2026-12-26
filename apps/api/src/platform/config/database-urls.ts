export interface DatabaseUrls {
  /** Dipakai API saat berjalan (role mbms_app, tunduk pada RLS). */
  app: string;
  /** Dipakai `prisma migrate` (role mbms_migrator). */
  migration: string;
  /** Dipakai sekali untuk membuat role (superuser atau admin database). */
  admin: string;
  /** Database kosong untuk `prisma migrate dev`; hanya ada di development. */
  shadow: string | undefined;
}

/** Nilai bawaan hanya untuk mesin lokal. Di produksi setiap URL wajib diisi sendiri. */
export function databaseUrls(env: NodeJS.ProcessEnv): DatabaseUrls {
  const isProduction = env.NODE_ENV === 'production';
  const local = (user: string, password: string, database = 'mbms') =>
    isProduction
      ? undefined
      : `postgres://${user}:${password}@127.0.0.1:${env.MBMS_DB_PORT || '5432'}/${database}`;

  return {
    get app() {
      return required('DATABASE_URL', env.DATABASE_URL ?? local('mbms_app', 'mbms_app_local'));
    },
    get migration() {
      return required(
        'MIGRATION_DATABASE_URL',
        env.MIGRATION_DATABASE_URL ?? local('mbms_migrator', 'mbms_migrator_local'),
      );
    },
    get admin() {
      return required('ADMIN_DATABASE_URL', env.ADMIN_DATABASE_URL ?? local('mbms', 'mbms_local'));
    },
    shadow: env.SHADOW_DATABASE_URL ?? local('mbms_migrator', 'mbms_migrator_local', 'mbms_shadow'),
  };
}

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} wajib diisi di produksi`);
  return value;
}
