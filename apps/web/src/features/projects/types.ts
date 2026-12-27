import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Project = Schemas['ProjectDetailDto'];
export type ProjectBudget = Schemas['ProjectBudgetDto'];
export type ProjectCostType = Schemas['ProjectCostType'];

export const PROJECT_STATUSES: Record<Schemas['ProjectStatus'], string> = {
  PLANNING: 'Perencanaan',
  ACTIVE: 'Berjalan',
  CLOSED: 'Ditutup',
  CANCELLED: 'Dibatalkan',
};

export const BUDGET_STATUSES: Record<Schemas['BudgetStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Berlaku',
  SUPERSEDED: 'Digantikan',
};

export const PROJECT_COST_TYPES: Record<ProjectCostType, string> = {
  MATERIAL: 'Material',
  SUBCON: 'Subkon',
  LABOUR: 'Tenaga kerja',
  MACHINE: 'Mesin',
  OVERHEAD: 'Overhead',
};
