import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { PlanCountButton } from '@/features/stock/count-actions';
import { COUNT_STATUSES } from '@/features/stock/count-types';
import { formatMonth } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Stock opname' };

const PATH = '/stok/opname';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'stock-count.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(COUNT_STATUSES, raw.tahap);
  const api = await serverApi();
  const [{ data }, plan] = await Promise.all([
    api.GET('/api/v1/stock-counts', {
      params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
    }),
    can(user, 'stock-count.plan')
      ? Promise.all([loadOptions.warehouses(api), loadOptions.locations(api)])
      : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat opname');

  return (
    <>
      <PageHeader
        title="Stock opname"
        action={plan && <PlanCountButton warehouses={plan[0]} locations={plan[1]} />}
      />
      <ListFilter
        searchLabel="Cari nomor, gudang, atau berita acara"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(COUNT_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada opname yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.countNo}</Link>
              </Typography>
            ),
          },
          { header: 'Bulan', render: (row) => formatMonth(row.month) },
          { header: 'Gudang', render: (row) => row.warehouse.name },
          { header: 'Lokasi', render: (row) => row.location?.code ?? 'Semua' },
          { header: 'Berita acara', render: (row) => row.baNo ?? '-' },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={COUNT_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="opname"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
