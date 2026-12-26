import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { ReasonCodeForm } from '@/features/master-data/reason-code-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { REASON_DIRECTIONS } from '@/features/master-data/types';
import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Kode alasan' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/reason-codes', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data) throw new Error('Gagal memuat kode alasan');

  return (
    <MasterList
      path="/master/kode-alasan"
      title="Kode alasan"
      noun="kode alasan"
      resource="reason-codes"
      params={params}
      data={data}

      columns={[
        { header: 'Arah', render: (row) => REASON_DIRECTIONS[row.direction] },
        { header: 'Bernilai nol', render: (row) => (row.zeroValue ? 'Ya' : 'Tidak') },
        { header: 'Milik customer', render: (row) => (row.customerOwned ? 'Ya' : 'Tidak') },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? { add: <ReasonCodeForm />, edit: (row) => <ReasonCodeForm record={row} /> }
          : undefined
      }
    />
  );
}
