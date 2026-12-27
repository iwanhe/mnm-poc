'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { SaveInvoice, VendorInvoice } from './types';

export interface InvoiceOptions {
  paymentTerms: Option[];
  vatRates: Option[];
  withholdingRates: Option[];
}

/** Penerimaan yang difaktur. `openQty` yang diterima dan belum difaktur. */
export interface ReceiptLine {
  receiptId: string;
  label: string;
  source: string;
  uom: string;
  openQty: string;
  orderPrice: string;
  qty: string;
  unitPrice: string;
}

interface Props {
  options: InvoiceOptions;
  invoice?: VendorInvoice;
  /** Faktur atas penerimaan, dengan vendor dan BU yang sudah pasti. */
  receipts?: { vendorId: string; businessUnitId: string; lines: ReceiptLine[] };
  /** Faktur biaya umum. */
  general?: {
    vendors: Option[];
    businessUnits: Option[];
    accounts: Option[];
    departments: Option[];
  };
  cancelPath: string;
}

export function InvoiceForm({ options, invoice, receipts, general, cancelPath }: Props) {
  const select = (name: string, label: string, choices: Option[], value = '') => ({
    type: 'select' as const,
    name,
    label,
    value: value || onlyOption(choices),
    options: choices,
    required: true,
  });
  const optional = (name: string, label: string, choices: Option[], value = '') => ({
    type: 'select' as const,
    name,
    label,
    value,
    options: [{ value: '', label: 'Tidak ada' }, ...choices],
  });
  const number = (name: string, label: string, value: string, helperText?: string) => ({
    type: 'text' as const,
    name,
    label,
    value,
    maxLength: 24,
    inputMode: 'decimal' as const,
    ...(helperText && { helperText }),
  });
  const fields: FormField[] = [
    ...(general
      ? [
          select('vendorId', 'Vendor', general.vendors, invoice?.vendor.id),
          select(
            'businessUnitId',
            'Business Unit',
            general.businessUnits,
            invoice?.businessUnit.id,
          ),
        ]
      : []),
    {
      type: 'text',
      name: 'vendorInvoiceNo',
      label: 'Nomor faktur vendor',
      value: invoice?.vendorInvoiceNo ?? '',
      maxLength: 50,
      required: true,
    },
    {
      type: 'date',
      name: 'invoiceDate',
      label: 'Tanggal faktur',
      value: invoice?.invoiceDate ?? today(),
      required: true,
      max: today(),
    },
    {
      type: 'date',
      name: 'postingDate',
      label: 'Tanggal buku',
      value: invoice?.postingDate ?? today(),
      required: true,
      max: today(),
    },
    select('paymentTermId', 'Termin pembayaran', options.paymentTerms, invoice?.paymentTerm.id),
    optional('vatRateId', 'PPN', options.vatRates, invoice?.vat?.rate.id),
    number(
      'vatAmount',
      'Nilai PPN di faktur',
      invoice?.vat ? formatDecimal(invoice.vat.amount) : '',
      'Kosongkan untuk dihitung dari tarifnya',
    ),
    optional(
      'withholdingRateId',
      'PPh yang dipotong',
      options.withholdingRates,
      invoice?.withholding?.rate.id,
    ),
    number(
      'withholdingAmount',
      'Nilai PPh',
      invoice?.withholding ? formatDecimal(invoice.withholding.amount) : '',
      'Dari nilai jasa. Kosongkan untuk dihitung',
    ),
    {
      type: 'text',
      name: 'notes',
      label: 'Catatan',
      value: invoice?.notes ?? '',
      maxLength: 500,
      wide: true,
    },
  ];
  return (
    <DocumentForm
      fields={fields}
      sections={[
        receipts
          ? lineSection<ReceiptLine>({
              name: 'receipts',
              title: 'Penerimaan yang difaktur',
              noun: 'Penerimaan',
              lines: receipts.lines,
              fixedLines: 'removable',
              lineFields: (line) => [
                { type: 'hidden', name: 'receiptId', label: '', value: line?.receiptId ?? '' },
                {
                  type: 'fixed',
                  name: 'item',
                  label: 'Barang atau jasa',
                  value: line?.label ?? '',
                  helperText: line?.source ?? '',
                  wide: true,
                },
                {
                  ...number(
                    'qty',
                    `Qty di faktur (${line?.uom ?? ''})`,
                    formatDecimal(line?.qty ?? '0'),
                    `Belum difaktur ${formatDecimal(line?.openQty ?? '0')}`,
                  ),
                  required: true,
                },
                {
                  ...number(
                    'unitPrice',
                    'Harga satuan di faktur',
                    formatDecimal(line?.unitPrice ?? '0'),
                    `Harga PO ${formatDecimal(line?.orderPrice ?? '0')}`,
                  ),
                  required: true,
                },
              ],
            })
          : lineSection<VendorInvoice['lines'][number]>({
              name: 'expenses',
              title: 'Biaya',
              noun: 'Biaya',
              lines: invoice?.lines,
              lineFields: (line) => [
                select('accountId', 'Akun beban', general!.accounts, line?.account?.id),
                optional('departmentId', 'Departemen', general!.departments, line?.department?.id),
                {
                  type: 'text',
                  name: 'description',
                  label: 'Uraian',
                  value: line?.description ?? '',
                  maxLength: 200,
                  required: true,
                },
                { ...number('qty', 'Qty', formatDecimal(line?.qty ?? '1')), required: true },
                {
                  ...number('unitPrice', 'Harga satuan', line ? formatDecimal(line.unitPrice) : ''),
                  required: true,
                },
              ],
            }),
      ]}
      save={async (values, _, sections) => {
        const { text, optional: maybe, optionalDecimal } = values;
        const body: SaveInvoice = {
          vendorId: receipts?.vendorId ?? text('vendorId'),
          businessUnitId: receipts?.businessUnitId ?? text('businessUnitId'),
          vendorInvoiceNo: text('vendorInvoiceNo'),
          invoiceDate: text('invoiceDate'),
          postingDate: text('postingDate'),
          paymentTermId: text('paymentTermId'),
          vatRateId: maybe('vatRateId'),
          vatAmount: optionalDecimal('vatAmount'),
          withholdingRateId: maybe('withholdingRateId'),
          withholdingAmount: optionalDecimal('withholdingAmount'),
          notes: maybe('notes'),
          receipts: (sections.receipts ?? []).map((line) => ({
            receiptId: line.text('receiptId'),
            qty: line.decimal('qty'),
            unitPrice: line.decimal('unitPrice'),
          })),
          expenses: (sections.expenses ?? []).map((line) => ({
            accountId: line.text('accountId'),
            departmentId: line.optional('departmentId'),
            description: line.text('description'),
            qty: line.decimal('qty'),
            unitPrice: line.decimal('unitPrice'),
          })),
        };
        return invoice
          ? outcomeOf(
              browserApi.PUT('/api/v1/vendor-invoices/{id}', {
                params: { path: { id: invoice.id } },
                body: { ...body, version: invoice.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/vendor-invoices', {
                params: { header: { 'Idempotency-Key': values.idempotencyKey } },
                body,
              }),
            );
      }}
      nextPath={(data) => `/utang/faktur/${invoice?.id ?? (data as Created).id}`}
      cancelPath={cancelPath}
    />
  );
}
