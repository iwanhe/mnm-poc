'use client';

import Button from '@mui/material/Button';
import type { components } from '@mbms/api-client';
import { useState } from 'react';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { type Outcome, outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

type Request = components['schemas']['ItemRequestDetailDto'];
type Command = 'submit' | 'withdraw' | 'create-item';

const COMMANDS: Record<Command, { label: string; explanation: (request: Request) => string }> = {
  submit: {
    label: 'Ajukan',
    explanation: ({ stockable }) =>
      stockable
        ? 'Request dikirim ke Master Data dan tidak bisa diubah selama menunggu keputusan.'
        : 'Request dikirim ke Master Data, lalu Finance, dan tidak bisa diubah selama menunggu keputusan.',
  },
  withdraw: {
    label: 'Tarik',
    explanation: () => 'Request kembali menjadi draft dan bisa diubah lagi.',
  },
  'create-item': {
    label: 'Buat item',
    explanation: ({ itemName, itemType, itemCategory }) =>
      `Item "${itemName}" dibuat dengan kode otomatis ${itemType.code}.${itemCategory.code}.`,
  },
};

function send(command: Command, { id, version }: Request): Promise<Outcome<unknown>> {
  const params = { path: { id } };
  const body = { version };
  switch (command) {
    case 'submit':
      return outcomeOf(browserApi.POST('/api/v1/item-requests/{id}/submit', { params, body }));
    case 'withdraw':
      return outcomeOf(browserApi.POST('/api/v1/item-requests/{id}/withdraw', { params }));
    case 'create-item':
      return outcomeOf(browserApi.POST('/api/v1/item-requests/{id}/create-item', { params, body }));
  }
}

interface Props {
  request: Request;
  /** Command yang boleh dijalankan user ini pada status sekarang. */
  commands: Command[];
}

export function RequestActions({ request, commands }: Props) {
  const [open, setOpen] = useState<Command>();

  return (
    <>
      {commands.map((command) => (
        <Button
          key={command}
          variant={command === 'withdraw' ? 'outlined' : 'contained'}
          onClick={() => setOpen(command)}
        >
          {COMMANDS[command].label}
        </Button>
      ))}
      {open && (
        <ConfirmCommandDialog
          title={`${COMMANDS[open].label} ${request.requestNo}?`}
          explanation={COMMANDS[open].explanation(request)}
          confirmLabel={COMMANDS[open].label}
          send={() => send(open, request)}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
