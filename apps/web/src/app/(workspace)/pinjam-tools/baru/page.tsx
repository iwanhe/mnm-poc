import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { NoDepartment } from '@/features/requests/no-department';
import { ToolLoanForm } from '@/features/requests/tool-loan-form';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Pinjam tools' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'goods-request.create')) return <AccessDenied />;
  const departments = await loadOptions.myDepartments(await serverApi());
  return (
    <>
      <PageHeader title="Pinjam tools" />
      {departments.length === 0 ? <NoDepartment /> : <ToolLoanForm departments={departments} />}
    </>
  );
}
