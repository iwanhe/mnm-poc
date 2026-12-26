'use client';

import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Receipt } from './types';

export function ReturnButton(props: { receipt: Receipt; line: Receipt['lines'][number] }) {
  const { receipt, line } = props;
  return (
    <FormButton
      label="Retur"
      ariaLabel={`Retur ${line.item.code} ke vendor`}
      size="small"
      title={`Retur ke ${receipt.vendor.name}`}
      note={`${line.item.code} ${line.item.name}. Barangnya harus ada di lokasi penerimaan ${line.location.code}. Sisa PO terbuka lagi untuk pengganti.`}
      fields={[
        {
          type: 'text',
          name: 'qty',
          label: `Qty retur (${line.item.uom})`,
          value: '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/goods-receipts/{id}/return', {
            params: { path: { id: receipt.id } },
            body: {
              version: receipt.orderVersion,
              lineId: line.id,
              qty: decimal('qty'),
              reason: text('reason'),
            },
          }),
        )
      }
    />
  );
}
