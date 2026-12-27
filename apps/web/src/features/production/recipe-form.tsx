'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { FormValues } from '@/lib/form-values';
import { formatDecimal } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { Recipe } from './types';

interface Props {
  recipe?: Recipe;
  businessUnits: Option[];
  workCenters: Option[];
}

const PATH = '/produksi/recipe';

const number = (
  name: string,
  label: string,
  value: string | null | undefined,
  more: { required?: boolean; helperText?: string } = {},
): FormField => ({
  type: 'text',
  name,
  label,
  value: value ? formatDecimal(value) : '',
  maxLength: 20,
  inputMode: 'decimal',
  ...more,
});

export function RecipeForm({ recipe, businessUnits, workCenters }: Props) {
  function save(
    { text, optional, decimal, idempotencyKey }: FormValues,
    _: FormValues[],
    { materials, byProducts, operations }: Record<string, FormValues[]>,
  ) {
    const content = {
      outputQty: decimal('outputQty'),
      notes: optional('notes'),
      materials: (materials ?? []).map((line) => ({
        itemId: line.text('itemId'),
        qty: line.optionalDecimal('qty') ?? '0',
        scrapPct: line.optionalDecimal('scrapPct') ?? '0',
        setupQty: line.optionalDecimal('setupQty') ?? '0',
      })),
      byProducts: (byProducts ?? []).map((line) => ({
        itemId: line.text('itemId'),
        qty: line.decimal('qty'),
      })),
      operations: (operations ?? []).map((line) => ({
        name: line.text('name'),
        workCenterId: line.optional('workCenterId'),
        setupHours: line.optionalDecimal('setupHours') ?? '0',
        outputPerHour: line.optionalDecimal('outputPerHour'),
        workers: Number(line.optionalDecimal('workers') ?? '0'),
        subconPrice: line.optionalDecimal('subconPrice'),
      })),
    };
    return recipe
      ? outcomeOf(
          browserApi.PUT('/api/v1/recipe-versions/{id}', {
            params: { path: { id: recipe.id } },
            body: { ...content, version: recipe.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/recipes', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              ...content,
              itemId: text('itemId'),
              businessUnitId: text('businessUnitId'),
            },
          }),
        );
  }

  return (
    <DocumentForm
      fields={[
        ...(recipe
          ? []
          : [
              {
                type: 'item' as const,
                name: 'itemId',
                label: 'Item yang dibuat',
                stockable: true,
                wide: true,
              },
              {
                type: 'select' as const,
                name: 'businessUnitId',
                label: 'Business Unit',
                value: onlyOption(businessUnits),
                options: businessUnits,
                required: true,
              },
            ]),
        number('outputQty', 'Jumlah hasil', recipe?.outputQty, {
          required: true,
          helperText: 'Qty material di bawah untuk hasil sebanyak ini',
        }),
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: recipe?.notes ?? '',
          maxLength: 1000,
          wide: true,
        },
      ]}
      sections={[
        lineSection<Recipe['materials'][number]>({
          name: 'materials',
          title: 'Material',
          noun: 'Material',
          lines: recipe?.materials,
          lineFields: (line) => [
            {
              type: 'item',
              name: 'itemId',
              label: 'Item',
              stockable: true,
              wide: true,
              ...(line && { value: line.item }),
            },
            number('qty', 'Qty', line?.qty, { helperText: 'Dalam satuan stok item' }),
            number('scrapPct', 'Waste (%)', line?.scrapPct),
            number('setupQty', 'Qty make-ready', line?.setupQty, {
              helperText: 'Sekali per Job, berapa pun jumlahnya',
            }),
          ],
        }),
        lineSection<Recipe['operations'][number]>({
          name: 'operations',
          title: 'Proses',
          noun: 'Proses',
          lines: recipe?.operations,
          lineFields: (line) => [
            {
              type: 'text',
              name: 'name',
              label: 'Nama proses',
              value: line?.name ?? '',
              maxLength: 100,
              required: true,
            },
            {
              type: 'select',
              name: 'workCenterId',
              label: 'Mesin',
              value: line?.workCenter?.id ?? '',
              options: [{ value: '', label: 'Dikerjakan vendor' }, ...workCenters],
            },
            number('setupHours', 'Jam make-ready', line?.setupHours),
            number('outputPerHour', 'Hasil per jam mesin', line?.outputPerHour, {
              helperText: 'Kosongkan untuk proses vendor',
            }),
            number('workers', 'Jumlah orang', line ? String(line.workers) : null),
            number('subconPrice', 'Harga vendor per satuan', line?.subconPrice, {
              helperText: 'Rupiah, hanya untuk proses vendor',
            }),
          ],
        }),
        lineSection<Recipe['byProducts'][number]>({
          name: 'byProducts',
          title: 'By-product',
          noun: 'By-product',
          optional: true,
          lines: recipe?.byProducts,
          lineFields: (line) => [
            {
              type: 'item',
              name: 'itemId',
              label: 'Item',
              stockable: true,
              wide: true,
              ...(line && { value: line.item }),
            },
            number('qty', 'Qty yang dihasilkan', line?.qty, { required: true }),
          ],
        }),
      ]}
      save={save}
      nextPath={(data) => `${PATH}/${recipe?.id ?? (data as Created).id}`}
      cancelPath={recipe ? `${PATH}/${recipe.id}` : PATH}
    />
  );
}
