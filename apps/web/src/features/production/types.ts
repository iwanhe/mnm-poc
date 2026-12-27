import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Recipe = Schemas['RecipeVersionDto'];
export type RecipeStatus = Schemas['RecipeStatus'];

export const RECIPE_STATUSES: Record<RecipeStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Berlaku',
  OBSOLETE: 'Tidak berlaku',
};
