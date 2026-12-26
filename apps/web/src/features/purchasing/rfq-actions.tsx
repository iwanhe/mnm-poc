'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Quotation, Rfq } from './types';

export function CancelRfqButton({ rfq }: { rfq: Rfq }) {
  return (
    <CommandButtons
      docNo={rfq.rfqNo}
      commands={[
        {
          label: 'Batalkan',
          explanation: 'Barangnya tetap bisa dipesan lewat RFQ atau PO lain.',
          secondary: true,
          send: () =>
            outcomeOf(
              browserApi.POST('/api/v1/rfqs/{id}/cancel', {
                params: { path: { id: rfq.id } },
                body: { version: rfq.version },
              }),
            ),
        },
      ]}
    />
  );
}

export function AwardButton({ rfq, quotation }: { rfq: Rfq; quotation: Quotation }) {
  const { lowest, vendor } = quotation;
  return (
    <FormButton
      label="Pilih"
      ariaLabel={`Pilih ${vendor.name}`}
      size="small"
      title={`Pilih ${vendor.name}`}
      note={
        lowest
          ? 'Draft PO langsung dibuat dengan harga penawaran ini.'
          : 'Vendor ini bukan yang termurah. Alasannya ikut tampil saat PO disetujui.'
      }
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan memilih',
          value: '',
          maxLength: 500,
          required: !lowest,
          multiline: true,
        },
      ]}
      save={async ({ optional }) =>
        outcomeOf(
          browserApi.POST('/api/v1/rfqs/{id}/award', {
            params: { path: { id: rfq.id } },
            body: {
              version: rfq.version,
              quotationId: quotation.id,
              reason: optional('reason'),
            },
          }),
        )
      }
    />
  );
}
