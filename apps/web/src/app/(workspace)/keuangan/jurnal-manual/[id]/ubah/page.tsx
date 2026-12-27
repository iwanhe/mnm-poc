import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { loadManualJournalOptions } from '@/features/finance/load-manual-journal-options';
import { ManualJournalForm } from '@/features/finance/manual-journal-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah jurnal manual' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const journal = await loadDocument(
    api.GET('/api/v1/manual-journals/{id}', { params: { path: { id } } }),
  );
  if (!journal.commands.includes('update')) redirect(`/keuangan/jurnal-manual/${id}`);
  return (
    <>
      <PageHeader title={`Ubah ${journal.documentNo}`} />
      <ManualJournalForm journal={journal} options={await loadManualJournalOptions(api)} />
    </>
  );
}
