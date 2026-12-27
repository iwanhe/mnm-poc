import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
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
import { RecipeActions } from '@/features/production/recipe-actions';
import { RECIPE_STATUSES } from '@/features/production/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Recipe' };

const PATH = '/produksi/recipe';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'recipe.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const recipe = await loadDocument(
    api.GET('/api/v1/recipe-versions/{id}', { params: { path: { id } } }),
  );
  const docNo = `${recipe.recipeNo} v${recipe.versionNo}`;

  return (
    <>
      <PageHeader
        title={docNo}
        action={
          <DocumentActions>
            {recipe.commands.includes('update') && (
              <Button variant="outlined" href={`${PATH}/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <RecipeActions recipe={recipe} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={docNo}
            title={recipe.item.name}
            approvals={recipe.approvals}
            decidableStepId={recipe.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={recipe.status} labels={RECIPE_STATUSES} />,
            ],
            ['Item yang dibuat', <ItemCell key="item" item={recipe.item} />],
            ['Jumlah hasil', `${formatDecimal(recipe.outputQty)} ${recipe.item.uom}`],
            ['Business Unit', recipe.businessUnit.name],
            ['Dibuat', `${recipe.createdBy}, ${formatDateTime(recipe.createdAt)}`],
            ['Catatan', recipe.notes ?? '-'],
            [
              'Versi lain',
              recipe.versions.length > 1 ? (
                <Stack
                  key="versions"
                  direction="row"
                  spacing={2}
                  useFlexGap
                  sx={{ flexWrap: 'wrap' }}
                >
                  {recipe.versions
                    .filter((version) => version.id !== id)
                    .map((version) => (
                      <Link key={version.id} href={`${PATH}/${version.id}`}>
                        v{version.versionNo} ({RECIPE_STATUSES[version.status].toLowerCase()})
                      </Link>
                    ))}
                </Stack>
              ) : (
                '-'
              ),
            ],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Material
        </Typography>
        <DataTable
          rows={recipe.materials}
          rowKey={(line) => line.item.id}
          emptyText=""
          columns={[
            { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
            {
              header: 'Qty',
              align: 'right',
              render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
            },
            { header: 'Waste', align: 'right', render: (l) => `${formatDecimal(l.scrapPct)}%` },
            {
              header: 'Make-ready',
              align: 'right',
              render: (line) => `${formatDecimal(line.setupQty)} ${line.item.uom}`,
            },
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Proses
        </Typography>
        <DataTable
          rows={recipe.operations.map((operation, index) => ({ ...operation, no: index + 1 }))}
          rowKey={(line) => String(line.no)}
          emptyText=""
          columns={[
            {
              header: 'Proses',
              render: (line) => (
                <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>
                  {line.no}. {line.name}
                </Typography>
              ),
            },
            { header: 'Mesin', render: (line) => line.workCenter?.name ?? 'Vendor' },
            {
              header: 'Make-ready',
              align: 'right',
              render: (line) => (line.workCenter ? `${formatDecimal(line.setupHours)} jam` : '-'),
            },
            {
              header: 'Hasil per jam',
              align: 'right',
              render: (line) =>
                line.outputPerHour
                  ? `${formatDecimal(line.outputPerHour)} ${recipe.item.uom}`
                  : '-',
            },
            {
              header: 'Orang',
              align: 'right',
              render: (line) => (line.workCenter ? line.workers : '-'),
            },
            {
              header: 'Harga vendor',
              align: 'right',
              render: (line) => (line.subconPrice ? formatRupiah(line.subconPrice) : '-'),
            },
          ]}
        />
        {recipe.byProducts.length > 0 && (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              By-product
            </Typography>
            <DataTable
              rows={recipe.byProducts}
              rowKey={(line) => line.item.id}
              emptyText=""
              columns={[
                { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
                {
                  header: 'Qty',
                  align: 'right',
                  render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
                },
              ]}
            />
          </>
        )}
      </DocumentLayout>
    </>
  );
}
