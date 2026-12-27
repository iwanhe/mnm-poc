import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { DECISIONS, INSPECTION_STATES } from '@/features/quality/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDateTime } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Hasil uji' };

const PATH = '/mutu/uji';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'inspection.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(INSPECTION_STATES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/inspections', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat hasil uji');
  return (
    <>
      <PageHeader title="Hasil uji" />
      <ListFilter
        searchLabel="Cari nomor uji, lot, atau item"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(INSPECTION_STATES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada hasil uji yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`/stok/lot/${row.lotId}`}>{row.inspectionNo}</Link>
              </Typography>
            ),
          },
          { header: 'Lot', render: (row) => row.lotNo },
          { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
          { header: 'Hasil', render: (row) => (row.passed ? 'Memenuhi batas' : 'Tidak memenuhi') },
          {
            header: 'Keputusan',
            render: (row) => (row.decision ? DECISIONS[row.decision] : INSPECTION_STATES.WAITING),
          },
          {
            header: 'Diuji',
            render: (row) => `${row.inspectedBy}, ${formatDateTime(row.createdAt)}`,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="hasil uji"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
