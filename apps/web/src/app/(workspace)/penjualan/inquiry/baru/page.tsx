import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { InquiryForm } from '@/features/sales/inquiry-form';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Inquiry baru' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'inquiry.create')) return <AccessDenied />;
  const api = await serverApi();
  const [customers, uoms] = await Promise.all([loadOptions.customers(api), loadOptions.uoms(api)]);
  return (
    <>
      <PageHeader title="Inquiry baru" />
      <InquiryForm customers={customers} uoms={uoms} />
    </>
  );
}
