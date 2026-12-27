import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { RecipeForm } from '@/features/production/recipe-form';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Recipe baru' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'recipe.create')) return <AccessDenied />;
  const api = await serverApi();
  const [businessUnits, workCenters] = await Promise.all([
    loadOptions.businessUnits(api),
    loadOptions.workCenters(api),
  ]);
  return (
    <>
      <PageHeader title="Recipe baru" />
      <RecipeForm businessUnits={businessUnits} workCenters={workCenters} />
    </>
  );
}
