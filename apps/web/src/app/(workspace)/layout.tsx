import type { ReactNode } from 'react';
import { requireUser } from '@/features/auth/current-user';
import { AppShell } from '@/features/shell/app-shell';
import { navigationFor } from '@/features/shell/navigation';

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  return (
    <AppShell
      sections={navigationFor(user.permissions)}
      user={{
        displayName: user.displayName,
        roles: user.roles.map((role) => role.name).join(', '),
      }}
    >
      {children}
    </AppShell>
  );
}
