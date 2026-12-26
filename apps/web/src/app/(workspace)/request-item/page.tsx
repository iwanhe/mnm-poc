import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadItemOptions } from '@/features/items/options';
import { RequestForm } from '@/features/items/request-form';
import { REQUEST_STATUSES } from '@/features/items/request-status';
import { optionsOf } from '@/features/master-data/types';
import { formatDateTime } from '@/lib/format';
import { first, listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Request item' };

const PATH = '/request-item';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'item-request.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(REQUEST_STATUSES, raw.tahap);
  const mine = first(raw.milik) === 'saya';
  const api = await serverApi();
  const canCreate = can(user, 'item-request.create');
  const [{ data }, options] = await Promise.all([
    api.GET('/api/v1/item-requests', {
      params: {
        query: {
          search,
          page,
          pageSize: PAGE_SIZE,
          ...(status && { status }),
          ...(mine && { mine }),
        },
      },
    }),
    canCreate ? loadItemOptions(api) : undefined,
  ]);
  if (!data) throw new Error('Gagal memuat request item');

  return (
    <>
      <PageHeader title="Request item" action={options && <RequestForm {...options} />} />
      <ListFilter
        searchLabel="Cari nomor atau nama item"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(REQUEST_STATUSES),
          },
          ...(can(user, 'item-request-all.read') && canCreate
            ? [
                {
                  name: 'milik',
                  label: 'Pengaju',
                  value: mine ? 'saya' : '',
                  options: [{ value: 'saya', label: 'Saya' }],
                },
              ]
            : []),
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada request item yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.requestNo}</Link>
              </Typography>
            ),
          },
          { header: 'Nama item', render: (row) => row.itemName },
          {
            header: 'Kategori',
            render: (row) => `${row.itemType.code}.${row.itemCategory.code}`,
          },
          { header: 'Pengaju', render: (row) => row.requestedBy },
          { header: 'Dibuat', render: (row) => formatDateTime(row.createdAt) },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={REQUEST_STATUSES} />,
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
