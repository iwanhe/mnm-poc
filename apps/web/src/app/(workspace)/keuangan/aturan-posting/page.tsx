import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { PostingRuleForm } from '@/features/finance/posting-rule-form';
import { POSTING_PURPOSES } from '@/features/finance/types';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionsOf } from '@/features/master-data/types';
import { listParams, masterQuery, oneOf, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Aturan posting' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const purpose = oneOf(POSTING_PURPOSES, raw.kegunaan);
  const api = await serverApi();
  const [{ data }, options] = await Promise.all([
    api.GET('/api/v1/posting-rules', {
      params: { query: { ...masterQuery(params, PAGE_SIZE), ...(purpose && { purpose }) } },
    }),
    can(user, 'finance-setup.manage') ? ruleOptions(api) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat aturan posting');

  return (
    <MasterList
      path="/keuangan/aturan-posting"
      title="Aturan posting"
      noun="aturan"
      resource="posting-rules"
      params={params}
      data={{
        total: data.total,
        items: data.items.map((row) => ({ ...row, code: POSTING_PURPOSES[row.purpose] })),
      }}
      codeHeader="Kegunaan"
      named={false}
      searchLabel="Cari akun atau kategori"
      filters={[
        {
          name: 'kegunaan',
          label: 'Kegunaan',
          value: purpose ?? '',
          options: optionsOf(POSTING_PURPOSES),
        },
      ]}
      columns={[
        { header: 'Alasan', render: (row) => row.reasonCode?.name ?? 'Semua' },
        { header: 'Kategori', render: (row) => row.itemCategory?.name ?? 'Semua' },
        { header: 'BU', render: (row) => row.businessUnit?.code ?? 'Semua' },
        { header: 'Akun', render: (row) => `${row.account.code} ${row.account.name}` },
      ]}
      manage={
        options && {
          add: <PostingRuleForm {...options} />,
          edit: (row) => <PostingRuleForm record={row} {...options} />,
        }
      }
    />
  );
}

async function ruleOptions(api: Awaited<ReturnType<typeof serverApi>>) {
  const [accounts, reasonCodes, itemCategories, businessUnits] = await Promise.all([
    loadOptions.accounts(api),
    loadOptions.reasonCodes(api),
    loadOptions.itemCategories(api),
    loadOptions.businessUnits(api),
  ]);
  return { accounts, reasonCodes, itemCategories, businessUnits };
}
