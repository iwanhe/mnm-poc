import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { AccountForm } from '@/features/finance/account-form';
import { ACCOUNT_TYPES, COST_POOLS } from '@/features/finance/types';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionsOf } from '@/features/master-data/types';
import { listParams, masterQuery, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Akun' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const type = oneOf(ACCOUNT_TYPES, raw.jenis);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/accounts', {
    params: { query: { ...masterQuery(params, PAGE_SIZE), ...(type && { type }) } },
  });
  if (!data) throw new Error('Gagal memuat akun');

  return (
    <MasterList
      path="/keuangan/akun"
      title="Akun"
      noun="akun"
      resource="accounts"
      params={params}
      data={data}
      filters={[
        { name: 'jenis', label: 'Jenis', value: type ?? '', options: optionsOf(ACCOUNT_TYPES) },
      ]}
      columns={[
        { header: 'Jenis', render: (row) => ACCOUNT_TYPES[row.type] },
        {
          header: 'Dibagi sebagai',
          render: (row) => (row.costPool ? COST_POOLS[row.costPool] : '-'),
        },
      ]}
      manage={
        can(user, 'finance-setup.manage')
          ? { add: <AccountForm />, edit: (row) => <AccountForm record={row} /> }
          : undefined
      }
    />
  );
}
