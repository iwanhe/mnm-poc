import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { constantSql, sql } from '../../platform/db/sql.js';
import type { MasterQuery } from '../../platform/http/fields.js';

const MASTERS = {
  business_unit: { table: 'core.business_unit', label: 'Business Unit' },
  department: { table: 'mdm.department', label: 'Departemen' },
  warehouse: { table: 'mdm.warehouse', label: 'Gudang' },
  location: { table: 'mdm.location', label: 'Lokasi' },
  bin: { table: 'mdm.bin', label: 'Bin' },
  uom: { table: 'mdm.uom', label: 'Satuan' },
  uom_conversion: { table: 'mdm.uom_conversion', label: 'Konversi satuan' },
  item_type: { table: 'mdm.item_type', label: 'Tipe item' },
  item_category: { table: 'mdm.item_category', label: 'Kategori item' },
  reason_code: { table: 'mdm.reason_code', label: 'Kode alasan' },
  currency: { table: 'mdm.currency', label: 'Mata uang' },
  payment_term: { table: 'mdm.payment_term', label: 'Termin pembayaran' },
  vendor: { table: 'mdm.vendor', label: 'Vendor' },
  customer: { table: 'mdm.customer', label: 'Customer' },
  item: { table: 'mdm.item', label: 'Item' },
  work_center: { table: 'production.work_center', label: 'Mesin' },
  account: { table: 'finance.account', label: 'Akun' },
  bank_account: { table: 'finance.bank_account', label: 'Rekening' },
  tax_rate: { table: 'finance.tax_rate', label: 'Tarif pajak' },
  posting_rule: { table: 'finance.posting_rule', label: 'Aturan posting' },
} as const;

export type Master = keyof typeof MASTERS;

/**
 * Aturan yang sama untuk semua master: penguncian versi, kode unik, induk harus aktif,
 * dan pencatatan audit. Semua method menerima `tx` dari pemanggilnya.
 */
@Injectable()
export class MasterRecords {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** Mengunci baris sampai transaksi selesai, dan menolak perubahan dari data yang usang. */
  async lock(tx: Tx, master: Master, id: string, version: number): Promise<void> {
    const { table, label } = MASTERS[master];
    const [row] = await tx.$queryRaw<{ version: number }[]>(
      sql`select version from ${constantSql(table)} where id = ${id}::uuid for update`,
    );
    if (!row) {
      throw new NotFoundException({
        code: 'MASTER_NOT_FOUND',
        message: `${label} tidak ditemukan`,
      });
    }
    if (row.version !== version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: `${label} sudah diubah orang lain. Muat ulang, lalu coba lagi.`,
      });
    }
  }

  /**
   * Memastikan induknya ada dan aktif. Kunci `for share` menahan penonaktifan induk sampai
   * transaksi ini selesai, jadi tidak pernah ada anak aktif di bawah induk yang nonaktif.
   */
  async requireActive(tx: Tx, master: Master, id: string): Promise<void> {
    const { table, label } = MASTERS[master];
    const [row] = await tx.$queryRaw<{ active: boolean }[]>(
      sql`select active from ${constantSql(table)} where id = ${id}::uuid for share`,
    );
    if (!row) {
      throw new BadRequestException({ code: 'PARENT_UNKNOWN', message: `${label} tidak dikenal` });
    }
    if (!row.active) {
      throw new ConflictException({ code: 'PARENT_INACTIVE', message: `${label} sudah nonaktif` });
    }
  }

  /** `insert` memakai `skipDuplicates`, jadi hasil kosong berarti kodenya sudah dipakai. */
  async create<D extends Prisma.InputJsonObject & { code: string }>(
    tx: Tx,
    ctx: ActorContext,
    master: Master,
    data: D,
    insert: (row: D & { organizationId: string }) => Promise<{ id: string }[]>,
  ): Promise<void> {
    const [created] = await insert({ ...data, organizationId: ctx.organizationId });
    if (!created) throw codeTaken(data.code);
    await this.record(tx, ctx, master, 'created', created.id, data);
  }

  /** Dipanggil setelah `lock`. */
  async update<D extends Prisma.InputJsonObject>(
    tx: Tx,
    ctx: ActorContext,
    master: Master,
    id: string,
    changes: D,
    save: (row: D & { version: { increment: number } }) => Promise<unknown>,
  ): Promise<void> {
    await save({ ...changes, version: { increment: 1 } });
    await this.record(tx, ctx, master, 'updated', id, changes);
  }

  /** Dipanggil setelah `lock`. */
  async setActive(
    tx: Tx,
    ctx: ActorContext,
    master: Master,
    id: string,
    active: boolean,
  ): Promise<void> {
    await tx.$executeRaw(
      sql`update ${constantSql(MASTERS[master].table)}
             set active = ${active}, version = version + 1, updated_at = now()
           where id = ${id}::uuid`,
    );
    await this.record(tx, ctx, master, active ? 'activated' : 'deactivated', id);
  }

  record(
    tx: Tx,
    ctx: ActorContext,
    master: Master,
    change: 'created' | 'updated' | 'activated' | 'deactivated',
    entityId: string,
    details?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action: `${master}.${change}`,
      actorUserId: ctx.userId,
      entityType: master,
      entityId,
      ...(details && { details }),
    });
  }
}

export function codeTaken(code: string): ConflictException {
  return new ConflictException({ code: 'CODE_TAKEN', message: `Kode ${code} sudah dipakai` });
}

export function stillInUse(message: string): ConflictException {
  return new ConflictException({ code: 'STILL_IN_USE', message });
}

/** Bagian query yang sama untuk semua daftar master. */
export function pageOf({ page, pageSize, sort }: MasterQuery) {
  const direction = sort.startsWith('-') ? 'desc' : 'asc';
  const byCode = { code: direction } as const;
  return {
    orderBy: sort.endsWith('name') ? [{ name: direction } as const, byCode] : [byCode],
    skip: (page - 1) * pageSize,
    take: pageSize,
  };
}

export function matching({ search, active }: MasterQuery) {
  const contains = { contains: search ?? '', mode: 'insensitive' } as const;
  return {
    ...(active !== undefined && { active }),
    ...(search && { OR: [{ code: contains }, { name: contains }] }),
  };
}
