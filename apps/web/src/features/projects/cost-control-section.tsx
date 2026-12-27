import 'server-only';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';
import { PROJECT_COST_TYPES } from './types';

/** Anggaran yang berlaku, dikurangi yang sudah dipesan, diterima, dan dipakai. */
export async function CostControlSection({ projectId }: { projectId: string }) {
  const api = await serverApi();
  const lines = await loadDocument(
    api.GET('/api/v1/projects/{id}/cost-control', { params: { path: { id: projectId } } }),
  );
  if (lines.length === 0) return null;
  const amounts = ['budget', 'committed', 'inStock', 'actual', 'available'] as const;
  const rows = [
    ...lines.map((line) => ({
      ...line,
      key: line.wbsId + line.costType,
      label: `${line.wbsCode} ${line.wbsName}`,
      type: PROJECT_COST_TYPES[line.costType],
    })),
    {
      key: 'total',
      label: 'Jumlah',
      type: '',
      ...(Object.fromEntries(
        amounts.map((name) => [
          name,
          lines.reduce((sum, line) => sum + Number(line[name]), 0).toFixed(2),
        ]),
      ) as Record<(typeof amounts)[number], string>),
    },
  ];
  const money = (header: string, name: (typeof amounts)[number]) => ({
    header,
    align: 'right' as const,
    render: (row: (typeof rows)[number]) => formatRupiah(row[name]),
  });
  return (
    <>
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Anggaran dan biaya
      </Typography>
      <DataTable
        rows={rows}
        rowKey={(row) => row.key}
        emptyText=""
        columns={[
          { header: 'Pekerjaan', render: (row) => row.label },
          { header: 'Jenis biaya', render: (row) => row.type },
          money('Anggaran', 'budget'),
          money('Dipesan dan direncanakan', 'committed'),
          money('Diterima, belum dipakai', 'inStock'),
          money('Aktual', 'actual'),
          {
            header: 'Tersedia',
            align: 'right',
            render: (row) => (
              <Typography
                variant="body2"
                {...(Number(row.available) < 0 && { sx: { color: 'error.main' } })}
              >
                {formatRupiah(row.available)}
              </Typography>
            ),
          },
        ]}
      />
    </>
  );
}
