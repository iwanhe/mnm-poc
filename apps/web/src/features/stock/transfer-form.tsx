'use client';

import type { components } from '@mbms/api-client';
import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { FormValues } from '@/lib/form-values';
import { TRANSFER_TYPES, type TransferDetail, type TransferType } from './transfer-types';
import { placeOf } from './types';

type Created = components['schemas']['CreatedDocumentDto'];

interface Props {
  transfer?: TransferDetail;
  /** Nilainya `lokasi/bin`. */
  destinations: Option[];
}

export function TransferForm({ transfer, destinations }: Props) {
  const path = transfer ? `/stok/transfer/${transfer.id}` : '/stok/transfer';

  function save({ text, optional, idempotencyKey }: FormValues, lines: FormValues[]) {
    const to = placeOf(text('toLocationId'));
    const body = {
      type: text('type') as TransferType,
      toLocationId: to.locationId,
      toBinId: to.binId,
      needDate: optional('needDate'),
      notes: optional('notes'),
      lines: lines.map((line) => ({
        balanceId: line.text('balanceId'),
        qty: line.decimal('qty'),
      })),
    };
    return transfer
      ? outcomeOf(
          browserApi.PUT('/api/v1/stock-transfers/{id}', {
            params: { path: { id: transfer.id } },
            body: { ...body, version: transfer.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/stock-transfers', {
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
          name: 'type',
          label: 'Jenis',
          value: transfer?.type ?? 'INTERNAL',
          options: optionsOf(TRANSFER_TYPES),
          required: true,
        },
        {
          type: 'select',
          name: 'toLocationId',
          label: 'Tujuan',
          value: transfer ? `${transfer.to.id}/${transfer.toBin?.id ?? ''}` : '',
          options: destinations,
          required: true,
        },
        {
          type: 'date',
          name: 'needDate',
          label: 'Tanggal kebutuhan',
          value: transfer?.needDate ?? '',
          helperText: 'Wajib untuk transfer ke produksi',
        },
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: transfer?.notes ?? '',
          maxLength: 500,
        },
      ]}
      lines={transfer?.lines}
      lineFields={(line) => [
        {
          type: 'balance',
          name: 'balanceId',
          label: 'Stok asal',
          wide: true,
          helperText: 'Cari item atau lot. Semua baris harus dari lokasi yang sama',
          ...(line && { value: line.balance }),
        },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty',
          value: line ? formatDecimal(line.qty) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
      ]}
      save={save}
      nextPath={(data) => (transfer ? path : `/stok/transfer/${(data as Created).id}`)}
      cancelPath={path}
    />
  );
}
