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
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Buku besar' };

const PATH = '/keuangan/buku-besar';
const PAGE_SIZE = 50;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;
  const raw = await searchParams;
  const { page, linkTo } = listParams(raw);
  const api = await serverApi();
  const [accounts, units] = await Promise.all([
    loadOptions.accounts(api),
    loadOptions.businessUnits(api),
  ]);
  // Akun nonaktif tidak ada di pilihan, tetapi masih bisa dibuka dari laporan.
  const accountId = first(raw.akun);
  const businessUnitId = units.find(({ value }) => value === first(raw.bu))?.value;
  const [from, to] = [dateParam(raw.dari), dateParam(raw.sampai)];
  const ledger = accountId
    ? await loadDocument(
        api.GET('/api/v1/general-ledger', {
          params: {
            query: {
              accountId,
              page,
              pageSize: PAGE_SIZE,
              ...(businessUnitId && { businessUnitId }),
              ...(from && { from }),
              ...(to && { to }),
            },
          },
        }),
      )
    : null;
  const options =
    ledger && !accounts.some(({ value }) => value === accountId)
      ? [
          ...accounts,
          { value: ledger.account.id, label: `${ledger.account.code} - ${ledger.account.name}` },
        ]
      : accounts;
  return (
    <>
      <PageHeader title="Buku besar" />
      <ListFilter
        dates={[
          { name: 'dari', label: 'Dari', value: from ?? '' },
          { name: 'sampai', label: 'Sampai', value: to ?? '' },
        ]}
        selects={[
          { name: 'akun', label: 'Akun', value: accountId, options, emptyLabel: 'Pilih akun' },
          ...(units.length > 1
            ? [{ name: 'bu', label: 'Business Unit', value: businessUnitId ?? '', options: units }]
            : []),
        ]}
      />
      {!ledger && <Typography color="textSecondary">Pilih akun untuk melihat isinya.</Typography>}
      {ledger && (
        <>
          <Typography sx={{ mb: 1 }}>
            Saldo awal {formatRupiah(ledger.opening)}, saldo akhir {formatRupiah(ledger.closing)}
          </Typography>
          <DataTable
            rows={ledger.items}
            rowKey={(row) => row.id}
            emptyText="Tidak ada mutasi di tanggal ini."
            columns={[
              {
                header: 'Jurnal',
                render: (row) => (
                  <Link href={`/keuangan/jurnal/${row.journalId}`} sx={{ whiteSpace: 'nowrap' }}>
                    {row.journalNo}
                  </Link>
                ),
              },
              { header: 'Tanggal', render: (row) => formatDate(row.journalDate) },
              { header: 'Keterangan', render: (row) => row.description },
              { header: 'BU', render: (row) => row.businessUnit },
              { header: 'Debit', align: 'right', render: (row) => amount(row.debit) },
              { header: 'Kredit', align: 'right', render: (row) => amount(row.credit) },
              { header: 'Saldo', align: 'right', render: (row) => formatRupiah(row.balance) },
            ]}
          />
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={ledger.total}
            noun="mutasi"
            linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
          />
        </>
      )}
    </>
  );
}

const amount = (value: string) => (Number(value) === 0 ? '-' : formatRupiah(value));
