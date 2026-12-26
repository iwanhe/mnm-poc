'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { FormValues } from '@/lib/form-values';
import type { Created, IssueRequest } from './types';

interface Props {
  request?: IssueRequest;
  departments: Option[];
  warehouses: Option[];
}

/** Terisi otomatis bila hanya ada satu pilihan. */
const only = (options: Option[]) => (options.length === 1 ? options[0]!.value : '');

export function IssueRequestForm({ request, departments, warehouses }: Props) {
  const path = '/permintaan-barang';

  function save({ text, optional, idempotencyKey }: FormValues, lines: FormValues[]) {
    const body = {
      departmentId: text('departmentId'),
      warehouseId: text('warehouseId'),
      needDate: optional('needDate'),
      purpose: text('purpose'),
      lines: lines.map((line) => ({
        itemId: line.text('itemId'),
        qtyRequested: line.decimal('qtyRequested'),
        oldPartReturn: line.checked('oldPartReturn'),
        notes: line.optional('notes'),
      })),
    };
    return request
      ? outcomeOf(
          browserApi.PUT('/api/v1/issue-requests/{id}', {
            params: { path: { id: request.id } },
            body: { ...body, version: request.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/issue-requests', {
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
          value: request?.department.id ?? only(departments),
          options: departments,
          required: true,
          helperText: 'Biayanya dibebankan ke departemen ini',
        },
        {
          type: 'select',
          name: 'warehouseId',
          label: 'Gudang',
          value: request?.warehouse.id ?? only(warehouses),
          options: warehouses,
          required: true,
        },
        {
          type: 'date',
          name: 'needDate',
          label: 'Tanggal kebutuhan',
          value: request?.needDate ?? '',
        },
        {
          type: 'text',
          name: 'purpose',
          label: 'Keperluan',
          value: request?.purpose ?? '',
          maxLength: 500,
          required: true,
          wide: true,
        },
      ]}
      {...(request && { lines: request.lines })}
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
          name: 'qtyRequested',
          label: 'Qty',
          value: line ? formatDecimal(line.qtyRequested) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          helperText: 'Dalam satuan stok item',
        },
        { type: 'text', name: 'notes', label: 'Catatan', value: line?.notes ?? '', maxLength: 500 },
        {
          type: 'switch',
          name: 'oldPartReturn',
          label: 'Sparepart bekas dikembalikan',
          value: line?.oldPartReturn ?? false,
        },
      ]}
      save={save}
      nextPath={(data) => `${path}/${request?.id ?? (data as Created).id}`}
      cancelPath={request ? `${path}/${request.id}` : path}
    />
  );
}
