import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { LotChip } from '@/features/stock/lot-chip';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { LOT_QUALITY } from '@/features/stock/types';
import { formatDateTime, formatDecimal } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Lot' };

const PATH = '/stok/lot';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'stock.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(LOT_QUALITY, raw.mutu);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/lots', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat lot');

  return (
    <>
      <PageHeader title="Lot" />
      <ListFilter
        searchLabel="Cari nomor lot atau item"
        search={search}
        selects={[
          {
            name: 'mutu',
            label: 'Status mutu',
            value: status ?? '',
            options: optionsOf(LOT_QUALITY),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada lot yang cocok."
        columns={[
          {
            header: 'Lot',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.lotNo}</Link>
              </Typography>
            ),
          },
          { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
          { header: 'Dibuat', render: (row) => formatDateTime(row.createdAt) },
          { header: 'Status mutu', render: (row) => <LotChip status={row.qualityStatus} /> },
          {
            header: 'Saldo',
            align: 'right',
            render: (row) => `${formatDecimal(row.qtyOnHand)} ${row.item.uom}`,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="lot"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
