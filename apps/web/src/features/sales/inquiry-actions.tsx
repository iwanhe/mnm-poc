'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Inquiry } from './types';

export function CloseInquiryButton({ inquiry }: { inquiry: Inquiry }) {
  return (
    <CommandButtons
      docNo={inquiry.inquiryNo}
      commands={[
        {
          label: 'Tutup',
          explanation: 'Inquiry ini tidak bisa dihitung atau ditawarkan lagi.',
          secondary: true,
          note: { label: 'Alasan', required: true },
          send: (reason) =>
            outcomeOf(
              browserApi.POST('/api/v1/inquiries/{id}/close', {
                params: { path: { id: inquiry.id } },
                body: { version: inquiry.version, reason },
              }),
            ),
        },
      ]}
    />
  );
}
