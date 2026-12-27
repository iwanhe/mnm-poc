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
import { CREDIT_NOTE_STATUSES } from '@/features/receivables/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Nota kredit' };

const PATH = '/piutang/nota-kredit';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(CREDIT_NOTE_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/credit-notes', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat nota kredit');
  return (
    <>
      <PageHeader title="Nota kredit" />
      <ListFilter
        searchLabel="Cari nomor, faktur, retur, atau customer"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(CREDIT_NOTE_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada nota kredit."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.noteNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Faktur', render: (row) => row.invoice.docNo },
          { header: 'Retur', render: (row) => row.customerReturn?.docNo ?? 'Administratif' },
          { header: 'BU', render: (row) => row.businessUnit.code },
          { header: 'Tanggal', render: (row) => formatDate(row.creditDate) },
          {
            header: 'Jumlah',
            align: 'right',
            render: (row) => formatRupiah(row.totalAmount),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={CREDIT_NOTE_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="nota kredit"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
