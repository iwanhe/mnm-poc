import type { components } from '@mbms/api-client';
import { formatDecimal } from '@/lib/format';

type Schemas = components['schemas'];

export type Spec = Schemas['SpecDto'];
export type LotInspections = Schemas['LotInspectionsDto'];
export type Decision = Schemas['QcDecision'];

export const DECISIONS: Record<Decision, string> = {
  PASS: 'Lolos',
  PASS_WITH_NOTE: 'Lolos dengan catatan',
  HOLD: 'Tetap ditahan',
  REWORK: 'Kerjakan ulang',
  REJECT: 'Tolak',
};

export const INSPECTION_STATES: Record<Schemas['InspectionState'], string> = {
  WAITING: 'Menunggu keputusan',
  DECIDED: 'Sudah diputuskan',
};

interface Limits {
  minValue: string | null;
  maxValue: string | null;
  unit: string | null;
}

/** Tanpa batas berarti dinilai dengan mata. */
export const isMeasured = ({ minValue, maxValue }: Pick<Limits, 'minValue' | 'maxValue'>) =>
  minValue !== null || maxValue !== null;

export function limitsOf({ minValue, maxValue, unit }: Limits): string {
  const suffix = unit ? ` ${unit}` : '';
  if (minValue !== null && maxValue !== null) {
    return `${formatDecimal(minValue)} sampai ${formatDecimal(maxValue)}${suffix}`;
  }
  if (minValue !== null) return `Minimal ${formatDecimal(minValue)}${suffix}`;
  if (maxValue !== null) return `Maksimal ${formatDecimal(maxValue)}${suffix}`;
  return 'Dinilai dengan mata';
}
