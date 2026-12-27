import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ReceiptForm } from '@/features/receivables/receipt-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Alokasikan penerimaan' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const receipt = await loadDocument(
    api.GET('/api/v1/customer-receipts/{id}', { params: { path: { id } } }),
  );
  const path = `/piutang/penerimaan/${id}`;
  if (!receipt.commands.includes('allocate')) redirect(path);
  const [{ data: invoices = [] }, withheldRates] = await Promise.all([
    api.GET('/api/v1/receivable-invoices', {
      params: {
        query: { customerId: receipt.customer.id, businessUnitId: receipt.businessUnit.id },
      },
    }),
    loadOptions.taxRates(api, 'WITHHELD'),
  ]);
  if (invoices.length === 0) redirect(path);
  return (
    <>
      <PageHeader title={`Alokasikan ${receipt.receiptNo}`} />
      <ReceiptForm
        invoices={invoices}
        withheldRates={withheldRates}
        receipt={receipt}
        cancelPath={path}
      />
    </>
  );
}
