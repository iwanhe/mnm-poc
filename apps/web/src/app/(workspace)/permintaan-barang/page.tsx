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
import { ISSUE_REQUEST_STATUSES } from '@/features/requests/types';
import { formatDateTime } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Permintaan barang' };

const PATH = '/permintaan-barang';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'goods-request.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(ISSUE_REQUEST_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/issue-requests', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat permintaan');

  return (
    <>
      <PageHeader
        title="Permintaan barang"
        action={
          can(user, 'goods-request.create') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat permintaan
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, keperluan, atau item"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(ISSUE_REQUEST_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada permintaan yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.requestNo}</Link>
              </Typography>
            ),
          },
          { header: 'Departemen', render: (row) => row.department.name },
          { header: 'Gudang', render: (row) => row.warehouse.code },
          { header: 'Keperluan', render: (row) => row.purpose },
          {
            header: 'Dibuat',
            render: (row) => `${row.requestedBy}, ${formatDateTime(row.createdAt)}`,
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={ISSUE_REQUEST_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="permintaan"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
