import Button from '@mui/material/Button';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DocumentActions } from '@/components/document-actions';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { MatchBoard } from '@/features/cash/match-board';
import { AutoMatchButton, ImportStatementButton } from '@/features/cash/reconciliation-actions';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Rekonsiliasi bank' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'bank.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const data = await loadDocument(
    api.GET('/api/v1/bank-accounts/{id}/reconciliation', { params: { path: { id } } }),
  );
  const { bankAccount, bankBalance, bankDate, difference, lastImport, canManage } = data;
  return (
    <>
      <PageHeader
        title={bankAccount.name}
        action={
          <DocumentActions>
            <Button variant="outlined" href={`/kas/rekonsiliasi/${id}/cocok`}>
              Yang sudah cocok
            </Button>
            {canManage && <AutoMatchButton bankAccountId={id} name={bankAccount.name} />}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          ['Saldo buku', formatRupiah(data.bookBalance)],
          [
            'Saldo bank',
            bankBalance
              ? `${formatRupiah(bankBalance)}, ${formatDate(bankDate!)}`
              : 'Belum ada kolom saldo di mutasi yang diimpor',
          ],
          ...(difference !== null
            ? [
                [
                  'Beda tanpa penjelasan',
                  Number(difference) === 0
                    ? 'Tidak ada'
                    : `${formatRupiah(difference)}. Periksa saldo awal dan mutasi yang belum diimpor.`,
                ] as const,
              ]
            : []),
          [
            'Impor terakhir',
            lastImport
              ? `${lastImport.fileName}: ${lastImport.importedRows} baris baru, ${lastImport.skippedRows} sudah ada. ${lastImport.createdBy}, ${formatDateTime(lastImport.createdAt)}`
              : 'Belum pernah',
          ],
        ]}
      />
      {canManage && <ImportStatementButton bankAccountId={id} />}
      <MatchBoard data={data} />
    </>
  );
}
