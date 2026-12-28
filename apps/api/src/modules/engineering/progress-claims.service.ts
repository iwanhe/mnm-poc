import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
  EDITABLE,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { rupiah } from '../../platform/money/amounts.js';
import type { Upload } from '../../platform/files/upload.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import type {
  AcceptClaimDto,
  ClaimCommand,
  ClaimContentDto,
  ClaimDetailDto,
  ClaimReasonDto,
  ClaimRowDto,
  ClaimStatus,
  EvidenceKind,
  ProjectProgressDto,
  SaveContractAmountsDto,
  UpdateClaimDto,
} from './progress-claims.dto.js';
import { notLeaf } from './projects.service.js';
import { compareCodes, leavesOf } from './wbs.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);
const MAX_FILES = 20;

const full = {
  lines: { include: { wbs: { select: { code: true, name: true, contractAmount: true } } } },
  evidence: {
    include: { creator: { select: { displayName: true } } },
    orderBy: { id: 'asc' },
  },
  creator: { select: { displayName: true } },
  project: {
    select: {
      id: true,
      projectNo: true,
      name: true,
      status: true,
      businessUnitId: true,
      contractValue: true,
      retentionPct: true,
    },
  },
} as const satisfies Prisma.ProgressClaimInclude;

type Full = Prisma.ProgressClaimGetPayload<{ include: typeof full }>;

/**
 * Klaim progres (REQ-21.1 sampai 21.3). Satu proyek hanya punya satu klaim yang sedang berjalan,
 * jadi persen sebelumnya selalu dari klaim terakhir yang disetujui customer.
 */
