import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDateTime } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Spesifikasi uji' };

const PATH = '/mutu/spesifikasi';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'inspection.read')) return <AccessDenied />;
  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/qc-specs', {
    params: { query: { search, page, pageSize: PAGE_SIZE } },
  });
  if (!data) throw new Error('Gagal memuat spesifikasi');
  return (
    <>
      <PageHeader
        title="Spesifikasi uji"
        action={
          can(user, 'qc-spec.manage') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat spesifikasi
            </Button>
          )
        }
      />
      <ListFilter searchLabel="Cari item" search={search} />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada spesifikasi. Lot item tanpa spesifikasi diuji dengan satu penilaian umum."
        columns={[
          { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
          {
            header: 'Versi',
            render: (row) => <Link href={`${PATH}/${row.id}`}>Versi {row.versionNo}</Link>,
          },
          {
            header: 'Parameter',
            render: (row) => row.parameters.map(({ name }) => name).join(', '),
          },
          {
            header: 'Dibuat',
            render: (row) => `${row.createdBy}, ${formatDateTime(row.createdAt)}`,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="spesifikasi"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
