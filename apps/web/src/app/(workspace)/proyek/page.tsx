import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { PROJECT_STATUSES } from '@/features/projects/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Proyek' };

const PATH = '/proyek';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'project.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(PROJECT_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/projects', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat proyek');
  return (
    <>
      <PageHeader
        title="Proyek"
        action={
          can(user, 'project.manage') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat proyek
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, nama, kontrak, atau customer"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(PROJECT_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada proyek."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.projectNo}</Link>
              </Typography>
            ),
          },
          { header: 'Nama', render: (row) => row.name },
          { header: 'Customer', render: (row) => row.customer.name },
          {
            header: 'Jadwal',
            render: (row) => `${formatDate(row.startDate)} sampai ${formatDate(row.endDate)}`,
          },
          ...(can(user, 'project-cost.read')
            ? [
                {
                  header: 'Nilai kontrak',
                  align: 'right' as const,
                  render: (row: (typeof data.items)[number]) => formatRupiah(row.contractValue!),
                },
              ]
            : []),
          {
            header: 'Status',
            render: (row) => (
              <Stack direction="row" spacing={0.5} component="span">
                <DocumentChip status={row.status} labels={PROJECT_STATUSES} />
                {row.losing && <Chip size="small" color="error" label="Diperkirakan rugi" />}
              </Stack>
            ),
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="proyek"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