@Injectable()
export class ProgressClaims implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: ClaimStatus) => {
      await tx.progressClaim.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('PC', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'CERTIFIED'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async ofProject(tx: Tx, ctx: ActorContext, projectId: string): Promise<ProjectProgressDto> {
    const project = await tx.project.findFirst({
      where: { id: projectId, businessUnitId: readableBusinessUnits(ctx) },
      include: {
        wbs: { where: { children: { none: {} } } },
        progressClaims: { orderBy: { id: 'desc' } },
      },
    });
    if (!project) throw documentNotFound();
    const pcts = await acceptedPcts(tx, projectId);
    const claimed = await claimedWbs(tx, projectId);
    const accepted = project.progressClaims.filter(({ status }) => status === 'ACCEPTED');
    const total = sumOf(accepted, (claim) => claim.grossAmount);
    const manages = managesIn(ctx, project.businessUnitId) && project.status === 'ACTIVE';
    const priced = sumOf(project.wbs, (wbs) => wbs.contractAmount).equals(project.contractValue);
    return {
      contractValue: project.contractValue.toFixed(2),
      accepted: total.toFixed(2),
      retained: sumOf(accepted, (claim) => claim.retentionAmount).toFixed(2),
      pct: total.times(100).dividedBy(project.contractValue).toDecimalPlaces(2).toFixed(),
      lines: project.wbs
        .sort((a, b) => compareCodes(a.code, b.code))
        .map(({ id, code, name, contractAmount }) => {
          const pct = pcts.get(id) ?? ZERO;
          return {
            wbsId: id,
            code,
            name,
            contractAmount: contractAmount.toFixed(2),
            claimed: claimed.has(id),
            pct: pct.toFixed(),
            accepted: valueAt(contractAmount, pct).toFixed(2),
          };
        }),
      claims: project.progressClaims.map(toRow),
      canSetAmounts:
        manages &&
        (!priced || project.progressClaims.every(({ status }) => status === 'CANCELLED')),
      canClaim: manages && priced && !project.progressClaims.some(isOpen),
    };
  }

  /**
   * Membagi nilai kontrak ke setiap pekerjaan. Terkunci sejak ada klaim, kecuali nilai kontraknya
   * bertambah: tambahannya dibagi ke pekerjaan yang belum pernah diklaim.
   */
  async saveAmounts(
    tx: Tx,
    ctx: ActorContext,
    projectId: string,
    { version, lines }: SaveContractAmountsDto,
  ): Promise<void> {
    const project = await this.lockProject(tx, ctx, projectId, version);
    const before = await tx.wbs.findMany({ where: { projectId } });
    const used = await tx.progressClaim.count({
      where: { projectId, status: { not: 'CANCELLED' } },
    });
    if (
      used > 0 &&
      sumOf(before, ({ contractAmount }) => contractAmount).equals(project.contractValue)
    ) {
      throw wrongStatus('Pembagian nilai kontrak tidak bisa diubah setelah ada klaim progres');
    }
    const leaves = await leavesOf(tx, projectId);
    if (lines.some(({ wbsId }) => !leaves.has(wbsId))) throw notLeaf();
    assertUnique(lines);
    const total = sumOf(lines, ({ amount }) => new Decimal(amount));
    if (!total.equals(project.contractValue)) {
      throw invalid(
        'CONTRACT_AMOUNTS_MISMATCH',
        `Jumlahnya ${rupiah(total)}, padahal nilai kontrak ${rupiah(project.contractValue)}`,
      );
    }
    // Yang sudah diklaim memakai nilai lamanya, jadi mengubahnya membuat sebagian tidak tertagih.
    const claimed = await claimedWbs(tx, projectId);
    const changed = before.find(
      ({ id, contractAmount }) =>
        claimed.has(id) &&
        !contractAmount.equals(lines.find(({ wbsId }) => wbsId === id)?.amount ?? 0),
    );
    if (changed) {
      throw wrongStatus(
        `${changed.code} ${changed.name} sudah pernah diklaim, jadi nilainya tidak bisa diubah. Masukkan tambahannya ke pekerjaan lain atau pekerjaan baru.`,
      );
    }
    await tx.wbs.updateMany({ where: { projectId }, data: { contractAmount: 0 } });
    for (const { wbsId, amount } of lines) {
      await tx.wbs.update({ where: { id: wbsId }, data: { contractAmount: amount } });
    }
    await tx.project.update({ where: { id: projectId }, data: { version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'project', 'contract_amounts_saved', projectId, {
      lines: lines.length,
    });
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ClaimDetailDto> {
    const row = await this.find(tx, ctx, id);
    const { project } = row;
    const commands = commandsFor(ctx, row);
    return {
      ...toRow(row),
      project: { id: project.id, docNo: project.projectNo },
      projectName: project.name,
      correctionReason: row.correctionReason,
      bastNo: row.bastNo,
      bastDate: row.bastDate && isoDate(row.bastDate),
      lines: row.lines
        .sort((a, b) => compareCodes(a.wbs.code, b.wbs.code))
        .map((line) => ({
          wbsId: line.wbsId,
          code: line.wbs.code,
          name: line.wbs.name,
          previousPct: line.previousPct.toFixed(),
          pct: line.pct.toFixed(),
          amount: line.amount.toFixed(2),
        })),
      evidence: row.evidence.map((file) => ({
        id: file.id,
        kind: file.kind as EvidenceKind,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
        createdBy: file.creator.displayName,
        createdAt: file.createdAt,
        removable: commands.includes('attach') && file.kind === kindFor(row.status),
      })),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      commands,
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'PC', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    projectId: string,
    content: ClaimContentDto,
  ): Promise<CreatedDocumentDto> {
    const project = await this.lockProject(tx, ctx, projectId);
    const claims = await tx.progressClaim.findMany({ where: { projectId } });
    const open = claims.find(isOpen);
    if (open) throw wrongStatus(`Selesaikan dulu klaim ${open.claimNo}`);
    const { lines, ...data } = await contentOf(tx, project, content);
    const claimNo = await this.documents.nextNumber(tx, ctx, 'PC', project.businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.progressClaim.create({
      data: { ...data, organizationId, projectId, claimNo, createdBy: ctx.userId },
      select: { id: true },
    });
    await tx.progressClaimLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, progressClaimId: id })),
    });
    await this.documents.record(tx, ctx, 'progress_claim', 'created', id, { claimNo });
    return { id, docNo: claimNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, ...content }: UpdateClaimDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const { lines, ...data } = await contentOf(tx, row.project, content);
    const { organizationId } = ctx;
    await tx.progressClaimLine.deleteMany({ where: { progressClaimId: id } });
    await tx.progressClaimLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, progressClaimId: id })),
    });
    await tx.progressClaim.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'progress_claim', 'updated', id);
  }

  /** Disertifikasi Manajer Engineering. Progres yang turun juga perlu Direktur (REQ-21.2). */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    if (!row.evidence.some(({ kind }) => kind === 'PROGRESS')) {
      throw invalid('EVIDENCE_REQUIRED', 'Lampirkan bukti progresnya dulu');
    }
    const lowers = row.lines.some(({ pct, previousPct }) => pct.lessThan(previousPct));
    await this.approvals.submit(tx, ctx, {
      docType: 'PC',
      docId: id,
      docNo: row.claimNo,
      title: `Klaim progres ${row.project.name}: ${row.description}`.slice(0, 200),
      amount: row.grossAmount.abs().toFixed(),
      businessUnitId: row.project.businessUnitId,
      steps: [{ role: 'ENGINEERING_MANAGER' }, ...(lowers ? [{ role: 'DIRECTOR' } as const] : [])],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'PC', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: ClaimReasonDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    await this.setStatus(tx, id, 'CANCELLED');
    await this.documents.record(tx, ctx, 'progress_claim', 'cancelled', id, { reason });
  }

  /** Persetujuan customer. Sejak ini klaimnya tetap, dan perubahannya lewat klaim koreksi. */
  async accept(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, bastNo, bastDate }: AcceptClaimDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'CERTIFIED') throw wrongStatus('Klaim ini belum disertifikasi');
    if (!row.evidence.some(({ kind }) => kind === 'BAST')) {
      throw invalid('EVIDENCE_REQUIRED', 'Lampirkan BAST yang ditandatangani customer dulu');
    }
    if (bastDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal BAST tidak boleh lebih dari hari ini');
    }
    if (bastDate < isoDate(row.claimDate)) {
      throw invalid('DATES_INVALID', 'Tanggal BAST tidak boleh sebelum tanggal klaim');
    }
    await tx.progressClaim.update({
      where: { id },
      data: {
        status: 'ACCEPTED',
        bastNo,
        bastDate: new Date(bastDate),
        version: { increment: 1 },
      },
    });
    await this.documents.record(tx, ctx, 'progress_claim', 'accepted', id, { bastNo });
  }

  /** Customer meminta perubahan, jadi klaimnya disertifikasi ulang. */
  async returnClaim(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: ClaimReasonDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'CERTIFIED') throw wrongStatus('Klaim ini belum disertifikasi');
    // Yang diunggah untuk BAST lama tidak boleh dipakai menerima klaim yang baru.
    await tx.progressEvidence.updateMany({
      where: { progressClaimId: id, kind: 'BAST' },
      data: { kind: 'PROGRESS' },
    });
    await this.setStatus(tx, id, 'REJECTED');
    await this.documents.record(tx, ctx, 'progress_claim', 'returned', id, { reason });
  }

  async attach(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    upload: Upload,
    storageKey: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id);
    const kind = kindFor(row.status);
    if (!kind) throw wrongStatus('Lampiran klaim ini tidak bisa diubah sekarang');
    if (row.evidence.length >= MAX_FILES) {
      throw invalid('TOO_MANY_FILES', `Satu klaim paling banyak ${MAX_FILES} lampiran`);
    }
    if (row.evidence.some(({ sha256 }) => sha256 === upload.sha256)) {
      throw new ConflictException({
        code: 'FILE_DUPLICATE',
        message: 'Berkas yang sama sudah dilampirkan',
      });
    }
    await tx.progressEvidence.create({
      data: {
        ...upload,
        kind,
        storageKey,
        organizationId: ctx.organizationId,
        progressClaimId: id,
        createdBy: ctx.userId,
      },
    });
    const { fileName, sha256 } = upload;
    await this.documents.record(tx, ctx, 'progress_claim', 'file_attached', id, {
      fileName,
      sha256,
    });
  }

  /** Mengembalikan nama berkas di penyimpanan, untuk dihapus setelah transaksinya selesai. */
  async detach(tx: Tx, ctx: ActorContext, id: string, evidenceId: string): Promise<string> {
    const row = await this.lock(tx, ctx, id);
    const file = row.evidence.find((line) => line.id === evidenceId);
    if (!file) throw documentNotFound();
    if (file.kind !== kindFor(row.status)) {
      throw wrongStatus('Lampiran ini tidak bisa dihapus sekarang');
    }
    await tx.progressEvidence.delete({ where: { id: evidenceId } });
    await this.documents.record(tx, ctx, 'progress_claim', 'file_removed', id, {
      fileName: file.fileName,
      sha256: file.sha256,
    });
    return file.storageKey;
  }

  async file(tx: Tx, ctx: ActorContext, id: string, evidenceId: string) {
    const file = (await this.find(tx, ctx, id)).evidence.find((line) => line.id === evidenceId);
    if (!file) throw documentNotFound();
    return file;
  }

  private async find(tx: Tx, ctx: ActorContext, id: string): Promise<Full> {
    const row = await tx.progressClaim.findFirst({
      where: { id, project: { businessUnitId: readableBusinessUnits(ctx) } },
      include: full,
    });
    if (!row) throw documentNotFound();
    return row;
  }

  private async lockProject(tx: Tx, ctx: ActorContext, id: string, version?: number) {
    await this.documents.lock(tx, 'project', id, version);
    const project = await tx.project.findUniqueOrThrow({ where: { id } });
    assertCanActIn(ctx, project.businessUnitId);
    assertRunning(project.status);
    return project;
  }

  /** Proyeknya terkunci lebih dulu, jadi progresnya tidak berubah di tengah jalan. */
  private async lock(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Full> {
    const found = await tx.progressClaim.findUnique({ where: { id }, select: { projectId: true } });
    if (!found) throw documentNotFound();
    await this.lockProject(tx, ctx, found.projectId);
    await this.documents.lock(tx, 'progress_claim', id, version);
    return tx.progressClaim.findUniqueOrThrow({ where: { id }, include: full });
  }

  private async setStatus(tx: Tx, id: string, status: ClaimStatus): Promise<void> {
    await tx.progressClaim.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }
}

