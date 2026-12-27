import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadManualJournalOptions } from '@/features/finance/load-manual-journal-options';
import { ManualJournalForm } from '@/features/finance/manual-journal-form';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Buat jurnal manual' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'manual-journal.manage')) return <AccessDenied />;
  return (
    <>
      <PageHeader title="Buat jurnal manual" />
      <ManualJournalForm options={await loadManualJournalOptions(await serverApi())} />
    </>
  );
}
