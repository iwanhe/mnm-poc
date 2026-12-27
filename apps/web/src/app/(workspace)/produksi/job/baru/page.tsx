import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { JobForm, type JobOrigin } from '@/features/production/job-form';
import { subtractDecimal } from '@/lib/format';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job baru' };

type Api = Awaited<ReturnType<typeof serverApi>>;

async function originOf(api: Api, raw: RawParams): Promise<JobOrigin | undefined> {
  const lineId = first(raw.baris);
  const orderId = first(raw.so);
  if (orderId) {
    const order = await loadDocument(
      api.GET('/api/v1/sales-orders/{id}', { params: { path: { id: orderId } } }),
    );
    const line = order.lines.find(({ id }) => id === lineId);
    return (
      line && {
        source: 'SALES_ORDER',
        lineId,
        businessUnitId: order.businessUnit.id,
        description: `${line.description}, ${order.orderNo} ${order.customer.name}`,
        // Sisa yang belum punya Job.
        qty: line.jobs
          .filter(({ status }) => status !== 'CANCELLED')
          .reduce((left, job) => subtractDecimal(left, job.qty), line.qty),
        dueDate: line.dueDate,
        backPath: `/penjualan/so/${orderId}`,
      }
    );
  }
  const lotId = first(raw.lot);
  if (lotId) {
    const [lot, balances] = await Promise.all([
      loadDocument(api.GET('/api/v1/lots/{id}', { params: { path: { id: lotId } } })),
      loadDocument(api.GET('/api/v1/stock-balances', { params: { query: { lotId } } })),
    ]);
    const [stock] = balances.items;
    return (
      stock && {
        source: 'REWORK',
        lineId: lotId,
        businessUnitId: stock.businessUnit.id,
        description: `Rework ${lot.item.code} ${lot.item.name}, lot ${lot.lotNo}`,
        qty: lot.qtyOnHand,
        dueDate: '',
        backPath: `/stok/lot/${lotId}`,
      }
    );
  }
  const quotationId = first(raw.quotation);
  if (!quotationId) return undefined;
  const quotation = await loadDocument(
    api.GET('/api/v1/quotations/{id}', { params: { path: { id: quotationId } } }),
  );
  const line = quotation.lines.find(({ id }) => id === lineId);
  return (
    line && {
      source: 'PROOF',
      lineId,
      businessUnitId: quotation.businessUnit.id,
      description: `Proof ${line.description}, ${quotation.customer.name}`,
      qty: '',
      dueDate: '',
      backPath: `/penjualan/quotation/${quotationId}`,
    }
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'job.create')) return <AccessDenied />;
  const api = await serverApi();
  const origin = await originOf(api, await searchParams);
  const locations = await loadOptions.productionLocations(api, origin?.businessUnitId);
  return (
    <>
      <PageHeader title="Job baru" />
      <JobForm locations={locations} {...(origin && { origin })} />
    </>
  );
}
