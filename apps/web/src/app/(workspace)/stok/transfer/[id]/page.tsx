import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadTransfer } from '@/features/stock/load-transfer';
import { ItemCell, stockKeyColumns } from '@/features/stock/stock-key-columns';
import { TransferActions } from '@/features/stock/transfer-actions';
import { TRANSFER_STATUSES, TRANSFER_TYPES } from '@/features/stock/transfer-types';
import { formatDate, formatDateTime, formatDecimal } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Transfer stok' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'stock-transfer.read')) return <AccessDenied />;

  const { id } = await params;
  const transfer = await loadTransfer(await serverApi(), id);
  const { from, to, toBin } = transfer;

  return (
    <>
      <PageHeader
        title={transfer.transferNo}
        action={
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {transfer.commands.includes('update') && (
              <Button variant="outlined" href={`/stok/transfer/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <TransferActions transfer={transfer} />
          </Stack>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip key="status" status={transfer.status} labels={TRANSFER_STATUSES} />,
          ],
          ['Jenis', TRANSFER_TYPES[transfer.type]],
          ['Dari', `${from.code} ${from.name} (${from.businessUnit.name})`],
          [
            'Tujuan',
            `${to.code}${toBin ? ` / ${toBin.code}` : ''} ${to.name} (${to.businessUnit.name})`,
          ],
          ...(transfer.crossBusinessUnit
            ? [['Antar BU', 'Ya, nilainya ikut pindah ke BU tujuan'] as const]
            : []),
          ['Tanggal kebutuhan', transfer.needDate ? formatDate(transfer.needDate) : '-'],
          ['Catatan', transfer.notes ?? '-'],
          ['Dibuat', `${transfer.createdBy}, ${formatDateTime(transfer.createdAt)}`],
        ]}
      />
      <Box sx={{ mt: 3 }}>
        <DataTable
          rows={transfer.lines.map(({ balance, qty }) => ({ ...balance, qty }))}
          rowKey={(row) => row.id}
          emptyText=""
          columns={[
            { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
            ...stockKeyColumns,
            {
              header: 'Qty',
              align: 'right',
              render: (row) => `${formatDecimal(row.qty)} ${row.item.uom}`,
            },
          ]}
        />
      </Box>
    </>
  );
}
