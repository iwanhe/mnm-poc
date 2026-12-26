import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ToolLoanForm } from '@/features/requests/tool-loan-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah peminjaman' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const loan = await loadDocument(api.GET('/api/v1/tool-loans/{id}', { params: { path: { id } } }));
  if (!loan.commands.includes('update')) redirect(`/pinjam-tools/${id}`);
  return (
    <>
      <PageHeader title={`Ubah ${loan.loanNo}`} />
      <ToolLoanForm loan={loan} departments={await loadOptions.myDepartments(api)} />
    </>
  );
}
