const LOCAL_ORGANIZATION_ID = '01980000-0000-7000-8000-000000000001';

export function organizationId(env: NodeJS.ProcessEnv): string {
  const id =
    env.ORGANIZATION_ID ?? (env.NODE_ENV === 'production' ? undefined : LOCAL_ORGANIZATION_ID);
  if (!id) throw new Error('ORGANIZATION_ID wajib diisi di produksi');
  return id;
}
