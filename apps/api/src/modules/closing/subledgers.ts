import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import type { PostingPurpose } from '../finance/finance.dto.js';

type Amount = InstanceType<typeof Decimal>;

export interface Reconciliation {
  /** Biasanya satu. Lebih dari satu bila kegunaannya memakai akun yang sama. */
  purposes: PostingPurpose[];
  businessUnitId: string;
  /** Saldo debit menurut dokumennya, dan menurut buku besar. */
  subledger: Amount;
  ledger: Amount;
}

const ZERO = new Decimal(0);

/**
 * Saldo setiap buku pembantu dihitung dari dokumennya, bukan dari jurnalnya, lalu dibandingkan
 * dengan buku besar (REQ-24.2). Keduanya dibaca di satu perintah, supaya transaksi yang masuk
 * bersamaan tidak terlihat di satu sisi saja. Persediaan sudah punya rekonsiliasi sendiri.
 */
export async function reconcile(tx: Tx): Promise<Reconciliation[]> {
  const rules = await tx.postingRule.findMany({ select: { purpose: true, accountId: true } });
  const rows = await tx.$queryRaw<
    { purpose: PostingPurpose | null; accountId: string | null; unit: string; amount: Amount }[]
  >`
    with book (purpose, unit, amount) as (
      select 'RECEIPT', t.business_unit_id, -t.contra_value
        from inventory.stock_ledger t
        left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
       where coalesce(o.txn_type, t.txn_type) = 'RECEIPT' and num_nonnulls(t.job_id, t.wbs_id) = 0
      union all
      select 'RECEIPT', coalesce(j.business_unit_id, p.business_unit_id), -s.amount
        from procurement.service_receipt s
        left join production.job j on j.id = s.job_id
        left join engineering.wbs w on w.id = s.wbs_id
        left join engineering.project p on p.id = w.project_id
       where s.status = 'POSTED'
      union all
      select 'RECEIPT', i.business_unit_id, l.cleared_amount
        from finance.vendor_invoice_line l join finance.vendor_invoice i on i.id = l.vendor_invoice_id
       where i.status = 'POSTED'
      union all
      select 'WIP', business_unit_id, amount from reporting.job_cost
      union all
      select 'WIP', j.business_unit_id, -t.contra_value
        from inventory.stock_ledger t
        join production.job j on j.id = t.job_id
        left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
       where coalesce(o.txn_type, t.txn_type) = 'PROD_RECEIPT'
         and coalesce(o.source_type, t.source_type) = 'JO'
      union all
      select 'WIP', j.business_unit_id, -c.variance
        from production.job_closing c join production.job j on j.id = c.job_id
       where c.status = 'POSTED'
      union all
      select 'PROJECT_COST', p.business_unit_id, c.amount
        from (select wbs_id, -contra_value as amount from inventory.stock_ledger
               where wbs_id is not null
              union all
              select wbs_id, amount from procurement.service_receipt
               where wbs_id is not null and status = 'POSTED'
              union all
              select s.wbs_id, l.cost_amount
                from finance.vendor_invoice_line l
                join finance.vendor_invoice i on i.id = l.vendor_invoice_id
                join procurement.service_receipt s on s.id = l.service_receipt_id
               where s.wbs_id is not null and i.status = 'POSTED'
              union all
              select o.wbs_id, r.machine_cost + r.labour_cost + r.overhead_cost
                from engineering.work_order_report r
                join engineering.work_order_operation n on n.id = r.operation_id
                join engineering.work_order o on o.id = n.work_order_id
               where r.status = 'POSTED'
              union all
              select wbs_id, amount from finance.cost_allocation where wbs_id is not null) c
        join engineering.wbs w on w.id = c.wbs_id
        join engineering.project p on p.id = w.project_id
      union all
      select 'UNBILLED', business_unit_id, amount from finance.billable_document
       where kind = 'DELIVERY'
      union all
      select 'PAYABLE', i.business_unit_id, -b.outstanding
        from finance.vendor_invoice_balance b
        join finance.vendor_invoice i on i.id = b.vendor_invoice_id
      union all
      select 'VENDOR_ADVANCE', business_unit_id, amount from finance.vendor_payment
       where kind = 'ADVANCE' and status = 'PAID'
      union all
      select 'VENDOR_ADVANCE', v.business_unit_id, -a.amount
        from finance.advance_application a
        join finance.vendor_payment v on v.id = a.vendor_payment_id
       where a.status = 'POSTED'
      union all
      select 'RECEIVABLE', i.business_unit_id, b.outstanding
        from finance.customer_invoice_balance b
        join finance.customer_invoice i on i.id = b.customer_invoice_id
      union all
      select 'RETENTION', business_unit_id, amount from finance.billable_document
       where kind = 'RETENTION'
      union all
      select 'CONTRACT_BALANCE', p.business_unit_id, r.revenue
        from finance.project_revenue r join engineering.project p on p.id = r.project_id
      union all
      select 'CONTRACT_BALANCE', business_unit_id, -(net_amount + retention_amount)
        from finance.customer_invoice where kind = 'PROGRESS' and status = 'POSTED'
      union all
      select 'CONTRACT_BALANCE', i.business_unit_id, n.net_amount
        from finance.credit_note n join finance.customer_invoice i on i.id = n.customer_invoice_id
       where i.kind <> 'DELIVERY' and n.status = 'POSTED'
      union all
      select 'LOSS_PROVISION', p.business_unit_id, -r.provision
        from finance.project_revenue r join engineering.project p on p.id = r.project_id
      union all
      select 'CUSTOMER_ADVANCE', business_unit_id, -amount from finance.customer_receipt
       where status = 'POSTED'
      union all
      select 'CUSTOMER_ADVANCE', r.business_unit_id, a.amount
        from finance.receipt_allocation a
        join finance.customer_receipt r on r.id = a.customer_receipt_id
       where a.status = 'POSTED'
    )
    select purpose, null::uuid as "accountId", unit, sum(amount) as amount
      from book group by purpose, unit
    union all
    select null, account_id, business_unit_id, sum(amount)
      from finance.ledger_line where not year_closing group by account_id, business_unit_id`;

  const result: Reconciliation[] = [];
  const units = [...new Set(rows.map(({ unit }) => unit))];
  for (const { purposes, accounts } of groupsOf(rules)) {
    for (const businessUnitId of units) {
      const total = (belongs: (row: (typeof rows)[number]) => boolean) =>
        rows
          .filter((row) => row.unit === businessUnitId && belongs(row))
          .reduce((sum, { amount }) => sum.plus(amount), ZERO);
      const subledger = total(({ purpose }) => purpose !== null && purposes.includes(purpose));
      const ledger = total(({ accountId }) => accountId !== null && accounts.has(accountId));
      if (subledger.isZero() && ledger.isZero()) continue;
      result.push({ purposes, businessUnitId, subledger, ledger });
    }
  }
  return result;
}

const RECONCILED: readonly PostingPurpose[] = [
  'RECEIPT',
  'WIP',
  'PROJECT_COST',
  'UNBILLED',
  'PAYABLE',
  'VENDOR_ADVANCE',
  'RECEIVABLE',
  'RETENTION',
  'CONTRACT_BALANCE',
  'CUSTOMER_ADVANCE',
  'LOSS_PROVISION',
];

/** Kegunaan yang berbagi akun hanya bisa dicocokkan bersama. */
function groupsOf(rules: { purpose: string; accountId: string }[]) {
  const groups: { purposes: PostingPurpose[]; accounts: Set<string> }[] = [];
  for (const purpose of RECONCILED) {
    const group = {
      purposes: [purpose],
      accounts: new Set(rules.filter((r) => r.purpose === purpose).map((r) => r.accountId)),
    };
    for (const other of [...groups]) {
      if (![...other.accounts].some((id) => group.accounts.has(id))) continue;
      groups.splice(groups.indexOf(other), 1);
      group.purposes.unshift(...other.purposes);
      other.accounts.forEach((id) => group.accounts.add(id));
    }
    groups.push(group);
  }
  return groups;
}
