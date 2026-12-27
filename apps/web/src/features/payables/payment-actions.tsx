'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, formatRupiah, today } from '@/lib/format';
import type { OpenAdvance, VendorInvoice, VendorPayment } from './types';

const reasonField = {
  type: 'text' as const,
  name: 'reason',
  label: 'Alasan',
  value: '',
  maxLength: 500,
  required: true,
};

export function PaymentActions({ payment }: { payment: VendorPayment }) {
  const params = { path: { id: payment.id } };
  const { version } = payment;
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Pembayaran kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/vendor-payments/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation:
        payment.status === 'PAID'
          ? 'Jurnalnya dibalik hari ini. Pakai bila uangnya kembali, misalnya transfer ditolak bank.'
          : 'Pembayaran ini tidak dipakai lagi.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/vendor-payments/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Dikirim ke Finance lain. Di atas Rp50 juta juga ke Direktur.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/vendor-payments/{id}/submit', { params, body: { version } }),
        ),
    },
  };
  return (
    <>
      <CommandButtons
        docNo={payment.paymentNo}
        commands={(['withdraw', 'cancel', 'submit'] as const)
          .filter((name) => payment.commands.includes(name))
          .map((name) => commands[name])}
      />
      {payment.commands.includes('pay') && (
        <FormButton
          label="Catat sudah dibayar"
          variant="contained"
          title={`Bayar ${payment.paymentNo}`}
          note={`${formatRupiah(payment.amount)} dari ${payment.bankAccount.name}. Isi setelah uangnya keluar.`}
          fields={[
            {
              type: 'date',
              name: 'paymentDate',
              label: 'Tanggal bayar',
              value: today(),
              required: true,
              max: today(),
            },
            {
              type: 'text',
              name: 'reference',
              label: 'Nomor transfer atau bukti bayar',
              value: '',
              maxLength: 100,
              required: true,
            },
          ]}
          save={async ({ text }) =>
            outcomeOf(
              browserApi.POST('/api/v1/vendor-payments/{id}/pay', {
                params,
                body: {
                  version,
                  paymentDate: text('paymentDate'),
                  reference: text('reference'),
                },
              }),
            )
          }
        />
      )}
    </>
  );
}

export function ApplyAdvanceButton(props: { invoice: VendorInvoice; advances: OpenAdvance[] }) {
  const { invoice, advances } = props;
  if (advances.length === 0) return null;
  return (
    <FormButton
      label="Potong uang muka"
      variant="outlined"
      title={`Uang muka untuk ${invoice.invoiceNo}`}
      note={`Sisa utang ${formatRupiah(invoice.balance!.outstanding)}.`}
      fields={[
        {
          type: 'select',
          name: 'paymentId',
          label: 'Uang muka',
          value: advances[0]!.id,
          options: advances.map(({ id, paymentNo, remaining }) => ({
            value: id,
            label: `${paymentNo}, sisa ${formatRupiah(remaining)}`,
          })),
          required: true,
        },
        {
          type: 'text',
          name: 'amount',
          label: 'Dipotong (Rupiah)',
          value: formatDecimal(
            Number(advances[0]!.remaining) < Number(invoice.balance!.outstanding)
              ? advances[0]!.remaining
              : invoice.balance!.outstanding,
          ),
          maxLength: 24,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'date',
          name: 'applicationDate',
          label: 'Tanggal',
          value: today(),
          required: true,
          max: today(),
        },
      ]}
      save={async ({ text, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/vendor-invoices/{id}/advances', {
            params: { path: { id: invoice.id } },
            body: {
              version: invoice.version,
              paymentId: text('paymentId'),
              amount: decimal('amount'),
              applicationDate: text('applicationDate'),
            },
          }),
        )
      }
    />
  );
}

export function CancelApplicationButton(props: {
  invoice: VendorInvoice;
  line: VendorInvoice['payments'][number];
}) {
  const { invoice, line } = props;
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan potongan ${line.payment.docNo}`}
      size="small"
      title={`Batalkan potongan ${line.payment.docNo}`}
      note="Uang mukanya bisa dipotong lagi dari faktur lain."
      fields={[reasonField]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/vendor-invoices/{id}/advances/{applicationId}/cancel', {
            params: { path: { id: invoice.id, applicationId: line.id } },
            body: { version: invoice.version, reason: text('reason') },
          }),
        )
      }
    />
  );
}
