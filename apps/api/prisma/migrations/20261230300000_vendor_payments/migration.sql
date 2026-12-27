-- Akun utang yang dipakai saat fakturnya dibukukan, supaya pelunasannya menghapus akun yang sama.
alter table finance.vendor_invoice add column payable_account_id uuid,
  add constraint vendor_invoice_payable_account_fk foreign key (organization_id, payable_account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict;
create index vendor_invoice_payable_account_ix on finance.vendor_invoice (organization_id, payable_account_id);

create table finance.bank_account (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  bank_name text,
  account_no text,
  account_id uuid not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint bank_account_pkey primary key (id),
  constraint bank_account_organization_id_uk unique (organization_id, id),
  constraint bank_account_account_fk foreign key (organization_id, account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict
);
create unique index bank_account_code_uk on finance.bank_account (organization_id, code);
create unique index bank_account_account_uk on finance.bank_account (organization_id, account_id);
call core.enable_organization_rls('finance.bank_account');
grant select, insert, update on finance.bank_account to mbms_app;

create table finance.vendor_payment (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  payment_no text not null,
  status text not null default 'DRAFT',
  kind text not null,
  vendor_id uuid not null,
  business_unit_id uuid not null,
  bank_account_id uuid not null,
  order_id uuid,
  amount numeric(18, 2) not null,
  payment_date date,
  reference text,
  notes text,
  contra_account_id uuid,
  journal_id uuid,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint vendor_payment_pkey primary key (id),
  constraint vendor_payment_organization_id_uk unique (organization_id, id),
  constraint vendor_payment_vendor_fk foreign key (organization_id, vendor_id)
    references mdm.vendor (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_bank_account_fk foreign key (organization_id, bank_account_id)
    references finance.bank_account (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_order_fk foreign key (organization_id, order_id)
    references procurement.purchase_order (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_contra_account_fk foreign key (organization_id, contra_account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_kind_ck check (kind in ('INVOICE', 'ADVANCE')),
  constraint vendor_payment_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'PAID', 'CANCELLED')),
  constraint vendor_payment_amount_ck check (amount > 0),
  constraint vendor_payment_order_ck check (order_id is null or kind = 'ADVANCE'),
  constraint vendor_payment_paid_ck check (status <> 'PAID' or (payment_date is not null and journal_id is not null and contra_account_id is not null))
);
create unique index vendor_payment_payment_no_uk on finance.vendor_payment (organization_id, payment_no);
create index vendor_payment_vendor_ix on finance.vendor_payment (organization_id, vendor_id);
create index vendor_payment_business_unit_ix on finance.vendor_payment (organization_id, business_unit_id);
create index vendor_payment_bank_account_ix on finance.vendor_payment (organization_id, bank_account_id);
create index vendor_payment_order_ix on finance.vendor_payment (organization_id, order_id);
create index vendor_payment_contra_account_ix on finance.vendor_payment (organization_id, contra_account_id);
create index vendor_payment_journal_ix on finance.vendor_payment (organization_id, journal_id);
create index vendor_payment_created_by_ix on finance.vendor_payment (organization_id, created_by);
create index vendor_payment_status_ix on finance.vendor_payment (organization_id, status);
call core.enable_organization_rls('finance.vendor_payment');
grant select, insert, update on finance.vendor_payment to mbms_app;

create table finance.vendor_payment_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  vendor_payment_id uuid not null,
  vendor_invoice_id uuid not null,
  amount numeric(18, 2) not null,
  constraint vendor_payment_line_pkey primary key (id),
  constraint vendor_payment_line_organization_id_uk unique (organization_id, id),
  constraint vendor_payment_line_vendor_payment_fk foreign key (organization_id, vendor_payment_id)
    references finance.vendor_payment (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_line_vendor_invoice_fk foreign key (organization_id, vendor_invoice_id)
    references finance.vendor_invoice (organization_id, id) on delete restrict on update restrict,
  constraint vendor_payment_line_amount_ck check (amount > 0)
);
create unique index vendor_payment_line_invoice_uk on finance.vendor_payment_line (organization_id, vendor_payment_id, vendor_invoice_id);
create index vendor_payment_line_vendor_invoice_ix on finance.vendor_payment_line (organization_id, vendor_invoice_id);
call core.enable_organization_rls('finance.vendor_payment_line');
grant select, insert, update, delete on finance.vendor_payment_line to mbms_app;

create table finance.advance_application (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  vendor_payment_id uuid not null,
  vendor_invoice_id uuid not null,
  amount numeric(18, 2) not null,
  application_date date not null,
  status text not null default 'POSTED',
  journal_id uuid not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint advance_application_pkey primary key (id),
  constraint advance_application_organization_id_uk unique (organization_id, id),
  constraint advance_application_vendor_payment_fk foreign key (organization_id, vendor_payment_id)
    references finance.vendor_payment (organization_id, id) on delete restrict on update restrict,
  constraint advance_application_vendor_invoice_fk foreign key (organization_id, vendor_invoice_id)
    references finance.vendor_invoice (organization_id, id) on delete restrict on update restrict,
  constraint advance_application_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint advance_application_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint advance_application_amount_ck check (amount > 0),
  constraint advance_application_status_ck check (status in ('POSTED', 'CANCELLED'))
);
create index advance_application_vendor_payment_ix on finance.advance_application (organization_id, vendor_payment_id);
create index advance_application_vendor_invoice_ix on finance.advance_application (organization_id, vendor_invoice_id);
create index advance_application_journal_ix on finance.advance_application (organization_id, journal_id);
create index advance_application_created_by_ix on finance.advance_application (organization_id, created_by);
call core.enable_organization_rls('finance.advance_application');
grant select, insert, update on finance.advance_application to mbms_app;

-- Sisa utang per faktur. `pending`: sudah diajukan untuk dibayar, dan uangnya belum keluar.
create view finance.vendor_invoice_balance with (security_invoker = true) as
select i.organization_id, i.id as vendor_invoice_id, i.total_amount,
       coalesce(p.paid, 0) as paid, coalesce(a.applied, 0) as applied,
       coalesce(p.pending, 0) as pending,
       i.total_amount - coalesce(p.paid, 0) - coalesce(a.applied, 0) as outstanding
  from finance.vendor_invoice i
  left join lateral (
    select sum(l.amount) filter (where v.status = 'PAID') as paid,
           sum(l.amount) filter (where v.status in ('SUBMITTED', 'APPROVED')) as pending
      from finance.vendor_payment_line l join finance.vendor_payment v on v.id = l.vendor_payment_id
     where l.vendor_invoice_id = i.id) p on true
  left join lateral (
    select sum(x.amount) as applied from finance.advance_application x
     where x.vendor_invoice_id = i.id and x.status = 'POSTED') a on true
 where i.status = 'POSTED';
grant select on finance.vendor_invoice_balance to mbms_app;

create view reporting.payable_aging with (security_invoker = true) as
select i.organization_id, i.business_unit_id, u.name as business_unit, v.name as vendor,
       i.invoice_no, i.vendor_invoice_no, i.invoice_date, i.due_date, b.outstanding,
       greatest(d.today - i.due_date, 0) as days_overdue,
       case when d.today <= i.due_date then b.outstanding else 0 end as not_due,
       case when d.today - i.due_date between 1 and 30 then b.outstanding else 0 end as overdue_30,
       case when d.today - i.due_date between 31 and 60 then b.outstanding else 0 end as overdue_60,
       case when d.today - i.due_date between 61 and 90 then b.outstanding else 0 end as overdue_90,
       case when d.today - i.due_date > 90 then b.outstanding else 0 end as overdue_more
  from finance.vendor_invoice i
  join finance.vendor_invoice_balance b on b.vendor_invoice_id = i.id and b.outstanding <> 0
  join mdm.vendor v on v.id = i.vendor_id
  join core.business_unit u on u.id = i.business_unit_id
 cross join (select (now() at time zone 'Asia/Jakarta')::date as today) d;
grant select on reporting.payable_aging to mbms_app;
