import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { PaymentTermForm } from '@/features/master-data/payment-term-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';

import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Termin pembayaran' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/payment-terms', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data) throw new Error('Gagal memuat termin');

  return (
    <MasterList
      path="/master/termin"
      title="Termin pembayaran"
      noun="termin"
      resource="payment-terms"
      params={params}
      data={data}

      columns={[
        { header: 'Jatuh tempo', render: (row) => (row.days === 0 ? 'Tunai' : `${row.days} hari`) },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? { add: <PaymentTermForm />, edit: (row) => <PaymentTermForm record={row} /> }
          : undefined
      }
    />
  );
}
