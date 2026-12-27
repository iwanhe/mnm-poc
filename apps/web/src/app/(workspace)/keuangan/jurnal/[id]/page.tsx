import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { JOURNAL_SOURCES, SOURCE_PATHS } from '@/features/finance/types';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Jurnal' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const { data: journal, response } = await api.GET('/api/v1/journals/{id}', {
    params: { path: { id } },
  });
  if (response.status === 404 || response.status === 400) notFound();
  if (!journal) throw new Error('Gagal memuat jurnal');

  const link = (target: { id: string; journalNo: string }) => (
    <Link href={`/keuangan/jurnal/${target.id}`}>{target.journalNo}</Link>
  );
  return (
    <>
      <PageHeader title={journal.journalNo} />
      <FactList
        facts={[
          ['Tanggal', formatDate(journal.journalDate)],
          ['Keterangan', journal.description],
          [
            'Sumber',
            <>
              {JOURNAL_SOURCES[journal.sourceType] ?? journal.sourceType}
              {journal.source && (
                <>
                  {' '}
                  <Link href={`${SOURCE_PATHS[journal.source.page]}/${journal.source.id}`}>
                    {journal.source.docNo}
                  </Link>
                </>
              )}
            </>,
          ],
          ['Business Unit', journal.businessUnit.name],
          ['Dicatat', `${journal.createdBy}, ${formatDateTime(journal.createdAt)}`],
          ...(journal.reverses ? [['Membalik', link(journal.reverses)] as const] : []),
          ...(journal.reversedBy ? [['Dibalik oleh', link(journal.reversedBy)] as const] : []),
        ]}
      />
      <Box sx={{ mt: 3 }}>
        <DataTable
          rows={journal.lines.map((line, index) => ({ ...line, index }))}
          rowKey={(line) => String(line.index)}
          emptyText=""
          columns={[
            { header: 'Akun', render: (line) => `${line.account.code} ${line.account.name}` },
            { header: 'BU', render: (line) => line.businessUnit.code },
            { header: 'Departemen', render: (line) => line.department?.name ?? '-' },
            { header: 'Job', render: (line) => line.jobNo ?? '-' },
            { header: 'Debit', align: 'right', render: (line) => amount(line.debit) },
            { header: 'Kredit', align: 'right', render: (line) => amount(line.credit) },
          ]}
        />
      </Box>
    </>
  );
}

const amount = (value: string) => (Number(value) === 0 ? '-' : formatRupiah(value));
