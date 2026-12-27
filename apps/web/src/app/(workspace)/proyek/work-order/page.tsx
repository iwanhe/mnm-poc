import Button from '@mui/material/Button';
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
import { WORK_ORDER_STATUSES, WORK_ORDER_TYPES } from '@/features/projects/types';
import { formatDate } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Work Order' };

const PATH = '/proyek/work-order';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'work-order.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(WORK_ORDER_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/work-orders', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat Work Order');
  return (
    <>
      <PageHeader
        title="Work Order"
        action={
          can(user, 'work-order.manage') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat Work Order
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, uraian, pekerjaan, atau proyek"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(WORK_ORDER_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada Work Order."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.woNo}</Link>
              </Typography>
            ),
          },
          { header: 'Jenis', render: (row) => WORK_ORDER_TYPES[row.type] },
          { header: 'Uraian', render: (row) => row.description },
          {
            header: 'Pekerjaan',
            render: ({ wbs }) => `${wbs.projectNo} ${wbs.code} ${wbs.name}`,
          },
          { header: 'Selesai', render: (row) => formatDate(row.endDate) },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={WORK_ORDER_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="Work Order"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
