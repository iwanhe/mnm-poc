import type { Permission } from '@/features/auth/current-user';

export interface NavigationItem {
  href: string;
  label: string;
}

export interface NavigationSection {
  label: string;
  items: NavigationItem[];
}

interface Entry extends NavigationItem {
  /** Kosong berarti tampil untuk semua user. */
  permission?: Permission;
}

/** Daftar halaman. Tambahkan halaman baru di sini supaya muncul di menu dan breadcrumb. */
const SECTIONS: { label: string; items: Entry[] }[] = [
  { label: 'Umum', items: [{ href: '/', label: 'Beranda' }] },
  {
    label: 'Approval',
    items: [
      { href: '/approval', label: 'Approval Inbox', permission: 'approval.decide' },
      { href: '/approval/pengganti', label: 'Pengganti saya', permission: 'approval.decide' },
    ],
  },
  {
    label: 'Master data',
    items: [
      { href: '/master/business-unit', label: 'Business Unit', permission: 'master-data.read' },
      { href: '/master/departemen', label: 'Departemen', permission: 'master-data.read' },
      { href: '/master/gudang', label: 'Gudang', permission: 'master-data.read' },
      { href: '/master/lokasi', label: 'Lokasi', permission: 'master-data.read' },
      { href: '/master/bin', label: 'Bin', permission: 'master-data.read' },
    ],
  },
  { label: 'Administrasi', items: [{ href: '/user', label: 'User', permission: 'user.read' }] },
];

/** Hanya mengatur tampilan. Yang menolak akses tetap API. */
export function navigationFor(permissions: readonly Permission[]): NavigationSection[] {
  return SECTIONS.map(({ label, items }) => ({
    label,
    items: items
      .filter(({ permission }) => !permission || permissions.includes(permission))
      .map(({ href, label }) => ({ href, label })),
  })).filter(({ items }) => items.length > 0);
}

/** Bagian dan menu yang memuat alamat ini, termasuk halaman detail di bawahnya. */
export function locate(sections: NavigationSection[], pathname: string) {
  return sections
    .flatMap((section) => section.items.map((item) => ({ section, item })))
    .filter(({ item }) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.item.href.length - a.item.href.length)[0];
}
