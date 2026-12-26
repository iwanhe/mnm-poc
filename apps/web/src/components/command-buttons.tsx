'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import type { Outcome } from '@/lib/api-problem';
import { ConfirmCommandDialog } from './confirm-command-dialog';

export interface Command {
  label: string;
  explanation: string;
  /** Tombol sekunder, misalnya untuk menarik atau membatalkan. */
  secondary?: boolean;
  note?: { label: string; required: boolean };
  send: (note: string) => Promise<Outcome<unknown>>;
}

/** Tombol command dokumen, masing-masing dengan konfirmasi. */
export function CommandButtons({ docNo, commands }: { docNo: string; commands: Command[] }) {
  const [open, setOpen] = useState<Command>();
  return (
    <>
      {commands.map((command) => (
        <Button
          key={command.label}
          variant={command.secondary ? 'outlined' : 'contained'}
          onClick={() => setOpen(command)}
        >
          {command.label}
        </Button>
      ))}
      {open && (
        <ConfirmCommandDialog
          title={`${open.label} ${docNo}?`}
          explanation={open.explanation}
          confirmLabel={open.label}
          {...(open.note && { note: open.note })}
          send={open.send}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
