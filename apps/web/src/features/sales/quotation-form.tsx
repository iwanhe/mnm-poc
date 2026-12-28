'use client';

import { DocumentForm } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { FormValues } from '@/lib/form-values';
import { formatDecimal, formatRupiah } from '@/lib/format';
import type { Inquiry, Quotation } from './types';

interface Props {
  inquiry: Inquiry;
  quotation?: Quotation;
  paymentTerms: Option[];
}

const PATH = '/penjualan/quotation';

const optionalDecimal = (value: string | undefined) => (value ? formatDecimal(value) : '');

export function QuotationForm({ inquiry, quotation, paymentTerms }: Props) {
  // Saat mengubah, hanya baris yang memang ditawarkan.
  const lines = quotation
    ? inquiry.lines.filter(({ id }) => quotation.lines.some((line) => line.inquiryLineId === id))
    : inquiry.lines;

  function save({ text, optional, idempotencyKey }: FormValues, values: FormValues[]) {
    const body = {
      paymentTermId: text('paymentTermId'),
      validUntil: text('validUntil'),
      additionalProjectId: optional('additionalProjectId'),
      notes: optional('notes'),
      lines: values.map((value) => ({
        inquiryLineId: value.text('inquiryLineId'),
        unitPrice: value.decimal('unitPrice'),
        estimateId: value.optional('estimateId'),
        manualCost: value.optionalDecimal('manualCost'),
        costNote: value.optional('costNote'),
      })),
    };
    return quotation
      ? outcomeOf(
          browserApi.PUT('/api/v1/quotations/{id}', {
            params: { path: { id: quotation.id } },
            body: { ...body, version: quotation.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/quotations', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: { ...body, inquiryId: inquiry.id },
          }),
        );
  }

  const costFields = (line: Inquiry['lines'][number]): FormField[] => {
    const saved = quotation?.lines.find((row) => row.inquiryLineId === line.id);
    if (line.estimable || line.estimates.length > 0) {
      return [
        {
          type: 'select',
          name: 'estimateId',
          label: 'Estimasi biaya',
          value: saved?.estimate?.id ?? line.estimates[0]?.id ?? '',
          options: line.estimates.map(({ id, docNo, totalCost }) => ({
            value: id,
            label: `${docNo}, ${formatRupiah(totalCost)}`,
          })),
          required: true,
          ...(line.estimates.length === 0 && {
            helperText: 'Hitung biayanya dulu di halaman inquiry',
          }),
        },
      ];
    }
    return [
      {
        type: 'text',
        name: 'manualCost',
        label: 'Perkiraan biaya seluruh qty',
        value: saved && !saved.estimate ? formatDecimal(saved.cost) : '',
        maxLength: 20,
        required: true,
        inputMode: 'decimal',
        helperText: 'Rupiah, karena pekerjaan ini tidak punya recipe',
      },
      {
        type: 'text',
        name: 'costNote',
        label: 'Dasar biaya',
        value: saved?.costNote ?? '',
        maxLength: 500,
        required: true,
      },
    ];
  };

  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'paymentTermId',
          label: 'Termin pembayaran',
          value: quotation?.paymentTerm.id ?? inquiry.paymentTermId ?? '',
          options: paymentTerms,
          required: true,
        },
        {
          type: 'date',
          name: 'validUntil',
          label: 'Berlaku sampai',
          value: quotation?.validUntil ?? '',
          required: true,
        },
        ...(inquiry.projects.length > 0
          ? [
              {
                type: 'select' as const,
                name: 'additionalProjectId',
                label: 'Tambahan untuk proyek',
                value: quotation?.additionalProject?.id ?? '',
                options: [
                  { value: '', label: 'Bukan, ini pekerjaan baru' },
                  ...inquiry.projects.map(({ id, docNo, name }) => ({
                    value: id,
                    label: `${docNo} ${name}`,
                  })),
                ],
                helperText:
                  'Bila diterima customer, nilainya menambah nilai kontrak proyek itu. Terminnya harus sama dengan proyeknya.',
              },
            ]
          : []),
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: quotation?.notes ?? '',
          maxLength: 1000,
          wide: true,
        },
      ]}
      fixedLines="removable"
      lines={lines}
      lineFields={(line) =>
        line
          ? [
              { type: 'hidden', name: 'inquiryLineId', label: '', value: line.id },
              {
                type: 'fixed',
                name: 'description',
                label: `${formatDecimal(line.qty)} ${line.uom.code}`,
                value: line.description,
                wide: true,
              },
              ...costFields(line),
              {
                type: 'text',
                name: 'unitPrice',
                label: `Harga jual per ${line.uom.code}`,
                value: optionalDecimal(
                  quotation?.lines.find((row) => row.inquiryLineId === line.id)?.unitPrice,
                ),
                maxLength: 20,
                required: true,
                inputMode: 'decimal',
                helperText: 'Rupiah, tanpa PPN',
              },
            ]
          : []
      }
      save={save}
      nextPath={(data) => `${PATH}/${quotation?.id ?? (data as Created).id}`}
      cancelPath={quotation ? `${PATH}/${quotation.id}` : `/penjualan/inquiry/${inquiry.id}`}
    />
  );
}
