'use client';

import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

interface Props {
  stepId: string;
  docNo: string;
  title: string;
}

export function DecisionButtons({ stepId, docNo, title }: Props) {
  const [open, setOpen] = useState<'approve' | 'reject'>();
  const params = { path: { id: stepId } };
  const close = () => setOpen(undefined);

  return (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={1}
        sx={{ justifyContent: 'flex-end', alignItems: 'flex-end' }}
      >
        <Button
          size="small"
          variant="contained"
          aria-label={`Setujui ${docNo}`}
          onClick={() => setOpen('approve')}
        >
          Setujui
        </Button>
        <Button
          size="small"
          color="error"
          aria-label={`Tolak ${docNo}`}
          onClick={() => setOpen('reject')}
        >
          Tolak
        </Button>
      </Stack>
      {open === 'approve' && (
        <ConfirmCommandDialog
          title={`Setujui ${docNo}?`}
          explanation={title}
          confirmLabel="Setujui"
          note={{ label: 'Catatan', required: false }}
          send={(note) =>
            outcomeOf(
              browserApi.POST('/api/v1/approvals/steps/{id}/approve', { params, body: { note } }),
            )
          }
          onClose={close}
        />
      )}
      {open === 'reject' && (
        <ConfirmCommandDialog
          title={`Tolak ${docNo}?`}
          explanation={title}
          confirmLabel="Tolak"
          color="error"
          note={{ label: 'Alasan', required: true }}
          send={(reason) =>
            outcomeOf(
              browserApi.POST('/api/v1/approvals/steps/{id}/reject', { params, body: { reason } }),
            )
          }
          onClose={close}
        />
      )}
    </>
  );
}
