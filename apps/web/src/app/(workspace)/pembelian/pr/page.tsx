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
import { REQUISITION_STATUSES } from '@/features/purchasing/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Purchase Requisition' };

const PATH = '/pembelian/pr';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-requisition.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(REQUISITION_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/purchase-requisitions', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat PR');

  return (
    <>
      <PageHeader
        title="Purchase Requisition"
        action={
          can(user, 'purchase-requisition.create') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat PR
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
            options: optionsOf(REQUISITION_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada PR yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.prNo}</Link>
              </Typography>
            ),
          },
          { header: 'Departemen', render: (row) => row.department.name },
          { header: 'Dibutuhkan', render: (row) => formatDate(row.needDate) },
          { header: 'Keperluan', render: (row) => row.purpose },
          {
            header: 'Nilai',
            align: 'right',
            render: (row) => formatRupiah(row.amount),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={REQUISITION_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="PR"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
