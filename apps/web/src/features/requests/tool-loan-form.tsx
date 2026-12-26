'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { FormValues } from '@/lib/form-values';
import { onlyOption } from '@/lib/options';
import type { Created, ToolLoan } from './types';

export function ToolLoanForm({ loan, departments }: { loan?: ToolLoan; departments: Option[] }) {
  const path = '/pinjam-tools';

  function save({ text, idempotencyKey }: FormValues, lines: FormValues[]) {
    const body = {
      departmentId: text('departmentId'),
      borrowerName: text('borrowerName'),
      plannedReturnDate: text('plannedReturnDate'),
      lines: lines.map((line) => ({
        balanceId: line.text('balanceId'),
        qty: line.decimal('qty'),
        conditionNote: line.optional('conditionNote'),
      })),
    };
    return loan
      ? outcomeOf(
          browserApi.PUT('/api/v1/tool-loans/{id}', {
            params: { path: { id: loan.id } },
            body: { ...body, version: loan.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/tool-loans', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body,
          }),
        );
  }

  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'departmentId',
          label: 'Departemen',
          value: loan?.department.id ?? onlyOption(departments),
          options: departments,
          required: true,
        },
        {
          type: 'text',
          name: 'borrowerName',
          label: 'Nama peminjam',
          value: loan?.borrowerName ?? '',
          maxLength: 100,
          required: true,
        },
        {
          type: 'date',
          name: 'plannedReturnDate',
          label: 'Rencana kembali',
          value: loan?.plannedReturnDate ?? '',
          required: true,
        },
      ]}
      {...(loan && { lines: loan.lines })}
      lineFields={(line) => [
        {
          type: 'balance',
          name: 'balanceId',
          label: 'Tools',
          wide: true,
          helperText: 'Semua tools harus dari lokasi yang sama',
          filter: { customerOwned: false },
          ...(line && { value: line.balance }),
        },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty',
          value: line ? formatDecimal(line.qty) : '1',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'text',
          name: 'conditionNote',
          label: 'Kondisi',
          value: line?.conditionNote ?? '',
          maxLength: 500,
        },
      ]}
      save={save}
      nextPath={(data) => `${path}/${loan?.id ?? (data as Created).id}`}
      cancelPath={loan ? `${path}/${loan.id}` : path}
    />
  );
}
