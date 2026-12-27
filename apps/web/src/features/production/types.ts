import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Recipe = Schemas['RecipeVersionDto'];
export type RecipeStatus = Schemas['RecipeStatus'];

export type Job = Schemas['JobDetailDto'];
export type JobStatus = Schemas['JobStatus'];

export type LocationType = Schemas['LocationType'];
export type JobCost = Schemas['JobCostDto'];
export type JobProduction = Schemas['JobProductionDto'];
export type JobMaterials = Schemas['JobMaterialsDto'];
export type MaterialAddition = Schemas['MaterialAdditionDto'];

export const ADDITION_STATUSES: Record<Schemas['AdditionStatus'], string> = {
  SUBMITTED: 'Menunggu approval',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  WITHDRAWN: 'Ditarik',
};

export const JOB_TYPES: Record<Schemas['JobType'], string> = {
  REGULAR: 'Reguler',
  PROOF: 'Proof',
  SERVICE: 'Jasa',
  INTERNAL: 'Kebutuhan sendiri',
  TRIAL: 'Trial',
  REWORK: 'Rework',
};

export const JOB_STATUSES: Record<JobStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  IN_PROGRESS: 'Berjalan',
  COMPLETED: 'Selesai',
  CLOSED: 'Ditutup',
  CANCELLED: 'Dibatalkan',
};

export const RECIPE_STATUSES: Record<RecipeStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Berlaku',
  OBSOLETE: 'Tidak berlaku',
};
