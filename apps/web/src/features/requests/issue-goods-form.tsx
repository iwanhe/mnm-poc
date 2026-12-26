'use client';

import { DocumentForm } from '@/components/document-form';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { IssueRequest, IssueRequestLine } from './types';

export interface OpenLine extends IssueRequestLine {
  /** Sisa yang belum dikeluarkan. */
  open: string;
}

export function IssueGoodsForm({ request, lines }: { request: IssueRequest; lines: OpenLine[] }) {
  const path = `/permintaan-barang/${request.id}`;
  return (
    <DocumentForm
      fields={[]}
      fixedLines
      lines={lines}
      lineFields={(line) => [
        {
          type: 'fixed',
          name: 'item',
          label: 'Item yang diminta',
          value: `${line?.item.code} ${line?.item.name}, sisa ${formatDecimal(line?.open ?? '0')} ${line?.item.uom}`,
          wide: true,
        },
        {
          type: 'balance',
          name: 'balanceId',
          label: 'Ambil dari',
          wide: true,
          helperText: 'Kosongkan bila baris ini belum dikeluarkan',
          filter: {
            warehouseId: request.warehouse.id,
            customerOwned: false,
            ...(line && { itemId: line.item.id }),
          },
        },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty keluar',
          value: formatDecimal(line?.open ?? '0'),
          maxLength: 20,
          inputMode: 'decimal',
        },
      ]}
      save={async (_, values) => {
        const picked = values.flatMap((value, index) =>
          value.text('balanceId')
            ? [
                {
                  lineId: lines[index]!.id,
                  balanceId: value.text('balanceId'),
                  qty: value.decimal('qty'),
                },
              ]
            : [],
        );
        if (picked.length === 0) {
          return { ok: false, problem: 'Pilih stok untuk minimal satu baris.' };
        }
        return outcomeOf(
          browserApi.POST('/api/v1/issue-requests/{id}/issue', {
            params: { path: { id: request.id } },
            body: { version: request.version, lines: picked },
          }),
        );
      }}
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
