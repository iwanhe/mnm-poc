import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { formatDate } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Retur customer' };

const PATH = '/penjualan/retur';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'customer-return.read')) return <AccessDenied />;
  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/customer-returns', {
    params: { query: { search, page, pageSize: PAGE_SIZE } },
  });
  if (!data) throw new Error('Gagal memuat retur');
  return (
    <>
      <PageHeader title="Retur customer" />
      <ListFilter searchLabel="Cari nomor, surat jalan, atau customer" search={search} />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada retur. Gudang mencatatnya dari surat jalan yang sudah diterima customer."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.returnNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Surat jalan', render: (row) => row.delivery.docNo },
          { header: 'Diterima gudang', render: (row) => formatDate(row.receivedDate) },
          { header: 'QC', render: (row) => (row.inspected ? 'Selesai' : 'Menunggu QC') },
          { header: 'Nota kredit', render: (row) => row.creditNote?.docNo ?? '-' },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="retur"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
