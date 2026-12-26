import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { ORDER_STATUSES } from '@/features/purchasing/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Purchase Order' };

const PATH = '/pembelian/po';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-order.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(ORDER_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/purchase-orders', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat PO');

  return (
    <>
      <PageHeader title="Purchase Order" />
      <ListFilter
        searchLabel="Cari nomor PO, PR, vendor, atau item"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(ORDER_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada PO yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.poNo}</Link>
              </Typography>
            ),
          },
          { header: 'Vendor', render: (row) => row.vendor.name },
          { header: 'Gudang', render: (row) => row.warehouse.name },
          { header: 'Perkiraan tiba', render: (row) => formatDate(row.expectedDate) },
          {
            header: 'Nilai',
            align: 'right',
            render: (row) => (row.amount ? formatRupiah(row.amount) : '-'),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={ORDER_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="PO"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
