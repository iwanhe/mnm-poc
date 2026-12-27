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
import { BudgetActions } from '@/features/projects/budget-actions';
import { BUDGET_STATUSES, PROJECT_COST_TYPES } from '@/features/projects/types';
import { formatDateTime, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Anggaran proyek' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'project-cost.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const budget = await loadDocument(
    api.GET('/api/v1/project-budgets/{id}', { params: { path: { id } } }),
  );
  const { project, currentTotal } = budget;
  // Versi yang berlaku tidak dibandingkan dengan dirinya sendiri.
  const compares = currentTotal !== null && budget.status !== 'APPROVED';
  const margin = (Number(budget.contractValue) - Number(budget.total)).toFixed(2);
  const docNo = `Anggaran ${project.docNo} v${budget.versionNo}`;
  return (
    <>
      <PageHeader
        title={docNo}
        action={
          <DocumentActions>
            {budget.commands.includes('update') && (
              <Button variant="outlined" href={`/proyek/anggaran/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <BudgetActions budget={budget} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={docNo}
            title={budget.projectName}
            approvals={budget.approvals}
            decidableStepId={budget.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={budget.status} labels={BUDGET_STATUSES} />,
            ],
            [
              'Proyek',
              <Link key="project" href={`/proyek/${project.id}`}>
                {project.docNo} {budget.projectName}
              </Link>,
            ],
            ['Keterangan', budget.reason],
            ['Jumlah anggaran', formatRupiah(budget.total)],
            ...(compares ? [['Yang berlaku sekarang', formatRupiah(currentTotal)] as const] : []),
            ['Nilai kontrak, tanpa PPN', formatRupiah(budget.contractValue)],
            ['Kontrak dikurangi anggaran', formatRupiah(margin)],
            ['Dibuat', `${budget.createdBy}, ${formatDateTime(budget.createdAt)}`],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Rincian
        </Typography>
        <DataTable
          rows={budget.lines}
          rowKey={(line) => line.wbsId + line.costType}
          emptyText="Belum ada rincian."
          columns={[
            { header: 'Pekerjaan', render: (line) => `${line.wbsCode} ${line.wbsName}` },
            { header: 'Jenis biaya', render: (line) => PROJECT_COST_TYPES[line.costType] },
            ...(compares
              ? [
                  {
                    header: 'Sekarang',
                    align: 'right' as const,
                    render: (line: (typeof budget.lines)[number]) =>
                      line.current ? formatRupiah(line.current) : '-',
                  },
                ]
              : []),
            {
              header: 'Anggaran',
              align: 'right',
              render: (line) => (Number(line.amount) > 0 ? formatRupiah(line.amount) : 'Dihapus'),
            },
          ]}
        />
      </DocumentLayout>
    </>
  );
}
