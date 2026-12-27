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
import { JOB_STATUSES, JOB_TYPES } from '@/features/production/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDecimal } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job Order' };

const PATH = '/produksi/job';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'job.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(JOB_STATUSES, raw.tahap);
  const type = oneOf(JOB_TYPES, raw.jenis);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/jobs', {
    params: {
      query: {
        search,
        page,
        pageSize: PAGE_SIZE,
        ...(status && { status }),
        ...(type && { type }),
      },
    },
  });
  if (!data) throw new Error('Gagal memuat Job');

  return (
    <>
      <PageHeader
        title="Job Order"
        action={
          can(user, 'job.create') && (
            <Button variant="contained" href="/produksi/job/baru">
              Buat Job sendiri
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, item, SO, atau customer"
        search={search}
        selects={[
          { name: 'jenis', label: 'Jenis', value: type ?? '', options: optionsOf(JOB_TYPES) },
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(JOB_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada Job yang cocok. Untuk pesanan customer, buat dari Sales Order-nya."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.jobNo}</Link>
                {row.parent && (
                  <Typography component="span" variant="body2" color="textSecondary">
                    {' '}
                    untuk {row.parent.docNo}
                  </Typography>
                )}
              </Typography>
            ),
          },
          { header: 'Item yang dibuat', render: (row) => <ItemCell item={row.item} /> },
          { header: 'Customer', render: (row) => row.customer ?? '-' },
          { header: 'Jenis', render: (row) => JOB_TYPES[row.type] },
          {
            header: 'Qty',
            align: 'right',
            render: (row) => `${formatDecimal(row.qty)} ${row.item.uom}`,
          },
          { header: 'Selesai sebelum', render: (row) => formatDate(row.dueDate) },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={JOB_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="Job"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
