'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { FormValues } from '@/lib/form-values';
import { formatDecimal } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { Job } from './types';

/** Baris Sales Order, baris quotation, atau lot rework asal Job. Kosong untuk kebutuhan sendiri dan trial. */
export interface JobOrigin {
  source: 'SALES_ORDER' | 'PROOF' | 'REWORK';
  lineId: string;
  businessUnitId: string;
  description: string;
  qty: string;
  dueDate: string;
  backPath: string;
}

interface Props {
  origin?: JobOrigin;
  job?: Job;
  locations: Option[];
}

const PATH = '/produksi/job';

export function JobForm({ origin, job, locations }: Props) {
  function save({ text, optional, decimal, idempotencyKey }: FormValues) {
    const body = {
      qty: decimal('qty'),
      dueDate: text('dueDate'),
      notes: optional('notes'),
    };
    return job
      ? outcomeOf(
          browserApi.PUT('/api/v1/jobs/{id}', {
            params: { path: { id: job.id } },
            body: { ...body, locationId: job.location.id, version: job.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/jobs', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              ...body,
              locationId: text('locationId'),
              source: origin?.source ?? (text('source') as 'INTERNAL' | 'TRIAL'),
              sourceLineId: origin?.lineId ?? null,
              itemId: optional('itemId'),
            },
          }),
        );
  }

  return (
    <DocumentForm
      fields={[
        ...(origin || job
          ? [
              {
                type: 'fixed' as const,
                name: 'item',
                label: 'Yang dibuat',
                value: origin?.description ?? `${job!.item.code} ${job!.item.name}`,
                wide: true,
              },
            ]
          : [
              {
                type: 'item' as const,
                name: 'itemId',
                label: 'Item yang dibuat',
                stockable: true,
                wide: true,
                helperText: 'Harus punya recipe yang berlaku',
              },
              {
                type: 'select' as const,
                name: 'source',
                label: 'Jenis',
                value: 'INTERNAL',
                options: [
                  { value: 'INTERNAL', label: 'Kebutuhan sendiri' },
                  { value: 'TRIAL', label: 'Trial' },
                ],
                required: true,
              },
            ]),
        {
          type: 'text',
          name: 'qty',
          label: 'Qty',
          value: formatQty(job?.qty ?? origin?.qty),
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'date',
          name: 'dueDate',
          label: 'Selesai sebelum',
          value: job?.dueDate ?? origin?.dueDate ?? '',
          required: true,
        },
        job
          ? {
              type: 'fixed',
              name: 'locationId',
              label: 'Lokasi produksi',
              value: job.location.name,
            }
          : {
              type: 'select',
              name: 'locationId',
              label: 'Lokasi produksi',
              value: onlyOption(locations),
              options: locations,
              required: true,
              helperText: 'Kode IO lokasi ini menjadi bagian nomor Job',
            },
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: job?.notes ?? '',
          maxLength: 1000,
          multiline: true,
          wide: true,
        },
      ]}
      fixedLines
      lines={[]}
      save={save}
      nextPath={(data) => `${PATH}/${job?.id ?? (data as Created).id}`}
      cancelPath={job ? `${PATH}/${job.id}` : (origin?.backPath ?? PATH)}
    />
  );
}

const formatQty = (qty: string | undefined) => (qty ? formatDecimal(qty) : '');
