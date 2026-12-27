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
import { INQUIRY_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { formatDate } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Inquiry' };

const PATH = '/penjualan/inquiry';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'inquiry.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(INQUIRY_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/inquiries', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat inquiry');

  return (
    <>
      <PageHeader
        title="Inquiry"
        action={
          can(user, 'inquiry.create') && (
            <Button variant="contained" href="/penjualan/inquiry/baru">
              Catat inquiry
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, customer, atau spesifikasi"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(INQUIRY_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada inquiry yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.inquiryNo}</Link>
              </Typography>
            ),
          },
          { header: 'Customer', render: (row) => row.customer.name },
          { header: 'Permintaan', render: (row) => row.summary },
          { header: 'Tipe', render: (row) => SALES_TYPES[row.salesType] },
          {
            header: 'Dibutuhkan',
            render: (row) => (row.needDate ? formatDate(row.needDate) : '-'),
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={INQUIRY_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="inquiry"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
