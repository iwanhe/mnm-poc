import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { loadDestinations } from '@/features/stock/load-destinations';
import { loadTransfer } from '@/features/stock/load-transfer';
import { TransferForm } from '@/features/stock/transfer-form';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah transfer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const api = await serverApi();
  const transfer = await loadTransfer(api, (await params).id);
  if (!transfer.commands.includes('update')) redirect(`/stok/transfer/${transfer.id}`);
  return (
    <>
      <PageHeader title={`Ubah ${transfer.transferNo}`} />
      <TransferForm transfer={transfer} destinations={await loadDestinations(api)} />
    </>
  );
}
