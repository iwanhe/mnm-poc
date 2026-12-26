import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { formatDate, formatRupiah } from '@/lib/format';
import { dateParam, first, listParams, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Jurnal' };

const PATH = '/keuangan/jurnal';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const [from, to] = [dateParam(raw.dari), dateParam(raw.sampai)];
  const api = await serverApi();
  const businessUnits = await loadOptions.businessUnits(api);
  const unit = businessUnits.find(({ value }) => value === first(raw.bu))?.value;
  const { data } = await api.GET('/api/v1/journals', {
    params: {
      query: {
        search,
        page,
        pageSize: PAGE_SIZE,
        ...(from && { from }),
        ...(to && { to }),
        ...(unit && { businessUnitId: unit }),
      },
    },
  });
  if (!data) throw new Error('Gagal memuat jurnal');

  return (
    <>
      <PageHeader title="Jurnal" />
      <ListFilter
        searchLabel="Cari nomor atau keterangan"
        search={search}
        dates={[
          { name: 'dari', label: 'Dari', value: from ?? '' },
          { name: 'sampai', label: 'Sampai', value: to ?? '' },
        ]}
        selects={[
          { name: 'bu', label: 'Business Unit', value: unit ?? '', options: businessUnits },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada jurnal yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${row.id}`}>{row.journalNo}</Link>
              </Typography>
            ),
          },
          { header: 'Tanggal', render: (row) => formatDate(row.journalDate) },
          { header: 'Keterangan', render: (row) => row.description },
          { header: 'Nilai', align: 'right', render: (row) => formatRupiah(row.total) },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="jurnal"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
