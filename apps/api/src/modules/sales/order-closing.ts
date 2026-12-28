import { wrongStatus } from '../../platform/documents/documents.service.js';

/** Sedang menunggu Direktur menutupnya. */
export const isClosing = ({
  status,
  closeReason,
}: {
  status: string;
  closeReason: string | null;
}) => status === 'CONFIRMED' && closeReason !== null;

/** Selama itu isinya tidak boleh berubah, supaya yang diputuskan Direktur sama dengan yang diajukan. */
export function assertNotClosing(order: { status: string; closeReason: string | null }): void {
  if (isClosing(order)) throw wrongStatus('Penutupan Sales Order ini sedang menunggu Direktur');
}
