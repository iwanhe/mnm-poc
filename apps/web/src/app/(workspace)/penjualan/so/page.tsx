import Button from '@mui/material/Button';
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
import { SALES_ORDER_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Sales Order' };

const PATH = '/penjualan/so';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'sales-order.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(SALES_ORDER_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/sales-orders', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat Sales Order');

  return (
    <>
      <PageHeader
        title="Sales Order"
        action={
          can(user, 'sales-order.create') && (
            <Button variant="contained" href="/penjualan/so/baru">
              Buat dari price list
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, PO customer, atau customer"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(SALES_ORDER_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada Sales Order yang cocok. Untuk quotation dan agreement, buat dari halaman dokumennya."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.orderNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'PO customer', render: (row) => row.customerPo },
          { header: 'Tipe', render: (row) => SALES_TYPES[row.salesType] },
          { header: 'Kirim mulai', render: (row) => formatDate(row.dueDate) },
          ...(can(user, 'sales-price.read')
            ? [
                {
                  header: 'Nilai',
                  align: 'right' as const,
                  render: (row: (typeof data.items)[number]) => formatRupiah(row.amount ?? '0'),
                },
              ]
            : []),
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={SALES_ORDER_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="Sales Order"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
