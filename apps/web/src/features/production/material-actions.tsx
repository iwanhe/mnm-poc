'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import { placeOf } from '@/features/stock/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { JobMaterials } from './types';

type Held = JobMaterials['held'][number];
type Issue = JobMaterials['issues'][number];

interface Target {
  jobId: string;
  version: number;
}

const all = (rows: Held[]) => rows.map(({ balanceId, qty }) => ({ balanceId, qty }));

const nameOf = ({ item, lotNo }: Pick<Held, 'item' | 'lotNo'>) =>
  `${item.code} ${item.name}${lotNo ? `, lot ${lotNo}` : ''}`;

const qtyField = (qty: string, uom: string): FormField => ({
  type: 'text',
  name: 'qty',
  label: `Qty (${uom})`,
  value: formatDecimal(qty),
  maxLength: 20,
  required: true,
  inputMode: 'decimal',
});

/** Tombol untuk semua material sekaligus. */
export function MaterialActions(props: Target & { jobNo: string; materials: JobMaterials }) {
  const { jobId, jobNo, version, materials } = props;
  const params = { path: { id: jobId } };
  const { commands, needs, held } = materials;
  const stored = held.filter(({ staged }) => !staged);
  const staged = held.filter((row) => row.staged);
  const short = needs.some(({ qtyShort }) => Number(qtyShort) > 0);
  return (
    <CommandButtons
      docNo={`untuk Job ${jobNo}`}
      commands={[
        ...(commands.includes('reserve') && short
          ? [
              {
                label: 'Pesan stok',
                explanation:
                  'Stok bebas yang lolos QC dipesan untuk semua kekurangan, dari lot yang paling lama.',
                send: () =>
                  outcomeOf(
                    browserApi.POST('/api/v1/jobs/{id}/materials/reserve', {
                      params,
                      body: { version },
                    }),
                  ),
              },
            ]
          : []),
        ...(commands.includes('stage') && stored.length > 0
          ? [
              {
                label: 'Pindahkan semua ke staging',
                explanation: 'Semua stok gudang yang dipesan dipindah ke lokasi produksi.',
                send: () =>
                  outcomeOf(
                    browserApi.POST('/api/v1/jobs/{id}/materials/stage', {
                      params,
                      body: { version, lines: all(stored), toLocationId: null },
                    }),
                  ),
              },
            ]
          : []),
        ...(commands.includes('issue') && staged.length > 0
          ? [
              {
                label: 'Pakai semua di staging',
                explanation: 'Semua material di staging dicatat terpakai untuk Job ini.',
                send: () =>
                  outcomeOf(
                    browserApi.POST('/api/v1/jobs/{id}/materials/issue', {
                      params,
                      body: { version, lines: all(staged) },
                    }),
                  ),
              },
            ]
          : []),
      ]}
    />
  );
}

