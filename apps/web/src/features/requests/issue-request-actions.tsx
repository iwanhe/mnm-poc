'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import type { Option } from '@/components/list-filter';
import { placeOf } from '@/features/stock/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { IssueRequest, IssueRequestLine } from './types';

export function IssueRequestActions({ request }: { request: IssueRequest }) {
  const params = { path: { id: request.id } };
  const body = { version: request.version };
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Permintaan kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/issue-requests/{id}/withdraw', { params })),
    },
    close: {
      label: 'Tutup sisa',
      explanation: 'Barang yang belum dikeluarkan tidak akan dipenuhi lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/issue-requests/{id}/close', { params, body })),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Permintaan dikirim ke supervisor departemen. Isinya terkunci selama menunggu.',
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/issue-requests/{id}/submit', { params, body })),
    },
  };
  return (
    <CommandButtons
      docNo={request.requestNo}
      commands={(['withdraw', 'close', 'submit'] as const)
        .filter((name) => request.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}

export function ReverseIssueButton(props: {
  request: IssueRequest;
  issue: IssueRequest['issues'][number];
}) {
  const { request, issue } = props;
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan ${issue.txnNo}`}
      size="small"
      title={`Batalkan ${issue.txnNo}`}
      note={`${issue.item.code} ${issue.item.name}. Barangnya kembali ke lokasi asal hari ini.`}
      fields={[
        {
          type: 'text',
          name: 'qty',
          label: `Qty kembali (${issue.item.uom})`,
          value: formatDecimal(issue.qty),
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/issue-requests/{id}/reverse-issue', {
            params: { path: { id: request.id } },
            body: {
              version: request.version,
              transactionId: issue.id,
              qty: decimal('qty'),
              reason: text('reason'),
            },
          }),
        )
      }
    />
  );
}

export function OldPartButton(props: {
  request: IssueRequest;
  line: IssueRequestLine;
  places: Option[];
}) {
  const { request, line, places } = props;
  return (
    <FormButton
      label="Terima bekas"
      ariaLabel={`Terima bekas ${line.item.code}`}
      size="small"
      title="Terima sparepart bekas"
      note={`${line.item.code} ${line.item.name}. Dicatat tanpa nilai di lokasi sparepart bekas.`}
      fields={[
        {
          type: 'text',
          name: 'qty',
          label: `Qty (${line.item.uom})`,
          value: '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'select',
          name: 'locationId',
          label: 'Lokasi',
          value: onlyOption(places),
          options: places,
          required: true,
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
          type: 'text',
          name: 'reference',
          label: 'Nomor berita acara',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text, optional, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/issue-requests/{id}/return-old-part', {
            params: { path: { id: request.id } },
            body: {
              version: request.version,
              lineId: line.id,
              qty: decimal('qty'),
              ...placeOf(text('locationId')),
              lotNo: optional('lotNo'),
              reference: text('reference'),
            },
          }),
        )
      }
    />
  );
}
