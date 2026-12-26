'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { FormValues } from '@/lib/form-values';
import { sourceFields } from './source-line';
import type { OpenLine, Order } from './types';

interface Line {
  requisitionLineId: string;
  prNo: string;
  item: OpenLine['item'];
  qty: string;
  /** Null hanya untuk user yang tidak boleh melihat harga, dan mereka tidak bisa mengubah PO. */
  unitPrice: string | null;
}

interface Props {
  order?: Order;
  /** Baris PR yang dipilih, untuk PO baru. */
  source?: OpenLine[];
  vendors: Option[];
  paymentTerms: Option[];
}

export function OrderForm({ order, source = [], vendors, paymentTerms }: Props) {
  const lines: Line[] = order
    ? order.lines.map((line) => ({ ...line, prNo: line.requisition.docNo }))
    : source.map((line) => ({
        ...line,
        requisitionLineId: line.id,
        qty: line.qtyOpen,
        unitPrice: line.estPrice,
      }));
  // Vendor hasil RFQ atau yang pernah disetujui tidak bisa diganti.
  const vendorFixed = order && (order.rfq !== null || order.revision > 0);

  function save({ text, optional, idempotencyKey }: FormValues, values: FormValues[]) {
    const body = {
      vendorId: text('vendorId'),
      paymentTermId: text('paymentTermId'),
      expectedDate: text('expectedDate'),
      vendorReason: optional('vendorReason'),
      notes: optional('notes'),
      lines: values.map((value) => ({
        requisitionLineId: value.text('requisitionLineId'),
        qty: value.decimal('qty'),
        unitPrice: value.decimal('unitPrice'),
      })),
    };
    return order
      ? outcomeOf(
          browserApi.PUT('/api/v1/purchase-orders/{id}', {
            params: { path: { id: order.id } },
            body: { ...body, version: order.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/purchase-orders', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body,
          }),
        );
  }

  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'vendorId',
          label: 'Vendor',
          value: order?.vendor.id ?? '',
          options:
            order && vendorFixed ? [{ value: order.vendor.id, label: order.vendor.name }] : vendors,
          required: true,
        },
        {
          type: 'select',
          name: 'paymentTermId',
          label: 'Termin pembayaran',
          value: order?.paymentTerm.id ?? '',
          options: paymentTerms,
          required: true,
        },
        {
          type: 'date',
          name: 'expectedDate',
          label: 'Perkiraan tiba',
          value: order?.expectedDate ?? source[0]?.needDate ?? '',
          required: true,
        },
        ...(order?.rfq
          ? []
          : [
              {
                type: 'text',
                name: 'vendorReason',
                label: 'Alasan memilih vendor',
                value: order?.vendorReason ?? '',
                maxLength: 500,
                required: true,
                wide: true,
                helperText: 'Wajib karena PO ini tanpa RFQ',
              } as const,
            ]),
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan untuk vendor',
          value: order?.notes ?? '',
          maxLength: 500,
          wide: true,
        },
      ]}
      fixedLines="removable"
      lines={lines}
      lineFields={(line) =>
        line
          ? [
              ...sourceFields(line.requisitionLineId, [
                line.prNo,
                `${line.item.code} ${line.item.name}`,
              ]),
              {
                type: 'text',
                name: 'qty',
                label: `Qty (${line.item.uom})`,
                value: formatDecimal(line.qty),
                maxLength: 20,
                required: true,
                inputMode: 'decimal',
              },
              {
                type: 'text',
                name: 'unitPrice',
                label: 'Harga satuan',
                value: formatDecimal(line.unitPrice ?? ''),
                maxLength: 20,
                required: true,
                inputMode: 'decimal',
                helperText: 'Rupiah, tanpa PPN dan ongkos kirim',
              },
            ]
          : []
      }
      save={save}
      nextPath={(data) => `/pembelian/po/${order?.id ?? (data as Created).id}`}
      cancelPath={order ? `/pembelian/po/${order.id}` : '/pembelian/kebutuhan'}
    />
  );
}
