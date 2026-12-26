'use client';

import Button from '@mui/material/Button';
import type { components } from '@mbms/api-client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormDrawer } from '@/components/form-drawer';
import type { Option } from '@/components/list-filter';
import type { Customer } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { customerBody, customerFields } from './customer-fields';

interface Props {
  paymentTerms: Option[];
  /** Request yang diubah. */
  request?: components['schemas']['CustomerRequestDetailDto'];
  /** Customer yang diusulkan berubah. Kosong berarti customer baru. */
  customer?: Customer;
}

export function CustomerRequestForm({ paymentTerms, request, customer }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const label = request ? 'Ubah' : customer ? 'Usulkan perubahan' : 'Ajukan customer baru';

  return (
    <>
      <Button
        {...(customer
          ? { size: 'small', 'aria-label': `${label} ${customer.code}` }
          : { variant: request ? 'outlined' : 'contained' })}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open && (
        <FormDrawer
          title={
            request?.requestNo ? `Ubah ${request.requestNo}` : `${label} ${customer?.code ?? ''}`
          }
          fields={customerFields(request?.proposed ?? customer, paymentTerms)}
          onClose={() => setOpen(false)}
          save={async (values) => {
            const body = customerBody(values);
            if (request) {
              return outcomeOf(
                browserApi.PUT('/api/v1/customer-requests/{id}', {
                  params: { path: { id: request.id } },
                  body: { ...body, version: request.version },
                }),
              );
            }
            const outcome = await outcomeOf(
              browserApi.POST('/api/v1/customer-requests', {
                params: { header: { 'Idempotency-Key': values.idempotencyKey } },
                body: { ...body, customerId: customer?.id ?? null },
              }),
            );
            if (outcome.ok && outcome.data) router.push(`/request-customer/${outcome.data.id}`);
            return outcome;
          }}
        />
      )}
    </>
  );
}
