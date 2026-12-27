'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { UploadButton } from '@/components/upload-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

export function ImportStatementButton({ bankAccountId }: { bankAccountId: string }) {
  return (
    <UploadButton
      label="Impor mutasi bank"
      accept={{
        types: '.csv,.txt',
        hint: 'CSV dengan kolom tanggal, keterangan, masuk, dan keluar. Kolom referensi dan saldo boleh ada. Baris yang sudah pernah diimpor dilewati.',
      }}
      send={(file) =>
        outcomeOf(
          browserApi.POST('/api/v1/bank-accounts/{id}/statements', {
            params: { path: { id: bankAccountId } },
            body: { file: file as unknown as string },
            bodySerializer: () => {
              const form = new FormData();
              form.append('file', file);
              return form;
            },
          }),
        )
      }
    />
  );
}

export function AutoMatchButton(props: { bankAccountId: string; name: string }) {
  return (
    <CommandButtons
      docNo={props.name}
      commands={[
        {
          label: 'Cocokkan otomatis',
          explanation:
            'Hanya pasangan yang tidak meragukan: jumlahnya sama, tanggalnya berjarak paling jauh 5 hari, dan tidak ada calon lain.',
          send: () =>
            outcomeOf(
              browserApi.POST('/api/v1/bank-accounts/{id}/matches/auto', {
                params: { path: { id: props.bankAccountId } },
              }),
            ),
        },
      ]}
    />
  );
}

export function UnmatchButton({ matchId }: { matchId: string }) {
  return (
    <FormButton
      label="Batalkan"
      size="small"
      title="Batalkan pencocokan"
      note="Mutasi dan jurnalnya kembali menjadi belum cocok."
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 500,
          required: true,
        },
      ]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/bank-matches/{id}/cancel', {
            params: { path: { id: matchId } },
            body: { reason: text('reason') },
          }),
        )
      }
    />
  );
}
