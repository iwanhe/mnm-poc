'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDate, formatDecimal } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { VendorPayment } from './types';

/** Faktur yang bisa dibayar. `limit` sisa yang belum dibayar atau diajukan. */
export interface PayableLine {
  invoiceId: string;
  label: string;
  dueDate: string;
  limit: string;
  amount: string;
}

interface Props {
  bankAccounts: Option[];
  payment?: VendorPayment;
  /** Membayar faktur satu vendor di satu BU. */
  invoices?: { vendorId: string; businessUnitId: string; lines: PayableLine[] };
  /** Uang muka. */
  advance?: { vendors: Option[]; businessUnits: Option[]; orders: Option[] };
  cancelPath: string;
}

export function PaymentForm({ bankAccounts, payment, invoices, advance, cancelPath }: Props) {
  const select = (name: string, label: string, options: Option[], value = '') => ({
    type: 'select' as const,
    name,
    label,
    value: value || onlyOption(options),
    options,
    required: true,
  });
  const amountField = (name: string, label: string, value: string, helperText?: string) => ({
    type: 'text' as const,
    name,
    label,
    value,
    maxLength: 24,
    required: true,
    inputMode: 'decimal' as const,
    ...(helperText && { helperText }),
  });
  const fields: FormField[] = [
    select('bankAccountId', 'Dibayar dari', bankAccounts, payment?.bankAccount.id),
    ...(advance
      ? [
          select('vendorId', 'Vendor', advance.vendors, payment?.vendor.id),
          select(
            'businessUnitId',
            'Business Unit',
            advance.businessUnits,
            payment?.businessUnit.id,
          ),
          amountField(
            'advanceAmount',
            'Uang muka (Rupiah)',
            payment ? formatDecimal(payment.amount) : '',
          ),
          {
            type: 'select' as const,
            name: 'orderId',
            label: 'Untuk PO',
            value: payment?.order?.id ?? '',
            options: [{ value: '', label: 'Tanpa PO' }, ...advance.orders],
            helperText: 'Jumlah uang mukanya tidak bisa melebihi nilai PO',
          },
        ]
      : []),
    {
      type: 'text',
      name: 'notes',
      label: 'Catatan',
      value: payment?.notes ?? '',
      maxLength: 500,
      wide: true,
    },
  ];
  return (
    <DocumentForm
      fields={fields}
      sections={
        invoices
          ? [
              lineSection<PayableLine>({
                name: 'invoices',
                title: 'Faktur yang dibayar',
                noun: 'Faktur',
                lines: invoices.lines,
                fixedLines: 'removable',
                lineFields: (line) => [
                  { type: 'hidden', name: 'invoiceId', label: '', value: line?.invoiceId ?? '' },
                  {
                    type: 'fixed',
                    name: 'label',
                    label: 'Faktur',
                    value: line?.label ?? '',
                    ...(line && { helperText: `Jatuh tempo ${formatDate(line.dueDate)}` }),
                    wide: true,
                  },
                  amountField(
                    'amount',
                    'Dibayar (Rupiah)',
                    formatDecimal(line?.amount ?? '0'),
                    `Paling banyak ${formatDecimal(line?.limit ?? '0')}`,
                  ),
                ],
              }),
            ]
          : []
      }
      save={async (values, _, sections) => {
        const { text, optional } = values;
        const body = {
          vendorId: invoices?.vendorId ?? text('vendorId'),
          businessUnitId: invoices?.businessUnitId ?? text('businessUnitId'),
          bankAccountId: text('bankAccountId'),
          invoices: (sections.invoices ?? []).map((line) => ({
            invoiceId: line.text('invoiceId'),
            amount: line.decimal('amount'),
          })),
          advanceAmount: advance ? values.decimal('advanceAmount') : null,
          orderId: advance ? optional('orderId') : null,
          notes: optional('notes'),
        };
        return payment
          ? outcomeOf(
              browserApi.PUT('/api/v1/vendor-payments/{id}', {
                params: { path: { id: payment.id } },
                body: { ...body, version: payment.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/vendor-payments', {
                params: { header: { 'Idempotency-Key': values.idempotencyKey } },
                body,
              }),
            );
      }}
      nextPath={(data) => `/utang/pembayaran/${payment?.id ?? (data as Created).id}`}
      cancelPath={cancelPath}
    />
  );
}
