import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { ReverseButton } from '@/features/stock/reverse-button';
import { ItemCell, stockKeyColumns } from '@/features/stock/stock-key-columns';
import { type StockTransaction, TXN_TYPES } from '@/features/stock/types';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { dateParam, listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Transaksi stok' };

const PATH = '/stok/transaksi';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'stock.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const type = oneOf(TXN_TYPES, raw.jenis);
  const [from, to] = [dateParam(raw.dari), dateParam(raw.sampai)];
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/stock-transactions', {
    params: {
      query: {
        search,
        page,
        pageSize: PAGE_SIZE,
        ...(type && { type }),
        ...(from && { from }),
        ...(to && { to }),
      },
    },
  });
  if (!data) throw new Error('Gagal memuat transaksi stok');

  return (
    <>
      <PageHeader title="Transaksi stok" />
      <ListFilter
        searchLabel="Cari nomor, item, lot, atau referensi"
        search={search}
        dates={[
          { name: 'dari', label: 'Dari', value: from ?? '' },
          { name: 'sampai', label: 'Sampai', value: to ?? '' },
        ]}
        selects={[
          { name: 'jenis', label: 'Jenis', value: type ?? '', options: optionsOf(TXN_TYPES) },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada transaksi yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <>
                <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {row.txnNo}
                </Typography>
                <Typography variant="body2" color="textSecondary">
                  {formatDate(row.txnDate)}, {row.createdBy}
                </Typography>
              </>
            ),
          },
          {
            header: 'Jenis',
            render: (row) => (
              <>
                {TXN_TYPES[row.txnType]}
                <Detail row={row} />
              </>
            ),
          },
          { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
          ...stockKeyColumns,
          {
            header: 'Qty',
            align: 'right',
            render: (row) =>
              row.txnType === 'COST_ADJ'
                ? '-'
                : `${row.qty.startsWith('-') ? '' : '+'}${formatDecimal(row.qty)} ${row.item.uom}`,
          },
          ...(can(user, 'stock-value.read')
            ? [
                {
                  header: 'Nilai',
                  align: 'right' as const,
                  render: (row: StockTransaction) => (row.value ? formatRupiah(row.value) : '-'),
                },
              ]
            : []),
        ]}
        actions={
          can(user, 'stock.post')
            ? (row) => row.reversible && <ReverseButton id={row.id} txnNo={row.txnNo} />
            : undefined
        }
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="transaksi"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}

function Detail({ row }: { row: StockTransaction }) {
  const details = [row.reasonCode?.name, row.reference].filter(Boolean).join(', ');
  return (
    details && (
      <Typography component="span" variant="body2" color="textSecondary" sx={{ display: 'block' }}>
        {details}
      </Typography>
    )
  );
}
