'use client';

import { useRouter } from 'next/navigation';
import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import type { FormField } from '@/components/form-field';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { today } from '@/lib/format';
import type { CreditNote } from './types';

const NOTE = 'Dikirim ke Finance lain. Di atas Rp50 juta juga ke Direktur.';

/** Untuk retur nilainya dari barangnya; untuk faktur nilainya diisi. */
export function CreditNoteButton(
  props: { returnId: string; reason: string } | { invoiceId: string; reason?: undefined },
) {
  const router = useRouter();
  const forInvoice = 'invoiceId' in props;
  const fields: FormField[] = [
    ...(forInvoice
      ? [
          {
            type: 'text' as const,
            name: 'amount',
            label: 'Potongan sebelum PPN (Rupiah)',
            value: '',
            maxLength: 24,
            required: true,
            inputMode: 'decimal' as const,
          },
        ]
      : []),
    {
      type: 'date',
      name: 'creditDate',
      label: 'Tanggal',
      value: today(),
      required: true,
      max: today(),
    },
    {
      type: 'text',
      name: 'reason',
      label: 'Alasan',
      value: props.reason ?? '',
      maxLength: 500,
      required: true,
    },
    {
      type: 'text',
      name: 'taxNoteNo',
      label: 'Nomor nota retur pajak',
      value: '',
      maxLength: 50,
    },
  ];
  return (
    <FormButton
      label="Nota kredit"
      variant="outlined"
      title="Ajukan nota kredit"
      note={forInvoice ? `Tanpa barang kembali. ${NOTE}` : NOTE}
      fields={fields}
      save={async ({ text, optional, decimal, idempotencyKey }) => {
        const outcome = await outcomeOf(
          browserApi.POST('/api/v1/credit-notes', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              returnId: forInvoice ? null : props.returnId,
              invoiceId: forInvoice ? props.invoiceId : null,
              amount: forInvoice ? decimal('amount') : null,
              creditDate: text('creditDate'),
              reason: text('reason'),
              taxNoteNo: optional('taxNoteNo'),
            },
          }),
        );
        if (outcome.ok) router.push(`/piutang/nota-kredit/${(outcome.data as Created).id}`);
        return outcome;
      }}
    />
  );
}

export function CreditNoteActions({ note }: { note: CreditNote }) {
  const params = { path: { id: note.id } };
  const { version, commands } = note;
  const all = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Nota kredit ini tidak dipakai lagi. Buat yang baru bila masih perlu.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/credit-notes/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation: 'Jurnalnya dibalik hari ini, dan piutangnya kembali.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/credit-notes/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
  };
  return <CommandButtons docNo={note.noteNo} commands={commands.map((command) => all[command])} />;
}
