import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { IssueRequestForm } from '@/features/requests/issue-request-form';
import { NoDepartment } from '@/features/requests/no-department';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Permintaan barang baru' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'goods-request.create')) return <AccessDenied />;
  const api = await serverApi();
  const [departments, warehouses] = await Promise.all([
    loadOptions.myDepartments(api),
    loadOptions.warehouses(api),
  ]);
  return (
    <>
      <PageHeader title="Permintaan barang baru" />
      {departments.length === 0 ? (
        <NoDepartment />
      ) : (
        <IssueRequestForm departments={departments} warehouses={warehouses} />
      )}
    </>
  );
}
