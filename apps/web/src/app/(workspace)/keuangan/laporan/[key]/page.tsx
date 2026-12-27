import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { STATEMENTS } from '@/features/finance/types';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { dateParam, first, oneOf, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Laporan keuangan' };

interface Props {
  params: Promise<{ key: string }>;
  searchParams: Promise<RawParams>;
}

export default async function Page({ params, searchParams }: Props) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;
  const key = oneOf(STATEMENTS, (await params).key);
  if (!key) notFound();
  const raw = await searchParams;
  const api = await serverApi();
  const units = await loadOptions.businessUnits(api);
  const businessUnitId = units.find(({ value }) => value === first(raw.bu))?.value;
  const [dari, sampai] = [dateParam(raw.dari), dateParam(raw.sampai)];
  const filters = {
    ...(businessUnitId && { businessUnitId }),
    ...(dari && { from: dari }),
    ...(sampai && { to: sampai }),
  };
  const { title, columns, rows, from, to, asOf, businessUnits } = await loadDocument(
    api.GET('/api/v1/financial-statements/{key}', { params: { path: { key }, query: filters } }),
  );
  const ledger = (accountId: string) =>
    `/keuangan/buku-besar?${new URLSearchParams({
      akun: accountId,
      ...(from && { dari: from }),
      sampai: to,
      ...(businessUnitId && { bu: businessUnitId }),
    })}`;
  return (
    <>
      <PageHeader
        title={title}
        action={
          <Button
            variant="outlined"
            href={`/api/v1/financial-statements/${key}/export?${new URLSearchParams(filters)}`}
            download
          >
            Unduh CSV
          </Button>
        }
      />
      <Typography color="textSecondary" sx={{ mb: 2 }}>
        {from ? `${formatDate(from)} sampai ${formatDate(to)}` : `Per ${formatDate(to)}`}, dalam
        Rupiah. BU {businessUnits.join(', ')}. Data {formatDateTime(asOf)}.
      </Typography>
      <ListFilter
        dates={[
          ...(from ? [{ name: 'dari', label: 'Dari', value: from }] : []),
          { name: 'sampai', label: from ? 'Sampai' : 'Per tanggal', value: to },
        ]}
        selects={
          units.length > 1
            ? [{ name: 'bu', label: 'Business Unit', value: businessUnitId ?? '', options: units }]
            : []
        }
      />
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Akun</TableCell>
              {columns.map((column) => (
                <TableCell key={column} align="right">
                  {column}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(({ kind, label, accountId, amounts }, index) => (
              <TableRow key={index}>
                <TableCell
                  component="th"
                  scope="row"
                  colSpan={kind === 'SECTION' ? columns.length + 1 : 1}
                  sx={{ minWidth: 200, ...(kind !== 'LINE' && { fontWeight: 600 }) }}
                >
                  {accountId ? <Link href={ledger(accountId)}>{label}</Link> : label}
                </TableCell>
                {amounts.map((amount, column) => (
                  <TableCell
                    key={column}
                    align="right"
                    sx={{ whiteSpace: 'nowrap', ...(kind === 'TOTAL' && { fontWeight: 600 }) }}
                  >
                    {Number(amount) === 0 ? '-' : formatRupiah(amount).replace(/Rp\s?/, '')}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </>
  );
}
