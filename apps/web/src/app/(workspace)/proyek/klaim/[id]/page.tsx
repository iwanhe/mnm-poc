import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import {
  AttachButton,
  ClaimActions,
  RemoveEvidenceButton,
} from '@/features/projects/claim-actions';
import { CLAIM_STATUSES } from '@/features/projects/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Klaim progres' };

const heading = { component: 'h2', variant: 'h6', sx: { mt: 3 } } as const;

const sizeOf = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${formatDecimal((bytes / 1024 / 1024).toFixed(1))} MB`
    : `${formatDecimal(String(Math.ceil(bytes / 1024)))} kB`;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'project-cost.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const claim = await loadDocument(
    api.GET('/api/v1/progress-claims/{id}', { params: { path: { id } } }),
  );
  const { project, commands } = claim;
  return (
    <>
      <PageHeader
        title={`Klaim progres ${claim.claimNo}`}
        action={
          <DocumentActions>
            {commands.includes('update') && (
              <Button variant="outlined" href={`/proyek/klaim/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <ClaimActions claim={claim} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={claim.claimNo}
            title={claim.projectName}
            approvals={claim.approvals}
            decidableStepId={claim.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            ['Status', <DocumentChip key="status" status={claim.status} labels={CLAIM_STATUSES} />],
            [
              'Proyek',
              <Link key="project" href={`/proyek/${project.id}`}>
                {project.docNo} {claim.projectName}
              </Link>,
            ],
            ['Progres per tanggal', formatDate(claim.claimDate)],
            ['Uraian', claim.description],
            ...(claim.correctionReason
              ? [['Alasan koreksi', claim.correctionReason] as const]
              : []),
            ['Nilai klaim, tanpa PPN', formatRupiah(claim.grossAmount)],
            ['Retensi', formatRupiah(claim.retentionAmount)],
            ['Bisa ditagih', formatRupiah(claim.netAmount)],
            ...(claim.bastNo
              ? [['BAST', `${claim.bastNo}, ${formatDate(claim.bastDate!)}`] as const]
              : []),
            ['Dibuat', `${claim.createdBy}, ${formatDateTime(claim.createdAt)}`],
          ]}
        />
        <Typography {...heading}>Progres</Typography>
        <DataTable
          rows={claim.lines}
          rowKey={(line) => line.wbsId}
          emptyText=""
          columns={[
            { header: 'Pekerjaan', render: (line) => `${line.code} ${line.name}` },
            {
              header: 'Sebelumnya',
              align: 'right',
              render: (line) => `${formatDecimal(line.previousPct)}%`,
            },
            { header: 'Sekarang', align: 'right', render: (line) => `${formatDecimal(line.pct)}%` },
            { header: 'Nilai', align: 'right', render: (line) => formatRupiah(line.amount) },
          ]}
        />
        <Typography {...heading}>Lampiran</Typography>
        {commands.includes('attach') && <AttachButton claim={claim} />}
        <DataTable
          rows={claim.evidence}
          rowKey={(file) => file.id}
          emptyText="Belum ada lampiran."
          columns={[
            {
              header: 'Berkas',
              render: (file) => (
                <Link href={`/api/v1/progress-claims/${id}/evidence/${file.id}`} download>
                  {file.fileName}
                </Link>
              ),
            },
            {
              header: 'Jenis',
              render: (file) => (file.kind === 'BAST' ? 'BAST' : 'Bukti progres'),
            },
            { header: 'Ukuran', align: 'right', render: (file) => sizeOf(file.sizeBytes) },
            {
              header: 'Diunggah',
              render: (file) => `${file.createdBy}, ${formatDateTime(file.createdAt)}`,
            },
          ]}
          actions={
            claim.evidence.some((file) => file.removable)
              ? (file) => file.removable && <RemoveEvidenceButton claimId={id} file={file} />
              : undefined
          }
        />
      </DocumentLayout>
    </>
  );
}
