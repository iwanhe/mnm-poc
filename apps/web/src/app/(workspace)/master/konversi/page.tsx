import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { UomConversionForm } from '@/features/master-data/uom-conversion-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionOf } from '@/features/master-data/types';
import { formatDecimal } from '@/lib/format';
import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Konversi satuan' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data: found } = await api.GET('/api/v1/uoms', {
    params: { query: { active: true, pageSize: 100 } },
  });
  const uoms = (found?.items ?? []).map(optionOf);
  const { data } = await api.GET('/api/v1/uom-conversions', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data || !found) throw new Error('Gagal memuat konversi');

  return (
    <MasterList
      path="/master/konversi"
      title="Konversi satuan"
      noun="konversi"
      resource="uom-conversions"
      params={params}
      data={{
        total: data.total,
        items: data.items.map((row) => ({
          ...row,
          code: `${row.fromUom.code} ke ${row.toUom.code}`,
        })),
      }}
      codeHeader="Konversi"
      named={false}

      columns={[
        {
          header: 'Rumus',
          render: (row) => `1 ${row.fromUom.code} = ${formatDecimal(row.factor)} ${row.toUom.code}`,
        },
        { header: 'Berlaku untuk', render: (row) => row.item?.code ?? 'Semua item' },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <UomConversionForm uoms={uoms} />,
              edit: (row) => <UomConversionForm record={row} uoms={uoms} />,
            }
          : undefined
      }
    />
  );
}
