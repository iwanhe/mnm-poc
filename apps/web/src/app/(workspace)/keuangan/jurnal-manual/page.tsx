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
import { MANUAL_JOURNAL_STATUSES } from '@/features/finance/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Jurnal manual' };

const PATH = '/keuangan/jurnal-manual';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(MANUAL_JOURNAL_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/manual-journals', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat jurnal manual');
  return (
    <>
      <PageHeader
        title="Jurnal manual"
        action={
          can(user, 'manual-journal.manage') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat jurnal manual
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, keterangan, atau akun"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(MANUAL_JOURNAL_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada jurnal manual."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.documentNo}</Link>
              </Typography>
            ),
          },
          { header: 'Keterangan', render: (row) => row.description },
          { header: 'BU', render: (row) => row.businessUnit.code },
          { header: 'Tanggal', render: (row) => formatDate(row.journalDate) },
          {
            header: 'Jumlah',
            align: 'right',
            render: (row) => formatRupiah(row.total),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={MANUAL_JOURNAL_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="jurnal manual"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
