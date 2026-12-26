'use client';

import Button from '@mui/material/Button';
import type { components } from '@mbms/api-client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormDrawer } from '@/components/form-drawer';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

interface Props {
  /** Kosong berarti membuat request baru. */
  request?: components['schemas']['ItemRequestDetailDto'];
  categories: Option[];
  uoms: Option[];
}

/** Kosong bila pilihannya sudah nonaktif, supaya user memilih ulang. */
const stillOffered = (options: Option[], id: string | undefined) =>
  options.some(({ value }) => value === id) ? id! : '';

export function RequestForm({ request, categories, uoms }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant={request ? 'outlined' : 'contained'} onClick={() => setOpen(true)}>
        {request ? 'Ubah' : 'Buat request'}
      </Button>
      {open && (
        <FormDrawer
          title={request ? `Ubah ${request.requestNo}` : 'Buat request item'}
          onClose={() => setOpen(false)}
          fields={[
            {
              type: 'text',
              name: 'itemName',
              label: 'Nama item',
              value: request?.itemName ?? '',
              maxLength: 200,
              required: true,
              helperText: 'Tulis merek, ukuran, dan spesifikasi yang membedakan',
            },
            {
              type: 'select',
              name: 'itemCategoryId',
              label: 'Kategori',
              value: stillOffered(categories, request?.itemCategory.id),
              options: categories,
              required: true,
            },
            {
              type: 'select',
              name: 'uomId',
              label: 'Satuan',
              value: stillOffered(uoms, request?.uom.id),
              options: uoms,
              required: true,
            },
            {
              type: 'switch',
              name: 'stockable',
              label: 'Masuk stok',
              value: request?.stockable ?? true,
              helperText: 'Matikan untuk jasa, expense, atau aset. Finance ikut menyetujui',
            },
            {
              type: 'text',
              name: 'purpose',
              label: 'Alasan dan pemakaian',
              value: request?.purpose ?? '',
              maxLength: 1000,
              required: true,
              multiline: true,
            },
          ]}
          save={async ({ text, checked, idempotencyKey }) => {
            const body = {
              itemName: text('itemName'),
              itemCategoryId: text('itemCategoryId'),
              uomId: text('uomId'),
              stockable: checked('stockable'),
              purpose: text('purpose'),
            };
            if (request) {
              return outcomeOf(
                browserApi.PUT('/api/v1/item-requests/{id}', {
                  params: { path: { id: request.id } },
                  body: { ...body, version: request.version },
                }),
              );
            }
            const outcome = await outcomeOf(
              browserApi.POST('/api/v1/item-requests', {
                params: { header: { 'Idempotency-Key': idempotencyKey } },
                body,
              }),
            );
            if (outcome.ok && outcome.data) router.push(`/request-item/${outcome.data.id}`);
            return outcome;
          }}
        />
      )}
    </>
  );
}
