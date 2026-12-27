-- Koreksi nilai persediaan tanpa mengubah qty, saat biaya aktual Job diketahui (REQ-19.4).
alter table inventory.stock_ledger drop constraint stock_ledger_txn_type_ck;
alter table inventory.stock_ledger add constraint stock_ledger_txn_type_ck check (txn_type in (
  'RECEIPT', 'PROD_RECEIPT', 'ISSUE', 'RETURN', 'MISC_IN', 'MISC_OUT', 'DELIVERY', 'TRANSFER_OUT',
  'TRANSFER_IN', 'CONV_OUT', 'CONV_IN', 'COUNT_ADJ_IN', 'COUNT_ADJ_OUT', 'COST_ADJ', 'REVERSAL'));
alter table inventory.stock_ledger drop constraint stock_ledger_qty_ck;
alter table inventory.stock_ledger add constraint stock_ledger_qty_ck
  check ((qty = 0) = (txn_type = 'COST_ADJ'));

-- Hanya baris barang dalam proses yang menyebut Job, supaya saldonya per Job bisa dibaca langsung.
-- Baris lawan jam kerja dan jasa vendor dulu ikut menyebutnya. Nilai dan akunnya tidak berubah.
alter table finance.journal_line no force row level security;
alter table finance.journal no force row level security;
alter table finance.journal_line disable trigger journal_line_immutable;
update finance.journal_line l set job_id = null
  from finance.journal j left join finance.journal o on o.id = j.reversed_journal_id
 where j.id = l.journal_id and l.job_id is not null
   and coalesce(o.source_type, j.source_type) in ('PRODUCTION_REPORT', 'SERVICE_RECEIPT')
   and case when o.id is null then l.credit else l.debit end > 0;
alter table finance.journal_line enable trigger journal_line_immutable;
alter table finance.journal force row level security;
alter table finance.journal_line force row level security;

create table production.job_closing (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  job_id uuid not null,
  status text not null default 'POSTED',
  closing_date date not null,
  variance numeric(18, 2) not null,
  stock_amount numeric(18, 2) not null,
  other_job_amount numeric(18, 2) not null,
  cogs_amount numeric(18, 2) not null,
  journal_id uuid,
  reopen_reason text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint job_closing_pkey primary key (id),
  constraint job_closing_organization_id_uk unique (organization_id, id),
  constraint job_closing_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint job_closing_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint job_closing_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint job_closing_status_ck check (status in ('POSTED', 'REOPENED')),
  constraint job_closing_split_ck check (variance = stock_amount + other_job_amount + cogs_amount),
  constraint job_closing_reopened_ck check (status = 'POSTED' or reopen_reason is not null)
);
create index job_closing_job_ix on production.job_closing (organization_id, job_id);
create index job_closing_journal_ix on production.job_closing (organization_id, journal_id);
create index job_closing_created_by_ix on production.job_closing (organization_id, created_by);
call core.enable_organization_rls('production.job_closing');
grant select, insert, update on production.job_closing to mbms_app;

-- Satu Job hanya punya satu penutupan yang berlaku.
create unique index job_closing_posted_uk on production.job_closing (organization_id, job_id)
  where status = 'POSTED';

-- Biaya aktual Job per jenis. Jumlahnya dikurangi nilai hasil utama sama dengan saldo WIP-nya.
create view reporting.job_cost with (security_invoker = true) as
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
grant select on reporting.job_cost to mbms_app;
