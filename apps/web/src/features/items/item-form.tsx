'use client';

import type { FormField } from '@/components/form-drawer';
import type { Option } from '@/components/list-filter';
import { MasterFormButton, nameField } from '@/features/master-data/master-form-button';
import type { Item } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, parseDecimal } from '@/lib/format';

interface Props {
  record?: Item;
  categories: Option[];
  uoms: Option[];
}

const FROM_TYPE = [
  { value: '', label: 'Ikuti tipe item' },
  { value: 'ya', label: 'Ya' },
  { value: 'tidak', label: 'Tidak' },
];

export function ItemForm({ record, categories, uoms }: Props) {
  const fixed = 'Tidak bisa diubah setelah disimpan';
  const fields: FormField[] = record
    ? [
        { type: 'fixed', name: 'code', label: 'Kode', value: record.code },
        nameField(record.name, 200),
        { type: 'fixed', name: 'uomId', label: 'Satuan stok', value: record.uom.name },
        { type: 'switch', name: 'stockable', label: 'Masuk stok', value: record.stockable },
        { type: 'switch', name: 'lotControl', label: 'Pakai lot', value: record.lotControl },
        {
          type: 'text',
          name: 'costClass',
          label: 'Kelas biaya',
          value: record.costClass,
          maxLength: 20,
          required: true,
          code: true,
        },
      ]
    : [
        {
          type: 'select',
          name: 'itemCategoryId',
          label: 'Kategori',
          value: '',
          options: categories,
          required: true,
          helperText: `Menentukan awal kode item. ${fixed}`,
        },
        nameField('', 200),
        {
          type: 'select',
          name: 'uomId',
          label: 'Satuan stok',
          value: '',
          options: uoms,
          required: true,
          helperText: fixed,
        },
        { type: 'select', name: 'stockable', label: 'Masuk stok', value: '', options: FROM_TYPE },
        { type: 'select', name: 'lotControl', label: 'Pakai lot', value: '', options: FROM_TYPE },
      ];

  return (
    <MasterFormButton
      noun="item"
      editing={record?.code}
      fields={[
        ...fields,
        {
          type: 'text',
          name: 'minStock',
          label: 'Stok minimum',
          value: formatDecimal(record?.minStock ?? '0'),
          maxLength: 25,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'text',
          name: 'erpItemCode',
          label: 'Kode ERP',
          value: record?.erpItemCode ?? '',
          maxLength: 40,
          helperText: 'Opsional',
        },
      ]}
      save={async ({ text, optional, checked, idempotencyKey }) => {
        const minStock = parseDecimal(text('minStock'));
        if (!minStock) {
          return {
            ok: false,
            problem: 'Stok minimum belum sesuai.',
            fields: {
              minStock: 'harus angka dengan koma sebagai desimal, misalnya 0,5 atau 1.000',
            },
          };
        }
        const body = { name: text('name'), minStock, erpItemCode: optional('erpItemCode') };
        if (record) {
          return outcomeOf(
            browserApi.PUT('/api/v1/items/{id}', {
              params: { path: { id: record.id } },
              body: {
                ...body,
                stockable: checked('stockable'),
                lotControl: checked('lotControl'),
                costClass: text('costClass'),
                version: record.version,
              },
            }),
          );
        }
        const [stockable, lotControl] = [text('stockable'), text('lotControl')];
        return outcomeOf(
          browserApi.POST('/api/v1/items', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              ...body,
              itemCategoryId: text('itemCategoryId'),
              uomId: text('uomId'),
              ...(stockable && { stockable: stockable === 'ya' }),
              ...(lotControl && { lotControl: lotControl === 'ya' }),
            },
          }),
        );
      }}
    />
  );
}
