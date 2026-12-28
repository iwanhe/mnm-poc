import { beforeEach } from 'vitest';
import type { selling } from './sales.ts';
import type { stockFixture } from './stock-fixture.ts';
import type { SignedInUser } from './test-users.ts';

type People = Record<'pima' | 'enma' | 'spv' | 'proc', SignedInUser>;

/** Satu proyek Engineering dengan pekerjaan `Potong` dan `Pasang`, di atas `selling`. */
export function engineering(f: ReturnType<typeof stockFixture>, s: ReturnType<typeof selling>) {
  const { http, item, dept, other } = f;
  const { as, get, make, ok, accepted } = s;
  const team = {} as People;
  const wbs: Record<string, string> = {};
  const state = { project: '' };

  beforeEach(async () => {
    team.pima = await f.user('pima', ['PROJECT_MANAGER'], ['ENG']);
    team.enma = await f.user('enma', ['ENGINEERING_MANAGER'], ['ENG']);
    team.spv = await f.user('speng', ['DEPT_SUPERVISOR'], ['ENG']);
    team.proc = await f.user('proceng', ['PROCUREMENT'], ['ENG']);
    await f.join(team.pima, 'ENG');
    await f.join(team.spv, 'ENG');
    const { id } = await accepted(
      { unitPrice: '1000000', manualCost: '7000000', costNote: 'Taksiran' },
      { salesType: '103' },
    );
    state.project = await make(
      'projects',
      {
        quotationId: id,
        name: 'Rangka gudang',
        contractNo: 'KONTRAK-7',
        contractDate: '2026-12-01',
        retentionPct: '5',
        maintenanceMonths: 6,
        startDate: '2026-12-10',
        endDate: '2027-06-30',
        notes: null,
      },
      team.pima,
    );
    for (const name of ['Potong', 'Pasang']) {
      await ok(http(team.pima, 'post', `projects/${state.project}/wbs`, { parentId: null, name }));
    }
    for (const row of (await get(`projects/${state.project}`, team.pima)).wbs) {
      wbs[row.name] = row.id;
    }
  });

  /** Versi anggaran baru yang sudah diajukan; hasilnya id-nya. */
  const submitBudget = async (lines: [string, string, string][]) => {
    const { pima } = team;
    const id = await make(`projects/${state.project}/budgets`, { reason: 'Anggaran' }, pima);
    const version = async () => (await get(`project-budgets/${id}`, pima)).version;
    await ok(
      http(pima, 'put', `project-budgets/${id}`, {
        version: await version(),
        reason: 'Anggaran',
        lines: lines.map(([name, costType, amount]) => ({ wbsId: wbs[name], costType, amount })),
      }),
    );
    await ok(http(pima, 'post', `project-budgets/${id}/submit`, { version: await version() }));
    await ok(f.approve(id, team.enma));
    return id;
  };
  const budget = async (lines: [string, string, string][]) =>
    ok(f.approve(await submitBudget(lines), as.dira));

  const requisitionBody = (name: string, lines: [string, string, string][]) => ({
    jobId: null,
    wbsId: wbs[name],
    departmentId: dept.ENG,
    warehouseId: other['WH-ENG'],
    needDate: '2099-01-01',
    purpose: 'Proyek',
    lines: lines.map(([code, qty, estPrice]) => ({
      itemId: item[code],
      qty,
      estPrice,
      notes: null,
    })),
  });
  const requisition = (name: string, lines: [string, string, string][]) =>
    make('purchase-requisitions', requisitionBody(name, lines), team.pima);

  /** `[anggaran, commitment, stok proyek, aktual, tersedia]` satu pekerjaan dan jenis biaya. */
  const control = async (name: string, costType: string) => {
    const rows = await get(`projects/${state.project}/cost-control`, team.pima);
    const row = rows.find(
      (line: { wbsId: string; costType: string }) =>
        line.wbsId === wbs[name] && line.costType === costType,
    );
    return ['budget', 'committed', 'inStock', 'actual', 'available'].map((key) => Number(row[key]));
  };

  /** Draft quotation untuk pekerjaan tambahan di proyek ini, dari inquiry baru. */
  const additionBody = async (unitPrice = '200000', more: object = {}) => {
    const source = await s.inquiry({
      lines: [{ itemId: null, description: 'Pagar tambahan', qty: '10', uomId: other.kg }],
      salesType: '103',
    });
    return {
      inquiryId: source.id,
      ...s.quotationBody(
        source.line,
        { unitPrice, manualCost: '1000000', costNote: 'Taksiran' },
        { additionalProjectId: state.project, ...more },
      ),
    };
  };
  /** Tambahan 10 x harga yang sudah disetujui Direktur, tinggal dijawab customer. */
  const offered = async (unitPrice?: string) => {
    const id = await make('quotations', await additionBody(unitPrice));
    await ok(s.command(`quotations/${id}`, 'submit'));
    await ok(f.approve(id, as.dira));
    return id;
  };
  const accept = (id: string) => s.command(`quotations/${id}`, 'accept', { response: 'Email' });
  const addition = async (unitPrice?: string) => {
    const id = await offered(unitPrice);
    await ok(accept(id));
    return id;
  };

  return {
    additionBody,
    offered,
    accept,
    addition,
    team,
    wbs,
    state,
    submitBudget,
    budget,
    requisitionBody,
    requisition,
    control,
  };
}
