'use client';

import Button from '@mui/material/Button';
import type { components } from '@mbms/api-client';
import { useState } from 'react';
import { FormDrawer, type FormField, type FormValues } from '@/components/form-drawer';
import type { Option } from '@/components/list-filter';
import { optionOf } from '@/features/master-data/types';
import { type Outcome, outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, parseDecimal, today } from '@/lib/format';
import { placeName, placeOf, type StockBalance } from './types';

type Reason = components['schemas']['ReasonCodeDto'];

const reasonsFor = (reasons: Reason[], direction: 'IN' | 'OUT') =>
  reasons.filter((reason) => reason.direction === 'BOTH' || reason.direction === direction);

const dateField = (): FormField => ({
  type: 'date',
  name: 'txnDate',
  label: 'Tanggal',
  value: today(),
  max: today(),
  required: true,
});

/** Mengubah angka yang diketik, atau menandai isiannya bila tidak jelas. */
export function numberProblem(name: string): Outcome<never> {
  return {
    ok: false,
    problem: 'Ada angka yang belum sesuai.',
    fields: { [name]: 'harus angka dengan koma sebagai desimal, misalnya 0,5 atau 1.000' },
  };
}

interface ReceiveProps {
  places: Option[];
  reasons: Reason[];
  customers: Option[];
}

export function MiscReceiptForm({ places, reasons, customers }: ReceiveProps) {
  const [open, setOpen] = useState(false);

  async function save({ text, optional, idempotencyKey }: FormValues) {
    const qty = parseDecimal(text('qty'));
    if (!qty) return numberProblem('qty');
    const unitCost = text('unitCost') ? parseDecimal(text('unitCost')) : null;
    if (text('unitCost') && !unitCost) return numberProblem('unitCost');
    return outcomeOf(
      browserApi.POST('/api/v1/stock-transactions', {
        params: { header: { 'Idempotency-Key': idempotencyKey } },
        body: {
          txnType: 'MISC_IN',
          txnDate: text('txnDate'),
          itemId: text('itemId'),
          qty,
          ...placeOf(text('locationId')),
          lotId: null,
          lotNo: optional('lotNo'),
          ownerCustomerId: optional('ownerCustomerId'),
          reasonCodeId: text('reasonCodeId'),
          unitCost,
          departmentId: null,
          reference: optional('reference'),
        },
      }),
    );
  }

  return (
    <>
      <Button variant="contained" onClick={() => setOpen(true)}>
        Barang masuk
      </Button>
      {open && (
        <FormDrawer
          title="Barang masuk lain-lain"
          note="Untuk saldo awal, material titipan, aval, dan penyesuaian. Pembelian dicatat lewat penerimaan PO."
          fields={[
            dateField(),
            {
              type: 'select',
              name: 'reasonCodeId',
              label: 'Kode alasan',
              value: '',
              options: reasonsFor(reasons, 'IN').map(optionOf),
              required: true,
            },
            { type: 'item', name: 'itemId', label: 'Item', stockable: true },
            {
              type: 'select',
              name: 'locationId',
              label: 'Lokasi',
              value: '',
              options: places,
              required: true,
            },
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
              name: 'unitCost',
              label: 'Harga satuan (Rp)',
              value: '',
              maxLength: 25,
              inputMode: 'decimal',
              helperText: 'Kosong berarti memakai harga rata-rata saat ini',
            },
            {
              type: 'text',
              name: 'lotNo',
              label: 'Nomor lot',
              value: '',
              maxLength: 50,
              helperText: 'Wajib untuk item yang memakai lot',
            },
            {
              type: 'select',
              name: 'ownerCustomerId',
              label: 'Pemilik',
              value: '',
              options: [{ value: '', label: 'Perusahaan' }, ...customers],
            },
            {
              type: 'text',
              name: 'reference',
              label: 'Referensi',
              value: '',
              maxLength: 100,
              helperText: 'Nomor surat jalan atau berita acara',
            },
          ]}
          save={save}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

interface IssueProps {
  balance: StockBalance;
  reasons: Reason[];
  departments: Option[];
}

export function MiscIssueForm({ balance, reasons, departments }: IssueProps) {
  const [open, setOpen] = useState(false);
  const { item, lot, owner } = balance;
  const allowed = reasonsFor(reasons, 'OUT').filter(
    (reason) => reason.customerOwned === Boolean(owner),
  );
  return (
    <>
      <Button
        size="small"
        aria-label={`Keluarkan ${item.code} dari ${placeName(balance)}`}
        onClick={() => setOpen(true)}
      >
        Keluarkan
      </Button>
      {open && (
        <FormDrawer
          title="Barang keluar lain-lain"
          note={`${item.code} ${item.name} di ${placeName(balance)}${lot ? `, lot ${lot.lotNo}` : ''}. Saldo ${formatDecimal(balance.qtyOnHand)} ${item.uom}.`}
          fields={[
            dateField(),
            {
              type: 'select',
              name: 'reasonCodeId',
              label: 'Kode alasan',
              value: '',
              options: allowed.map(optionOf),
              required: true,
            },
            {
              type: 'text',
              name: 'qty',
              label: `Qty (${item.uom})`,
              value: '',
              maxLength: 20,
              required: true,
              inputMode: 'decimal',
            },
            {
              type: 'select',
              name: 'departmentId',
              label: 'Dibebankan ke departemen',
              value: '',
              options: [{ value: '', label: 'Tidak dibebankan' }, ...departments],
            },
            { type: 'text', name: 'reference', label: 'Referensi', value: '', maxLength: 100 },
          ]}
          save={async ({ text, optional, idempotencyKey }) => {
            const qty = parseDecimal(text('qty'));
            if (!qty) return numberProblem('qty');
            return outcomeOf(
              browserApi.POST('/api/v1/stock-transactions', {
                params: { header: { 'Idempotency-Key': idempotencyKey } },
                body: {
                  txnType: 'MISC_OUT',
                  txnDate: text('txnDate'),
                  itemId: item.id,
                  qty,
                  locationId: balance.location.id,
                  binId: balance.bin?.id ?? null,
                  lotId: lot?.id ?? null,
                  lotNo: null,
                  ownerCustomerId: owner?.id ?? null,
                  reasonCodeId: text('reasonCodeId'),
                  unitCost: null,
                  departmentId: optional('departmentId'),
                  reference: optional('reference'),
                },
              }),
            );
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
