'use client';

import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { type Outcome, outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { TemporaryPasswordDialog } from './temporary-password-dialog';
import type { FormOptions, User } from './types';
import { UserFormDialog } from './user-form-dialog';

type Command = 'deactivate' | 'activate' | 'reset-password';

const COMMANDS: Record<Command, { label: string; explanation: string }> = {
  deactivate: {
    label: 'Nonaktifkan',
    explanation: 'User langsung keluar dari semua perangkat dan tidak bisa login lagi.',
  },
  activate: { label: 'Aktifkan', explanation: 'User bisa login lagi dengan password lamanya.' },
  'reset-password': {
    label: 'Reset password',
    explanation: 'User langsung keluar dari semua perangkat dan mendapat password sementara baru.',
  },
};

function send(command: Command, user: User): Promise<Outcome<{ temporaryPassword?: string }>> {
  const request = { params: { path: { id: user.id } }, body: { version: user.version } };
  switch (command) {
    case 'deactivate':
      return outcomeOf(browserApi.POST('/api/v1/users/{id}/deactivate', request));
    case 'activate':
      return outcomeOf(browserApi.POST('/api/v1/users/{id}/activate', request));
    case 'reset-password':
      return outcomeOf(browserApi.POST('/api/v1/users/{id}/reset-password', request));
  }
}

export function UserActions({ user, options }: { user: User; options: FormOptions }) {
  const router = useRouter();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState<'edit' | Command>();
  const [password, setPassword] = useState<string>();

  function choose(next: 'edit' | Command) {
    setAnchor(null);
    setOpen(next);
  }

  /** Juga dipakai saat batal, supaya penolakan karena data usang langsung teratasi. */
  function finish() {
    setOpen(undefined);
    router.refresh();
  }

  const command = open === 'edit' ? undefined : open;

  return (
    <>
      <Button
        size="small"
        aria-haspopup="menu"
        aria-label={`Kelola ${user.username}`}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        Kelola
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        <MenuItem onClick={() => choose('edit')}>Ubah role dan BU</MenuItem>
        <MenuItem onClick={() => choose('reset-password')}>Reset password</MenuItem>
        <MenuItem onClick={() => choose(user.active ? 'deactivate' : 'activate')}>
          {user.active ? 'Nonaktifkan' : 'Aktifkan'}
        </MenuItem>
      </Menu>

      {open === 'edit' && (
        <UserFormDialog options={options} user={user} onClose={finish} onSaved={finish} />
      )}
      {command && (
        <ConfirmCommandDialog
          title={`${COMMANDS[command].label} ${user.username}?`}
          explanation={COMMANDS[command].explanation}
          confirmLabel={COMMANDS[command].label}
          send={() => send(command, user)}
          onDone={(data) => setPassword(data?.temporaryPassword)}
          onClose={() => setOpen(undefined)}
        />
      )}
      {password && (
        <TemporaryPasswordDialog
          username={user.username}
          password={password}
          onClose={() => setPassword(undefined)}
        />
      )}
    </>
  );
}
