import { describe, expect, it } from 'vitest';
import { locate, navigationFor } from './navigation';

const hrefs = (...permissions: Parameters<typeof navigationFor>[0]) =>
  navigationFor(permissions).flatMap((section) => section.items.map((item) => item.href));

describe('navigationFor', () => {
  it('hanya menampilkan menu yang diizinkan, tanpa bagian kosong', () => {
    expect(hrefs()).toEqual(['/']);
    expect(hrefs('user.read', 'user.manage')).toEqual(['/', '/user']);
    expect(hrefs('approval.decide')).toEqual(['/', '/approval', '/approval/pengganti']);
    expect(navigationFor([]).map((section) => section.label)).toEqual(['Umum']);
  });
});

describe('locate', () => {
  const sections = navigationFor(['approval.decide', 'user.read']);

  it.each([
    ['/', 'Beranda'],
    ['/approval', 'Approval Inbox'],
    ['/approval/pengganti', 'Pengganti saya'],
    ['/user/123', 'User'],
    ['/username', undefined],
  ])('%s -> %s', (pathname, label) => {
    expect(locate(sections, pathname)?.item.label).toBe(label);
  });
});
