import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { RecipeForm } from '@/features/production/recipe-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah recipe' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const recipe = await loadDocument(
    api.GET('/api/v1/recipe-versions/{id}', { params: { path: { id } } }),
  );
  if (!recipe.commands.includes('update')) redirect(`/produksi/recipe/${id}`);
  const workCenters = await loadOptions.workCenters(api, recipe.businessUnit.id);
  return (
    <>
      <PageHeader title={`Ubah ${recipe.recipeNo} v${recipe.versionNo}`} />
      <RecipeForm recipe={recipe} businessUnits={[]} workCenters={workCenters} />
    </>
  );
}
