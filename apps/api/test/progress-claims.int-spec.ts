import { readdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';
import { uploadDir } from './support/test-app.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const { http } = f;
const { as, get, make, ok } = s;
const { team, wbs, state, budget } = e;

/** Nilai kontraknya 10.000.000 dengan retensi 5%. */
const amounts = async (lines: [string, string][], user = team.pima) =>
  http(user, 'put', `projects/${state.project}/contract-amounts`, {
    version: (await get(`projects/${state.project}`, team.pima)).version,
    lines: lines.map(([name, amount]) => ({ wbsId: wbs[name], amount })),
  });
const progress = () => get(`projects/${state.project}/progress`, team.pima);
const body = (lines: [string, string][], more: object = {}) => ({
  claimDate: '2026-12-20',
  description: 'Termin',
  correctionReason: null,
  lines: lines.map(([name, pct]) => ({ wbsId: wbs[name], pct })),
  ...more,
});
const claim = (lines: [string, string][], more: object = {}) =>
  make(`projects/${state.project}/progress-claims`, body(lines, more), team.pima);
const post = (lines: [string, string][], more: object = {}, user = team.pima) =>
  http(user, 'post', `projects/${state.project}/progress-claims`, body(lines, more));
const detail = (id: string) => get(`progress-claims/${id}`, team.pima);
const act = async (id: string, name: string, more: object = {}, user = team.pima) =>
  http(user, 'post', `progress-claims/${id}/${name}`, {
    version: (await detail(id)).version,
    ...more,
  });
const attach = (id: string, text = 'bukti', user = team.pima, name = 'bukti.pdf') =>
  http(user, 'post', `progress-claims/${id}/evidence`).attach(
    'file',
    Buffer.from(`%PDF-1.7 ${text}`),
    name,
  );
const certify = async (id: string) => {
  await ok(attach(id, `bukti ${id}`));
  await ok(act(id, 'submit'));
  await ok(f.approve(id, team.enma));
};
const bast = { bastNo: 'BAST-1', bastDate: '2026-12-21' };
const accept = async (id: string) => {
  await ok(attach(id, `bast ${id}`));
  await ok(act(id, 'accept', bast));
};
const files = () => readdir(uploadDir);

beforeEach(async () => {
  await budget([['Potong', 'MATERIAL', '1000000']]);
  await ok(
    amounts([
      ['Potong', '7000000'],
      ['Pasang', '3000000'],
    ]),
  );
});

describe('klaim progres proyek', () => {
  it('disertifikasi, disetujui customer, lalu menjadi dasar tagihan dikurangi retensi', async () => {
    const first = await claim([
      ['Potong', '33.33'],
      ['Pasang', '0'],
    ]);
    expect(await detail(first)).toMatchObject({
      status: 'DRAFT',
      grossAmount: '2333100.00',
      retentionAmount: '116655.00',
      netAmount: '2216445.00',
      lines: [{ code: '1', previousPct: '0', pct: '33.33', amount: '2333100.00' }],
      commands: ['update', 'attach', 'submit', 'cancel'],
    });
    expect((await act(first, 'submit')).body.code).toBe('EVIDENCE_REQUIRED');
    expect((await act(first, 'accept', bast)).body.code).toBe('WRONG_STATUS');
    await certify(first);
    expect((await progress()).accepted).toBe('0.00');
    // Bukti progres tidak menggantikan BAST.
    expect((await act(first, 'accept', bast)).body.code).toBe('EVIDENCE_REQUIRED');
    await accept(first);
    expect(await progress()).toMatchObject({
      accepted: '2333100.00',
      retained: '116655.00',
      pct: '23.33',
      canClaim: true,
      canSetAmounts: false,
    });

    const last = await claim([
      ['Potong', '100'],
      ['Pasang', '100'],
    ]);
    await certify(last);
    await accept(last);
    expect(await progress()).toMatchObject({
      accepted: '10000000.00',
      retained: '500000.00',
      pct: '100',
    });
    expect((await detail(last)).commands).toEqual([]);
  });

  it('progres turun hanya dengan alasan, dan disetujui Direktur juga', async () => {
    const first = await claim([['Potong', '50']]);
    await certify(first);
    await accept(first);
    expect((await post([['Potong', '40']])).body.code).toBe('PROGRESS_DECREASED');
    expect((await post([['Potong', '50']])).body.code).toBe('CLAIM_EMPTY');
    const fix = await claim([['Potong', '40']], { correctionReason: 'Ukur ulang' });
    await certify(fix);
    expect((await detail(fix)).status).toBe('SUBMITTED');
    await ok(f.approve(fix, as.dira));
    await accept(fix);
    expect(await progress()).toMatchObject({ accepted: '2800000.00', retained: '140000.00' });
  });

  it('persennya 0 sampai 100, tanggalnya bukan dari masa depan, dan satu klaim berjalan', async () => {
    expect((await post([['Potong', '100.01']])).status).toBe(400);
    expect((await post([['Potong', '-1']])).status).toBe(400);
    expect((await post([['Potong', '10']], { claimDate: '2099-01-01' })).body.code).toBe(
      'DATE_IN_FUTURE',
    );
    const twice = await post([
      ['Potong', '10'],
      ['Potong', '20'],
    ]);
    expect(twice.body.code).toBe('LINE_DUPLICATE');
    // Nomor klaim ditahan, jadi keduanya pasti sampai di pemeriksaan sebelum salah satu selesai.
    const old = await claim([['Potong', '5']]);
    await ok(act(old, 'cancel', { reason: 'Uji' }));
    await f.query('begin');
    await f.query(`select 1 from core.doc_sequence for update`);
    const sent = [post([['Potong', '10']]), post([['Potong', '20']])].map((r) => r.then((x) => x));
    await sleep(700);
    await f.query('commit');
    const [one, two] = await Promise.all(sent);
    expect([one!.status, two!.status].sort()).toEqual([201, 409]);
    expect((await progress()).canClaim).toBe(false);
  });

  it('ditolak atau dikembalikan customer bisa diperbaiki, dengan BAST yang baru', async () => {
    const id = await claim([['Potong', '50']]);
    await certify(id);
    await ok(attach(id, 'BAST lama'));
    await ok(act(id, 'return', { reason: 'Customer hanya mengakui 40%' }));
    const { version, ...now } = await detail(id);
    expect(now).toMatchObject({
      status: 'REJECTED',
      commands: ['update', 'attach', 'submit', 'cancel'],
    });
    await ok(
      http(team.pima, 'put', `progress-claims/${id}`, { ...body([['Potong', '40']]), version }),
    );
    await ok(act(id, 'submit'));
    expect((await attach(id, 'susulan')).body.code).toBe('WRONG_STATUS');
    await ok(f.approve(id, team.enma));
    expect((await act(id, 'accept', bast)).body.code).toBe('EVIDENCE_REQUIRED');
    expect((await act(id, 'accept', { ...bast, bastDate: '2026-12-19' })).body.code).toBe(
      'EVIDENCE_REQUIRED',
    );
    await ok(attach(id, 'BAST baru'));
    for (const [bastDate, code] of [
      ['2026-12-19', 'DATES_INVALID'],
      ['2099-01-01', 'DATE_IN_FUTURE'],
    ]) {
      expect((await act(id, 'accept', { ...bast, bastDate })).body.code).toBe(code);
    }
    await ok(act(id, 'accept', bast));
    expect((await act(id, 'cancel', { reason: 'Batal' })).body.code).toBe('WRONG_STATUS');
    await expect(
      f.query(`update engineering.progress_claim set gross_amount = 1 where id = $1`, [id]),
    ).rejects.toThrow('tidak bisa diubah');
    await expect(
      f.query(`delete from engineering.progress_evidence where progress_claim_id = $1`, [id]),
    ).rejects.toThrow('tidak bisa diubah');
  });

  it('nilai kontrak dibagi habis, dan terkunci sejak ada klaim', async () => {
    expect((await amounts([['Potong', '9999999.99']])).body.code).toBe('CONTRACT_AMOUNTS_MISMATCH');
    const project = `projects/${state.project}`;
    const split = { parentId: wbs.Pasang, name: 'Rinci' };
    await http(team.pima, 'post', `${project}/wbs`, split).expect(409);
    const id = await claim([['Potong', '10']]);
    const all: [string, string][] = [['Potong', '10000000']];
    expect((await amounts(all)).body.code).toBe('WRONG_STATUS');
    await ok(act(id, 'cancel', { reason: 'Salah bagi' }));
    await ok(amounts(all));
    expect(
      (await progress()).lines.map((l: { contractAmount: string }) => l.contractAmount),
    ).toEqual(['10000000.00', '0.00']);
    await ok(http(team.pima, 'post', `${project}/wbs`, split));
  });

  it('lampiran tersimpan utuh, hanya PDF atau gambar, dan hanya untuk yang berhak', async () => {
    const id = await claim([['Potong', '10']]);
    const before = await files();
    await ok(attach(id, 'isi é', team.pima, 'berita é.pdf'));
    expect((await attach(id, 'isi é')).body.code).toBe('FILE_DUPLICATE');
    const url = `progress-claims/${id}/evidence`;
    const html = Buffer.from('<script>alert(1)</script>');
    const wrong = await http(team.pima, 'post', url).attach('file', html, 'foto.png');
    expect(wrong.body.code).toBe('FILE_TYPE');
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024)]);
    await http(team.pima, 'post', url).attach('file', big, 'besar.pdf').expect(413);
    expect((await http(team.pima, 'post', url)).body.code).toBe('FILE_REQUIRED');
    // Yang ditolak tidak meninggalkan berkas.
    expect(await files()).toHaveLength(before.length + 1);

    const [file] = (await detail(id)).evidence;
    expect(file).toMatchObject({ fileName: 'berita é.pdf', kind: 'PROGRESS', removable: true });
    const other = await f.user('pmprt', ['PROJECT_MANAGER'], ['PRT']);
    await http(other, 'get', `${url}/${file.id}`).expect(404);
    const auditor = await f.user('auditor', ['AUDITOR']);
    const got = await http(auditor, 'get', `${url}/${file.id}`).buffer(true);
    expect(got.status).toBe(200);
    expect(got.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition': "attachment; filename*=UTF-8''berita%20%C3%A9.pdf",
      'x-content-type-options': 'nosniff',
    });
    expect(got.body.toString()).toBe('%PDF-1.7 isi é');
    await ok(http(team.pima, 'post', `${url}/${file.id}/remove`));
    expect(await files()).toHaveLength(before.length);
  });

  it('hanya Manajer Proyek di BU proyek yang mengubah', async () => {
    const other = await f.user('pmprt', ['PROJECT_MANAGER'], ['PRT']);
    expect((await post([['Potong', '10']], {}, other)).status).toBe(403);
    const id = await claim([['Potong', '10']]);
    expect((await act(id, 'cancel', { reason: 'x' }, other)).status).toBe(403);
    expect((await attach(id, 'x', other)).status).toBe(403);
    await http(other, 'get', `progress-claims/${id}`).expect(404);
    await http(other, 'get', `projects/${state.project}/progress`).expect(404);
  });
});
