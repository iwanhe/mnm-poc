create table finance.customer_invoice (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  invoice_no text not null,
  kind text not null,
  status text not null default 'POSTED',
  customer_id uuid not null,
  business_unit_id uuid not null,
  project_id uuid,
  invoice_date date not null,
  payment_term_id uuid not null,
  due_date date not null,
  -- Nomor faktur pajak dari sistem pajak. Bisa menyusul.
  tax_invoice_no text,
  net_amount numeric(18, 2) not null,
  vat_rate_id uuid,
  vat_amount numeric(18, 2) not null default 0,
  -- Dipotong dari klaim progres dan baru ditagih setelah masa pemeliharaan.
  retention_amount numeric(18, 2) not null default 0,
  total_amount numeric(18, 2) not null,
  receivable_account_id uuid not null,
  retention_account_id uuid,
  notes text,
  journal_id uuid not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint customer_invoice_pkey primary key (id),
  constraint customer_invoice_organization_id_uk unique (organization_id, id),
  constraint customer_invoice_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_vat_rate_fk foreign key (organization_id, vat_rate_id)
    references finance.tax_rate (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_receivable_account_fk foreign key (organization_id, receivable_account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_retention_account_fk foreign key (organization_id, retention_account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_kind_ck check (kind in ('DELIVERY', 'PROGRESS', 'RETENTION')),
  constraint customer_invoice_status_ck check (status in ('POSTED', 'CANCELLED')),
  constraint customer_invoice_total_ck check (total_amount = net_amount + vat_amount and net_amount > 0 and vat_amount >= 0),
  constraint customer_invoice_project_ck check ((project_id is null) = (kind = 'DELIVERY')),
  constraint customer_invoice_retention_ck check ((retention_amount = 0) or (kind = 'PROGRESS' and retention_account_id is not null))
);
create unique index customer_invoice_invoice_no_uk on finance.customer_invoice (organization_id, invoice_no);
create index customer_invoice_customer_ix on finance.customer_invoice (organization_id, customer_id);
create index customer_invoice_business_unit_ix on finance.customer_invoice (organization_id, business_unit_id);
create index customer_invoice_project_ix on finance.customer_invoice (organization_id, project_id);
create index customer_invoice_payment_term_ix on finance.customer_invoice (organization_id, payment_term_id);
create index customer_invoice_vat_rate_ix on finance.customer_invoice (organization_id, vat_rate_id);
create index customer_invoice_receivable_account_ix on finance.customer_invoice (organization_id, receivable_account_id);
create index customer_invoice_retention_account_ix on finance.customer_invoice (organization_id, retention_account_id);
create index customer_invoice_journal_ix on finance.customer_invoice (organization_id, journal_id);
create index customer_invoice_created_by_ix on finance.customer_invoice (organization_id, created_by);
create index customer_invoice_status_ix on finance.customer_invoice (organization_id, status);
create index customer_invoice_due_date_ix on finance.customer_invoice (organization_id, due_date);
call core.enable_organization_rls('finance.customer_invoice');
grant select, insert, update on finance.customer_invoice to mbms_app;

create table finance.customer_invoice_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  customer_invoice_id uuid not null,
  line_no integer not null,
  delivery_id uuid,
  progress_claim_id uuid,
  retained_invoice_id uuid,
  -- Nilai yang ditagih sekarang, tanpa PPN dan tanpa retensi.
  amount numeric(18, 2) not null,
  retention_amount numeric(18, 2) not null default 0,
  -- Tidak aktif lagi setelah fakturnya dibatalkan, jadi sumbernya bisa difaktur ulang.
  active boolean not null default true,
  constraint customer_invoice_line_pkey primary key (id),
  constraint customer_invoice_line_organization_id_uk unique (organization_id, id),
  constraint customer_invoice_line_customer_invoice_fk foreign key (organization_id, customer_invoice_id)
    references finance.customer_invoice (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_line_delivery_fk foreign key (organization_id, delivery_id)
    references sales.delivery (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_line_progress_claim_fk foreign key (organization_id, progress_claim_id)
    references engineering.progress_claim (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_line_retained_invoice_fk foreign key (organization_id, retained_invoice_id)
    references finance.customer_invoice (organization_id, id) on delete restrict on update restrict,
  constraint customer_invoice_line_source_ck check (num_nonnulls(delivery_id, progress_claim_id, retained_invoice_id) = 1)
);
create unique index customer_invoice_line_line_no_uk on finance.customer_invoice_line (organization_id, customer_invoice_id, line_no);
create index customer_invoice_line_delivery_ix on finance.customer_invoice_line (organization_id, delivery_id);
create index customer_invoice_line_progress_claim_ix on finance.customer_invoice_line (organization_id, progress_claim_id);
create index customer_invoice_line_retained_invoice_ix on finance.customer_invoice_line (organization_id, retained_invoice_id);
call core.enable_organization_rls('finance.customer_invoice_line');
grant select, insert, update on finance.customer_invoice_line to mbms_app;

-- Satu surat jalan, klaim, atau retensi hanya ada di satu faktur yang berlaku.
create unique index customer_invoice_line_delivery_uk on finance.customer_invoice_line (organization_id, delivery_id) where active;
create unique index customer_invoice_line_progress_claim_uk on finance.customer_invoice_line (organization_id, progress_claim_id) where active;
create unique index customer_invoice_line_retained_invoice_uk on finance.customer_invoice_line (organization_id, retained_invoice_id) where active;

-- Yang sudah bisa ditagih dan belum difaktur. `billable_from` kosong: syaratnya belum terpenuhi.
create view finance.billable_document with (security_invoker = true) as
select d.organization_id, 'DELIVERY' as kind, d.id, d.delivery_no as doc_no, d.received_date as doc_date,
       d.received_date as billable_from, o.business_unit_id, o.customer_id, null::uuid as project_id,
       o.id as contract_id, o.order_no as contract_no, o.customer_po as reference, o.payment_term_id,
       o.sales_type, a.amount, 0::numeric as retention_amount
  from sales.delivery d
  join sales.sales_order o on o.id = d.order_id
  join lateral (select sum(l.amount) as amount from sales.delivery_line l where l.delivery_id = d.id) a on a.amount > 0
 where d.status = 'CONFIRMED'
   and not exists (select from finance.customer_invoice_line x where x.delivery_id = d.id and x.active)
union all
select c.organization_id, 'PROGRESS', c.id, c.claim_no, c.bast_date, c.bast_date, p.business_unit_id,
       p.customer_id, p.id, p.id, p.project_no, p.contract_no, p.payment_term_id, i.sales_type,
       c.gross_amount - c.retention_amount, c.retention_amount
  from engineering.progress_claim c
  join engineering.project p on p.id = c.project_id
  join sales.quotation q on q.id = p.quotation_id
  join sales.inquiry i on i.id = q.inquiry_id
 where c.status = 'ACCEPTED' and c.gross_amount <> 0
   and not exists (select from finance.customer_invoice_line x where x.progress_claim_id = c.id and x.active)
union all
select f.organization_id, 'RETENTION', f.id, f.invoice_no, f.invoice_date, r.billable_from, f.business_unit_id,
       f.customer_id, p.id, p.id, p.project_no, p.contract_no, p.payment_term_id, i.sales_type,
       f.retention_amount, 0
  from finance.customer_invoice f
  join engineering.project p on p.id = f.project_id
  join sales.quotation q on q.id = p.quotation_id
  join sales.inquiry i on i.id = q.inquiry_id
  -- Retensi jatuh tempo setelah semua pekerjaan disetujui 100% dan masa pemeliharaannya lewat.
  left join lateral (
    select (max(c.bast_date) + make_interval(months => p.maintenance_months))::date as billable_from
      from engineering.progress_claim c
     where c.project_id = p.id and c.status = 'ACCEPTED'
    having not exists (
      select from engineering.wbs w
       where w.project_id = p.id and w.contract_amount > 0 and coalesce((
         select l.pct from engineering.progress_claim_line l
           join engineering.progress_claim c on c.id = l.progress_claim_id
          where l.wbs_id = w.id and c.status = 'ACCEPTED'
          order by c.id desc limit 1), 0) < 100)) r on true
 where f.status = 'POSTED' and f.retention_amount <> 0
   and not exists (select from finance.customer_invoice_line x where x.retained_invoice_id = f.id and x.active);
grant select on finance.billable_document to mbms_app;

-- Sisa piutang per faktur.
create view finance.customer_invoice_balance with (security_invoker = true) as
select i.organization_id, i.id as customer_invoice_id, i.total_amount, i.total_amount as outstanding
  from finance.customer_invoice i
 where i.status = 'POSTED';
grant select on finance.customer_invoice_balance to mbms_app;

create view reporting.receivable_aging with (security_invoker = true) as
select i.organization_id, i.business_unit_id, u.name as business_unit, c.name as customer,
       i.invoice_no, i.tax_invoice_no, i.invoice_date, i.due_date, b.outstanding,
       greatest(d.today - i.due_date, 0) as days_overdue,
       case when d.today <= i.due_date then b.outstanding else 0 end as not_due,
       case when d.today - i.due_date between 1 and 30 then b.outstanding else 0 end as overdue_30,
       case when d.today - i.due_date between 31 and 60 then b.outstanding else 0 end as overdue_60,
       case when d.today - i.due_date between 61 and 90 then b.outstanding else 0 end as overdue_90,
       case when d.today - i.due_date > 90 then b.outstanding else 0 end as overdue_more
  from finance.customer_invoice i
  join finance.customer_invoice_balance b on b.customer_invoice_id = i.id and b.outstanding <> 0
  join mdm.customer c on c.id = i.customer_id
  join core.business_unit u on u.id = i.business_unit_id
 cross join (select (now() at time zone 'Asia/Jakarta')::date as today) d;
grant select on reporting.receivable_aging to mbms_app;
