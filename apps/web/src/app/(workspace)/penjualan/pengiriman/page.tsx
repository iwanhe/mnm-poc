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
import { DELIVERY_STATUSES } from '@/features/sales/types';
import { formatDate } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Surat jalan' };

const PATH = '/penjualan/pengiriman';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'delivery.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(DELIVERY_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/deliveries', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat surat jalan');
  const date = (value: string | null) => (value ? formatDate(value) : '-');
  return (
    <>
      <PageHeader title="Surat jalan" />
      <ListFilter
        searchLabel="Cari nomor, Sales Order, PO, atau customer"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(DELIVERY_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada surat jalan. Buat dari Sales Order yang sudah dikonfirmasi."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.deliveryNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Sales Order', render: (row) => row.order.docNo },
          { header: 'Berangkat', render: (row) => date(row.shipDate) },
          { header: 'Diterima', render: (row) => date(row.receivedDate) },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={DELIVERY_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="surat jalan"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
