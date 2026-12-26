import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { AvalForm } from '@/features/stock/aval-form';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDecimal } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Konversi aval' };

const PATH = '/stok/aval';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'stock.read')) return <AccessDenied />;

  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const [{ data }, places] = await Promise.all([
    api.GET('/api/v1/aval-conversions', {
      params: { query: { search, page, pageSize: PAGE_SIZE } },
    }),
    can(user, 'stock.post') ? loadOptions.places(api, { type: 'AVAL' }) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat konversi aval');

  return (
    <>
      <PageHeader title="Konversi aval" action={places && <AvalForm places={places} />} />
      <ListFilter searchLabel="Cari nomor, item, atau berita acara" search={search} />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada konversi yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {row.conversionNo}
                </Typography>
                <Typography variant="body2" color="textSecondary">
                  {formatDate(row.conversionDate)}, {row.createdBy}
                </Typography>
              </>
            ),
          },
          { header: 'Waste', render: (row) => <ItemCell item={row.sourceItem} /> },
          {
            header: 'Qty',
            align: 'right',
            render: (row) => `${formatDecimal(row.sourceQty)} ${row.sourceItem.uom}`,
          },
          { header: 'Aval', render: (row) => <ItemCell item={row.targetItem} /> },
          {
            header: 'Berat',
            align: 'right',
            render: (row) => `${formatDecimal(row.weightKg)} KG`,
          },
          { header: 'Berita acara', render: (row) => row.baNo },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="konversi"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
