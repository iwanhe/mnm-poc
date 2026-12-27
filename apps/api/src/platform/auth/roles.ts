/**
 * Matriks hak akses. Sengaja di kode, bukan di tabel: perubahan hak lewat review,
 * dan admin sistem tidak bisa memperluas haknya sendiri dari aplikasi.
 */

/**
 * - `none`: tidak memakai BU.
 * - `assigned`: membaca dan bertindak hanya di BU yang ditugaskan.
 * - `read-all`: membaca semua BU; bertindak tetap hanya di BU yang ditugaskan.
 */
type BuAccess = 'none' | 'assigned' | 'read-all';

interface RoleDefinition {
  name: string;
  buAccess: BuAccess;
  /** Tidak boleh digabung dengan role lain, supaya pembatasannya tidak bisa diakali. */
  exclusive?: true;
}

const DEFINITIONS = {
  SYSTEM_ADMIN: { name: 'Admin Sistem', buAccess: 'none', exclusive: true },
  AUDITOR: { name: 'Auditor', buAccess: 'read-all', exclusive: true },
  DIRECTOR: { name: 'Direktur', buAccess: 'read-all' },
  MASTER_DATA: { name: 'Master Data', buAccess: 'assigned' },
  SALES: { name: 'Sales', buAccess: 'assigned' },
  PROCUREMENT: { name: 'Procurement', buAccess: 'assigned' },
  WAREHOUSE: { name: 'Gudang', buAccess: 'assigned' },
  PPIC: { name: 'PPIC', buAccess: 'assigned' },
  PRODUCTION_MANAGER: { name: 'Manajer Produksi', buAccess: 'assigned' },
  PRODUCTION_OPERATOR: { name: 'Operator Produksi', buAccess: 'assigned' },
  QC: { name: 'Quality Control', buAccess: 'assigned' },
  QC_SUPERVISOR: { name: 'Supervisor QC', buAccess: 'assigned' },
  PROJECT_MANAGER: { name: 'Manajer Proyek', buAccess: 'assigned' },
  ENGINEERING_MANAGER: { name: 'Manajer Engineering', buAccess: 'assigned' },
  FINANCE: { name: 'Finance', buAccess: 'assigned' },
  DEPT_SUPERVISOR: { name: 'Supervisor Departemen', buAccess: 'assigned' },
  DEPT_USER: { name: 'User Departemen', buAccess: 'assigned' },
} as const satisfies Record<string, RoleDefinition>;

export type RoleCode = keyof typeof DEFINITIONS;

export const ROLES: Record<RoleCode, RoleDefinition> = DEFINITIONS;
export const ROLE_CODES = Object.keys(DEFINITIONS) as RoleCode[];

const BUSINESS_ROLES = ROLE_CODES.filter((role) => !ROLES[role].exclusive);

