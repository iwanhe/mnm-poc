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

export type WorkOrder = Schemas['WorkOrderDetailDto'];
export type WorkOrderType = Schemas['WorkOrderType'];

export const WORK_ORDER_TYPES: Record<WorkOrderType, string> = {
  FABRICATION: 'Fabrikasi',
  MACHINING: 'Machining',
  INSTALLATION: 'Instalasi',
  REWORK: 'Rework',
};

export const WORK_ORDER_STATUSES: Record<Schemas['WorkOrderStatus'], string> = {
  DRAFT: 'Draft',
  RELEASED: 'Dirilis',
  IN_PROGRESS: 'Berjalan',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

export type ProjectProgress = Schemas['ProjectProgressDto'];
export type ProgressClaim = Schemas['ClaimDetailDto'];

export const CLAIM_STATUSES: Record<Schemas['ClaimStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu sertifikasi',
  REJECTED: 'Perlu diperbaiki',
  CERTIFIED: 'Menunggu customer',
  ACCEPTED: 'Disetujui customer',
  CANCELLED: 'Dibatalkan',
};

export type ProjectForecast = Schemas['ProjectForecastDto'];
