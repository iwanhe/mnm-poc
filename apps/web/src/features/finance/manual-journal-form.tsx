'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { ManualJournal } from './types';

export interface ManualJournalOptions {
  accounts: Option[];
  businessUnits: Option[];
  departments: Option[];
}

const PATH = '/keuangan/jurnal-manual';

interface Props {
  options: ManualJournalOptions;
  journal?: ManualJournal;
}

export function ManualJournalForm({ options, journal }: Props) {
  const { accounts, businessUnits, departments } = options;
  const money = (name: string, label: string, value?: string) => ({
    type: 'text' as const,
    name,
    label,
    value: value && Number(value) !== 0 ? formatDecimal(value) : '',
    maxLength: 24,
    inputMode: 'decimal' as const,
  });
  // Akun yang kemudian dikendalikan modul lain tidak ada lagi di pilihan, jadi dikosongkan.
  const known = (list: Option[], id?: string) =>
    list.some(({ value }) => value === id) ? id! : '';
  return (
    <DocumentForm<ManualJournal['lines'][number]>
      fields={[
        {
          type: 'select',
          name: 'businessUnitId',
          label: 'Business Unit',
          value: journal?.businessUnit.id ?? onlyOption(businessUnits),
          options: businessUnits,
          required: true,
        },
        {
          type: 'date',
          name: 'journalDate',
          label: 'Tanggal jurnal',
          value: journal?.journalDate ?? today(),
          required: true,
          max: today(),
        },
        {
          type: 'text',
          name: 'description',
          label: 'Keterangan',
          value: journal?.description ?? '',
          maxLength: 300,
          required: true,
          wide: true,
        },
      ]}
      lines={journal?.lines}
      lineFields={(line) => [
        {
          type: 'select',
          name: 'accountId',
          label: 'Akun',
          value: known(accounts, line?.account.id),
          options: accounts,
          required: true,
          wide: true,
        },
        {
          type: 'select',
          name: 'businessUnitId',
          label: 'BU baris ini',
          value: line?.businessUnit.id ?? '',
          options: [{ value: '', label: 'Sama dengan jurnalnya' }, ...businessUnits],
        },
        {
          type: 'select',
          name: 'departmentId',
          label: 'Departemen',
          value: known(departments, line?.department?.id),
          options: [{ value: '', label: 'Tanpa departemen' }, ...departments],
        },
        money('debit', 'Debit (Rupiah)', line?.debit),
        money('credit', 'Kredit (Rupiah)', line?.credit),
      ]}
      cancelPath={journal ? `${PATH}/${journal.id}` : PATH}
      nextPath={(data) => `${PATH}/${journal?.id ?? (data as Created).id}`}
      save={({ text, idempotencyKey }, lines) => {
        const content = {
          businessUnitId: text('businessUnitId'),
          journalDate: text('journalDate'),
          description: text('description'),
          lines: lines.map((line) => ({
            accountId: line.text('accountId'),
            businessUnitId: line.optional('businessUnitId') ?? text('businessUnitId'),
            departmentId: line.optional('departmentId'),
            debit: line.optionalDecimal('debit') ?? '0',
            credit: line.optionalDecimal('credit') ?? '0',
          })),
        };
        return journal
          ? outcomeOf(
              browserApi.PUT('/api/v1/manual-journals/{id}', {
                params: { path: { id: journal.id } },
                body: { ...content, version: journal.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/manual-journals', {
                params: { header: { 'Idempotency-Key': idempotencyKey } },
                body: content,
              }),
            );
      }}
    />
  );
}
