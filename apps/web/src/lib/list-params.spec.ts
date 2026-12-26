import { describe, expect, it } from 'vitest';
import { dateParam, listParams, masterQuery } from './list-params';

describe('listParams', () => {
  it('mengabaikan isi URL yang tidak dikenal', () => {
    const params = listParams({ urut: 'password', status: 'x', halaman: '-3', cari: [' a ', 'b'] });
    expect(params).toMatchObject({ search: 'a', status: '', sort: 'code', page: 1 });
    expect(masterQuery(params, 25)).not.toHaveProperty('active');
  });

  it('mengganti sebagian parameter dan membuang yang kosong', () => {
    const { linkTo } = listParams({ cari: 'rak & besi', halaman: '3', gudang: 'abc' });
    expect(linkTo('/x', { urut: '-name', halaman: '' })).toBe(
      '/x?cari=rak+%26+besi&gudang=abc&urut=-name',
    );
    expect(listParams({}).linkTo('/x', {})).toBe('/x');
  });
});

describe('dateParam', () => {
  it.each([
    ['2026-02-28', '2026-02-28'],
    ['2026-02-30', undefined],
    ['28/02/2026', undefined],
    [undefined, undefined],
  ])('%s -> %s', (value, expected) => {
    expect(dateParam(value)).toBe(expected);
  });
});
