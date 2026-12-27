create table finance.tax_rate (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  kind text not null,
  rate numeric(5, 2) not null,
  account_id uuid not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint tax_rate_pkey primary key (id),
  constraint tax_rate_organization_id_uk unique (organization_id, id),
  constraint tax_rate_account_fk foreign key (organization_id, account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint tax_rate_kind_ck check (kind in ('VAT_INPUT', 'VAT_OUTPUT', 'WITHHOLDING', 'WITHHELD')),
  constraint tax_rate_rate_ck check (rate > 0 and rate <= 100)
);
create unique index tax_rate_code_uk on finance.tax_rate (organization_id, code);
create index tax_rate_account_ix on finance.tax_rate (organization_id, account_id);
call core.enable_organization_rls('finance.tax_rate');
grant select, insert, update on finance.tax_rate to mbms_app;

create table finance.vendor_invoice (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  invoice_no text not null,
  status text not null default 'DRAFT',
  kind text not null,
  vendor_id uuid not null,
  business_unit_id uuid not null,
  vendor_invoice_no text not null,
  invoice_date date not null,
  posting_date date not null,
  due_date date not null,
  payment_term_id uuid not null,
  vat_rate_id uuid,
  vat_amount numeric(18, 2) not null default 0,
  withholding_rate_id uuid,
  withholding_amount numeric(18, 2) not null default 0,
  net_amount numeric(18, 2) not null,
  total_amount numeric(18, 2) not null,
  notes text,
  journal_id uuid,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint vendor_invoice_pkey primary key (id),
  constraint vendor_invoice_organization_id_uk unique (organization_id, id),
  constraint vendor_invoice_vendor_fk foreign key (organization_id, vendor_id)
    references mdm.vendor (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_vat_rate_fk foreign key (organization_id, vat_rate_id)
    references finance.tax_rate (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_withholding_rate_fk foreign key (organization_id, withholding_rate_id)
    references finance.tax_rate (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_kind_ck check (kind in ('ORDER', 'GENERAL')),
  constraint vendor_invoice_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'POSTED', 'CANCELLED')),
  constraint vendor_invoice_total_ck check (total_amount = net_amount + vat_amount - withholding_amount and total_amount > 0 and net_amount > 0),
  constraint vendor_invoice_taxes_ck check (vat_amount >= 0 and withholding_amount >= 0),
  constraint vendor_invoice_journal_ck check (status <> 'POSTED' or journal_id is not null)
);
create unique index vendor_invoice_invoice_no_uk on finance.vendor_invoice (organization_id, invoice_no);
create index vendor_invoice_vendor_ix on finance.vendor_invoice (organization_id, vendor_id);
create index vendor_invoice_business_unit_ix on finance.vendor_invoice (organization_id, business_unit_id);
create index vendor_invoice_payment_term_ix on finance.vendor_invoice (organization_id, payment_term_id);
create index vendor_invoice_vat_rate_ix on finance.vendor_invoice (organization_id, vat_rate_id);
create index vendor_invoice_withholding_rate_ix on finance.vendor_invoice (organization_id, withholding_rate_id);
create index vendor_invoice_journal_ix on finance.vendor_invoice (organization_id, journal_id);
create index vendor_invoice_created_by_ix on finance.vendor_invoice (organization_id, created_by);
create index vendor_invoice_status_ix on finance.vendor_invoice (organization_id, status);
call core.enable_organization_rls('finance.vendor_invoice');
grant select, insert, update on finance.vendor_invoice to mbms_app;

create table finance.vendor_invoice_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  vendor_invoice_id uuid not null,
  line_no integer not null,
  goods_receipt_line_id uuid,
  service_receipt_id uuid,
  account_id uuid,
  department_id uuid,
  description text,
  qty numeric(18, 6) not null,
  unit_price numeric(18, 6) not null,
  amount numeric(18, 2) not null,
  cleared_amount numeric(18, 2) not null default 0,
  stock_amount numeric(18, 2) not null default 0,
  cost_amount numeric(18, 2) not null default 0,
  variance_amount numeric(18, 2) not null default 0,
  constraint vendor_invoice_line_pkey primary key (id),
  constraint vendor_invoice_line_organization_id_uk unique (organization_id, id),
  constraint vendor_invoice_line_vendor_invoice_fk foreign key (organization_id, vendor_invoice_id)
    references finance.vendor_invoice (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_line_goods_receipt_line_fk foreign key (organization_id, goods_receipt_line_id)
    references procurement.goods_receipt_line (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_line_service_receipt_fk foreign key (organization_id, service_receipt_id)
    references procurement.service_receipt (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_line_account_fk foreign key (organization_id, account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_line_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint vendor_invoice_line_source_ck check (num_nonnulls(goods_receipt_line_id, service_receipt_id, account_id) = 1),
  constraint vendor_invoice_line_qty_ck check (qty > 0 and unit_price >= 0 and amount >= 0),
  constraint vendor_invoice_line_split_ck check (account_id is not null or cleared_amount = 0 or amount = cleared_amount + stock_amount + cost_amount + variance_amount)
);
create unique index vendor_invoice_line_line_no_uk on finance.vendor_invoice_line (organization_id, vendor_invoice_id, line_no);
create index vendor_invoice_line_goods_receipt_line_ix on finance.vendor_invoice_line (organization_id, goods_receipt_line_id);
create index vendor_invoice_line_service_receipt_ix on finance.vendor_invoice_line (organization_id, service_receipt_id);
create index vendor_invoice_line_account_ix on finance.vendor_invoice_line (organization_id, account_id);
create index vendor_invoice_line_department_ix on finance.vendor_invoice_line (organization_id, department_id);
call core.enable_organization_rls('finance.vendor_invoice_line');
grant select, insert, update, delete on finance.vendor_invoice_line to mbms_app;

-- Nomor faktur yang sama dari satu vendor hanya bisa dicatat sekali.
create unique index vendor_invoice_vendor_no_uk on finance.vendor_invoice
  (organization_id, vendor_id, upper(regexp_replace(vendor_invoice_no, '\s', '', 'g')))
  where status <> 'CANCELLED';

-- Penerimaan barang dan jasa, dengan yang sudah dan sedang difaktur. Jumlah `amount - billed_amount`
-- adalah saldo penerimaan belum ditagih.
create view procurement.receipt_billing with (security_invoker = true) as
with receipts as (
  select g.organization_id, 'GOODS' as kind, g.id, h.order_id, g.order_line_id, h.gr_no as receipt_no,
         h.receipt_date, h.delivery_note as reference, t.item_id, t.lot_id,
         t.contra_account_id as account_id,
         t.qty + coalesce(r.qty, 0) as qty, t.contra_value + coalesce(r.amount, 0) as amount
    from procurement.goods_receipt_line g
    join procurement.goods_receipt h on h.id = g.receipt_id
    join inventory.stock_ledger t on t.id = g.ledger_id
    left join lateral (select sum(x.qty) as qty, sum(x.contra_value) as amount
                         from inventory.stock_ledger x where x.reversed_ledger_id = t.id) r on true
  union all
  select s.organization_id, 'SERVICE', s.id, p.order_id, s.order_line_id, s.receipt_no,
         s.receipt_date, s.reference, q.item_id, null, j.account_id, s.qty, s.amount
    from procurement.service_receipt s
    join procurement.purchase_order_line p on p.id = s.order_line_id
    join procurement.purchase_requisition_line q on q.id = p.requisition_line_id
    join finance.journal_line j on j.journal_id = s.journal_id and j.credit > 0
   where s.status = 'POSTED'
)
select r.*, o.po_no, o.vendor_id, w.business_unit_id, l.unit_price,
       coalesce(b.billed_qty, 0) as billed_qty, coalesce(b.billed_amount, 0) as billed_amount,
       coalesce(b.pending_qty, 0) as pending_qty
  from receipts r
  join procurement.purchase_order o on o.id = r.order_id
  join procurement.purchase_order_line l on l.id = r.order_line_id
  join mdm.warehouse w on w.id = o.warehouse_id
  left join lateral (
    select sum(x.qty) filter (where i.status = 'POSTED') as billed_qty,
           sum(x.cleared_amount) filter (where i.status = 'POSTED') as billed_amount,
           sum(x.qty) filter (where i.status = 'SUBMITTED') as pending_qty
      from finance.vendor_invoice_line x join finance.vendor_invoice i on i.id = x.vendor_invoice_id
     where case r.kind when 'GOODS' then x.goods_receipt_line_id = r.id
                       else x.service_receipt_id = r.id end) b on true;
grant select on procurement.receipt_billing to mbms_app;

create or replace view reporting.job_cost with (security_invoker = true) as
with recorded as (
  -- Material, hasil samping, dan pembatalannya. Hasil utama dan koreksi nilainya bukan biaya.
  select t.organization_id, t.job_id, c.material_group as cost_type, -t.contra_value as amount
    from inventory.stock_ledger t
    join mdm.item i on i.id = t.item_id
    join mdm.item_category c on c.id = i.item_category_id
    left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
   where t.job_id is not null and t.txn_type <> 'COST_ADJ'
     and not (coalesce(o.txn_type, t.txn_type) = 'PROD_RECEIPT'
              and coalesce(o.source_type, t.source_type) = 'JO')
  union all
  select r.organization_id, r.job_id, k.cost_type, k.amount
    from production.production_report r
   cross join lateral (values ('MACHINE', r.machine_cost), ('LABOUR', r.labour_cost),
                              ('OVERHEAD', r.overhead_cost)) k (cost_type, amount)
   where r.status = 'POSTED'
  union all
  select organization_id, job_id, 'SUBCON', amount
    from procurement.service_receipt where status = 'POSTED'
  union all
  -- Selisih faktur vendor yang dibebankan ke Job.
  select l.organization_id, r.job_id, 'SUBCON', l.cost_amount
    from finance.vendor_invoice_line l
    join finance.vendor_invoice i on i.id = l.vendor_invoice_id
    join procurement.service_receipt r on r.id = l.service_receipt_id
   where i.status = 'POSTED' and r.job_id is not null
  union all
  -- Selisih biaya bahan setengah jadi dari Job yang membuatnya.
  select l.organization_id, l.job_id, c.material_group, l.debit - l.credit
    from finance.journal_line l
    join finance.journal j on j.id = l.journal_id
    left join finance.journal o on o.id = j.reversed_journal_id
    join production.job_closing k on k.id = coalesce(o.source_id, j.source_id)
    join production.job made on made.id = k.job_id
    join mdm.item i on i.id = made.item_id
    join mdm.item_category c on c.id = i.item_category_id
   where coalesce(o.source_type, j.source_type) = 'JOB_CLOSING' and l.job_id <> k.job_id
)
select r.organization_id, j.business_unit_id, r.job_id, r.cost_type, sum(r.amount) as amount
  from recorded r join production.job j on j.id = r.job_id
 group by r.organization_id, j.business_unit_id, r.job_id, r.cost_type;