const isOpen = ({ status }: { status: string }) => !['ACCEPTED', 'CANCELLED'].includes(status);

function assertRunning(status: string): void {
  if (status !== 'ACTIVE') throw wrongStatus('Proyek ini sedang tidak berjalan');
}

/** Lampiran yang diunggah pada tahap ini: bukti progres, atau BAST setelah disertifikasi. */
const kindFor = (status: string): EvidenceKind | null =>
  EDITABLE.includes(status) ? 'PROGRESS' : status === 'CERTIFIED' ? 'BAST' : null;

/** Persen terakhir yang disetujui customer per pekerjaan. */
async function acceptedPcts(tx: Tx, projectId: string): Promise<Map<string, Amount>> {
  const lines = await tx.progressClaimLine.findMany({
    where: { progressClaim: { projectId, status: 'ACCEPTED' } },
    orderBy: { progressClaimId: 'asc' },
  });
  return new Map(lines.map(({ wbsId, pct }) => [wbsId, pct]));
}

/** Pekerjaan yang ada di klaim yang tidak dibatalkan. */
async function claimedWbs(tx: Tx, projectId: string): Promise<Set<string>> {
  const lines = await tx.progressClaimLine.findMany({
    where: { progressClaim: { projectId, status: { not: 'CANCELLED' } } },
    select: { wbsId: true },
  });
  return new Set(lines.map(({ wbsId }) => wbsId));
}

