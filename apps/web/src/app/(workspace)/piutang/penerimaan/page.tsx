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
import { RECEIPT_STATUSES } from '@/features/receivables/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Penerimaan kas' };

const PATH = '/piutang/penerimaan';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(RECEIPT_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/customer-receipts', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat penerimaan');
  return (
    <>
      <PageHeader
        title="Penerimaan kas"
        action={
          can(user, 'receivable.manage') && (
            <DocumentActions>
              <Button variant="outlined" href={`${PATH}/uang-muka`}>
                Uang muka
              </Button>
              <Button variant="contained" href="/piutang/belum-lunas">
                Penerimaan atas faktur
              </Button>
            </DocumentActions>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, bukti transfer, customer, atau faktur"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(RECEIPT_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada penerimaan."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.receiptNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Masuk ke', render: (row) => row.bankAccount.name },
          { header: 'BU', render: (row) => row.businessUnit.code },
          { header: 'Tanggal', render: (row) => formatDate(row.receiptDate) },
          {
            header: 'Jumlah',
            align: 'right',
            render: (row) => formatRupiah(row.amount),
          },
          {
            header: 'Uang muka',
            align: 'right',
            render: (row) => formatRupiah(row.remaining),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={RECEIPT_STATUSES} />,
          },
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
