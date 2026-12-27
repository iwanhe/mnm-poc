create table finance.customer_receipt (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  receipt_no text not null,
  status text not null default 'POSTED',
  customer_id uuid not null,
  business_unit_id uuid not null,
  bank_account_id uuid not null,
  receipt_date date not null,
  reference text not null,
  amount numeric(18, 2) not null,
  advance_account_id uuid not null,
  notes text,
  journal_id uuid not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint customer_receipt_pkey primary key (id),
  constraint customer_receipt_organization_id_uk unique (organization_id, id),
  constraint customer_receipt_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint customer_receipt_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint customer_receipt_bank_account_fk foreign key (organization_id, bank_account_id)
    references finance.bank_account (organization_id, id) on delete restrict on update restrict,
  constraint customer_receipt_advance_account_fk foreign key (organization_id, advance_account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint customer_receipt_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint customer_receipt_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint customer_receipt_status_ck check (status in ('POSTED', 'CANCELLED')),
  constraint customer_receipt_amount_ck check (amount > 0)
);
create unique index customer_receipt_receipt_no_uk on finance.customer_receipt (organization_id, receipt_no);
create index customer_receipt_customer_ix on finance.customer_receipt (organization_id, customer_id);
create index customer_receipt_business_unit_ix on finance.customer_receipt (organization_id, business_unit_id);
create index customer_receipt_bank_account_ix on finance.customer_receipt (organization_id, bank_account_id);
create index customer_receipt_advance_account_ix on finance.customer_receipt (organization_id, advance_account_id);
create index customer_receipt_journal_ix on finance.customer_receipt (organization_id, journal_id);
create index customer_receipt_created_by_ix on finance.customer_receipt (organization_id, created_by);
create index customer_receipt_status_ix on finance.customer_receipt (organization_id, status);
call core.enable_organization_rls('finance.customer_receipt');
grant select, insert, update on finance.customer_receipt to mbms_app;

create table finance.receipt_allocation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  customer_receipt_id uuid not null,
  customer_invoice_id uuid not null,
  allocation_date date not null,
  amount numeric(18, 2) not null,
  withheld_rate_id uuid,
  withheld_amount numeric(18, 2) not null default 0,
  -- Nomor bukti potong dari customer.
  withheld_no text,
  status text not null default 'POSTED',
  journal_id uuid not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint receipt_allocation_pkey primary key (id),
  constraint receipt_allocation_organization_id_uk unique (organization_id, id),
  constraint receipt_allocation_customer_receipt_fk foreign key (organization_id, customer_receipt_id)
    references finance.customer_receipt (organization_id, id) on delete restrict on update restrict,
  constraint receipt_allocation_customer_invoice_fk foreign key (organization_id, customer_invoice_id)
    references finance.customer_invoice (organization_id, id) on delete restrict on update restrict,
  constraint receipt_allocation_withheld_rate_fk foreign key (organization_id, withheld_rate_id)
    references finance.tax_rate (organization_id, id) on delete restrict on update restrict,
  constraint receipt_allocation_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint receipt_allocation_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint receipt_allocation_status_ck check (status in ('POSTED', 'CANCELLED')),
  constraint receipt_allocation_amount_ck check (amount >= 0 and withheld_amount >= 0 and amount + withheld_amount > 0),
  constraint receipt_allocation_withheld_ck check (withheld_amount = 0 or withheld_rate_id is not null)
);
create index receipt_allocation_customer_receipt_ix on finance.receipt_allocation (organization_id, customer_receipt_id);
create index receipt_allocation_customer_invoice_ix on finance.receipt_allocation (organization_id, customer_invoice_id);
create index receipt_allocation_withheld_rate_ix on finance.receipt_allocation (organization_id, withheld_rate_id);
create index receipt_allocation_journal_ix on finance.receipt_allocation (organization_id, journal_id);
create index receipt_allocation_created_by_ix on finance.receipt_allocation (organization_id, created_by);
call core.enable_organization_rls('finance.receipt_allocation');
grant select, insert, update on finance.receipt_allocation to mbms_app;

create or replace view finance.customer_invoice_balance with (security_invoker = true) as
select i.organization_id, i.id as customer_invoice_id, i.total_amount,
       (i.total_amount - coalesce(a.received, 0) - coalesce(a.withheld, 0))::numeric(18, 2) as outstanding,
       coalesce(a.received, 0) as received, coalesce(a.withheld, 0) as withheld
  from finance.customer_invoice i
  left join lateral (
    select sum(x.amount) as received, sum(x.withheld_amount) as withheld
      from finance.receipt_allocation x
     where x.customer_invoice_id = i.id and x.status = 'POSTED') a on true
 where i.status = 'POSTED';