/** Tombol untuk satu stok yang dipesan, dengan qty yang bisa dikurangi. */
export function HeldActions(
  props: Target & {
    row: Held;
    commands: JobMaterials['commands'];
    storage: Option[];
    vendors: Option[];
  },
) {
  const { jobId, version, row, commands, storage, vendors } = props;
  const params = { path: { id: jobId } };
  const note = nameOf(row);
  const common = { note, size: 'small' as const, fields: [qtyField(row.qty, row.item.uom)] };
  const label = (text: string) => ({ label: text, title: text, ariaLabel: `${text} ${note}` });

  if (!row.staged) {
    return (
      <>
        {commands.includes('reserve') && (
          <FormButton
            {...common}
            {...label('Lepas')}
            save={async ({ decimal }) =>
              outcomeOf(
                browserApi.POST('/api/v1/jobs/{id}/materials/release', {
                  params,
                  body: { version, lines: [{ balanceId: row.balanceId, qty: decimal('qty') }] },
                }),
              )
            }
          />
        )}
        {commands.includes('stage') && (
          <FormButton
            {...common}
            {...label('Keluarkan')}
            fields={[
              ...common.fields,
              {
                type: 'select',
                name: 'place',
                label: 'Tujuan',
                value: '',
                options: [{ value: '', label: 'Staging Job' }, ...vendors],
              },
            ]}
            save={async ({ optional, decimal }) =>
              outcomeOf(
                browserApi.POST('/api/v1/jobs/{id}/materials/stage', {
                  params,
                  body: {
                    version,
                    lines: [{ balanceId: row.balanceId, qty: decimal('qty') }],
                    toLocationId: optional('place'),
                  },
                }),
              )
            }
          />
        )}
      </>
    );
  }
  return (
    <>
      {commands.includes('stage') && (
        <FormButton
          {...common}
          {...label('Ke gudang')}
          fields={[
            ...common.fields,
            {
              type: 'select',
              name: 'place',
              label: 'Lokasi',
              value: '',
              options: storage,
              required: true,
            },
          ]}
          save={async ({ text, decimal }) => {
            const { locationId, binId } = placeOf(text('place'));
            return outcomeOf(
              browserApi.POST('/api/v1/jobs/{id}/materials/unstage', {
                params,
                body: {
                  version,
                  lines: [{ balanceId: row.balanceId, qty: decimal('qty') }],
                  toLocationId: locationId,
                  toBinId: binId,
                },
              }),
            );
          }}
        />
      )}
      {commands.includes('issue') && (
        <FormButton
          {...common}
          {...label('Pakai')}
          save={async ({ decimal }) =>
            outcomeOf(
              browserApi.POST('/api/v1/jobs/{id}/materials/issue', {
                params,
                body: { version, lines: [{ balanceId: row.balanceId, qty: decimal('qty') }] },
              }),
            )
          }
        />
      )}
    </>
  );
}

export function ReturnIssueButton({ jobId, version, issue }: Target & { issue: Issue }) {
  return (
    <FormButton
      label="Kembalikan"
      ariaLabel={`Kembalikan ${nameOf(issue)}`}
      size="small"
      title="Kembalikan ke staging"
      note={`${nameOf(issue)}. Material yang tidak terpakai kembali ke staging dengan nilai saat dipakai.`}
      fields={[qtyField(issue.qtyLeft, issue.item.uom)]}
      save={async ({ decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/jobs/{id}/materials/return', {
            params: { path: { id: jobId } },
            body: { version, ledgerId: issue.ledgerId, qty: decimal('qty') },
          }),
        )
      }
    />
  );
}

export function AddMaterialButton({ jobId }: { jobId: string }) {
  return (
    <FormButton
      label="Tambah di luar recipe"
      variant="outlined"
      title="Minta tambahan material"
      note="Kertas disetujui Direktur, material lain disetujui Manajer Produksi. Kebutuhan Job bertambah setelah disetujui."
      fields={[
        { type: 'item', name: 'itemId', label: 'Item', stockable: true },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty',
          value: '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          helperText: 'Dalam satuan stok item',
        },
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 500,
          required: true,
        },
      ]}
      save={async ({ text, decimal, idempotencyKey }) =>
        outcomeOf(
          browserApi.POST('/api/v1/jobs/{id}/additions', {
            params: { path: { id: jobId }, header: { 'Idempotency-Key': idempotencyKey } },
            body: { itemId: text('itemId'), qty: decimal('qty'), reason: text('reason') },
          }),
        )
      }
    />
  );
}

export function WithdrawAdditionButton({ id, additionNo }: { id: string; additionNo: string }) {
  return (
    <CommandButtons
      docNo={additionNo}
      commands={[
        {
          label: 'Tarik',
          explanation: 'Permintaan ini tidak jadi diajukan.',
          secondary: true,
          send: () =>
            outcomeOf(
              browserApi.POST('/api/v1/material-additions/{id}/withdraw', {
                params: { path: { id } },
              }),
            ),
        },
      ]}
    />
  );
}
