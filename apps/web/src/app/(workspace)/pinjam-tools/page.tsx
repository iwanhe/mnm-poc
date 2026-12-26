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
import { TOOL_LOAN_STATUSES } from '@/features/requests/types';
import Chip from '@mui/material/Chip';
import { formatDate } from '@/lib/format';
import { first, listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Peminjaman tools' };

const PATH = '/pinjam-tools';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'goods-request.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(TOOL_LOAN_STATUSES, raw.tahap);
  const late = first(raw.terlambat) === 'ya';
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/tool-loans', {
    params: {
      query: {
        search,
        page,
        pageSize: PAGE_SIZE,
        ...(status && { status }),
        ...(late && { overdue: true }),
      },
    },
  });
  if (!data) throw new Error('Gagal memuat peminjaman');

  return (
    <>
      <PageHeader
        title="Peminjaman tools"
        action={
          can(user, 'goods-request.create') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Pinjam tools
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, peminjam, atau tools"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(TOOL_LOAN_STATUSES),
          },
          {
            name: 'terlambat',
            label: 'Pengembalian',
            value: late ? 'ya' : '',
            options: [{ value: 'ya', label: 'Terlambat' }],
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada peminjaman yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.loanNo}</Link>
              </Typography>
            ),
          },
          { header: 'Departemen', render: (row) => row.department.name },
          { header: 'Peminjam', render: (row) => row.borrowerName },
          {
            header: 'Rencana kembali',
            render: (row) => (
              <>
                {formatDate(row.plannedReturnDate)}{' '}
                {row.overdue && (
                  <Chip size="small" variant="outlined" color="error" label="Terlambat" />
                )}
              </>
            ),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={TOOL_LOAN_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="peminjaman"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
