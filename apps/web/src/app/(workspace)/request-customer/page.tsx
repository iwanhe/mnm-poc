import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadPaymentTerms } from '@/features/customers/payment-terms';
import { CustomerRequestForm } from '@/features/customers/request-form';
import {
  CUSTOMER_REQUEST_STATUSES,
  CUSTOMER_REQUEST_TYPES,
} from '@/features/customers/request-status';
import { optionsOf } from '@/features/master-data/types';
import { formatDateTime } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Request customer' };

const PATH = '/request-customer';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'customer-request.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(CUSTOMER_REQUEST_STATUSES, raw.tahap);
  const api = await serverApi();
  const [{ data }, paymentTerms] = await Promise.all([
    api.GET('/api/v1/customer-requests', {
      params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
    }),
    can(user, 'customer-request.create') ? loadPaymentTerms(api) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat request customer');

  return (
    <>
      <PageHeader
        title="Request customer"
        action={paymentTerms && <CustomerRequestForm paymentTerms={paymentTerms} />}
      />
      <ListFilter
        searchLabel="Cari nomor atau nama"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(CUSTOMER_REQUEST_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada request customer yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.requestNo}</Link>
              </Typography>
            ),
          },
          { header: 'Jenis', render: (row) => CUSTOMER_REQUEST_TYPES[row.type] },
          { header: 'Nama', render: (row) => row.name },
          { header: 'Customer', render: (row) => row.customer?.code ?? '-' },
          { header: 'Pengaju', render: (row) => row.requestedBy },
          { header: 'Dibuat', render: (row) => formatDateTime(row.createdAt) },
          {
            header: 'Status',
            render: (row) => (
              <DocumentChip status={row.status} labels={CUSTOMER_REQUEST_STATUSES} />
            ),
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="request"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
