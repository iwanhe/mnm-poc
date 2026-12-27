import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { ManualJournalActions } from '@/features/finance/manual-journal-actions';
import { MANUAL_JOURNAL_STATUSES } from '@/features/finance/types';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Jurnal manual' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const manual = await loadDocument(
    api.GET('/api/v1/manual-journals/{id}', { params: { path: { id } } }),
  );
  const { journal } = manual;
  return (
    <>
      <PageHeader
        title={manual.documentNo}
        action={
          <DocumentActions>
            {manual.commands.includes('update') && (
              <Button href={`/keuangan/jurnal-manual/${id}/ubah`}>Ubah</Button>
            )}
            <ManualJournalActions journal={manual} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={manual.documentNo}
            title={manual.description}
            approvals={manual.approvals}
            decidableStepId={manual.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={manual.status} labels={MANUAL_JOURNAL_STATUSES} />,
            ],
            ['Business Unit', manual.businessUnit.name],
            ['Tanggal jurnal', formatDate(manual.journalDate)],
            ['Keterangan', manual.description],
            ['Jumlah', formatRupiah(manual.total)],
            ...(journal
              ? [
                  [
                    'Jurnal',
                    <Link key="journal" href={`/keuangan/jurnal/${journal.id}`}>
                      {journal.docNo}
                    </Link>,
                  ] as const,
                ]
              : []),
            ['Dibuat', `${manual.createdBy}, ${formatDateTime(manual.createdAt)}`],
          ]}
        />
        <Box sx={{ mt: 3 }}>
          <DataTable
            rows={manual.lines}
            rowKey={(line) => line.id}
            emptyText=""
            columns={[
              { header: 'Akun', render: (line) => `${line.account.code} ${line.account.name}` },
              { header: 'BU', render: (line) => line.businessUnit.code },
              { header: 'Departemen', render: (line) => line.department?.name ?? '-' },
              { header: 'Debit', align: 'right', render: (line) => amount(line.debit) },
              { header: 'Kredit', align: 'right', render: (line) => amount(line.credit) },
            ]}
          />
        </Box>
      </DocumentLayout>
    </>
  );
}

const amount = (value: string) => (Number(value) === 0 ? '-' : formatRupiah(value));
