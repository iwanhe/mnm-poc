import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import type { components } from '@mbms/api-client';
import { formatDateTime } from '@/lib/format';
import { DecisionButtons } from './decision-buttons';

type History = components['schemas']['ApprovalHistoryDto'];
type Step = components['schemas']['ApprovalHistoryStepDto'];

const RESULTS: Record<History['status'], string> = {
  PENDING: 'Menunggu keputusan',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  WITHDRAWN: 'Ditarik pengaju',
};

interface Props {
  docNo: string;
  title: string;
  approvals: History[];
  /** Langkah yang bisa diputuskan user ini, dari API. */
  decidableStepId: string | null;
  /** Penjelasan bila dokumen ini tidak pernah diajukan sendiri. */
  emptyText?: string;
}

/** Riwayat approval satu dokumen, beserta tombol keputusan bila giliran user ini. */
export function ApprovalPanel(props: Props) {
  const { docNo, title, approvals, decidableStepId } = props;
  const { emptyText = 'Belum pernah diajukan.' } = props;
  return (
    <Paper variant="outlined" component="section" aria-label="Approval" sx={{ p: 2 }}>
      <Typography component="h2" variant="h6" gutterBottom>
        Approval
      </Typography>
      {decidableStepId && (
        <Box sx={{ mb: 2 }}>
          <Typography gutterBottom>Dokumen ini menunggu keputusan Anda.</Typography>
          <DecisionButtons stepId={decidableStepId} docNo={docNo} title={title} />
        </Box>
      )}
      {approvals.length === 0 && <Typography color="textSecondary">{emptyText}</Typography>}
      {approvals.map(({ id, status, submittedAt, submittedBy, steps }) => (
        <Box key={id} sx={{ mb: 2 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {RESULTS[status]}
          </Typography>
          <Typography variant="body2" color="textSecondary">
            Diajukan {submittedBy}, {formatDateTime(submittedAt)}
          </Typography>
          <Box component="ol" sx={{ pl: 3, my: 0.5 }}>
            {steps.map((step) => (
              <Typography key={step.level} component="li" variant="body2">
                {step.roleName}: {describe(step)}
                {step.note && (
                  <Box component="span" sx={{ display: 'block', color: 'text.secondary' }}>
                    “{step.note}”
                  </Box>
                )}
              </Typography>
            ))}
          </Box>
        </Box>
      ))}
    </Paper>
  );
}

function describe({ status, assignee, actedBy, onBehalfOf, actedAt }: Step): string {
  switch (status) {
    case 'WAITING':
      return 'menunggu tahap sebelumnya';
    case 'PENDING':
      return assignee ? `menunggu ${assignee}` : 'menunggu keputusan';
    case 'SKIPPED':
      return 'tidak dilanjutkan';
    case 'APPROVED':
    case 'REJECTED': {
      const verb = status === 'APPROVED' ? 'disetujui' : 'ditolak';
      const actor = onBehalfOf ? `${actedBy} sebagai pengganti ${onBehalfOf}` : actedBy;
      return `${verb} ${actor}, ${actedAt ? formatDateTime(actedAt) : ''}`;
    }
  }
}
