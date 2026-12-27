'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { Project } from './types';

export function BoqForm({ project, uoms }: { project: Project; uoms: Option[] }) {
  const path = `/proyek/${project.id}`;
  const leaves = project.wbs
    .filter(({ leaf }) => leaf)
    .map(({ id, code, name }) => ({ value: id, label: `${code} ${name}` }));
  const number = (name: string, label: string, value?: string | null, helperText?: string) => ({
    type: 'text' as const,
    name,
    label,
    value: value ? formatDecimal(value) : '',
    maxLength: 20,
    inputMode: 'decimal' as const,
    ...(helperText && { helperText }),
  });
  return (
    <DocumentForm
      fields={[]}
      sections={[
        lineSection<Project['boq'][number]>({
          name: 'lines',
          title: 'Barang dan pekerjaan',
          noun: 'Baris',
          optional: true,
          lines: project.boq,
          lineFields: (line) => [
            {
              type: 'select',
              name: 'wbsId',
              label: 'Pekerjaan',
              value: line?.wbsId ?? '',
              options: leaves,
              required: true,
            },
            {
              type: 'text',
              name: 'description',
              label: 'Uraian',
              value: line?.description ?? '',
              maxLength: 200,
              required: true,
            },
            { ...number('qty', 'Qty', line?.qty), required: true },
            {
              type: 'select',
              name: 'uomId',
              label: 'Satuan',
              value: line?.uom.id ?? '',
              options: uoms,
              required: true,
            },
            {
              type: 'item',
              name: 'itemId',
              label: 'Item, bila ada di master',
              wide: true,
              ...(line?.item && { value: line.item }),
            },
            number('lengthMm', 'Panjang (mm)', line?.lengthMm),
            number('widthMm', 'Lebar (mm)', line?.widthMm),
            number('thicknessMm', 'Tebal (mm)', line?.thicknessMm),
            number('density', 'Massa jenis (kg/m3)', line?.density, 'Baja sekitar 7.850'),
          ],
        }),
      ]}
      save={async (_, lines) =>
        outcomeOf(
          browserApi.PUT('/api/v1/projects/{id}/boq', {
            params: { path: { id: project.id } },
            body: {
              version: project.version,
              lines: lines.map((line) => ({
                wbsId: line.text('wbsId'),
                itemId: line.optional('itemId'),
                description: line.text('description'),
                qty: line.decimal('qty'),
                uomId: line.text('uomId'),
                lengthMm: line.optionalDecimal('lengthMm'),
                widthMm: line.optionalDecimal('widthMm'),
                thicknessMm: line.optionalDecimal('thicknessMm'),
                density: line.optionalDecimal('density'),
              })),
            },
          }),
        )
      }
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