/** Akhiran `.read` berarti hanya membaca. Test memastikan Auditor tidak punya hak selain itu. */
const PERMISSION_ROLES = {
  'user.read': ['SYSTEM_ADMIN', 'AUDITOR'],
  'user.manage': ['SYSTEM_ADMIN'],
  // Admin Sistem tidak punya BU, jadi tidak ada master yang bisa ia baca.
  'master-data.read': ROLE_CODES.filter((role) => role !== 'SYSTEM_ADMIN'),
  'master-data.manage': ['MASTER_DATA'],
  // NPWP perorangan sama dengan NIK, jadi hanya untuk role yang memerlukannya.
  'tax-id.read': ['MASTER_DATA', 'PROCUREMENT', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  // Request item milik sendiri; melihat milik orang lain butuh `item-request-all.read`.
  'item-request.read': ROLE_CODES.filter((role) => role !== 'SYSTEM_ADMIN'),
  'item-request-all.read': ['MASTER_DATA', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'item-request.create': BUSINESS_ROLES,
  'customer-tax-id.read': ['MASTER_DATA', 'SALES', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'customer-request.read': ['SALES', 'MASTER_DATA', 'DIRECTOR', 'AUDITOR'],
  'customer-request-all.read': ['MASTER_DATA', 'DIRECTOR', 'AUDITOR'],
  'customer-request.create': ['SALES', 'MASTER_DATA'],
  // Akun, periode, dan aturan posting berlaku untuk semua BU.
  'finance.read': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
  'finance-setup.manage': ['FINANCE'],
  // Procurement membaca faktur untuk menjawab pertanyaan vendor.
  'payable.read': ['FINANCE', 'PROCUREMENT', 'DIRECTOR', 'AUDITOR'],
  'payable.manage': ['FINANCE'],
  'receivable.read': ['FINANCE', 'SALES', 'DIRECTOR', 'AUDITOR'],
  'receivable.manage': ['FINANCE'],
  // Rekening bisa dipakai bersama beberapa BU, jadi mutasinya tidak disaring per BU.
  'bank.read': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
  'bank.manage': ['FINANCE'],
  'manual-journal.manage': ['FINANCE'],
  'month-end.run': ['FINANCE'],
  // Role mana yang memutuskan dokumen tertentu ditentukan langkah approval-nya.
  'approval.decide': BUSINESS_ROLES,
  'stock.read': ROLE_CODES,
  // Nilai dan harga rata-rata persediaan.
  'stock-value.read': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
  'stock.post': ['WAREHOUSE'],
  'stock-transfer.read': ROLE_CODES.filter((role) => role !== 'SYSTEM_ADMIN'),
  'stock-transfer.receive': ['WAREHOUSE'],
  'stock-transfer.create': ['WAREHOUSE', 'PPIC', 'PRODUCTION_OPERATOR'],
  // Milik sendiri dan departemennya; melihat semuanya butuh `goods-request-all.read`.
  'goods-request.read': [
    'DEPT_USER',
    'DEPT_SUPERVISOR',
    'WAREHOUSE',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  'goods-request-all.read': ['WAREHOUSE', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'goods-request.create': ['DEPT_USER', 'DEPT_SUPERVISOR'],
  // Menutup permintaan yang tidak dipenuhi penuh (REQ-5.18).
  'goods-request.close': ['DEPT_USER', 'DEPT_SUPERVISOR', 'WAREHOUSE'],
  'stock-count.read': ['FINANCE', 'PPIC', 'WAREHOUSE', 'DIRECTOR', 'AUDITOR'],
  'stock-count.plan': ['FINANCE'],
  'stock-count.snapshot': ['PPIC'],
  'stock-count.enter': ['WAREHOUSE'],
  // Memutuskan lot yang ditahan. Penguji lot itu ditolak walau punya role ini (K-11).
  'lot-quality.update': ['QC_SUPERVISOR'],
  'qc-spec.manage': ['QC_SUPERVISOR'],
  'inspection.create': ['QC'],
  'inspection.read': [
    'QC',
    'QC_SUPERVISOR',
    'WAREHOUSE',
    'PPIC',
    'PRODUCTION_MANAGER',
    'PRODUCTION_OPERATOR',
    'PROCUREMENT',
    'SALES',
    'DIRECTOR',
    'AUDITOR',
  ],
  // PPIC meminta kekurangan material Job.
  // Milik sendiri dan departemennya; melihat semuanya butuh `purchase-requisition-all.read`.
  'purchase-requisition.read': [
    'PPIC',
    'PROJECT_MANAGER',
    'DEPT_USER',
    'DEPT_SUPERVISOR',
    'PROCUREMENT',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  'purchase-requisition-all.read': ['PROCUREMENT', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'purchase-requisition.create': ['DEPT_USER', 'DEPT_SUPERVISOR', 'PPIC', 'PROJECT_MANAGER'],
  // Menutup sisa yang tidak jadi dibeli.
  'purchase-requisition.close': [
    'DEPT_USER',
    'DEPT_SUPERVISOR',
    'PPIC',
    'PROJECT_MANAGER',
    'PROCUREMENT',
  ],
  'rfq.read': ['PROCUREMENT', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  // Manajer Produksi dan Manajer Proyek menyatakan jasa vendor selesai.
  'purchase-order.read': [
    'PROCUREMENT',
    'WAREHOUSE',
    'PRODUCTION_MANAGER',
    'PROJECT_MANAGER',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  // Gudang menerima barang tanpa melihat harganya.
  'purchase-price.read': ['PROCUREMENT', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'goods-receipt.read': ['PROCUREMENT', 'WAREHOUSE', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'goods-receipt.create': ['WAREHOUSE'],
  // Untuk Job oleh Manajer Produksi, dan untuk proyek oleh Manajer Proyek.
  'service-receipt.create': ['PRODUCTION_MANAGER', 'PROJECT_MANAGER'],
  // Setiap laporan masih memeriksa haknya sendiri, lihat `report-definitions.ts`.
  'report.read': ROLE_CODES.filter((role) => role !== 'SYSTEM_ADMIN'),
  'report-export.read': ['PROCUREMENT', 'WAREHOUSE', 'PPIC', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'purchase-order.create': ['PROCUREMENT'],
  // PPIC dan Produksi menyiapkan recipe dari inquiry.
  'inquiry.read': ['SALES', 'PPIC', 'PRODUCTION_MANAGER', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'inquiry.create': ['SALES'],
  // Biaya dan margin hanya untuk role ini (REQ-17.10).
  'estimate.read': ['SALES', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'estimate.create': ['SALES', 'FINANCE'],
  'quotation.read': ['SALES', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'quotation.create': ['SALES'],
  'price-agreement.read': ['SALES', 'MASTER_DATA', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'price-agreement.create': ['SALES', 'MASTER_DATA'],
  'sales-order.read': [
    'SALES',
    'PPIC',
    'PRODUCTION_MANAGER',
    'WAREHOUSE',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  // PPIC, Produksi, dan Gudang mengerjakan SO tanpa melihat harganya.
  'sales-price.read': ['SALES', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  'sales-order.create': ['SALES'],
  'delivery.read': [
    'SALES',
    'WAREHOUSE',
    'PPIC',
    'PRODUCTION_MANAGER',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  // Gudang mengirim, dan Sales mencatat tanda terima customer yang menjadi dasar pendapatan.
  'delivery.create': ['WAREHOUSE'],
  'delivery.confirm': ['SALES'],
  // Barang retur dihitung gudang, diputuskan mutunya oleh QC, lalu dikreditkan Finance.
  'customer-return.read': [
    'WAREHOUSE',
    'SALES',
    'QC',
    'QC_SUPERVISOR',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  'customer-return.create': ['WAREHOUSE'],
  // Tarif per jam adalah biaya, jadi tidak terlihat oleh Produksi (REQ-17.10).
  'work-rate.read': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
  'work-rate.manage': ['FINANCE'],
  'recipe.read': [
    'PPIC',
    'PRODUCTION_MANAGER',
    'PRODUCTION_OPERATOR',
    'QC',
    'QC_SUPERVISOR',
    'SALES',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  'job.read': [
    'SALES',
    'PPIC',
    'PRODUCTION_MANAGER',
    'PRODUCTION_OPERATOR',
    'QC',
    'QC_SUPERVISOR',
    'WAREHOUSE',
    'PROCUREMENT',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  // Sales boleh mengajukan Job, tetapi yang menyetujui tetap Manajer Produksi.
  'job.create': ['SALES', 'PPIC'],
  'job-material.reserve': ['PPIC', 'WAREHOUSE'],
  'job-material.stage': ['WAREHOUSE'],
  'job-material.issue': ['PRODUCTION_OPERATOR'],
  'material-addition.create': ['PPIC', 'PRODUCTION_OPERATOR'],
  'production-report.create': ['PRODUCTION_OPERATOR'],
  // Gudang yang menerima, jadi hasil yang dilaporkan dihitung orang kedua.
  'job-output.receive': ['WAREHOUSE'],
  'job.complete': ['PPIC', 'PRODUCTION_MANAGER'],
  // Biaya aktual per Job. Yang menutup Job adalah Finance, karena hasilnya jurnal.
  'job-cost.read': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
  'job.close': ['FINANCE'],
  'standard-cost.manage': ['FINANCE'],
  'project.read': [
    'PROJECT_MANAGER',
    'ENGINEERING_MANAGER',
    'SALES',
    'PROCUREMENT',
    'WAREHOUSE',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  // Nilai kontrak, anggaran, dan biaya proyek.
  'project-cost.read': ['PROJECT_MANAGER', 'ENGINEERING_MANAGER', 'FINANCE', 'DIRECTOR', 'AUDITOR'],
  // Anggarannya tetap disetujui Manajer Engineering dan Direktur (K-18).
  'project.manage': ['PROJECT_MANAGER'],
  // Sama dengan Job: yang menutup adalah Finance, setelah biayanya cocok dengan buku besar.
  'project.close': ['FINANCE'],
  'work-order.read': [
    'PROJECT_MANAGER',
    'ENGINEERING_MANAGER',
    'PRODUCTION_OPERATOR',
    'WAREHOUSE',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ],
  // Tanpa approval, karena anggarannya sudah disetujui dan tidak bisa dilewati.
  'work-order.manage': ['PROJECT_MANAGER'],
  'work-order.issue': ['WAREHOUSE'],
  'work-order.report': ['PRODUCTION_OPERATOR', 'PROJECT_MANAGER'],
  'recipe.create': ['PPIC', 'PRODUCTION_MANAGER'],
  // Menghentikan recipe yang berlaku sama beratnya dengan menyetujuinya.
  'recipe.retire': ['PRODUCTION_MANAGER'],
} as const satisfies Record<string, readonly RoleCode[]>;

export type Permission = keyof typeof PERMISSION_ROLES;
export const PERMISSIONS = Object.keys(PERMISSION_ROLES) as Permission[];

/** Role yang tidak dikenal tidak memberi hak apa pun. */
export function permissionsOf(roles: readonly string[]): Permission[] {
  const effective = effectiveRoles(roles);
  return PERMISSIONS.filter((permission) =>
    (PERMISSION_ROLES[permission] as readonly RoleCode[]).some((role) => effective.includes(role)),
  );
}

export function readsAllBusinessUnits(roles: readonly string[]): boolean {
  return effectiveRoles(roles).some((role) => ROLES[role].buAccess === 'read-all');
}

/** Bila role eksklusif terlanjur tergabung dengan role lain, hanya role eksklusif yang berlaku. */
export function effectiveRoles(roles: readonly string[]): RoleCode[] {
  const known = ROLE_CODES.filter((role) => roles.includes(role));
  const exclusive = known.filter((role) => ROLES[role].exclusive);
  return exclusive.length > 0 ? exclusive.slice(0, 1) : known;
}

/** Alasan penolakan, atau undefined bila kombinasi role dan BU sah. */
export function accessProblem(
  roles: readonly RoleCode[],
  buIds: readonly string[],
): string | undefined {
  if (roles.length === 0) return 'Pilih minimal satu role';

  const exclusive = roles.find((role) => ROLES[role].exclusive);
  if (exclusive && roles.length > 1) {
    return `Role ${ROLES[exclusive].name} tidak boleh digabung dengan role lain`;
  }
  if (exclusive && buIds.length > 0) {
    return `Role ${ROLES[exclusive].name} tidak memakai penugasan Business Unit`;
  }
  if (roles.some((role) => ROLES[role].buAccess === 'assigned') && buIds.length === 0) {
    return 'Pilih minimal satu Business Unit';
  }
  return undefined;
}
