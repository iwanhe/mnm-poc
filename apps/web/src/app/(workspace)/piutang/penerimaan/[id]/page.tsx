import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import {
  CancelAllocationButton,
  CancelReceiptButton,
} from '@/features/receivables/receipt-actions';
import { RECEIPT_STATUSES } from '@/features/receivables/types';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Penerimaan kas' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const receipt = await loadDocument(
    api.GET('/api/v1/customer-receipts/{id}', { params: { path: { id } } }),
  );
  const manages = receipt.commands.includes('allocate');
  const journalLink = ({ id: journalId, docNo }: { id: string; docNo: string }) =>
    can(user, 'finance.read') ? <Link href={`/keuangan/jurnal/${journalId}`}>{docNo}</Link> : docNo;
  return (
    <>
      <PageHeader
        title={`Penerimaan ${receipt.receiptNo}`}
        action={
          <DocumentActions>
            <CancelReceiptButton receipt={receipt} />
            {manages && (
              <Button variant="outlined" href={`/piutang/penerimaan/${id}/alokasi`}>
                Alokasikan
              </Button>
            )}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip key="status" status={receipt.status} labels={RECEIPT_STATUSES} />,
          ],
          ['Customer', receipt.customer.name],
          ['Business Unit', receipt.businessUnit.name],
          ['Diterima', `${formatDate(receipt.receiptDate)}, ${receipt.reference}`],
          ['Masuk ke', receipt.bankAccount.name],
          ['Jumlah', formatRupiah(receipt.amount)],
          ['Masih uang muka', formatRupiah(receipt.remaining)],
          ['Jurnal', journalLink(receipt.journal)],
          ['Catatan', receipt.notes ?? '-'],
          ['Dibuat', `${receipt.createdBy}, ${formatDateTime(receipt.createdAt)}`],
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Faktur yang dilunasi
      </Typography>
      <DataTable
        rows={receipt.allocations}
        rowKey={(line) => line.id}
        emptyText="Belum dialokasikan ke faktur."
        columns={[
          {
            header: 'Faktur',
            render: (line) => (
              <Link href={`/piutang/faktur/${line.invoice.id}`}>{line.invoice.docNo}</Link>
            ),
          },
          { header: 'Tanggal', render: (line) => formatDate(line.allocationDate) },
          { header: 'Bukti potong', render: (line) => line.withheldNo ?? '-' },
          { header: 'Jurnal', render: (line) => journalLink(line.journal) },
          {
            header: 'PPh dipotong',
            align: 'right',
            render: (line) => formatRupiah(line.withheldAmount),
          },
          { header: 'Dilunasi', align: 'right', render: (line) => formatRupiah(line.amount) },
        ]}
        actions={
          manages
            ? (line) => <CancelAllocationButton receipt={receipt} allocation={line} />
            : undefined
        }
      />
    </>
  );
}
