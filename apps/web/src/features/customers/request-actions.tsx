'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

interface Props {
  request: { id: string; requestNo: string; version: number };
  canSubmit: boolean;
  canWithdraw: boolean;
}

export function CustomerRequestActions({ request, canSubmit, canWithdraw }: Props) {
  const params = { path: { id: request.id } };
  return (
    <CommandButtons
      docNo={request.requestNo}
      commands={[
        ...(canSubmit
          ? [
              {
                label: 'Ajukan',
                explanation:
                  'Request dikirim ke Master Data. Begitu disetujui, data customer langsung berlaku.',
                send: () =>
                  outcomeOf(
                    browserApi.POST('/api/v1/customer-requests/{id}/submit', {
                      params,
                      body: { version: request.version },
                    }),
                  ),
              },
            ]
          : []),
        ...(canWithdraw
          ? [
              {
                label: 'Tarik',
                explanation: 'Request kembali menjadi draft dan bisa diubah lagi.',
                secondary: true,
                send: () =>
                  outcomeOf(browserApi.POST('/api/v1/customer-requests/{id}/withdraw', { params })),
              },
            ]
          : []),
      ]}
    />
  );
}
