import 'server-only';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { FactList } from '@/components/fact-list';
import { formatDateTime, formatMonth, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';
import { CloseProjectButton } from './project-actions';
import type { Project, ProjectForecast } from './types';

/** Perkiraan biaya akhir dan marginnya, lalu yang tersisa sebelum proyek ditutup. */
export async function ForecastSection({ project }: { project: Project }) {
  const { id, status } = project;
  if (status !== 'ACTIVE' && status !== 'CLOSED') return null;
  const api = await serverApi();
  const forecast = await loadDocument(
    api.GET('/api/v1/projects/{id}/forecast', { params: { path: { id } } }),
  );
  const { history, blockers, canClose } = forecast;
  const loses = Number(forecast.margin) < 0;
  const money = (header: string, name: 'actual' | 'committed' | 'remaining' | 'eac') => ({
    header,
    align: 'right' as const,
    render: (row: ProjectForecast['lines'][number]) => formatRupiah(row[name]),
  });
  return (
    <>
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Perkiraan biaya akhir
      </Typography>
      <Stack spacing={1} sx={{ my: 1 }}>
        {loses && (
          <Alert severity="error">
            Proyek ini diperkirakan rugi {formatRupiah(forecast.margin.replace('-', ''))}. Usulan
            cadangan kerugian {formatRupiah(forecast.provision)}.
          </Alert>
        )}
        {forecast.outdated && (
          <Alert severity="warning">
            {history.length === 0
              ? 'Perkiraan sisa belum pernah diisi, jadi angkanya masih memakai anggaran.'
              : 'Perkiraan sisa bulan ini belum diisi.'}
          </Alert>
        )}
      </Stack>
      <FactList
        facts={[
          ['Biaya akhir (EAC)', formatRupiah(forecast.eac)],
          ['Nilai kontrak, tanpa PPN', formatRupiah(forecast.contractValue)],
          [loses ? 'Perkiraan rugi' : 'Perkiraan margin', formatRupiah(forecast.margin)],
        ]}
      />
      {forecast.canEstimate && (
        <Stack direction="row" sx={{ my: 1 }}>
          <Button variant="outlined" href={`/proyek/${id}/perkiraan`}>
            Perbarui perkiraan sisa
          </Button>
        </Stack>
      )}
      <DataTable
        rows={forecast.lines}
        rowKey={(line) => line.wbsId}
        emptyText=""
        columns={[
          { header: 'Pekerjaan', render: (line) => `${line.code} ${line.name}` },
          money('Aktual', 'actual'),
          money('Dipesan, direncanakan, dan di stok', 'committed'),
          money('Perkiraan sisa', 'remaining'),
          money('Biaya akhir', 'eac'),
        ]}
      />
      {history.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <DataTable
            rows={history}
            rowKey={(row) => row.period}
            emptyText=""
            columns={[
              { header: 'Perkiraan bulan', render: (row) => formatMonth(row.period) },
              { header: 'Biaya akhir', align: 'right', render: (row) => formatRupiah(row.eac) },
              { header: 'Margin', align: 'right', render: (row) => formatRupiah(row.margin) },
              {
                header: 'Diisi',
                render: (row) => `${row.createdBy}, ${formatDateTime(row.updatedAt)}`,
              },
            ]}
          />
        </Box>
      )}
      {status === 'ACTIVE' && (
        <>
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            Penutupan proyek
          </Typography>
          {blockers.length > 0 ? (
            <Box component="ul" sx={{ my: 1, pl: 3 }}>
              {blockers.map((text) => (
                <Typography key={text} component="li" variant="body2">
                  {text}
                </Typography>
              ))}
            </Box>
          ) : (
            <Typography variant="body2" sx={{ my: 1 }}>
              Pekerjaan, pesanan, dan progresnya sudah selesai, dan biayanya cocok dengan buku
              besar. {!canClose && 'Proyek ditutup oleh Finance.'}
            </Typography>
          )}
          {canClose && blockers.length === 0 && (
            <CloseProjectButton
              project={{ id, projectNo: project.projectNo, version: project.version }}
            />
          )}
        </>
      )}
    </>
  );
}
