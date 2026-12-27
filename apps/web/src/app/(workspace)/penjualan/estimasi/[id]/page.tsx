import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { COST_TYPES } from '@/features/sales/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Estimasi biaya' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'estimate.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const estimate = await loadDocument(
    api.GET('/api/v1/estimates/{id}', { params: { path: { id } } }),
  );

  return (
    <>
      <PageHeader title={estimate.estimateNo} />
      <FactList
        facts={[
          [
            'Inquiry',
            <Link key="inquiry" href={`/penjualan/inquiry/${estimate.inquiry.id}`}>
              {estimate.inquiry.docNo}
            </Link>,
          ],
          ['Customer', estimate.customer.name],
          ['Item', <ItemCell key="item" item={estimate.item} />],
          [
            'Recipe',
            <Link key="recipe" href={`/produksi/recipe/${estimate.recipe.id}`}>
              {estimate.recipe.docNo}
            </Link>,
          ],
          ['Qty', `${formatDecimal(estimate.qty)} ${estimate.item.uom}`],
          ['Total biaya', formatRupiah(estimate.totalCost)],
          ['Biaya per satuan', formatRupiah(estimate.unitCost)],
          ['Dihitung', `${estimate.createdBy}, ${formatDateTime(estimate.createdAt)}`],
          ['Catatan', estimate.notes ?? '-'],
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Biaya per jenis
      </Typography>
      <DataTable
        rows={estimate.totals}
        rowKey={(row) => row.costType}
        emptyText=""
        columns={[
          { header: 'Jenis biaya', render: (row) => COST_TYPES[row.costType] },
          { header: 'Nilai', align: 'right', render: (row) => formatRupiah(row.amount) },
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Rincian
      </Typography>
      <DataTable
        rows={estimate.lines.map((line, index) => ({ ...line, key: String(index) }))}
        rowKey={(line) => line.key}
        emptyText=""
        columns={[
          {
            header: 'Uraian',
            render: (line) => (
              <>
                {line.description}
                {line.manualPrice && (
                  <Typography variant="body2" color="textSecondary">
                    Harga diisi sendiri
                  </Typography>
                )}
              </>
            ),
          },
          { header: 'Untuk membuat', render: (line) => line.madeItem },
          { header: 'Jenis biaya', render: (line) => COST_TYPES[line.costType] },
          {
            header: 'Qty',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.unit}`,
          },
          { header: 'Harga', align: 'right', render: (line) => formatRupiah(line.unitCost) },
          { header: 'Nilai', align: 'right', render: (line) => formatRupiah(line.amount) },
        ]}
      />
    </>
  );
}
