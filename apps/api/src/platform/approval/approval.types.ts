import type { RoleCode } from '../auth/roles.js';
import type { ActorContext } from '../db/actor-context.js';
import type { Tx } from '../db/db.service.js';
import type { DocType } from '../numbering/numbering.service.js';

/** Admin Sistem dan Auditor tidak pernah menjadi approver. */
export type ApproverRole = Exclude<RoleCode, 'SYSTEM_ADMIN' | 'AUDITOR'>;

export interface ApprovalStepRequest {
  role: ApproverRole;
  /**
   * Orang tertentu, misalnya supervisor departemen pemohon. Hanya ia atau penggantinya yang
   * bisa memutuskan. Kosong berarti siapa pun yang punya role ini di BU dokumen.
   */
  assigneeId?: string | undefined;
}

export interface ApprovalRequest {
  docType: DocType;
  docId: string;
  docNo: string;
  /** Ringkasan satu baris untuk daftar approval. */
  title: string;
  amount?: string | undefined;
  /** Null untuk dokumen yang berlaku di semua BU. */
  businessUnitId: string | null;
  /** Berurutan: langkah berikutnya terbuka setelah yang sebelumnya disetujui. */
  steps: [ApprovalStepRequest, ...ApprovalStepRequest[]];
}

export interface ApprovedDocument {
  docType: DocType;
  docId: string;
  docNo: string;
}

/**
 * Didaftarkan modul pemilik dokumen. Dipanggil di transaksi yang sama dengan keputusannya,
 * dan hanya di sinilah status dokumen berubah.
 */
export interface ApprovalHandler {
  onApproved(tx: Tx, ctx: ActorContext, document: ApprovedDocument): Promise<void>;
  onRejected(tx: Tx, ctx: ActorContext, document: ApprovedDocument, reason: string): Promise<void>;
  onWithdrawn(tx: Tx, ctx: ActorContext, document: ApprovedDocument): Promise<void>;
}
