'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatRupiah, today } from '@/lib/format';
import { type BillableDocument, BILLING_KINDS } from './types';

interface Props {
  sources: BillableDocument[];
  paymentTerms: Option[];
  vatRates: Option[];
  cancelPath: string;
}

export function CustomerInvoiceForm({ sources, paymentTerms, vatRates, cancelPath }: Props) {
  const { kind, paymentTermId } = sources[0]!;
  return (
    <DocumentForm
      saveLabel="Terbitkan"
      fields={[
        {
          type: 'date',
          name: 'invoiceDate',
          label: 'Tanggal faktur',
          value: today(),
          required: true,
          max: today(),
        },
        {
          type: 'select',
          name: 'paymentTermId',
          label: 'Termin pembayaran',
          value: paymentTermId,
          options: paymentTerms,
          required: true,
        },
        {
          type: 'select',
          name: 'vatRateId',
          label: 'PPN',
          value: '',
          options: [{ value: '', label: 'Tidak ada' }, ...vatRates],
        },
        {
          type: 'text',
          name: 'vatAmount',
          label: 'Nilai PPN',
          value: '',
          maxLength: 24,
          inputMode: 'decimal',
          helperText: 'Kosongkan untuk dihitung dari tarifnya',
        },
        {
          type: 'text',
          name: 'taxInvoiceNo',
          label: 'Nomor faktur pajak',
          value: '',
          maxLength: 50,
          helperText: 'Bisa diisi belakangan',
        },
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500, wide: true },
      ]}
      sections={[
        lineSection<BillableDocument>({
          name: 'sources',
          title: 'Yang ditagih',
          noun: BILLING_KINDS[kind],
          lines: sources,
          fixedLines: 'removable',
          lineFields: (source) => [
            { type: 'hidden', name: 'sourceId', label: '', value: source?.id ?? '' },
            {
              type: 'fixed',
              name: 'docNo',
              label: BILLING_KINDS[kind],
              value: source?.docNo ?? '',
              helperText: `${source?.contract.docNo}, ${source?.reference}`,
            },
            {
              type: 'fixed',
              name: 'amount',
              label: 'Ditagih',
              value: formatRupiah(source?.amount ?? '0'),
              ...(kind === 'PROGRESS' && {
                helperText: `Setelah retensi ${formatRupiah(source?.retentionAmount ?? '0')}`,
              }),
            },
          ],
        }),
      ]}
      save={(values, _, sections) => {
        const { text, optional } = values;
        return outcomeOf(
          browserApi.POST('/api/v1/customer-invoices', {
            params: { header: { 'Idempotency-Key': values.idempotencyKey } },
            body: {
              kind,
              sourceIds: (sections.sources ?? []).map((line) => line.text('sourceId')),
              invoiceDate: text('invoiceDate'),
              paymentTermId: text('paymentTermId'),
              taxInvoiceNo: optional('taxInvoiceNo'),
              vatRateId: optional('vatRateId'),
              vatAmount: text('vatAmount') ? values.decimal('vatAmount') : null,
              notes: optional('notes'),
            },
          }),
        );
      }}
      nextPath={(data) => `/piutang/faktur/${(data as Created).id}`}
      cancelPath={cancelPath}
    />
  );
}
