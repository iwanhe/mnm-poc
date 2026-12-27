import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { loadAdvanceOptions } from '@/features/payables/load-advance-options';
import { PaymentForm } from '@/features/payables/payment-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah pembayaran' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const payment = await loadDocument(
    api.GET('/api/v1/vendor-payments/{id}', { params: { path: { id } } }),
  );
  if (!payment.commands.includes('update')) redirect(`/utang/pembayaran/${id}`);
  const bankAccounts = await loadOptions.bankAccounts(api);
  return (
    <>
      <PageHeader title={`Ubah ${payment.paymentNo}`} />
      <PaymentForm
        bankAccounts={bankAccounts}
        payment={payment}
        cancelPath={`/utang/pembayaran/${id}`}
        {...(payment.kind === 'ADVANCE'
          ? { advance: await loadAdvanceOptions(api) }
          : {
              invoices: {
                vendorId: payment.vendor.id,
                businessUnitId: payment.businessUnit.id,
                lines: payment.lines.map((line) => ({
                  invoiceId: line.invoice.id,
                  label: `${line.invoice.docNo}, ${line.vendorInvoiceNo}`,
                  dueDate: line.dueDate,
                  limit: line.outstanding,
                  amount: line.amount,
                })),
              },
            })}
      />
    </>
  );
}
