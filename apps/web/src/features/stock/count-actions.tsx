'use client';

import { useRouter } from 'next/navigation';
import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { StockCount } from './count-types';

export function CountActions({ count }: { count: StockCount }) {
  const params = { path: { id: count.id } };
  const body = { version: count.version };
  const commands = {
    cancel: {
      label: 'Batalkan',
      explanation: 'Hasil hitungnya tidak dipakai, dan stoknya bisa bergerak lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/stock-counts/{id}/cancel', { params, body })),
    },
    withdraw: {
      label: 'Tarik',
      explanation: 'Opname kembali ke tahap hitung. Stoknya tetap dibekukan.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/stock-counts/{id}/withdraw', { params })),
    },
    snapshot: {
      label: 'Ambil snapshot',
      explanation:
        'Saldo sistem disalin sekarang. Stok di lokasi ini tidak bisa bergerak sampai opname selesai.',
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/stock-counts/{id}/snapshot', { params, body })),
    },
    submit: {
      label: 'Ajukan',
      explanation:
        'Hasil hitung dikirim ke Finance. Begitu disetujui, selisihnya langsung dicatat.',
      send: () => outcomeOf(browserApi.POST('/api/v1/stock-counts/{id}/submit', { params, body })),
    },
  };
  return (
    <CommandButtons
      docNo={count.countNo}
      commands={(['cancel', 'withdraw', 'snapshot', 'submit'] as const)
        .filter((name) => count.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}

export function PlanCountButton(props: { warehouses: Option[]; locations: Option[] }) {
  const { warehouses, locations } = props;
  const router = useRouter();
  return (
    <FormButton
      label="Rencanakan opname"
      variant="contained"
      title="Rencanakan opname"
      note="Satu gudang hanya punya satu opname per bulan."
      fields={[
        { type: 'month', name: 'month', label: 'Bulan', value: today().slice(0, 7) },
        {
          type: 'select',
          name: 'warehouseId',
          label: 'Gudang',
          value: onlyOption(warehouses),
          options: warehouses,
          required: true,
        },
        {
          type: 'select',
          name: 'locationId',
          label: 'Lokasi',
          value: '',
          options: [{ value: '', label: 'Semua lokasi gudang' }, ...locations],
          helperText: 'Harus lokasi di gudang yang dipilih',
        },
      ]}
      save={async ({ text, optional, idempotencyKey }) => {
        const outcome = await outcomeOf(
          browserApi.POST('/api/v1/stock-counts', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              month: text('month'),
              warehouseId: text('warehouseId'),
              locationId: optional('locationId'),
            },
          }),
        );
        if (outcome.ok && outcome.data) router.push(`/stok/opname/${outcome.data.id}`);
        return outcome;
      }}
    />
  );
}
