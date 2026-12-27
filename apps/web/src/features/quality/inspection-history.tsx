import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { formatDateTime, formatDecimal } from '@/lib/format';
import { DECISIONS, limitsOf, type LotInspections } from './types';

type Inspection = LotInspections['inspections'][number];

function conclusionOf({ decision, decidedBy, decisionNote }: Inspection): string {
  if (!decision) return 'Menunggu keputusan Supervisor QC';
  if (!decidedBy) return 'Lolos otomatis, semua hasil memenuhi batas';
  return `${DECISIONS[decision]}, diputuskan ${decidedBy}${decisionNote ? `: ${decisionNote}` : ''}`;
}

/** Semua hasil uji satu lot, yang terbaru lebih dulu. */
export function InspectionHistory({ lot, uom }: { lot: LotInspections; uom: string }) {
  if (lot.inspections.length === 0) {
    return <Typography sx={{ py: 2 }}>Lot ini belum pernah diuji.</Typography>;
  }
  return lot.inspections.map((row) => (
    <Paper key={row.id} variant="outlined" sx={{ p: 2, mt: 1 }}>
      <Typography component="h3" variant="subtitle2">
        {row.inspectionNo}
      </Typography>
      <Typography variant="body2">{conclusionOf(row)}</Typography>
      <Typography variant="body2" color="textSecondary">
        Diuji {row.inspectedBy}, {formatDateTime(row.createdAt)}
        {row.specVersion !== null && `, spesifikasi versi ${row.specVersion}`}
        {row.sampleQty && `, sampel ${formatDecimal(row.sampleQty)} ${uom}`}
        {row.notes && `. ${row.notes}`}
      </Typography>
      <DataTable
        rows={row.results}
        rowKey={(line) => line.name}
        emptyText=""
        columns={[
          { header: 'Parameter', render: (line) => line.name },
          { header: 'Batas', render: limitsOf },
          {
            header: 'Hasil',
            align: 'right',
            render: (line) => (line.value === null ? '-' : formatDecimal(line.value)),
          },
          {
            header: 'Penilaian',
            render: (line) => (
              <Chip
                size="small"
                variant="outlined"
                color={line.ok ? 'success' : 'error'}
                label={line.ok ? 'Sesuai' : 'Tidak sesuai'}
              />
            ),
          },
          { header: 'Keterangan', render: (line) => line.note ?? '-' },
        ]}
      />
    </Paper>
  ));
}
