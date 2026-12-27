'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDate, formatDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { CustomerReceipt, ReceivableInvoice } from './types';

interface Props {
  invoices: ReceivableInvoice[];
  /** PPh yang dipotong customer. */
  withheldRates: Option[];
  bankAccounts?: Option[];
  /** Penerimaan yang sisanya dialokasikan. Tanpa ini berarti penerimaan baru. */
  receipt?: CustomerReceipt;
  /** Penerimaan tanpa faktur. */
  advance?: { customers: Option[]; businessUnits: Option[] };
  cancelPath: string;
}

export function ReceiptForm(props: Props) {
  const { invoices, withheldRates, bankAccounts = [], receipt, advance, cancelPath } = props;
  const select = (name: string, label: string, options: Option[]): FormField => ({
    type: 'select',
    name,
    label,
    value: onlyOption(options),
    options,
    required: true,
  });
  const fields: FormField[] = receipt
    ? [
        {
          type: 'date',
          name: 'date',
          label: 'Tanggal alokasi',
          value: today(),
          required: true,
          min: receipt.receiptDate,
          max: today(),
          helperText: `Sisa yang bisa dialokasikan ${formatDecimal(receipt.remaining)}`,
        },
      ]
    : [
        select('bankAccountId', 'Masuk ke', bankAccounts),
        ...(advance
          ? [
              select('customerId', 'Customer', advance.customers),
              select('businessUnitId', 'Business Unit', advance.businessUnits),
            ]
          : []),
        {
          type: 'date',
          name: 'date',
          label: 'Tanggal terima',
          value: today(),
          required: true,
          max: today(),
        },
        {
          type: 'text',
          name: 'reference',
          label: 'Nomor transfer atau bukti',
          value: '',
          maxLength: 100,
          required: true,
        },
        {
          type: 'text',
          name: 'receiptAmount',
          label: 'Uang yang diterima (Rupiah)',
          value: advance
            ? ''
            : formatDecimal(
                invoices.reduce((sum, row) => sum + Number(row.outstanding), 0).toFixed(2),
              ),
          maxLength: 24,
          required: true,
          inputMode: 'decimal',
          helperText: 'Yang belum dialokasikan menjadi uang muka customer',
        },
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500, wide: true },
      ];
  return (
    <DocumentForm
      fields={fields}
      sections={
        advance
          ? []
          : [
              lineSection<ReceivableInvoice>({
                name: 'allocations',
                title: 'Untuk faktur',
                noun: 'Faktur',
                lines: invoices,
                fixedLines: 'removable',
                lineFields: (invoice) => invoiceFields(invoice, withheldRates, receipt),
              }),
            ]
      }
      save={(values, _, sections) => {
        const { text, optional } = values;
        const allocations = (sections.allocations ?? []).map((line) => ({
          invoiceId: line.text('invoiceId'),
          amount: line.decimal('amount'),
          withheldRateId: line.optional('withheldRateId'),
          withheldAmount: line.text('withheldAmount') ? line.decimal('withheldAmount') : '0',
          withheldNo: line.optional('withheldNo'),
        }));
        if (receipt) {
          return outcomeOf(
            browserApi.POST('/api/v1/customer-receipts/{id}/allocations', {
              params: { path: { id: receipt.id } },
              body: { version: receipt.version, allocationDate: text('date'), allocations },
            }),
          );
        }
        const [first] = invoices;
        return outcomeOf(
          browserApi.POST('/api/v1/customer-receipts', {
            params: { header: { 'Idempotency-Key': values.idempotencyKey } },
            body: {
              customerId: first?.customer.id ?? text('customerId'),
              businessUnitId: first?.businessUnit.id ?? text('businessUnitId'),
              bankAccountId: text('bankAccountId'),
              receiptDate: text('date'),
              reference: text('reference'),
              amount: values.decimal('receiptAmount'),
              notes: optional('notes'),
              allocations,
            },
          }),
        );
      }}
      nextPath={(data) => `/piutang/penerimaan/${receipt?.id ?? (data as Created).id}`}
      cancelPath={cancelPath}
    />
  );
}

function invoiceFields(
  invoice: ReceivableInvoice | undefined,
  withheldRates: Option[],
  receipt: CustomerReceipt | undefined,
): FormField[] {
  const { id = '', invoiceNo = '', outstanding = '0', dueDate } = invoice ?? {};
  const suggested = Math.min(Number(outstanding), Number(receipt?.remaining ?? outstanding));
  return [
    { type: 'hidden', name: 'invoiceId', label: '', value: id },
    {
      type: 'fixed',
      name: 'invoiceNo',
      label: 'Faktur',
      value: invoiceNo,
      ...(dueDate && { helperText: `Jatuh tempo ${formatDate(dueDate)}` }),
      wide: true,
    },
    {
      type: 'text',
      name: 'amount',
      label: 'Dilunasi (Rupiah)',
      value: formatDecimal(suggested.toFixed(2)),
      maxLength: 24,
      required: true,
      inputMode: 'decimal',
      helperText: `Sisa piutang ${formatDecimal(outstanding)}`,
    },
    {
      type: 'select',
      name: 'withheldRateId',
      label: 'PPh yang dipotong customer',
      value: '',
      options: [{ value: '', label: 'Tidak ada' }, ...withheldRates],
    },
    {
      type: 'text',
      name: 'withheldAmount',
      label: 'Nilai PPh',
      value: '',
      maxLength: 24,
      inputMode: 'decimal',
    },
    { type: 'text', name: 'withheldNo', label: 'Nomor bukti potong', value: '', maxLength: 50 },
  ];
}
