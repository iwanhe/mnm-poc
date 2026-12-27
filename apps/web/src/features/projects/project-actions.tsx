'use client';

import { useRouter } from 'next/navigation';
import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Project } from './types';

export function CancelProjectButton({ project }: { project: Project }) {
  if (!project.commands.includes('cancel')) return null;
  return (
    <CommandButtons
      docNo={project.projectNo}
      commands={[
        {
          label: 'Batalkan',
          explanation: 'Quotation-nya bisa dipakai lagi untuk proyek atau Sales Order lain.',
          secondary: true,
          note: { label: 'Alasan', required: true },
          send: (reason: string) =>
            outcomeOf(
              browserApi.POST('/api/v1/projects/{id}/cancel', {
                params: { path: { id: project.id } },
                body: { version: project.version, reason },
              }),
            ),
        },
      ]}
    />
  );
}

export function CloseProjectButton(props: {
  project: Pick<Project, 'id' | 'projectNo' | 'version'>;
}) {
  const { id, projectNo, version } = props.project;
  return (
    <CommandButtons
      docNo={projectNo}
      commands={[
        {
          label: 'Tutup proyek',
          explanation:
            'Setelah ditutup, biaya dan klaim progres tidak bisa dicatat lagi, dan proyek tidak bisa dibuka kembali.',
          send: () =>
            outcomeOf(
              browserApi.POST('/api/v1/projects/{id}/close', {
                params: { path: { id } },
                body: { version },
              }),
            ),
        },
      ]}
    />
  );
}

export function NewBudgetButton({ project }: { project: Project }) {
  const router = useRouter();
  if (!project.commands.includes('budget')) return null;
  const first = project.budgets.length === 0;
  return (
    <FormButton
      label={first ? 'Buat anggaran' : 'Revisi anggaran'}
      variant="contained"
      title={first ? 'Buat anggaran' : 'Revisi anggaran'}
      {...(!first && {
        note: 'Isinya disalin dari versi yang berlaku. Versi itu tetap berlaku sampai revisinya disetujui.',
      })}
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: first ? 'Keterangan' : 'Alasan revisi',
          value: first ? 'Anggaran awal' : '',
          maxLength: 500,
          required: true,
        },
      ]}
      save={async ({ text, idempotencyKey }) => {
        const outcome = await outcomeOf(
          browserApi.POST('/api/v1/projects/{id}/budgets', {
            params: { path: { id: project.id }, header: { 'Idempotency-Key': idempotencyKey } },
            body: { reason: text('reason') },
          }),
        );
        if (outcome.ok && outcome.data) {
          router.push(`/proyek/anggaran/${outcome.data.id}/ubah`);
        }
        return outcome;
      }}
    />
  );
}

const nameField = (value: string) => ({
  type: 'text' as const,
  name: 'name',
  label: 'Nama pekerjaan',
  value,
  maxLength: 200,
  required: true,
});

export function AddWbsButton({ project }: { project: Project }) {
  // Yang sudah punya BOQ atau anggaran tidak bisa dirinci lagi.
  const parents = project.wbs.filter(
    ({ leaf, removable, code }) => (!leaf || removable) && code.split('.').length < 4,
  );
  return (
    <FormButton
      label="Tambah pekerjaan"
      title="Tambah pekerjaan"
      note="Anggaran dan biaya dicatat di pekerjaan tingkat terbawah."
      fields={[
        {
          type: 'select',
          name: 'parentId',
          label: 'Di bawah',
          value: '',
          options: [
            { value: '', label: 'Tingkat pertama' },
            ...parents.map(({ id, code, name }) => ({ value: id, label: `${code} ${name}` })),
          ],
        },
        nameField(''),
      ]}
      save={async ({ text, optional }) =>
        outcomeOf(
          browserApi.POST('/api/v1/projects/{id}/wbs', {
            params: { path: { id: project.id } },
            body: { parentId: optional('parentId'), name: text('name') },
          }),
        )
      }
    />
  );
}

export function WbsButtons({ project, wbs }: { project: Project; wbs: Project['wbs'][number] }) {
  const params = { path: { id: project.id, wbsId: wbs.id } };
  return (
    <>
      <FormButton
        label="Ubah"
        ariaLabel={`Ubah nama ${wbs.code}`}
        size="small"
        title={`Ubah nama ${wbs.code}`}
        fields={[nameField(wbs.name)]}
        save={async ({ text }) =>
          outcomeOf(
            browserApi.PUT('/api/v1/projects/{id}/wbs/{wbsId}', {
              params,
              body: { name: text('name') },
            }),
          )
        }
      />
      {wbs.removable && (
        <CommandButtons
          docNo={`${wbs.code} ${wbs.name}`}
          commands={[
            {
              label: 'Hapus',
              explanation: 'Pekerjaan ini belum dipakai di mana pun.',
              secondary: true,
              send: () =>
                outcomeOf(browserApi.POST('/api/v1/projects/{id}/wbs/{wbsId}/remove', { params })),
            },
          ]}
        />
      )}
    </>
  );
}
