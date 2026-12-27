import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { StandardCostForm } from '@/features/finance/standard-cost-form';
import { COST_TYPES } from '@/features/sales/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDecimal, formatRupiah, today } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Biaya standar' };

const PATH = '/keuangan/biaya-standar';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'job-cost.read')) return <AccessDenied />;
  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const manages = can(user, 'standard-cost.manage');
  const [{ data }, businessUnits] = await Promise.all([
    api.GET('/api/v1/standard-costs', {
      params: { query: { search, page, pageSize: PAGE_SIZE } },
    }),
    manages ? loadOptions.businessUnits(api) : [],
  ]);
  if (!data) throw new Error('Gagal memuat biaya standar');
  return (
    <>
      <PageHeader
        title="Biaya standar"
        action={
          manages && <StandardCostForm businessUnits={businessUnits} year={today().slice(0, 4)} />
        }
      />
      <Typography variant="body2" sx={{ mb: 2 }}>
        Dihitung setahun sekali dari recipe, harga rata-rata, dan tarif mesin saat itu. Hanya
        pembanding biaya Job, tidak dipakai di jurnal.
      </Typography>
      <ListFilter searchLabel="Cari kode atau nama item" search={search} selects={[]} />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada biaya standar."
        columns={[
          { header: 'Tahun', render: (row) => row.year },
          {
            header: 'Item',
            render: (row) => (
              <>
                <ItemCell item={row.item} />
                {row.unpriced && (
                  <Typography variant="body2" sx={{ color: 'warning.dark' }}>
                    Belum lengkap, belum ada harga atau tarif: {row.unpriced}
                  </Typography>
                )}
              </>
            ),
          },
          { header: 'BU', render: (row) => row.businessUnit.name },
          {
            header: 'Per sekali buat',
            align: 'right',
            render: (row) => `${formatDecimal(row.batchQty)} ${row.item.uom}`,
          },
          {
            header: 'Rincian per satuan',
            render: (row) =>
              row.lines.map(({ costType, unitCost }) => (
                <div key={costType}>
                  {COST_TYPES[costType]} {formatRupiah(unitCost)}
                </div>
              )),
          },
          {
            header: 'Biaya per satuan',
            align: 'right',
            render: (row) => formatRupiah(row.unitCost),
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="biaya standar"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
