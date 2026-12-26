'use client';

import type { components } from '@mbms/api-client';
import { type Command, CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

type Request = components['schemas']['ItemRequestDetailDto'];
type Name = 'submit' | 'withdraw' | 'create-item';

function commandsOf(request: Request): Record<Name, Command> {
  const { id, version, stockable, itemName, itemType, itemCategory } = request;
  const params = { path: { id } };
  const body = { version };
  return {
    submit: {
      label: 'Ajukan',
      explanation: `Request dikirim ke Master Data${stockable ? '' : ', lalu Finance'}, dan tidak bisa diubah selama menunggu keputusan.`,
      send: () => outcomeOf(browserApi.POST('/api/v1/item-requests/{id}/submit', { params, body })),
    },
    withdraw: {
      label: 'Tarik',
      explanation: 'Request kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/item-requests/{id}/withdraw', { params })),
    },
    'create-item': {
      label: 'Buat item',
      explanation: `Item "${itemName}" dibuat dengan kode otomatis ${itemType.code}.${itemCategory.code}.`,
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/item-requests/{id}/create-item', { params, body })),
    },
  };
}

/** `commands` berisi yang boleh dijalankan user ini pada status sekarang. */
export function RequestActions({ request, commands }: { request: Request; commands: Name[] }) {
  const all = commandsOf(request);
  return <CommandButtons docNo={request.requestNo} commands={commands.map((name) => all[name])} />;
}
