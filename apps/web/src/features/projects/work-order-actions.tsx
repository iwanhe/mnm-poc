'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { WorkOrder } from './types';

const decimalField = (name: string, label: string, value = '', helperText?: string) => ({
  type: 'text' as const,
  name,
  label,
  value,
  maxLength: 20,
  inputMode: 'decimal' as const,
  ...(helperText && { helperText }),
});
const reasonField = {
  type: 'text' as const,
  name: 'reason',
  label: 'Alasan',
  value: '',
  maxLength: 200,
  required: true,
};

export function WorkOrderActions({ order }: { order: WorkOrder }) {
  const params = { path: { id: order.id } };
  const { version, operations } = order;
  const body = { version };
  const commands = {
    cancel: {
      label: 'Batalkan',
      explanation: 'Rencana jamnya dilepas dari anggaran.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/work-orders/{id}/cancel', { params, body: { version, reason } }),
        ),
    },
    complete: {
      label: 'Selesaikan',
      explanation: 'Sisa rencana jamnya dilepas dari anggaran, dan biaya tidak bisa dicatat lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/work-orders/{id}/complete', { params, body })),
    },
    resume: {
      label: 'Lanjutkan',
      explanation: 'Work Order kembali berjalan, dan sisa rencana jamnya memegang anggaran lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/work-orders/{id}/resume', { params, body })),
    },
    release: {
      label: 'Rilis',
      explanation:
        'Rencana jamnya dinilai dengan tarif hari ini dan mengurangi anggaran yang tersedia. Setelah ini, material dan jam kerja bisa dicatat.',
      send: () => outcomeOf(browserApi.POST('/api/v1/work-orders/{id}/release', { params, body })),
    },
  };
  const choices = operations.map(({ id, name, workCenter }) => ({
    value: id,
    label: `${name} (${workCenter.name})`,
  }));
  return (
    <>
      <CommandButtons
        docNo={order.woNo}
        commands={(['cancel', 'complete', 'resume', 'release'] as const)
          .filter((name) => order.commands.includes(name))
          .map((name) => commands[name])}
      />
      {order.commands.includes('report') && (
        <FormButton
          label="Laporkan jam"
          variant="contained"
          title={`Jam kerja ${order.woNo}`}
          fields={[
            {
              type: 'select',
              name: 'operationId',
              label: 'Proses',
              value: onlyOption(choices),
              options: choices,
              required: true,
            },
            {
              type: 'date',
              name: 'reportDate',
              label: 'Tanggal',
              value: today(),
              required: true,
              max: today(),
            },
            decimalField('machineHours', 'Jam mesin'),
            decimalField('labourHours', 'Jam orang', '', 'Jumlah jam semua orang'),
            { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500 },
          ]}
          save={async ({ text, optional, optionalDecimal, idempotencyKey }) =>
            outcomeOf(
              browserApi.POST('/api/v1/work-orders/{id}/reports', {
                params: { ...params, header: { 'Idempotency-Key': idempotencyKey } },
                body: {
                  operationId: text('operationId'),
                  reportDate: text('reportDate'),
                  machineHours: optionalDecimal('machineHours') ?? '0',
                  labourHours: optionalDecimal('labourHours') ?? '0',
                  notes: optional('notes'),
                },
              }),
            )
          }
        />
      )}
    </>
  );
}

export function AddMaterialButton({ order }: { order: WorkOrder }) {
  return (
    <FormButton
      label="Tambah material"
      title="Tambah rencana material"
      note="Item yang sudah ada di rencana ditambah qty-nya."
      fields={[
        { type: 'item', name: 'itemId', label: 'Item', stockable: true },
        { ...decimalField('qty', 'Qty tambahan'), required: true },
      ]}
      save={async ({ text, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/work-orders/{id}/materials', {
            params: { path: { id: order.id } },
            body: { version: order.version, itemId: text('itemId'), qty: decimal('qty') },
          }),
        )
      }
    />
  );
}

export function ReturnMaterialButton(props: {
  order: WorkOrder;
  line: WorkOrder['issues'][number];
}) {
  const { order, line } = props;
  return (
    <FormButton
      label="Kembalikan"
      ariaLabel={`Kembalikan ${line.txnNo}`}
      size="small"
      title={`Kembalikan ${line.item.name}`}
      note="Barangnya kembali ke lokasi asalnya, dan biaya proyek berkurang."
      fields={[
        {
          ...decimalField('qty', `Qty (${line.item.uom})`, formatDecimal(line.qty)),
          required: true,
        },
        reasonField,
      ]}
      save={async ({ text, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/work-orders/{id}/return', {
            params: { path: { id: order.id } },
            body: {
              version: order.version,
              ledgerId: line.ledgerId,
              qty: decimal('qty'),
              reason: text('reason'),
            },
          }),
        )
      }
    />
  );
}

export function CancelWorkReportButton(props: {
  order: WorkOrder;
  report: WorkOrder['reports'][number];
}) {
  const { order, report } = props;
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan ${report.reportNo}`}
      size="small"
      title={`Batalkan ${report.reportNo}`}
      note="Biaya jam kerjanya dibalik."
      fields={[reasonField]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/work-orders/{id}/reports/cancel', {
            params: { path: { id: order.id } },
            body: { version: order.version, reportId: report.id, reason: text('reason') },
          }),
        )
      }
    />
  );
}
