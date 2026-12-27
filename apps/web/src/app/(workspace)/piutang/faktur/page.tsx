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
import { CUSTOMER_INVOICE_STATUSES } from '@/features/receivables/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur customer' };

const PATH = '/piutang/faktur';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(CUSTOMER_INVOICE_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/customer-invoices', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat faktur customer');
  return (
    <>
      <PageHeader
        title="Faktur customer"
        action={
          can(user, 'receivable.manage') && (
            <Button variant="contained" href="/piutang/belum-difaktur">
              Buat faktur
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, faktur pajak, surat jalan, atau customer"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(CUSTOMER_INVOICE_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada faktur customer."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.invoiceNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Faktur pajak', render: (row) => row.taxInvoiceNo ?? '-' },
          { header: 'BU', render: (row) => row.businessUnit.code },
          { header: 'Jatuh tempo', render: (row) => formatDate(row.dueDate) },
          {
            header: 'Harus dibayar',
            align: 'right',
            render: (row) => formatRupiah(row.totalAmount),
          },
          {
            header: 'Status',
            render: (row) => (
              <DocumentChip status={row.status} labels={CUSTOMER_INVOICE_STATUSES} />
            ),
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="faktur"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
