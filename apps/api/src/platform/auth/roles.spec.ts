import { describe, expect, it } from 'vitest';
import type { ActorContext } from '../db/actor-context.js';
import { assertCanActIn, readableBusinessUnits } from './bu-access.js';
import {
  accessProblem,
  type Permission,
  PERMISSIONS,
  permissionsOf,
  readsAllBusinessUnits,
  ROLE_CODES,
  type RoleCode,
} from './roles.js';

const rolesWith = (permission: Permission) =>
  ROLE_CODES.filter((role) => permissionsOf([role]).includes(permission)).sort();

const everyoneExcept = (...excluded: RoleCode[]) =>
  ROLE_CODES.filter((role) => !excluded.includes(role)).sort();

describe('matriks hak akses', () => {
  // FRS memberi ADMIN hak di REQ-3.2 s.d. 3.9; dicabut oleh keputusan 26 Desember 2026.
  it.each<[string, Permission, RoleCode[]]>([
    ['REQ-3.2', 'master-data.manage', ['MASTER_DATA']],
    ['REQ-3.3', 'item-request.create', everyoneExcept('SYSTEM_ADMIN', 'AUDITOR')],
    [
      'data pribadi',
      'tax-id.read',
      ['AUDITOR', 'DIRECTOR', 'FINANCE', 'MASTER_DATA', 'PROCUREMENT'],
    ],
    [
      'request item lain',
      'item-request-all.read',
      ['AUDITOR', 'DIRECTOR', 'FINANCE', 'MASTER_DATA'],
    ],
    ['REQ-5.15', 'approval.decide', everyoneExcept('SYSTEM_ADMIN', 'AUDITOR')],
    ['REQ-3.4', 'customer-request.create', ['MASTER_DATA', 'SALES']],
    ['buku besar', 'finance.read', ['AUDITOR', 'DIRECTOR', 'FINANCE']],
    ['akun dan periode', 'finance-setup.manage', ['FINANCE']],
    ['nilai stok', 'stock-value.read', ['AUDITOR', 'DIRECTOR', 'FINANCE']],
    ['REQ-3.5', 'stock.post', ['WAREHOUSE']],
    ['REQ-3.6', 'stock-transfer.create', ['PPIC', 'PRODUCTION_OPERATOR', 'WAREHOUSE']],
    ['REQ-5.11', 'stock-transfer.receive', ['WAREHOUSE']],
    ['transfer', 'stock-transfer.read', everyoneExcept('SYSTEM_ADMIN')],
    ['REQ-3.7', 'goods-request.create', ['DEPT_SUPERVISOR', 'DEPT_USER']],
    [
      'permintaan barang',
      'goods-request-all.read',
      ['AUDITOR', 'DIRECTOR', 'FINANCE', 'WAREHOUSE'],
    ],
    ['opname', 'stock-count.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'PPIC', 'WAREHOUSE']],
    ['REQ-3.8 rencana', 'stock-count.plan', ['FINANCE']],
    ['REQ-3.8 snapshot', 'stock-count.snapshot', ['PPIC']],
    ['REQ-3.8 hitung', 'stock-count.enter', ['WAREHOUSE']],
    ['K-11', 'lot-quality.update', ['QC_SUPERVISOR']],
    ['spesifikasi uji', 'qc-spec.manage', ['QC_SUPERVISOR']],
    ['hasil uji', 'inspection.create', ['QC']],
    [
      'PR',
      'purchase-requisition.create',
      ['DEPT_SUPERVISOR', 'DEPT_USER', 'PPIC', 'PROJECT_MANAGER'],
    ],
    ['PR lain', 'purchase-requisition-all.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'PROCUREMENT']],
    ['RFQ', 'rfq.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'PROCUREMENT']],
    ['PO', 'purchase-order.create', ['PROCUREMENT']],
    ['harga beli', 'purchase-price.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'PROCUREMENT']],
    ['GR', 'goods-receipt.create', ['WAREHOUSE']],
    ['jasa vendor', 'service-receipt.create', ['PRODUCTION_MANAGER', 'PROJECT_MANAGER']],
    ['tarif mesin', 'work-rate.read', ['AUDITOR', 'DIRECTOR', 'FINANCE']],
    ['ubah tarif', 'work-rate.manage', ['FINANCE']],
    ['K-03 recipe', 'recipe.create', ['PPIC', 'PRODUCTION_MANAGER']],
    ['REQ-17.10 biaya', 'estimate.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'SALES']],
    ['REQ-17.10 margin', 'quotation.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'SALES']],
    ['quotation', 'quotation.create', ['SALES']],
    ['harga jual', 'sales-price.read', ['AUDITOR', 'DIRECTOR', 'FINANCE', 'SALES']],
    ['SO', 'sales-order.create', ['SALES']],
    ['surat jalan', 'delivery.create', ['WAREHOUSE']],
    ['tanda terima', 'delivery.confirm', ['SALES']],
    ['Job Order', 'job.create', ['PPIC', 'SALES']],
    ['pesan material', 'job-material.reserve', ['PPIC', 'WAREHOUSE']],
    ['staging', 'job-material.stage', ['WAREHOUSE']],
    ['pakai material', 'job-material.issue', ['PRODUCTION_OPERATOR']],
    ['K-09', 'material-addition.create', ['PPIC', 'PRODUCTION_OPERATOR']],
    ['laporan produksi', 'production-report.create', ['PRODUCTION_OPERATOR']],
    ['terima hasil', 'job-output.receive', ['WAREHOUSE']],
    [
      'proyek',
      'project.read',
      [
        'AUDITOR',
        'DIRECTOR',
        'ENGINEERING_MANAGER',
        'FINANCE',
        'PROCUREMENT',
        'PROJECT_MANAGER',
        'SALES',
        'WAREHOUSE',
      ],
    ],
    [
      'nilai proyek',
      'project-cost.read',
      ['AUDITOR', 'DIRECTOR', 'ENGINEERING_MANAGER', 'FINANCE', 'PROJECT_MANAGER'],
    ],
    [
      'Work Order',
      'work-order.read',
      [
        'AUDITOR',
        'DIRECTOR',
        'ENGINEERING_MANAGER',
        'FINANCE',
        'PRODUCTION_OPERATOR',
        'PROJECT_MANAGER',
        'WAREHOUSE',
      ],
    ],
    ['kelola Work Order', 'work-order.manage', ['PROJECT_MANAGER']],
    ['material Work Order', 'work-order.issue', ['WAREHOUSE']],
    ['jam Work Order', 'work-order.report', ['PRODUCTION_OPERATOR', 'PROJECT_MANAGER']],
    ['kelola proyek', 'project.manage', ['PROJECT_MANAGER']],
    ['biaya Job', 'job-cost.read', ['AUDITOR', 'DIRECTOR', 'FINANCE']],
    ['hitung biaya standar', 'standard-cost.manage', ['FINANCE']],
    ['tutup Job', 'job.close', ['FINANCE']],
    ['selesaikan Job', 'job.complete', ['PPIC', 'PRODUCTION_MANAGER']],
    ['laporan', 'report.read', everyoneExcept('SYSTEM_ADMIN')],
    [
      'ekspor laporan',
      'report-export.read',
      ['AUDITOR', 'DIRECTOR', 'FINANCE', 'PPIC', 'PROCUREMENT', 'WAREHOUSE'],
    ],
    ['REQ-3.10', 'user.manage', ['SYSTEM_ADMIN']],
    ['REQ-3.11', 'stock.read', everyoneExcept()],
  ])('%s: %s', (_, permission, expected) => {
    expect(rolesWith(permission)).toEqual(expected);
  });

  it('REQ-3.1: tanpa role yang dikenal, tidak ada hak', () => {
    expect(permissionsOf([])).toEqual([]);
    expect(permissionsOf(['TIDAK_DIKENAL', 'constructor'])).toEqual([]);
  });

  it('Auditor hanya bisa membaca', () => {
    const permissions = permissionsOf(['AUDITOR']);
    expect(permissions).not.toEqual([]);
    expect(permissions.filter((permission) => !permission.endsWith('.read'))).toEqual([]);
  });

  it('Admin Sistem hanya mengelola user, selebihnya membaca', () => {
    const writes = permissionsOf(['SYSTEM_ADMIN']).filter((name) => !name.endsWith('.read'));
    expect(writes).toEqual(['user.manage']);
  });

  it.each<RoleCode>(['SYSTEM_ADMIN', 'AUDITOR'])(
    '%s tidak mendapat hak tambahan walau terlanjur digabung dengan role lain',
    (role) => {
      expect(
        permissionsOf([...ROLE_CODES.filter((code) => code !== 'SYSTEM_ADMIN'), role]),
      ).toEqual(permissionsOf([role]));
    },
  );

  it('setiap hak dimiliki minimal satu role', () => {
    expect(PERMISSIONS.filter((permission) => rolesWith(permission).length === 0)).toEqual([]);
  });
});

describe('kombinasi role dan BU', () => {
  it.each<[RoleCode[], string[], string | undefined]>([
    [[], ['bu'], 'minimal satu role'],
    [['SYSTEM_ADMIN', 'WAREHOUSE'], ['bu'], 'tidak boleh digabung'],
    [['AUDITOR', 'DIRECTOR'], [], 'tidak boleh digabung'],
    [['SYSTEM_ADMIN'], ['bu'], 'tidak memakai penugasan'],
    [['WAREHOUSE'], [], 'minimal satu Business Unit'],
    [['DIRECTOR', 'FINANCE'], [], 'minimal satu Business Unit'],
    [['SYSTEM_ADMIN'], [], undefined],
    [['AUDITOR'], [], undefined],
    [['DIRECTOR'], [], undefined],
    [['DIRECTOR'], ['bu'], undefined],
    [['WAREHOUSE', 'PPIC'], ['bu'], undefined],
  ])('%j dengan BU %j', (roles, buIds, expected) => {
    const problem = accessProblem(roles, buIds);
    if (expected) expect(problem).toContain(expected);
    else expect(problem).toBeUndefined();
  });
});

describe('lingkup BU', () => {
  const actor = (roles: RoleCode[], buIds: string[]): ActorContext => ({
    organizationId: 'org',
    correlationId: 'c',
    userId: 'u',
    roles,
    buIds,
  });

  it('hanya Direktur dan Auditor yang membaca semua BU', () => {
    expect(ROLE_CODES.filter((role) => readsAllBusinessUnits([role])).sort()).toEqual([
      'AUDITOR',
      'DIRECTOR',
    ]);
    expect(readableBusinessUnits(actor(['DIRECTOR'], []))).toBeUndefined();
    expect(readableBusinessUnits(actor(['WAREHOUSE'], ['prt']))).toEqual({ in: ['prt'] });
    expect(readableBusinessUnits(actor(['WAREHOUSE'], []))).toEqual({ in: [] });
  });

  it('bertindak selalu butuh penugasan BU, termasuk untuk Direktur', () => {
    expect(() => assertCanActIn(actor(['DIRECTOR'], ['prt']), 'prt')).not.toThrow();
    expect(() => assertCanActIn(actor(['DIRECTOR'], ['prt']), 'eng')).toThrow('tidak ditugaskan');
    expect(() => assertCanActIn(actor(['AUDITOR'], []), 'prt')).toThrow('tidak ditugaskan');
  });
});
