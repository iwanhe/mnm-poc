import { beforeEach, describe, expect, it } from 'vitest';
import { invoicing } from './support/invoicing.ts';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const i = invoicing(f, s);
const { http, users, balanceOf } = f;
const { as, get, make, ok } = s;
const { team, wbs, state } = e;

const BAST = '2026-06-10';
const DATE = { invoiceDate: '2026-12-10' };
const code = async (content: object) => (await i.create(content)).body.code;

/** Klaim yang sudah disetujui customer pada `BAST`. */
const claimed = async (lines: [string, string][], correctionReason: string | null = null) => {
  const id = await make(
    `projects/${state.project}/progress-claims`,
    {
      claimDate: BAST,
      description: 'Termin',
      correctionReason,
      lines: lines.map(([name, pct]) => ({ wbsId: wbs[name], pct })),
    },
    team.pima,
  );
  const act = async (name: string, more: object = {}) => {
    const { version } = await get(`progress-claims/${id}`, team.pima);
    return http(team.pima, 'post', `progress-claims/${id}/${name}`, { version, ...more });
  };
  const attach = (text: string) =>
    http(team.pima, 'post', `progress-claims/${id}/evidence`).attach(
      'file',
      Buffer.from(`%PDF-1.7 ${text}`),
      'bukti.pdf',
    );
  await ok(attach('progres'));
  await ok(act('submit'));
  await ok(f.approve(id, team.enma));
  if (correctionReason) await ok(f.approve(id, as.dira));
  await ok(attach('bast'));
  await ok(act('accept', { bastNo: 'BAST-1', bastDate: BAST }));
  return id;
};
const blockers = async () =>
  (await get(`projects/${state.project}/forecast`, users.fina)).blockers as string[];

/** Kontraknya 10.000.000, retensi 5%, masa pemeliharaan 6 bulan. */
beforeEach(async () => {
  await e.budget([['Potong', 'MATERIAL', '1000000']]);
  await ok(
    http(team.pima, 'put', `projects/${state.project}/contract-amounts`, {
      version: (await get(`projects/${state.project}`, team.pima)).version,
      lines: [
        { wbsId: wbs.Potong, amount: '7000000' },
        { wbsId: wbs.Pasang, amount: '3000000' },
      ],
    }),
  );
});

describe('faktur proyek', () => {
  it('klaim ditagih tanpa retensinya, dan retensinya setelah masa pemeliharaan', async () => {
    const first = await claimed([['Potong', '50']]);
    expect(await i.billable()).toMatchObject([
      { kind: 'PROGRESS', amount: '3325000.00', retentionAmount: '175000.00', billableFrom: BAST },
    ]);
    expect(await blockers()).toContainEqual(expect.stringMatching(/^Belum ditagih ke customer/));
    const invoice = await i.invoice('PROGRESS', [first], { ...DATE, vatRateId: i.tax.out });
    expect(await i.detail(invoice)).toMatchObject({
      netAmount: '3325000.00',
      retentionAmount: '175000.00',
      totalAmount: '3690750.00',
      project: { id: state.project },
      lines: [{ source: { id: first }, retentionAmount: '175000.00', qty: null }],
    });
    expect(await balanceOf('KONTRAK')).toBe('-3500000');
    expect(await balanceOf('RETENSI')).toBe('175000');
    expect(await i.receivables()).toEqual([3690750, 3690750]);
    expect(await blockers()).not.toContainEqual(expect.stringMatching(/^Belum ditagih/));

    // Selama progresnya belum 100%, retensinya belum bisa ditagih.
    expect(await i.billable()).toMatchObject([
      { kind: 'RETENTION', id: invoice, amount: '175000.00', billableFrom: null },
    ]);
    expect(await code(i.body('RETENTION', [invoice], DATE))).toBe('NOT_DUE');
    const last = await claimed([
      ['Potong', '100'],
      ['Pasang', '100'],
    ]);
    const second = await i.invoice('PROGRESS', [last], DATE);
    expect(await i.billable()).toMatchObject([
      { kind: 'RETENTION', billableFrom: '2026-12-10' },
      { kind: 'RETENTION', billableFrom: '2026-12-10' },
    ]);
    const sources = [invoice, second];
    expect(await code(i.body('RETENTION', sources, { invoiceDate: '2026-12-09' }))).toBe('NOT_DUE');
    const retention = await i.invoice('RETENTION', sources, { ...DATE, vatRateId: i.tax.out });
    expect(await i.detail(retention)).toMatchObject({
      netAmount: '500000.00',
      vat: { amount: '55000.00' },
      retentionAmount: '0.00',
    });
    expect(await balanceOf('RETENSI')).toBe('0');
    expect(await balanceOf('KONTRAK')).toBe('-10000000');
    expect(await i.billable()).toEqual([]);

    // Faktur asalnya tidak bisa dibatalkan selama retensinya sudah ditagih.
    expect((await i.cancel(invoice)).body.code).toBe('WRONG_STATUS');
    await ok(i.cancel(retention));
    expect(await balanceOf('RETENSI')).toBe('500000');
    await ok(i.cancel(invoice));
    expect(await balanceOf('KONTRAK')).toBe('-6500000');
    const [ledger, gl] = await i.receivables();
    expect(ledger).toBe(gl);
  });

  it('nota kredit mengurangi nilai kontrak yang diakui sebagai pendapatan', async () => {
    const id = await i.invoice('PROGRESS', [await claimed([['Potong', '50']])], DATE);
    const finen = await f.user('finen', ['FINANCE'], ['ENG']);
    const note = await make(
      'credit-notes',
      {
        returnId: null,
        invoiceId: id,
        amount: '500000',
        creditDate: '2026-12-11',
        reason: 'Potongan',
        taxNoteNo: null,
      },
      users.fina,
    );
    const price = async (month: string) => {
      const period = await f.number(
        `select id::text as n from finance.fiscal_period where month = $1`,
        [month],
      );
      const { units } = await get(`fiscal-periods/${period}/month-end`, users.fina);
      return units.flatMap((unit: { projects: { contractPrice: string }[] }) =>
        unit.projects.map(({ contractPrice }) => contractPrice),
      );
    };
    expect(await price('2026-12-01')).toEqual(['10000000.00']);
    await ok(f.approve(note, finen));
    expect(await price('2026-12-01')).toEqual(['9500000.00']);
    expect(await price('2026-11-01')).toEqual(['10000000.00']);
  });

  it('koreksi turun digabung dengan klaim lain, tidak ditagih sendiri', async () => {
    const first = await claimed([['Potong', '50']]);
    const fix = await claimed([['Potong', '40']], 'Ukur ulang');
    expect(await code(i.body('PROGRESS', [fix], DATE))).toBe('AMOUNT_REQUIRED');
    const id = await i.invoice('PROGRESS', [first, fix], DATE);
    expect(await i.detail(id)).toMatchObject({
      netAmount: '2660000.00',
      retentionAmount: '140000.00',
    });
  });

  it('setelah proyek ditutup, faktur klaimnya tidak bisa dibatalkan', async () => {
    const id = await i.invoice(
      'PROGRESS',
      [
        await claimed([
          ['Potong', '100'],
          ['Pasang', '100'],
        ]),
      ],
      DATE,
    );
    const { version } = await get(`projects/${state.project}`, users.fina);
    await ok(http(users.fina, 'post', `projects/${state.project}/close`, { version }));
    expect((await i.cancel(id)).body.code).toBe('WRONG_STATUS');
    await i.invoice('RETENTION', [id], DATE);
  });
});
