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

export const metadata: Metadata = { title: 'Penerimaan barang' };

const PATH = '/pembelian/penerimaan';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'goods-receipt.read')) return <AccessDenied />;

  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/goods-receipts', {
    params: { query: { search, page, pageSize: PAGE_SIZE } },
  });
  if (!data) throw new Error('Gagal memuat penerimaan');

  return (
    <>
      <PageHeader title="Penerimaan barang" />
      <ListFilter searchLabel="Cari nomor GR, PO, vendor, surat jalan, atau lot" search={search} />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada penerimaan yang cocok. Barang diterima dari halaman Purchase Order."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.grNo}</Link>
              </Typography>
            ),
          },
          { header: 'Tanggal', render: (row) => formatDate(row.receiptDate) },
          { header: 'PO', render: (row) => row.order.docNo },
          { header: 'Vendor', render: (row) => row.vendor.name },
          { header: 'Surat jalan', render: (row) => row.deliveryNote },
          { header: 'Penerima', render: (row) => row.receivedBy },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="penerimaan"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
