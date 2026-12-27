'use client';

import type { components } from '@mbms/api-client';
import { DocumentForm } from '@/components/document-form';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, subtractDecimal } from '@/lib/format';
import type { WorkOrder } from './types';

type Balance = components['schemas']['StockBalanceDto'];

const itemLabel = ({ code, name }: { code: string; name: string }) => `${code} ${name}`;

/** Satu baris per saldo stok dari material yang masih kurang. */
export function WorkOrderIssueForm({ order, stock }: { order: WorkOrder; stock: Balance[] }) {
  const path = `/proyek/work-order/${order.id}`;
  const left = (itemId: string) => {
    const line = order.materials.find(({ item }) => item.id === itemId);
    return line ? subtractDecimal(line.qtyPlanned, line.qtyIssued) : '0';
  };
  return (
    <DocumentForm
      fields={[]}
      lines={stock}
      fixedLines="removable"
      lineFields={(line) => [
        {
          type: 'fixed',
          name: 'item',
          label: 'Item',
          wide: true,
          value: line ? itemLabel(line.item) : '',
          ...(line && {
            helperText: `Sisa rencana ${formatDecimal(left(line.item.id))} ${line.item.uom}`,
          }),
        },
        {
          type: 'fixed',
          name: 'place',
          label: 'Lot dan tempat',
          value: line
            ? [line.lot?.lotNo, line.location.name, line.bin?.code].filter(Boolean).join(', ')
            : '',
          ...(line && {
            helperText: `Tersedia ${formatDecimal(line.qtyAvailable)} ${line.item.uom}`,
          }),
        },
        {
          type: 'text',
          name: 'qty',
          label: `Qty (${line?.item.uom ?? ''})`,
          value: line
            ? formatDecimal(
                Number(line.qtyAvailable) < Number(left(line.item.id))
                  ? line.qtyAvailable
                  : left(line.item.id),
              )
            : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        { type: 'hidden', name: 'balanceId', label: '', value: line?.id ?? '' },
      ]}
      save={async (_, lines) =>
        outcomeOf(
          browserApi.POST('/api/v1/work-orders/{id}/issue', {
            params: { path: { id: order.id } },
            body: {
              version: order.version,
              lines: lines.map((line) => ({
                balanceId: line.text('balanceId'),
                qty: line.decimal('qty'),
              })),
            },
          }),
        )
      }
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