/** Memeriksa isi klaim, lalu menghitung nilai tambahannya dan retensinya. */
async function contentOf(
  tx: Tx,
  project: { id: string; contractValue: Amount; retentionPct: Amount },
  { claimDate, description, correctionReason, lines }: ClaimContentDto,
) {
  if (claimDate > (await today(tx))) {
    throw invalid('DATE_IN_FUTURE', 'Tanggal klaim tidak boleh lebih dari hari ini');
  }
  assertUnique(lines);
  const wbs = new Map(
    (await tx.wbs.findMany({ where: { projectId: project.id, children: { none: {} } } })).map(
      (row) => [row.id, row],
    ),
  );
  if (!sumOf([...wbs.values()], (row) => row.contractAmount).equals(project.contractValue)) {
    throw invalid('CONTRACT_AMOUNTS_MISMATCH', 'Bagi dulu nilai kontrak ke setiap pekerjaan');
  }
  const pcts = await acceptedPcts(tx, project.id);
  const changed = lines.flatMap(({ wbsId, pct }) => {
    const row = wbs.get(wbsId);
    if (!row) throw notLeaf();
    const now = new Decimal(pct);
    const previousPct = pcts.get(wbsId) ?? ZERO;
    if (now.equals(previousPct)) return [];
    if (now.lessThan(previousPct) && !correctionReason) {
      throw invalid(
        'PROGRESS_DECREASED',
        `Progres ${row.code} ${row.name} turun dari ${previousPct.toFixed().replace('.', ',')}%. Isi alasan koreksinya.`,
      );
    }
    const amount = valueAt(row.contractAmount, now).minus(valueAt(row.contractAmount, previousPct));
    return [{ wbsId, previousPct, pct: now, amount }];
  });
  if (changed.length === 0) throw invalid('CLAIM_EMPTY', 'Belum ada progres yang berubah');
  const grossAmount = sumOf(changed, ({ amount }) => amount);
  // Dari jumlah kumulatif, jadi pembulatannya tidak menumpuk dari klaim ke klaim.
  const before = sumOf([...wbs.values()], (row) =>
    valueAt(row.contractAmount, pcts.get(row.id) ?? ZERO),
  );
  const retentionAmount = valueAt(before.plus(grossAmount), project.retentionPct).minus(
    valueAt(before, project.retentionPct),
  );
  return {
    claimDate: new Date(claimDate),
    description,
    correctionReason: changed.some((line) => line.pct.lessThan(line.previousPct))
      ? correctionReason
      : null,
    grossAmount,
    retentionAmount,
    lines: changed,
  };
}

