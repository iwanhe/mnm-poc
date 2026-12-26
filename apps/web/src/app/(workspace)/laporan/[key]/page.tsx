import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { formatCell, isNumeric } from '@/features/reports/format-cell';
import { formatDateTime } from '@/lib/format';
import { dateParam, first, listParams, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Laporan' };

const PAGE_SIZE = 50;

interface Props {
  params: Promise<{ key: string }>;
  searchParams: Promise<RawParams>;
}

export default async function Page({ params, searchParams }: Props) {
  const user = await requireUser();
  const { key } = await params;
  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const api = await serverApi();
  const { data: available } = await api.GET('/api/v1/reports');
  if (!available?.some((report) => report.key === key)) return <AccessDenied />;

  const units = await loadOptions.businessUnits(api);
  const businessUnitId = units.find(({ value }) => value === first(raw.bu))?.value;
  const from = dateParam(raw.dari);
  const to = dateParam(raw.sampai);
  const filters = {
    ...(search && { search }),
    ...(businessUnitId && { businessUnitId }),
    ...(from && { from }),
    ...(to && { to }),
  };
  const report = await loadDocument(
    api.GET('/api/v1/reports/{key}', {
      params: { path: { key }, query: { ...filters, page, pageSize: PAGE_SIZE } },
    }),
  );
  const [firstColumn, ...others] = report.columns.map(({ label, type }, index) => ({
    header: label,
    align: isNumeric(type) ? ('right' as const) : ('inherit' as const),
    render: ({ cells }: Row) => formatCell(cells[index] ?? null, type),
  }));

  return (
    <>
      <PageHeader
        title={report.title}
        action={
          can(user, 'report-export.read') && (
            <Button
              variant="outlined"
              href={`/api/v1/reports/${key}/export?${new URLSearchParams(filters)}`}
              download
            >
              Unduh CSV
            </Button>
          )
        }
      />
      <Typography color="textSecondary" sx={{ mb: 2 }}>
        {report.description}. Data {formatDateTime(report.asOf)}
        {report.hasUnits && `, BU ${report.businessUnits.join(', ')}`}.
      </Typography>
      <ListFilter
        searchLabel="Cari"
        search={search}
        dates={
          report.hasPeriod
            ? [
                { name: 'dari', label: 'Dari', value: from ?? '' },
                { name: 'sampai', label: 'Sampai', value: to ?? '' },
              ]
            : []
        }
        selects={
          report.hasUnits && units.length > 1
            ? [{ name: 'bu', label: 'Business Unit', value: businessUnitId ?? '', options: units }]
            : []
        }
      />
      {/* Tabel lebar digeser, bukan dipadatkan sampai kodenya terpotong. */}
      <Box sx={{ overflowX: 'auto', '& th, & td': { whiteSpace: { md: 'nowrap' } } }}>
        <DataTable
          rows={report.rows.map((cells, index): Row => ({ cells, index }))}
          rowKey={({ index }) => String(index)}
          emptyText="Tidak ada data yang cocok."
          columns={[firstColumn!, ...others]}
        />
      </Box>
      {report.rows.length > 0 &&
        report.totals.map(
          (total, index) =>
            total !== null && (
              <Typography key={index} variant="body2" sx={{ mt: 1, fontWeight: 600 }}>
                Jumlah {report.columns[index]!.label}: {formatCell(total, 'money')}
              </Typography>
            ),
        )}
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={report.total}
        noun="baris"
        linkTo={(target) => linkTo(`/laporan/${key}`, { halaman: String(target) })}
      />
    </>
  );
}

interface Row {
  cells: (string | null)[];
  index: number;
}
