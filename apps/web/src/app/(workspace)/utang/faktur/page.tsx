import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { INVOICE_STATUSES } from '@/features/payables/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur vendor' };

const PATH = '/utang/faktur';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'payable.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(INVOICE_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/vendor-invoices', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat faktur vendor');
  return (
    <>
      <PageHeader
        title="Faktur vendor"
        action={
          can(user, 'payable.manage') && (
            <DocumentActions>
              <Button variant="outlined" href={`${PATH}/biaya-umum`}>
                Faktur biaya umum
              </Button>
              <Button variant="contained" href="/utang/belum-difaktur">
                Faktur atas penerimaan
              </Button>
            </DocumentActions>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, faktur vendor, atau vendor"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(INVOICE_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada faktur vendor."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.invoiceNo}</Link>
              </Typography>
            ),
          },
          { header: 'Vendor', render: (row) => row.vendor.name },
          { header: 'Faktur vendor', render: (row) => row.vendorInvoiceNo },
          { header: 'BU', render: (row) => row.businessUnit.code },
          { header: 'Jatuh tempo', render: (row) => formatDate(row.dueDate) },
          {
            header: 'Harus dibayar',
            align: 'right',
            render: (row) => formatRupiah(row.totalAmount),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={INVOICE_STATUSES} />,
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
