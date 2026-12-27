-- Akun biaya yang isinya diserap ke Job dan proyek lewat tarif per jam.
alter table finance.account add column cost_pool text;
alter table finance.account add constraint account_cost_pool_ck check (cost_pool is null or (type = 'EXPENSE' and cost_pool in ('MACHINE', 'LABOUR', 'OVERHEAD')));

create table finance.month_end_run (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  fiscal_period_id uuid not null,
  business_unit_id uuid not null,
  -- Kosong bila tidak ada biaya yang perlu dialokasikan.
  journal_id uuid,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint month_end_run_pkey primary key (id),
  constraint month_end_run_organization_id_uk unique (organization_id, id),
  constraint month_end_run_fiscal_period_fk foreign key (organization_id, fiscal_period_id)
    references finance.fiscal_period (organization_id, id) on delete restrict on update restrict,
  constraint month_end_run_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint month_end_run_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint month_end_run_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create index month_end_run_fiscal_period_ix on finance.month_end_run (organization_id, fiscal_period_id);
create index month_end_run_business_unit_ix on finance.month_end_run (organization_id, business_unit_id);
create index month_end_run_journal_ix on finance.month_end_run (organization_id, journal_id);
create index month_end_run_created_by_ix on finance.month_end_run (organization_id, created_by);
call core.enable_organization_rls('finance.month_end_run');
grant select, insert on finance.month_end_run to mbms_app;

create table finance.cost_allocation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  month_end_run_id uuid not null,
  cost_type text not null,
  -- Tanpa Job dan proyek berarti masuk HPP.
  job_id uuid,
  wbs_id uuid,
  amount numeric(18, 2) not null,
  constraint cost_allocation_pkey primary key (id),
  constraint cost_allocation_organization_id_uk unique (organization_id, id),
  constraint cost_allocation_month_end_run_fk foreign key (organization_id, month_end_run_id)
    references finance.month_end_run (organization_id, id) on delete restrict on update restrict,
  constraint cost_allocation_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint cost_allocation_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict,
  constraint cost_allocation_cost_type_ck check (cost_type in ('MACHINE', 'LABOUR', 'OVERHEAD')),
  constraint cost_allocation_target_ck check (num_nonnulls(job_id, wbs_id) <= 1),
  constraint cost_allocation_amount_ck check (amount <> 0)
);
create index cost_allocation_month_end_run_ix on finance.cost_allocation (organization_id, month_end_run_id);
create index cost_allocation_job_ix on finance.cost_allocation (organization_id, job_id);
create index cost_allocation_wbs_ix on finance.cost_allocation (organization_id, wbs_id);
call core.enable_organization_rls('finance.cost_allocation');
grant select, insert on finance.cost_allocation to mbms_app;

create table finance.project_revenue (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  month_end_run_id uuid not null,
  project_id uuid not null,
  -- Nilai kontrak setelah nota kredit, biaya aktual, dan EAC saat dihitung.
  contract_price numeric(18, 2) not null,
  actual_cost numeric(18, 2) not null,
  eac numeric(18, 2) not null,
  -- Perubahan bulan ini, bukan kumulatif.
  revenue numeric(18, 2) not null,
  provision numeric(18, 2) not null,
  journal_id uuid not null,
  constraint project_revenue_pkey primary key (id),
  constraint project_revenue_organization_id_uk unique (organization_id, id),
  constraint project_revenue_month_end_run_fk foreign key (organization_id, month_end_run_id)
    references finance.month_end_run (organization_id, id) on delete restrict on update restrict,
  constraint project_revenue_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint project_revenue_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint project_revenue_change_ck check (revenue <> 0 or provision <> 0)
);
create index project_revenue_month_end_run_ix on finance.project_revenue (organization_id, month_end_run_id);
create index project_revenue_project_ix on finance.project_revenue (organization_id, project_id);
create index project_revenue_journal_ix on finance.project_revenue (organization_id, journal_id);
call core.enable_organization_rls('finance.project_revenue');
grant select, insert on finance.project_revenue to mbms_app;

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
  -- Biaya yang belum terserap tarif, dibagi tiap akhir bulan.
  select organization_id, job_id, cost_type, amount from finance.cost_allocation where job_id is not null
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
