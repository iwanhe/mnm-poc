import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { MiscIssueForm, MiscReceiptForm } from '@/features/stock/misc-forms';
import { ItemCell, stockKeyColumns } from '@/features/stock/stock-key-columns';
import { formatDecimal } from '@/lib/format';
import { first, listParams, oneOf, type RawParams } from '@/lib/list-params';
import { loadOptions, loadReasons } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Saldo stok' };

const PATH = '/stok';
const PAGE_SIZE = 25;
const OWNERS = { perusahaan: 'Perusahaan', customer: 'Customer' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'stock.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const owner = oneOf(OWNERS, raw.pemilik);
  const api = await serverApi();
  // Admin Sistem tidak punya BU dan tidak bisa membaca master.
  const businessUnits = can(user, 'master-data.read') ? await loadOptions.businessUnits(api) : [];
  const unit = businessUnits.find(({ value }) => value === first(raw.bu))?.value;
  const [{ data }, forms] = await Promise.all([
    api.GET('/api/v1/stock-balances', {
      params: {
        query: {
          search,
          page,
          pageSize: PAGE_SIZE,
          ...(unit && { businessUnitId: unit }),
          ...(owner && { customerOwned: owner === 'customer' }),
        },
      },
    }),
    can(user, 'stock.post') ? formOptions(api) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat saldo stok');

  return (
    <>
      <PageHeader title="Saldo stok" action={forms && <MiscReceiptForm {...forms} />} />
      <ListFilter
        searchLabel="Cari item atau lot"
        search={search}
        selects={[
          { name: 'bu', label: 'Business Unit', value: unit ?? '', options: businessUnits },
          {
            name: 'pemilik',
            label: 'Pemilik',
            value: owner ?? '',
            options: Object.entries(OWNERS).map(([value, label]) => ({ value, label })),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada stok yang cocok."
        columns={[
          { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
          ...stockKeyColumns,
          {
            header: 'Saldo',
            align: 'right',
            render: (row) => `${formatDecimal(row.qtyOnHand)} ${row.item.uom}`,
          },
          {
            header: 'Tersedia',
            align: 'right',
            render: (row) => formatDecimal(row.qtyAvailable),
          },
        ]}
        actions={
          forms
            ? (row) => (
                <MiscIssueForm
                  balance={row}
                  reasons={forms.reasons}
                  departments={forms.departments}
                />
              )
            : undefined
        }
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="saldo"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}

async function formOptions(api: Awaited<ReturnType<typeof serverApi>>) {
  const [places, reasons, customers, departments] = await Promise.all([
    loadOptions.places(api),
    loadReasons(api),
    loadOptions.customers(api),
    loadOptions.departments(api),
  ]);
  return { places, reasons, customers, departments };
}
