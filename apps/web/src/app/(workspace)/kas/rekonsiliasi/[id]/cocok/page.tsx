import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { UnmatchButton } from '@/features/cash/reconciliation-actions';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Yang sudah cocok' };

const PAGE_SIZE = 25;

export default async function Page(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawParams>;
}) {
  const user = await requireUser();
  if (!can(user, 'bank.read')) return <AccessDenied />;
  const { id } = await props.params;
  const { page, linkTo } = listParams(await props.searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/bank-accounts/{id}/matches', {
    params: { path: { id }, query: { page, pageSize: PAGE_SIZE } },
  });
  if (!data) throw new Error('Gagal memuat pencocokan');
  return (
    <>
      <PageHeader title="Yang sudah cocok" />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada yang dicocokkan."
        columns={[
          {
            header: 'Mutasi bank',
            render: (row) => (
              <Lines
                rows={row.statementLines.map((line) => ({ ...line, text: line.description }))}
                emptyText="Jurnal yang saling menghapus"
              />
            ),
          },
          {
            header: 'Jurnal',
            render: (row) => (
              <Lines
                rows={row.entries.map((entry) => ({
                  ...entry,
                  text: `${entry.journal.docNo}${entry.description ? `, ${entry.description}` : ''}`,
                }))}
                emptyText="Mutasi yang saling menghapus"
              />
            ),
          },
          {
            header: 'Dicocokkan',
            render: (row) =>
              `${row.createdBy}${row.automatic ? ', otomatis' : ''}, ${formatDateTime(row.createdAt)}`,
          },
        ]}
        actions={can(user, 'bank.manage') ? (row) => <UnmatchButton matchId={row.id} /> : undefined}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="pencocokan"
        linkTo={(target) => linkTo(`/kas/rekonsiliasi/${id}/cocok`, { halaman: String(target) })}
      />
    </>
  );
}

function Lines(props: {
  rows: { id: string; date: string; text: string; amount: string }[];
  emptyText: string;
}) {
  if (props.rows.length === 0) return props.emptyText;
  return props.rows.map((row) => (
    <Typography key={row.id} variant="body2" sx={{ overflowWrap: 'anywhere' }}>
      {formatDate(row.date)}, {row.text}: {formatRupiah(row.amount)}
    </Typography>
  ));
}
