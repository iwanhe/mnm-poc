import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { VendorForm } from '@/features/master-data/vendor-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import {
  optionOf,
  optionsOf,
  type Vendor,
  VENDOR_TYPES,
  type VendorType,
} from '@/features/master-data/types';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Vendor' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: terms } = await api.GET('/api/v1/payment-terms', {
    params: { query: { active: true, pageSize: 100 } },
  });
  const paymentTerms = (terms?.items ?? []).map(optionOf);
  const type = Object.hasOwn(VENDOR_TYPES, first(raw.tipe))
    ? (first(raw.tipe) as VendorType)
    : undefined;
  const { data } = await api.GET('/api/v1/vendors', {
    params: { query: { ...masterQuery(params, PAGE_SIZE), ...(type && { type }) } },
  });
  if (!data || !terms) throw new Error('Gagal memuat vendor');

  return (
    <MasterList
      path="/master/vendor"
      title="Vendor"
      noun="vendor"
      resource="vendors"
      params={params}
      data={data}
      filters={[
        { name: 'tipe', label: 'Tipe', value: type ?? '', options: optionsOf(VENDOR_TYPES) },
      ]}
      columns={[
        { header: 'Tipe', render: (row) => VENDOR_TYPES[row.type] },
        ...(can(user, 'tax-id.read')
          ? [{ header: 'NPWP', render: (row: Vendor) => row.npwp ?? '-' }]
          : []),
        { header: 'Kota', render: (row) => row.city ?? '-' },
        { header: 'Telepon', render: (row) => row.phone ?? '-' },
        { header: 'Termin', render: (row) => row.paymentTerm?.name ?? '-' },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <VendorForm paymentTerms={paymentTerms} />,
              edit: (row) => <VendorForm record={row} paymentTerms={paymentTerms} />,
            }
          : undefined
      }
    />
  );
}
