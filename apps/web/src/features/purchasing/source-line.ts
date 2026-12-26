import type { FormField } from '@/components/form-field';

/** Isian yang mengenali baris PR asal, dipakai form RFQ dan PO. */
export const sourceFields = (requisitionLineId: string, parts: string[]): FormField[] => [
  { type: 'hidden', name: 'requisitionLineId', label: '', value: requisitionLineId },
  { type: 'fixed', name: 'source', label: 'Barang', value: parts.join(' | '), wide: true },
];
