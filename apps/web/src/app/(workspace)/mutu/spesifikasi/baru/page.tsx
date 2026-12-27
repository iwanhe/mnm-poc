import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { SpecForm } from '@/features/quality/spec-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Spesifikasi uji baru' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'qc-spec.manage')) return <AccessDenied />;
  const id = first((await searchParams).dari);
  const api = await serverApi();
  const base = id
    ? await loadDocument(api.GET('/api/v1/qc-specs/{id}', { params: { path: { id } } }))
    : undefined;
  return (
    <>
      <PageHeader title={base ? 'Versi baru spesifikasi uji' : 'Spesifikasi uji baru'} />
      <SpecForm {...(base && { base })} />
    </>
  );
}
