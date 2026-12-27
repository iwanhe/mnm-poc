import { MATERIAL_GROUPS } from '../master-data/reference.dto.js';

export const COST_TYPES = [...MATERIAL_GROUPS, 'LABOUR', 'MACHINE', 'SUBCON', 'OVERHEAD'] as const;
export type CostType = (typeof COST_TYPES)[number];
