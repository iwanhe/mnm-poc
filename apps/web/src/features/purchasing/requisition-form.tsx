'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { FormValues } from '@/lib/form-values';
import { onlyOption } from '@/lib/options';
import type { Requisition } from './types';

interface Props {
  requisition?: Requisition;
  departments: Option[];
  warehouses: Option[];
}

export function RequisitionForm({ requisition, departments, warehouses }: Props) {
  const path = '/pembelian/pr';

  function save({ text, idempotencyKey }: FormValues, lines: FormValues[]) {
    const body = {
      departmentId: text('departmentId'),
      warehouseId: text('warehouseId'),
      needDate: text('needDate'),
      purpose: text('purpose'),
      lines: lines.map((line) => ({
        itemId: line.text('itemId'),
        qty: line.decimal('qty'),
        estPrice: line.decimal('estPrice'),
        notes: line.optional('notes'),
      })),
    };
    return requisition
      ? outcomeOf(
          browserApi.PUT('/api/v1/purchase-requisitions/{id}', {
            params: { path: { id: requisition.id } },
            body: { ...body, version: requisition.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/purchase-requisitions', {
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
          name: 'departmentId',
          label: 'Departemen',
          value: requisition?.department.id ?? onlyOption(departments),
          options: departments,
          required: true,
        },
        {
          type: 'select',
          name: 'warehouseId',
          label: 'Gudang penerima',
          value: requisition?.warehouse.id ?? onlyOption(warehouses),
          options: warehouses,
          required: true,
        },
        {
          type: 'date',
          name: 'needDate',
          label: 'Tanggal kebutuhan',
          value: requisition?.needDate ?? '',
          required: true,
        },
        {
          type: 'text',
          name: 'purpose',
          label: 'Keperluan',
          value: requisition?.purpose ?? '',
          maxLength: 500,
          required: true,
          wide: true,
        },
      ]}
      {...(requisition && { lines: requisition.lines })}
      lineFields={(line) => [
        {
          type: 'item',
          name: 'itemId',
          label: 'Item',
          stockable: true,
          wide: true,
          ...(line && { value: line.item }),
        },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty',
          value: line ? formatDecimal(line.qty) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          helperText: 'Dalam satuan stok item',
        },
        {
          type: 'text',
          name: 'estPrice',
          label: 'Perkiraan harga satuan',
          value: line ? formatDecimal(line.estPrice) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          helperText: 'Rupiah, tanpa PPN dan ongkos kirim',
        },
        { type: 'text', name: 'notes', label: 'Catatan', value: line?.notes ?? '', maxLength: 500 },
      ]}
      save={save}
      nextPath={(data) => `${path}/${requisition?.id ?? (data as Created).id}`}
      cancelPath={requisition ? `${path}/${requisition.id}` : path}
    />
  );
}
