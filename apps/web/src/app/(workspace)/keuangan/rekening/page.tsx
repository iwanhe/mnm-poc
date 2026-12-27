import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { BankAccountForm } from '@/features/finance/bank-account-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Rekening bank dan kas' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const [{ data }, accounts] = await Promise.all([
    api.GET('/api/v1/bank-accounts', { params: { query: masterQuery(params, PAGE_SIZE) } }),
    can(user, 'finance-setup.manage') ? loadOptions.accounts(api) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat rekening');

  return (
    <MasterList
      path="/keuangan/rekening"
      title="Rekening bank dan kas"
      noun="rekening"
      resource="bank-accounts"
      params={params}
      data={data}
      columns={[
        {
          header: 'Bank',
          render: (row) => [row.bankName, row.accountNo].filter(Boolean).join(' ') || 'Kas',
        },
        { header: 'Akun', render: (row) => `${row.account.code} ${row.account.name}` },
      ]}
      manage={
        accounts && {
          add: <BankAccountForm accounts={accounts} />,
          edit: (row) => <BankAccountForm record={row} accounts={accounts} />,
        }
      }
    />
  );
}
