'use client';

import { DocumentForm } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDate, formatDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { Project } from './types';

/** Tanpa `project` berarti proyek baru dari salah satu quotation. */
export function ProjectForm({ project, quotations }: { project?: Project; quotations: Option[] }) {
  /** Isi kontrak tetap setelah anggaran pertama disetujui, jadi hanya ditampilkan. */
  const contract = (field: FormField & { value: string }): FormField[] =>
    !project || project.status === 'PLANNING'
      ? [field]
      : [
          {
            type: 'fixed',
            name: `${field.name}Shown`,
            label: field.label,
            value: field.type === 'date' ? formatDate(field.value) : field.value,
          },
          { type: 'hidden', name: field.name, label: '', value: field.value },
        ];
  return (
    <DocumentForm
      fields={[
        ...(project
          ? []
          : [
              {
                type: 'select' as const,
                name: 'quotationId',
                label: 'Quotation yang diterima customer',
                value: onlyOption(quotations),
                options: quotations,
                required: true,
                wide: true,
              },
            ]),
        {
          type: 'text',
          name: 'name',
          label: 'Nama proyek',
          value: project?.name ?? '',
          maxLength: 200,
          required: true,
          wide: true,
        },
        ...contract({
          type: 'text',
          name: 'contractNo',
          label: 'Nomor kontrak',
          value: project?.contractNo ?? '',
          maxLength: 50,
          required: true,
        }),
        ...contract({
          type: 'date',
          name: 'contractDate',
          label: 'Tanggal kontrak',
          value: project?.contractDate ?? today(),
          required: true,
        }),
        ...contract({
          type: 'text',
          name: 'retentionPct',
          label: 'Retensi (%)',
          value: formatDecimal(project?.retentionPct ?? '0'),
          maxLength: 6,
          required: true,
          inputMode: 'decimal',
        }),
        ...contract({
          type: 'text',
          name: 'maintenanceMonths',
          label: 'Masa pemeliharaan (bulan)',
          value: String(project?.maintenanceMonths ?? 0),
          maxLength: 3,
          required: true,
          inputMode: 'numeric',
        }),
        {
          type: 'date',
          name: 'startDate',
          label: 'Mulai',
          value: project?.startDate ?? today(),
          required: true,
        },
        {
          type: 'date',
          name: 'endDate',
          label: 'Selesai',
          value: project?.endDate ?? '',
          required: true,
        },
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: project?.notes ?? '',
          maxLength: 1000,
          wide: true,
        },
      ]}
      sections={[]}
      save={async ({ text, optional, decimal, idempotencyKey }) => {
        const body = {
          name: text('name'),
          contractNo: text('contractNo'),
          contractDate: text('contractDate'),
          retentionPct: decimal('retentionPct'),
          maintenanceMonths: Number(decimal('maintenanceMonths')),
          startDate: text('startDate'),
          endDate: text('endDate'),
          notes: optional('notes'),
        };
        return project
          ? outcomeOf(
              browserApi.PUT('/api/v1/projects/{id}', {
                params: { path: { id: project.id } },
                body: { ...body, version: project.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/projects', {
                params: { header: { 'Idempotency-Key': idempotencyKey } },
                body: { ...body, quotationId: text('quotationId') },
              }),
            );
      }}
      nextPath={(data) => `/proyek/${project?.id ?? (data as Created).id}`}
      cancelPath={project ? `/proyek/${project.id}` : '/proyek'}
    />
  );
}
