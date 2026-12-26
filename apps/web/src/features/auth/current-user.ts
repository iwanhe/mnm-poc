import 'server-only';
import type { components } from '@mbms/api-client';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { serverApi } from '@/lib/server-api';

export type CurrentUser = components['schemas']['CurrentUserDto'];
export type Permission = components['schemas']['Permission'];

/** Hanya untuk menampilkan menu dan tombol. Yang menolak akses adalah API. */
export const can = (user: CurrentUser, permission: Permission) =>
  user.permissions.includes(permission);

/** User yang sedang login, atau null. Satu request ke API per halaman. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const api = await serverApi();
  const { data, response } = await api.GET('/api/v1/auth/me');
  if (response.status === 401) return null;
  if (!data) throw new Error(`Gagal memuat data user (HTTP ${response.status})`);
  return data;
});

/** Untuk halaman kerja. API tetap memeriksa sesi sendiri di setiap request. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.mustChangePassword) redirect('/ganti-password');
  return user;
}
