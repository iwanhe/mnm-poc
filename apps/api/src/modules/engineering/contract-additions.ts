import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { type DocumentsService, wrongStatus } from '../../platform/documents/documents.service.js';

type Amount = InstanceType<typeof Decimal>;

export interface ContractAddition {
  id: string;
  docNo: string;
  /** Tanggal customer menerimanya, YYYY-MM-DD. */
  acceptedOn: string;
  amount: Amount;
}

/** Tambahan nilai kontrak dari quotation yang diterima customer, yang terlama lebih dulu. */
export const additionsOf = (tx: Tx, projectId: string): Promise<ContractAddition[]> =>
  tx.$queryRaw<ContractAddition[]>`
    select quotation_id as id, quotation_no as "docNo", accepted_on::text as "acceptedOn", amount
      from engineering.contract_addition where project_id = ${projectId}::uuid
     order by accepted_on, quotation_id`;

/** Nilai kontrak hanya bertambah selama proyeknya berjalan. Proyeknya terkunci sampai selesai. */
export async function lockRunning(tx: Tx, documents: DocumentsService, projectId: string) {
  await documents.lock(tx, 'project', projectId);
  const project = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
  if (project.status !== 'ACTIVE') {
    throw wrongStatus(
      `Quotation tambahan hanya untuk proyek yang berjalan, sedangkan ${project.projectNo} belum berjalan atau sudah ditutup`,
    );
  }
  return project;
}

/** Dipanggil sekali per quotation, saat customer menerimanya. */
export async function addToContract(
  tx: Tx,
  ctx: ActorContext,
  documents: DocumentsService,
  projectId: string,
  { quotationNo, amount }: { quotationNo: string; amount: Amount },
): Promise<void> {
  const { contractValue } = await lockRunning(tx, documents, projectId);
  const total = contractValue.plus(amount);
  await tx.project.update({
    where: { id: projectId },
    data: { contractValue: total, version: { increment: 1 } },
  });
  await documents.record(tx, ctx, 'project', 'contract_increased', projectId, {
    quotationNo,
    amount: amount.toFixed(2),
    contractValue: total.toFixed(2),
  });
}
