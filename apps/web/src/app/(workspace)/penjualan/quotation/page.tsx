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
import { QUOTATION_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Quotation' };

const PATH = '/penjualan/quotation';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'quotation.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(QUOTATION_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/quotations', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat quotation');

  return (
    <>
      <PageHeader title="Quotation" />
      <ListFilter
        searchLabel="Cari nomor, customer, atau spesifikasi"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(QUOTATION_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada quotation yang cocok. Quotation dibuat dari inquiry."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.quotationNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Tipe', render: (row) => SALES_TYPES[row.salesType] },
          { header: 'Berlaku sampai', render: (row) => formatDate(row.validUntil) },
          { header: 'Nilai', align: 'right', render: (row) => formatRupiah(row.amount) },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={QUOTATION_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="quotation"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
