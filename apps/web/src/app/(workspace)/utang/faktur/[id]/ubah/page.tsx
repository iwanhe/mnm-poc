import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { InvoiceForm } from '@/features/payables/invoice-form';
import { loadGeneralOptions, loadInvoiceOptions } from '@/features/payables/load-invoice-options';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah faktur vendor' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const invoice = await loadDocument(
    api.GET('/api/v1/vendor-invoices/{id}', { params: { path: { id } } }),
  );
  if (!invoice.commands.includes('update')) redirect(`/utang/faktur/${id}`);
  const options = await loadInvoiceOptions(api);
  return (
    <>
      <PageHeader title={`Ubah ${invoice.invoiceNo}`} />
      <InvoiceForm
        options={options}
        invoice={invoice}
        cancelPath={`/utang/faktur/${id}`}
        {...(invoice.kind === 'GENERAL'
          ? { general: await loadGeneralOptions(api) }
          : {
              receipts: {
                vendorId: invoice.vendor.id,
                businessUnitId: invoice.businessUnit.id,
                // Penerimaan yang sudah dibatalkan tidak bisa difaktur lagi.
                lines: invoice.lines.flatMap((line) =>
                  line.receiptId
                    ? [
                        {
                          receiptId: line.receiptId,
                          label: line.description,
                          source: `${line.receiptNo}, ${line.order!.docNo}`,
                          uom: line.uom!,
                          openQty: line.openQty!,
                          orderPrice: line.orderPrice!,
                          qty: line.qty,
                          unitPrice: line.unitPrice,
                        },
                      ]
                    : [],
                ),
              },
            })}
      />
    </>
  );
}
