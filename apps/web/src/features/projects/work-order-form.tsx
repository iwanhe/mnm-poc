'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { optionsOf } from '@/features/master-data/types';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import { WORK_ORDER_TYPES, type WorkOrder, type WorkOrderType } from './types';

interface Props {
  order?: WorkOrder;
  /** Pekerjaan yang bisa dipilih untuk Work Order baru. */
  works: Option[];
  workCenters: Option[];
}

export function WorkOrderForm({ order, works, workCenters }: Props) {
  const number = (name: string, label: string, value?: string) => ({
    type: 'text' as const,
    name,
    label,
    value: value ? formatDecimal(value) : '',
    maxLength: 20,
    inputMode: 'decimal' as const,
  });
  return (
    <DocumentForm
      fields={[
        ...(order
          ? []
          : [
              {
                type: 'select' as const,
                name: 'wbsId',
                label: 'Pekerjaan',
                value: onlyOption(works),
                options: works,
                required: true,
              },
            ]),
        {
          type: 'select',
          name: 'type',
          label: 'Jenis',
          value: order?.type ?? 'FABRICATION',
          options: optionsOf(WORK_ORDER_TYPES),
          required: true,
        },
        {
          type: 'date',
          name: 'startDate',
          label: 'Mulai',
          value: order?.startDate ?? today(),
          required: true,
        },
        {
          type: 'date',
          name: 'endDate',
          label: 'Selesai',
          value: order?.endDate ?? '',
          required: true,
        },
        {
          type: 'text',
          name: 'description',
          label: 'Uraian',
          value: order?.description ?? '',
          maxLength: 500,
          required: true,
          wide: true,
        },
      ]}
      sections={[
        lineSection<WorkOrder['operations'][number]>({
          name: 'operations',
          title: 'Proses dan rencana jam',
          noun: 'Proses',
          optional: true,
          lines: order?.operations,
          lineFields: (line) => [
            {
              type: 'text',
              name: 'name',
              label: 'Nama proses',
              value: line?.name ?? '',
              maxLength: 100,
              required: true,
            },
            {
              type: 'select',
              name: 'workCenterId',
              label: 'Mesin',
              value: line?.workCenter.id ?? onlyOption(workCenters),
              options: workCenters,
              required: true,
            },
            number('machineHours', 'Jam mesin', line?.plannedMachineHours),
            number('labourHours', 'Jam orang', line?.plannedLabourHours),
          ],
        }),
        lineSection<WorkOrder['materials'][number]>({
          name: 'materials',
          title: 'Material',
          noun: 'Material',
          optional: true,
          lines: order?.materials,
          lineFields: (line) => [
            {
              type: 'item',
              name: 'itemId',
              label: 'Item',
              stockable: true,
              wide: true,
              ...(line && { value: line.item }),
            },
            {
              ...number('qty', 'Qty', line?.qtyPlanned),
              required: true,
              helperText: 'Dalam satuan stok item',
            },
          ],
        }),
      ]}
      save={async ({ text, idempotencyKey }, _, { operations = [], materials = [] }) => {
        const body = {
          type: text('type') as WorkOrderType,
          description: text('description'),
          startDate: text('startDate'),
          endDate: text('endDate'),
          operations: operations.map((line) => ({
            name: line.text('name'),
            workCenterId: line.text('workCenterId'),
            machineHours: line.optionalDecimal('machineHours') ?? '0',
            labourHours: line.optionalDecimal('labourHours') ?? '0',
          })),
          materials: materials.map((line) => ({
            itemId: line.text('itemId'),
            qty: line.decimal('qty'),
          })),
        };
        return order
          ? outcomeOf(
              browserApi.PUT('/api/v1/work-orders/{id}', {
                params: { path: { id: order.id } },
                body: { ...body, version: order.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/work-orders', {
                params: { header: { 'Idempotency-Key': idempotencyKey } },
                body: { ...body, wbsId: text('wbsId') },
              }),
            );
      }}
      nextPath={(data) => `/proyek/work-order/${order?.id ?? (data as Created).id}`}
      cancelPath={order ? `/proyek/work-order/${order.id}` : '/proyek/work-order'}
    />
  );
}
