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
import { TRANSFER_STATUSES, TRANSFER_TYPES } from '@/features/stock/transfer-types';
import { formatDate, formatDateTime } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Transfer stok' };

const PATH = '/stok/transfer';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'stock-transfer.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(TRANSFER_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/stock-transfers', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat transfer');

  return (
    <>
      <PageHeader
        title="Transfer stok"
        action={
          can(user, 'stock-transfer.create') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat transfer
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor atau item"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(TRANSFER_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada transfer yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.transferNo}</Link>
              </Typography>
            ),
          },
          { header: 'Jenis', render: (row) => TRANSFER_TYPES[row.type] },
          { header: 'Dari', render: (row) => row.from.code },
          { header: 'Tujuan', render: (row) => row.to.code },
          {
            header: 'Kebutuhan',
            render: (row) => (row.needDate ? formatDate(row.needDate) : '-'),
          },
          {
            header: 'Dibuat',
            render: (row) => `${row.createdBy}, ${formatDateTime(row.createdAt)}`,
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={TRANSFER_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="transfer"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
