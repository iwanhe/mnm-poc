import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { CostControlSection } from '@/features/projects/cost-control-section';
import {
  AddWbsButton,
  CancelProjectButton,
  NewBudgetButton,
  WbsButtons,
} from '@/features/projects/project-actions';
import { ForecastSection } from '@/features/projects/forecast-section';
import { ProgressSection } from '@/features/projects/progress-section';
import { BUDGET_STATUSES, type Project, PROJECT_STATUSES } from '@/features/projects/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Proyek' };

const heading = { component: 'h2', variant: 'h6', sx: { mt: 3 } } as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'project.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const project = await loadDocument(
    api.GET('/api/v1/projects/{id}', { params: { path: { id } } }),
  );
  const plans = project.commands.includes('plan');
  const buys = project.status === 'ACTIVE' && can(user, 'purchase-requisition.create');
  const works = project.status === 'ACTIVE' && can(user, 'work-order.manage');
  const priced = can(user, 'project-cost.read');
  const { quotation } = project;
  return (
    <>
      <PageHeader
        title={`${project.projectNo} ${project.name}`}
        action={
          <DocumentActions>
            {project.commands.includes('update') && (
              <Button variant="outlined" href={`/proyek/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <CancelProjectButton project={project} />
            <NewBudgetButton project={project} />
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip key="status" status={project.status} labels={PROJECT_STATUSES} />,
          ],
          ['Customer', project.customer.name],
          [
            'Quotation',
            can(user, 'quotation.read') ? (
              <Link key="quotation" href={`/penjualan/quotation/${quotation.id}`}>
                {quotation.docNo}
              </Link>
            ) : (
              quotation.docNo
            ),
          ],
          ['Kontrak', `${project.contractNo}, ${formatDate(project.contractDate)}`],
          ...(priced
            ? [
                [
                  'Nilai kontrak, tanpa PPN',
                  `${formatRupiah(project.contractValue!)}${project.additions.length > 0 ? ', termasuk tambahan' : ''}`,
                ] as const,
                [
                  'Anggaran yang berlaku',
                  project.budget ? formatRupiah(project.budget) : 'Belum ada',
                ] as const,
              ]
            : []),
          ['Termin pembayaran', project.paymentTerm.name],
          [
            'Retensi',
            `${formatDecimal(project.retentionPct)}%, pemeliharaan ${project.maintenanceMonths} bulan`,
          ],
          ['Jadwal', `${formatDate(project.startDate)} sampai ${formatDate(project.endDate)}`],
          ['Dibuat', `${project.createdBy}, ${formatDateTime(project.createdAt)}`],
          ['Catatan', project.notes ?? '-'],
        ]}
      />
      {project.additions.length > 0 && (
        <>
          <Typography {...heading}>Tambahan nilai kontrak</Typography>
          <DataTable
            rows={project.additions}
            rowKey={(addition) => addition.id}
            emptyText=""
            columns={[
              {
                header: 'Quotation',
                render: (addition) =>
                  can(user, 'quotation.read') ? (
                    <Link href={`/penjualan/quotation/${addition.id}`}>{addition.docNo}</Link>
                  ) : (
                    addition.docNo
                  ),
              },
              {
                header: 'Diterima customer',
                render: (addition) => formatDate(addition.acceptedOn),
              },
              ...(priced
                ? [
                    {
                      header: 'Nilai, tanpa PPN',
                      align: 'right' as const,
                      render: (addition: Project['additions'][number]) =>
                        formatRupiah(addition.amount!),
                    },
                  ]
                : []),
            ]}
          />
        </>
      )}
      <Typography {...heading}>Pekerjaan (WBS)</Typography>
      {plans && (
        <Stack direction="row" sx={{ my: 1 }}>
          <AddWbsButton project={project} />
        </Stack>
      )}
      <DataTable
        rows={project.wbs}
        rowKey={(row) => row.id}
        emptyText="Belum ada pekerjaan. Tambahkan dulu sebelum membuat BOQ dan anggaran."
        columns={[
          {
            header: 'Pekerjaan',
            render: (row) => (
              <Typography
                variant="body2"
                sx={{
                  pl: 2 * (row.code.split('.').length - 1),
                  fontWeight: row.leaf ? 400 : 600,
                }}
              >
                {row.code} {row.name}
              </Typography>
            ),
          },
          ...(priced
            ? [
                {
                  header: 'Anggaran',
                  align: 'right' as const,
                  render: (row: Project['wbs'][number]) =>
                    row.budget ? formatRupiah(row.budget) : '-',
                },
              ]
            : []),
          ...(plans
            ? [
                {
                  header: 'Aksi',
                  align: 'right' as const,
                  render: (row: Project['wbs'][number]) => (
                    <DocumentActions>
                      {row.leaf && buys && (
                        <Button
                          size="small"
                          href={`/pembelian/pr/baru?proyek=${id}&pekerjaan=${row.id}`}
                          aria-label={`Minta pembelian untuk ${row.code}`}
                        >
                          Minta beli
                        </Button>
                      )}
                      {row.leaf && works && (
                        <Button
                          size="small"
                          href={`/proyek/work-order/baru?pekerjaan=${row.id}`}
                          aria-label={`Buat Work Order untuk ${row.code}`}
                        >
                          Work Order
                        </Button>
                      )}
                      <WbsButtons project={project} wbs={row} />
                    </DocumentActions>
                  ),
                },
              ]
            : []),
        ]}
      />
      {priced && <CostControlSection projectId={id} />}
      {priced && <ForecastSection project={project} />}
      {priced && <ProgressSection projectId={id} />}
      <Typography {...heading}>BOQ</Typography>
      {plans && project.wbs.length > 0 && (
        <Stack direction="row" sx={{ my: 1 }}>
          <Button variant="outlined" href={`/proyek/${id}/boq`}>
            Ubah BOQ
          </Button>
        </Stack>
      )}
      <DataTable
        rows={project.boq}
        rowKey={(row) => row.id}
        emptyText="Belum ada BOQ."
        columns={[
          { header: 'Pekerjaan', render: (row) => row.wbsCode },
          {
            header: 'Uraian',
            render: (row) => (
              <>
                {row.description}
                {row.item && (
                  <Typography variant="body2" color="textSecondary">
                    {row.item.code} {row.item.name}
                  </Typography>
                )}
              </>
            ),
          },
          {
            header: 'Ukuran (mm)',
            render: (row) =>
              row.lengthMm
                ? [row.lengthMm, row.widthMm!, row.thicknessMm!].map(formatDecimal).join(' x ')
                : '-',
          },
          {
            header: 'Qty',
            align: 'right',
            render: (row) => `${formatDecimal(row.qty)} ${row.uom.code}`,
          },
          {
            header: 'Berat (kg)',
            align: 'right',
            render: (row) => (row.weightKg ? formatDecimal(row.weightKg) : '-'),
          },
        ]}
      />
      <Typography {...heading}>Versi anggaran</Typography>
      <DataTable
        rows={project.budgets}
        rowKey={(row) => row.id}
        emptyText="Belum ada anggaran. Pembelian dan pemakaian barang untuk proyek menunggu anggaran disetujui."
        columns={[
          {
            header: 'Versi',
            render: (row) =>
              priced ? (
                <Link href={`/proyek/anggaran/${row.id}`}>v{row.versionNo}</Link>
              ) : (
                `v${row.versionNo}`
              ),
          },
          { header: 'Keterangan', render: (row) => row.reason },
          ...(priced
            ? [
                {
                  header: 'Jumlah',
                  align: 'right' as const,
                  render: (row: Project['budgets'][number]) => formatRupiah(row.total!),
                },
              ]
            : []),
          {
            header: 'Status',
            render: (row) => <DocumentChip status={row.status} labels={BUDGET_STATUSES} />,
          },
        ]}
      />
    </>
  );
}
