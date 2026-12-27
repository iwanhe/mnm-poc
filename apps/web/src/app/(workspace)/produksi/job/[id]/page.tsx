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
import { JobActions } from '@/features/production/job-actions';
import { JobCostSection } from '@/features/production/job-cost-section';
import { JobMaterialsSection } from '@/features/production/job-materials-section';
import { JobProductionSection } from '@/features/production/job-production-section';
import { JOB_STATUSES, JOB_TYPES, type JobStatus } from '@/features/production/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDateTime, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job Order' };

const PATH = '/produksi/job';

/** Sejak disetujui, material Job bisa dipesan dan dipakai. */
const STARTED: JobStatus[] = ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED'];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'job.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const job = await loadDocument(api.GET('/api/v1/jobs/{id}', { params: { path: { id } } }));

  const link = (path: string, target: { id: string; docNo: string }, allowed: boolean) =>
    allowed ? <Link href={`${path}/${target.id}`}>{target.docNo}</Link> : target.docNo;

  return (
    <>
      <PageHeader
        title={`Job ${job.jobNo}`}
        action={
          <DocumentActions>
            {job.commands.includes('update') && (
              <Button variant="outlined" href={`${PATH}/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <JobActions job={job} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={job.jobNo}
            title={job.item.name}
            approvals={job.approvals}
            decidableStepId={job.decidableStepId}
            {...(job.parent && {
              emptyText: `Disetujui bersama Job induknya, ${job.parent.docNo}.`,
            })}
          />
        }
      >
        <FactList
          facts={[
            ['Status', <DocumentChip key="status" status={job.status} labels={JOB_STATUSES} />],
            ['Jenis', JOB_TYPES[job.type]],
            ['Item yang dibuat', <ItemCell key="item" item={job.item} />],
            ['Qty', `${formatDecimal(job.qty)} ${job.item.uom}`],
            ...(job.customer ? [['Customer', job.customer] as const] : []),
            ...(job.salesOrder
              ? [
                  [
                    'Sales Order',
                    link('/penjualan/so', job.salesOrder, can(user, 'sales-order.read')),
                  ] as const,
                ]
              : []),
            ...(job.quotation
              ? [
                  [
                    'Quotation',
                    link('/penjualan/quotation', job.quotation, can(user, 'quotation.read')),
                  ] as const,
                ]
              : []),
            ...(job.parent ? [['Job induk', link(PATH, job.parent, true)] as const] : []),
            ...(job.origin && job.reworkLot
              ? [
                  ['Mengerjakan ulang hasil Job', link(PATH, job.origin, true)] as const,
                  ['Lot', link('/stok/lot', job.reworkLot, can(user, 'stock.read'))] as const,
                ]
              : []),
            ...(job.reworks.length > 0
              ? [
                  [
                    'Dikerjakan ulang di',
                    job.reworks.map((rework) => (
                      <div key={rework.id}>{link(PATH, rework, true)}</div>
                    )),
                  ] as const,
                ]
              : []),
            ['Recipe', link('/produksi/recipe', job.recipe, can(user, 'recipe.read'))],
            ['Lokasi produksi', job.location.name],
            ['Selesai sebelum', formatDate(job.dueDate)],
            ['Dibuat', `${job.createdBy}, ${formatDateTime(job.createdAt)}`],
            ['Catatan', job.notes ?? '-'],
          ]}
        />
        {STARTED.includes(job.status) ? (
          <>
            <JobMaterialsSection job={job} />
            <JobProductionSection job={job} />
            <JobCostSection job={job} />
          </>
        ) : (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Kebutuhan material
            </Typography>
            <DataTable
              rows={job.materials}
              rowKey={(line) => line.item.id}
              emptyText=""
              columns={[
                { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
                {
                  header: 'Kebutuhan',
                  align: 'right',
                  render: (line) => `${formatDecimal(line.qtyRequired)} ${line.item.uom}`,
                },
                {
                  header: 'Sumber',
                  render: (line) => {
                    if (line.madeBy) return <>Job {link(PATH, line.madeBy, true)}</>;
                    return line.made ? 'Dibuat sendiri, Job-nya menyusul saat disetujui' : 'Stok';
                  },
                },
              ]}
            />
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Proses
            </Typography>
            <DataTable
              rows={job.operations.map((operation, index) => ({ ...operation, no: index + 1 }))}
              rowKey={(line) => String(line.no)}
              emptyText=""
              columns={[
                { header: 'Proses', render: (line) => `${line.no}. ${line.name}` },
                { header: 'Mesin', render: (line) => line.workCenter?.name ?? 'Vendor' },
                {
                  header: 'Jam mesin',
                  align: 'right',
                  render: (line) => (line.workCenter ? formatDecimal(line.machineHours) : '-'),
                },
                {
                  header: 'Jam orang',
                  align: 'right',
                  render: (line) => (line.workCenter ? formatDecimal(line.labourHours) : '-'),
                },
              ]}
            />
          </>
        )}
      </DocumentLayout>
    </>
  );
}
