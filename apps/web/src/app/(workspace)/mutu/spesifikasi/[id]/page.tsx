import Button from '@mui/material/Button';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { limitsOf } from '@/features/quality/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDateTime } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Spesifikasi uji' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'inspection.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const spec = await loadDocument(api.GET('/api/v1/qc-specs/{id}', { params: { path: { id } } }));
  return (
    <>
      <PageHeader
        title={`Spesifikasi uji ${spec.item.name}`}
        action={
          can(user, 'qc-spec.manage') &&
          spec.current && (
            <Button variant="contained" href={`/mutu/spesifikasi/baru?dari=${id}`}>
              Buat versi baru
            </Button>
          )
        }
      />
      <FactList
        facts={[
          ['Item', <ItemCell key="item" item={spec.item} />],
          ['Versi', `${spec.versionNo}${spec.current ? ', berlaku' : ', sudah diganti'}`],
          ['Dibuat', `${spec.createdBy}, ${formatDateTime(spec.createdAt)}`],
          ['Catatan', spec.notes ?? '-'],
        ]}
      />
      <DataTable
        rows={spec.parameters}
        rowKey={(row) => row.id}
        emptyText=""
        columns={[
          { header: 'Parameter', render: (row) => row.name },
          { header: 'Batas', render: limitsOf },
        ]}
      />
    </>
  );
}
