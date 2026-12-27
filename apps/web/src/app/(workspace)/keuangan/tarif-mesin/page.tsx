import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { WorkRateForm } from '@/features/finance/work-rate-form';
import { formatDate, formatRupiah, today } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Tarif mesin' };

const PATH = '/keuangan/tarif-mesin';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'work-rate.read')) return <AccessDenied />;

  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const manages = can(user, 'work-rate.manage');
  const [{ data }, workCenters] = await Promise.all([
    api.GET('/api/v1/work-rates', { params: { query: { search, page, pageSize: PAGE_SIZE } } }),
    manages ? loadOptions.workCenters(api) : [],
  ]);
  if (!data) throw new Error('Gagal memuat tarif mesin');

  return (
    <>
      <PageHeader
        title="Tarif mesin"
        action={manages && <WorkRateForm workCenters={workCenters} today={today()} />}
      />
      <ListFilter searchLabel="Cari kode atau nama mesin" search={search} selects={[]} />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada tarif. Estimasi biaya butuh tarif untuk setiap mesin di recipe."
        columns={[
          {
            header: 'Mesin',
            render: (row) => (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {row.workCenter.code} - {row.workCenter.name}
                </Typography>
                {row.current && (
                  <Chip size="small" variant="outlined" color="success" label="Berlaku" />
                )}
              </Stack>
            ),
          },
          { header: 'Mulai', render: (row) => formatDate(row.validFrom) },
          { header: 'Per jam mesin', align: 'right', render: (r) => formatRupiah(r.machineRate) },
          { header: 'Per jam orang', align: 'right', render: (r) => formatRupiah(r.labourRate) },
          { header: 'Overhead', align: 'right', render: (r) => formatRupiah(r.overheadRate) },
          { header: 'Dicatat oleh', render: (row) => row.createdBy },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="tarif"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
