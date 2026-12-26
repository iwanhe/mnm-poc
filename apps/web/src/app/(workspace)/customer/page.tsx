import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { CustomerForm } from '@/features/customers/customer-form';
import { loadPaymentTerms } from '@/features/customers/payment-terms';
import { CustomerRequestForm } from '@/features/customers/request-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import type { Customer } from '@/features/master-data/types';
import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Daftar customer' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const canManage = can(user, 'master-data.manage');
  const canRequest = can(user, 'customer-request.create');
  const [{ data }, paymentTerms] = await Promise.all([
    api.GET('/api/v1/customers', { params: { query: masterQuery(params, PAGE_SIZE) } }),
    canRequest ? loadPaymentTerms(api) : [],
  ]);
  if (!data) throw new Error('Gagal memuat customer');

  return (
    <MasterList
      path="/customer"
      title="Daftar customer"
      noun="customer"
      resource="customers"
      params={params}
      data={data}
      columns={[
        ...(can(user, 'customer-tax-id.read')
          ? [{ header: 'NPWP', render: (row: Customer) => row.npwp ?? '-' }]
          : []),
        { header: 'Kota', render: (row) => row.city ?? '-' },
        { header: 'Telepon', render: (row) => row.phone ?? '-' },
        { header: 'Termin', render: (row) => row.paymentTerm.name },
      ]}
      manage={
        canManage
          ? {
              add: <CustomerForm paymentTerms={paymentTerms} />,
              edit: (row) => <CustomerForm record={row} paymentTerms={paymentTerms} />,
            }
          : undefined
      }
      rowAction={
        canRequest && !canManage
          ? (row) =>
              row.active && <CustomerRequestForm customer={row} paymentTerms={paymentTerms} />
          : undefined
      }
    />
  );
}
