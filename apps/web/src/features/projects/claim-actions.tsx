'use client';

import { CommandButtons } from '@/components/command-buttons';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { FormButton } from '@/components/form-button';
import { UploadButton } from '@/components/upload-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { today } from '@/lib/format';
import type { ProgressClaim } from './types';
import Button from '@mui/material/Button';
import { useState } from 'react';

export function ClaimActions({ claim }: { claim: ProgressClaim }) {
  const params = { path: { id: claim.id } };
  const { version } = claim;
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Klaim kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/progress-claims/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation: 'Klaim ini tidak dipakai lagi.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/progress-claims/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
    return: {
      label: 'Perlu diperbaiki',
      explanation:
        'Customer meminta perubahan. Klaimnya bisa diubah, lalu disertifikasi ulang dengan BAST yang baru.',
      secondary: true,
      note: { label: 'Permintaan customer', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/progress-claims/{id}/return', {
            params,
            body: { version, reason },
          }),
        ),
    },
    submit: {
      label: 'Ajukan',
      explanation: claim.correctionReason
        ? 'Dikirim ke Manajer Engineering, lalu Direktur karena ada progres yang turun.'
        : 'Dikirim ke Manajer Engineering untuk disertifikasi.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/progress-claims/{id}/submit', { params, body: { version } }),
        ),
    },
  };
  return (
    <>
      <CommandButtons
        docNo={claim.claimNo}
        commands={(['withdraw', 'cancel', 'return', 'submit'] as const)
          .filter((name) => claim.commands.includes(name))
          .map((name) => commands[name])}
      />
      {claim.commands.includes('accept') && (
        <FormButton
          label="Disetujui customer"
          variant="contained"
          title={`BAST ${claim.claimNo}`}
          note="Lampirkan dulu BAST yang ditandatangani. Setelah disimpan, klaim ini tidak bisa diubah lagi."
          fields={[
            {
              type: 'text',
              name: 'bastNo',
              label: 'Nomor BAST',
              value: '',
              maxLength: 50,
              required: true,
            },
            {
              type: 'date',
              name: 'bastDate',
              label: 'Tanggal BAST',
              value: today(),
              required: true,
              min: claim.claimDate,
              max: today(),
            },
          ]}
          save={async ({ text }) =>
            outcomeOf(
              browserApi.POST('/api/v1/progress-claims/{id}/accept', {
                params,
                body: { version, bastNo: text('bastNo'), bastDate: text('bastDate') },
              }),
            )
          }
        />
      )}
    </>
  );
}

export function AttachButton({ claim }: { claim: ProgressClaim }) {
  return (
    <UploadButton
      label={claim.status === 'CERTIFIED' ? 'Unggah BAST' : 'Unggah bukti'}
      send={(file) =>
        outcomeOf(
          browserApi.POST('/api/v1/progress-claims/{id}/evidence', {
            params: { path: { id: claim.id } },
            // Tipe dari OpenAPI menyebut berkas sebagai teks.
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

export function RemoveEvidenceButton(props: {
  claimId: string;
  file: ProgressClaim['evidence'][number];
}) {
  const { claimId, file } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" aria-label={`Hapus ${file.fileName}`} onClick={() => setOpen(true)}>
        Hapus
      </Button>
      {open && (
        <ConfirmCommandDialog
          title={`Hapus ${file.fileName}?`}
          explanation="Berkasnya dihapus dari server."
          confirmLabel="Hapus"
          send={() =>
            outcomeOf(
              browserApi.POST('/api/v1/progress-claims/{id}/evidence/{evidenceId}/remove', {
                params: { path: { id: claimId, evidenceId: file.id } },
              }),
            )
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
