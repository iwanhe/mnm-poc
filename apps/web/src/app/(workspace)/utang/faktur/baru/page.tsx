import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { InvoiceForm } from '@/features/payables/invoice-form';
import { loadInvoiceOptions } from '@/features/payables/load-invoice-options';
import { formatDate } from '@/lib/format';
import { first, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur vendor baru' };

const LIST = '/utang/belum-difaktur';

/** Semua yang belum difaktur dari satu vendor di satu BU. Yang tidak ada di faktur dihapus barisnya. */
export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'payable.manage')) return <AccessDenied />;
  const raw = await searchParams;
  const vendorId = first(raw.vendor);
  const businessUnitId = first(raw.bu);
  if (!vendorId || !businessUnitId) redirect(LIST);
  const api = await serverApi();
  const [{ data }, options] = await Promise.all([
    api.GET('/api/v1/unbilled-receipts', { params: { query: { vendorId, businessUnitId } } }),
    loadInvoiceOptions(api),
  ]);
  if (!data?.length) redirect(LIST);
  return (
    <>
      <PageHeader title={`Faktur ${data[0]!.vendor.name}`} />
      <InvoiceForm
        options={options}
        cancelPath={LIST}
        receipts={{
          vendorId,
          businessUnitId,
          lines: data.map((row) => ({
            receiptId: row.id,
            label: `${row.item.code} ${row.item.name}`,
            source: `${row.receiptNo}, ${formatDate(row.receiptDate)}, ${row.order.docNo}, ${row.reference}`,
            uom: row.item.uom,
            openQty: row.qty,
            orderPrice: row.unitPrice,
            qty: row.qty,
            unitPrice: row.unitPrice,
          })),
        }}
      />
    </>
  );
}
