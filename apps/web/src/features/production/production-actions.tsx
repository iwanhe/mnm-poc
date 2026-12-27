'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import type { Option } from '@/components/list-filter';
import { placeOf } from '@/features/stock/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, subtractDecimal } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { JobProduction } from './types';

/** Menerima hasil baik, serta menyelesaikan dan melanjutkan Job. */
export function ProductionActions(props: { production: JobProduction; places: Option[] }) {
  const { production, places } = props;
  const { job, item, version, commands, qtyGood, qtyReceived, lotControl, outputs } = production;
  const params = { path: { id: job.id } };
  const ready = subtractDecimal(qtyGood, qtyReceived);
  return (
    <>
      {commands.includes('receive') && Number(ready) > 0 && (
        <FormButton
          label="Terima hasil"
          variant="contained"
          title={`Terima hasil Job ${job.docNo}`}
          note={`${item.code} ${item.name}. Belum diterima: ${formatDecimal(ready)} ${item.uom}.`}
          fields={[
            {
              type: 'text',
              name: 'qty',
              label: `Qty (${item.uom})`,
              value: formatDecimal(ready),
              maxLength: 20,
              required: true,
              inputMode: 'decimal',
            },
            {
              type: 'select',
              name: 'place',
              label: 'Lokasi',
              value: onlyOption(places),
              options: places,
              required: true,
            },
            ...(lotControl
              ? [
                  {
                    type: 'text' as const,
                    name: 'lotNo',
                    label: 'Nomor lot',
                    value: `${job.docNo}-${outputs.length + 1}`,
                    maxLength: 50,
                    required: true,
                  },
                ]
              : []),
          ]}
          save={async ({ text, decimal }) => {
            const place = placeOf(text('place'));
            return outcomeOf(
              browserApi.POST('/api/v1/jobs/{id}/outputs', {
                params,
                body: {
                  version,
                  qty: decimal('qty'),
                  lotNo: lotControl ? text('lotNo') : null,
                  ...place,
                },
              }),
            );
          }}
        />
      )}
      <CommandButtons
        docNo={`Job ${job.docNo}`}
        commands={[
          ...(commands.includes('complete')
            ? [
                {
                  label: 'Selesaikan',
                  explanation: `Hasil yang masuk stok ${formatDecimal(qtyReceived)} dari rencana ${formatDecimal(production.qtyPlanned)} ${item.uom}. Setelah ini, material dan hasil tidak bisa dicatat lagi, dan sisa stok yang dipesan dilepas.`,
                  secondary: true,
                  send: () =>
                    outcomeOf(
                      browserApi.POST('/api/v1/jobs/{id}/complete', { params, body: { version } }),
                    ),
                },
              ]
            : []),
          ...(commands.includes('resume')
            ? [
                {
                  label: 'Lanjutkan',
                  explanation:
                    'Job kembali berjalan, dan material serta hasilnya bisa dicatat lagi.',
                  secondary: true,
                  send: () =>
                    outcomeOf(
                      browserApi.POST('/api/v1/jobs/{id}/resume', { params, body: { version } }),
                    ),
                },
              ]
            : []),
        ]}
      />
    </>
  );
}

export function CancelReportButton({ report }: { report: JobProduction['reports'][number] }) {
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan ${report.reportNo}`}
      size="small"
      title={`Batalkan ${report.reportNo}`}
      note="Biaya jam kerja dan waste di laporan ini dibalik."
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/production-reports/{id}/cancel', {
            params: { path: { id: report.id } },
            body: { version: report.version, reason: text('reason') },
          }),
        )
      }
    />
  );
}

export function CancelOutputButton(props: {
  production: JobProduction;
  output: JobProduction['outputs'][number];
}) {
  const { production, output } = props;
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan penerimaan ${output.txnNo}`}
      size="small"
      title={`Batalkan penerimaan ${output.txnNo}`}
      note="Barangnya harus masih ada di lokasi penerimaan."
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/jobs/{id}/outputs/cancel', {
            params: { path: { id: production.job.id } },
            body: {
              version: production.version,
              ledgerId: output.ledgerId,
              reason: text('reason'),
            },
          }),
        )
      }
    />
  );
}
