import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { TaxRateForm } from '@/features/finance/tax-rate-form';
import { TAX_KINDS } from '@/features/finance/types';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionsOf } from '@/features/master-data/types';
import { formatDecimal } from '@/lib/format';
import { listParams, masterQuery, oneOf, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Tarif pajak' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const kind = oneOf(TAX_KINDS, raw.jenis);
  const api = await serverApi();
  const [{ data }, accounts] = await Promise.all([
    api.GET('/api/v1/tax-rates', {
      params: { query: { ...masterQuery(params, PAGE_SIZE), ...(kind && { kind }) } },
    }),
    can(user, 'finance-setup.manage') ? loadOptions.accounts(api) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat tarif pajak');

  return (
    <MasterList
      path="/keuangan/pajak"
      title="Tarif pajak"
      noun="tarif"
      resource="tax-rates"
      params={params}
      data={data}
      filters={[
        { name: 'jenis', label: 'Jenis', value: kind ?? '', options: optionsOf(TAX_KINDS) },
      ]}
      columns={[
        { header: 'Jenis', render: (row) => TAX_KINDS[row.kind] },
        { header: 'Tarif', render: (row) => `${formatDecimal(row.rate)}%` },
        { header: 'Akun', render: (row) => `${row.account.code} ${row.account.name}` },
      ]}
      manage={
        accounts && {
          add: <TaxRateForm accounts={accounts} />,
          edit: (row) => <TaxRateForm record={row} accounts={accounts} />,
        }
      }
    />
  );
}