function assertUnique(lines: { wbsId: string }[]): void {
  if (new Set(lines.map(({ wbsId }) => wbsId)).size < lines.length) {
    throw invalid('LINE_DUPLICATE', 'Satu pekerjaan hanya boleh satu baris');
  }
}

const managesIn = (ctx: ActorContext, businessUnitId: string) =>
  permissionsOf(ctx.roles).includes('project.manage') && ctx.buIds.includes(businessUnitId);

function commandsFor(ctx: ActorContext, { status, project }: Full): ClaimCommand[] {
  if (!managesIn(ctx, project.businessUnitId) || project.status !== 'ACTIVE') return [];
  if (EDITABLE.includes(status)) return ['update', 'attach', 'submit', 'cancel'];
  if (status === 'SUBMITTED') return ['withdraw'];
  return status === 'CERTIFIED' ? ['attach', 'accept', 'return'] : [];
}

const toRow = (row: Prisma.ProgressClaimGetPayload<object>): ClaimRowDto => ({
  id: row.id,
  claimNo: row.claimNo,
  status: row.status as ClaimStatus,
  claimDate: isoDate(row.claimDate),
  description: row.description,
  grossAmount: row.grossAmount.toFixed(2),
  retentionAmount: row.retentionAmount.toFixed(2),
  netAmount: row.grossAmount.minus(row.retentionAmount).toFixed(2),
});

const valueAt = (amount: Amount, pct: Amount): Amount =>
  amount.times(pct).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

const sumOf = <T>(rows: readonly T[], value: (row: T) => Amount): Amount =>
  rows.reduce((total, row) => total.plus(value(row)), ZERO);

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
