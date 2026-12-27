import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { CreditNoteActions } from '@/features/receivables/credit-note-actions';
import { CREDIT_NOTE_STATUSES } from '@/features/receivables/types';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Nota kredit' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const note = await loadDocument(
    api.GET('/api/v1/credit-notes/{id}', { params: { path: { id } } }),
  );
  const { journal, customerReturn, invoice } = note;
  return (
    <>
      <PageHeader
        title={`Nota kredit ${note.noteNo}`}
        action={
          <DocumentActions>
            <CreditNoteActions note={note} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={note.noteNo}
            title={note.customer.name}
            approvals={note.approvals}
            decidableStepId={note.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={note.status} labels={CREDIT_NOTE_STATUSES} />,
            ],
            ['Customer', note.customer.name],
            ['Business Unit', note.businessUnit.name],
            [
              'Faktur',
              <Link key="invoice" href={`/piutang/faktur/${invoice.id}`}>
                {invoice.docNo}
              </Link>,
            ],
            [
              'Retur',
              customerReturn ? (
                <Link key="return" href={`/penjualan/retur/${customerReturn.id}`}>
                  {customerReturn.docNo}
                </Link>
              ) : (
                'Administratif, tanpa barang kembali'
              ),
            ],
            ['Tanggal', formatDate(note.creditDate)],
            ['Alasan', note.reason],
            ['Nota retur pajak', note.taxNoteNo ?? '-'],
            ['Nilai sebelum pajak', formatRupiah(note.netAmount)],
            ['PPN', formatRupiah(note.vatAmount)],
            ['Mengurangi piutang', formatRupiah(note.totalAmount)],
            ...(journal
              ? [
                  [
                    'Jurnal',
                    can(user, 'finance.read') ? (
                      <Link key="journal" href={`/keuangan/jurnal/${journal.id}`}>
                        {journal.docNo}
                      </Link>
                    ) : (
                      journal.docNo
                    ),
                  ] as const,
                ]
              : []),
            ['Dibuat', `${note.createdBy}, ${formatDateTime(note.createdAt)}`],
          ]}
        />
      </DocumentLayout>
    </>
  );
}
