import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { RowCheckbox } from '@/components/row-checkbox';
import { can, requireUser } from '@/features/auth/current-user';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { listParams, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Kebutuhan pembelian' };

const PATH = '/pembelian/kebutuhan';
const PAGE_SIZE = 50;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-order.create')) return <AccessDenied />;

  const { search, page, linkTo } = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/purchase-orders/open-lines', {
    params: { query: { search, page, pageSize: PAGE_SIZE } },
  });
  if (!data) throw new Error('Gagal memuat kebutuhan');

  return (
    <>
      <PageHeader title="Kebutuhan pembelian" />
      <ListFilter searchLabel="Cari nomor PR atau item" search={search} />
      {/* Baris yang dicentang dikirim di URL ke halaman form berikutnya. */}
      <form method="get" action="/pembelian/rfq/baru">
        <DataTable
          rows={data.items}
          rowKey={(row) => row.id}
          emptyText="Tidak ada barang yang perlu dipesan."
          columns={[
            {
              header: 'Item',
              render: (row) => (
                <RowCheckbox name="baris" value={row.id}>
                  <ItemCell item={row.item} />
                </RowCheckbox>
              ),
            },
            {
              header: 'PR',
              render: (row) => (
                <Link href={`/pembelian/pr/${row.requisitionId}`} variant="body2">
                  {row.prNo}
                </Link>
              ),
            },
            { header: 'Dibutuhkan', render: (row) => formatDate(row.needDate) },
            { header: 'Gudang', render: (row) => row.warehouse.name },
            { header: 'Departemen', render: (row) => row.department.name },
            {
              header: 'Belum dipesan',
              align: 'right',
              render: (row) => `${formatDecimal(row.qtyOpen)} ${row.item.uom}`,
            },
            {
              header: 'Perkiraan harga',
              align: 'right',
              render: (row) => formatRupiah(row.estPrice),
            },
          ]}
        />
        {data.items.length > 0 && (
          <Stack direction="row" spacing={1} useFlexGap sx={{ my: 2, flexWrap: 'wrap' }}>
            <Button type="submit" variant="contained">
              Buat RFQ
            </Button>
            <Button type="submit" variant="outlined" formAction="/pembelian/po/baru">
              Buat PO tanpa RFQ
            </Button>
          </Stack>
        )}
      </form>
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="barang"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
