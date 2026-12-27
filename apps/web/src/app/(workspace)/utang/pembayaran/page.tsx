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
import { PAYMENT_KINDS, PAYMENT_STATUSES } from '@/features/payables/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Pembayaran vendor' };

const PATH = '/utang/pembayaran';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'payable.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(PAYMENT_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/vendor-payments', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat pembayaran');
  return (
    <>
      <PageHeader
        title="Pembayaran vendor"
        action={
          can(user, 'payable.manage') && (
            <DocumentActions>
              <Button variant="outlined" href={`${PATH}/uang-muka`}>
                Uang muka
              </Button>
              <Button variant="contained" href="/utang/jatuh-tempo">
                Bayar faktur
              </Button>
            </DocumentActions>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, bukti bayar, vendor, atau faktur"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(PAYMENT_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada pembayaran."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.paymentNo}</Link>
              </Typography>
            ),
          },
          { header: 'Vendor', render: (row) => row.vendor.name },
          { header: 'Jenis', render: (row) => PAYMENT_KINDS[row.kind] },
          { header: 'BU', render: (row) => row.businessUnit.code },
          {
            header: 'Dibayar',
            render: (row) => (row.paymentDate ? formatDate(row.paymentDate) : '-'),
          },
          {
            header: 'Jumlah',
            align: 'right',
            render: (row) => formatRupiah(row.amount),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={PAYMENT_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="pembayaran"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
