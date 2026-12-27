import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { PRICE_KINDS, PRICE_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { formatDate } from '@/lib/format';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Price list dan agreement' };

const PATH = '/penjualan/harga';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'price-agreement.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(PRICE_STATUSES, raw.tahap);
  const kind = oneOf(PRICE_KINDS, raw.jenis);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/price-agreements', {
    params: {
      query: {
        search,
        page,
        pageSize: PAGE_SIZE,
        ...(status && { status }),
        ...(kind && { kind }),
      },
    },
  });
  if (!data) throw new Error('Gagal memuat harga');

  return (
    <>
      <PageHeader
        title="Price list dan agreement"
        action={
          can(user, 'price-agreement.create') && (
            <DocumentActions>
              <Button variant="outlined" href="/penjualan/harga/baru?jenis=AGREEMENT">
                Buat agreement
              </Button>
              <Button variant="contained" href="/penjualan/harga/baru">
                Buat price list
              </Button>
            </DocumentActions>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor, customer, PO, atau item"
        search={search}
        selects={[
          { name: 'jenis', label: 'Jenis', value: kind ?? '', options: optionsOf(PRICE_KINDS) },
          {
            name: 'tahap',
            label: 'Status',
            value: status ?? '',
            options: optionsOf(PRICE_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada harga yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.docNo}</Link>
              </Typography>
            ),
          },
          { header: 'Jenis', render: (row) => PRICE_KINDS[row.kind] },
          { header: 'Customer', render: (row) => row.customer?.name ?? 'Semua customer' },
          { header: 'Tipe', render: (row) => SALES_TYPES[row.salesType] },
          {
            header: 'Berlaku',
            render: (row) =>
              row.validUntil
                ? `${formatDate(row.validFrom)} s.d. ${formatDate(row.validUntil)}`
                : `Mulai ${formatDate(row.validFrom)}`,
          },
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={PRICE_STATUSES} />,
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="harga"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
