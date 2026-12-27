create table sales.customer_return (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  return_no text not null,
  delivery_id uuid not null,
  received_date date not null,
  reference text,
  reason text not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint customer_return_pkey primary key (id),
  constraint customer_return_organization_id_uk unique (organization_id, id),
  constraint customer_return_delivery_fk foreign key (organization_id, delivery_id)
    references sales.delivery (organization_id, id) on delete restrict on update restrict,
  constraint customer_return_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create unique index customer_return_return_no_uk on sales.customer_return (organization_id, return_no);
create index customer_return_delivery_ix on sales.customer_return (organization_id, delivery_id);
create index customer_return_created_by_ix on sales.customer_return (organization_id, created_by);
call core.enable_organization_rls('sales.customer_return');
grant select, insert, update on sales.customer_return to mbms_app;

create table sales.customer_return_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  customer_return_id uuid not null,
  delivery_line_id uuid not null,
  lot_id uuid,
  qty numeric(18, 6) not null,
  -- Nilai jualnya tanpa PPN, dasar nota kredit.
  amount numeric(18, 2) not null,
  constraint customer_return_line_pkey primary key (id),
  constraint customer_return_line_organization_id_uk unique (organization_id, id),
  constraint customer_return_line_customer_return_fk foreign key (organization_id, customer_return_id)
    references sales.customer_return (organization_id, id) on delete restrict on update restrict,
  constraint customer_return_line_delivery_line_fk foreign key (organization_id, delivery_line_id)
    references sales.delivery_line (organization_id, id) on delete restrict on update restrict,
  constraint customer_return_line_lot_fk foreign key (organization_id, lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  constraint customer_return_line_qty_ck check (qty > 0),
  constraint customer_return_line_amount_ck check (amount >= 0)
);
create unique index customer_return_line_delivery_line_uk on sales.customer_return_line (organization_id, customer_return_id, delivery_line_id);
create index customer_return_line_delivery_line_ix on sales.customer_return_line (organization_id, delivery_line_id);
create index customer_return_line_lot_ix on sales.customer_return_line (organization_id, lot_id);
call core.enable_organization_rls('sales.customer_return_line');
grant select, insert on sales.customer_return_line to mbms_app;

create table finance.credit_note (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  note_no text not null,
  status text not null default 'SUBMITTED',
  customer_invoice_id uuid not null,
  -- Kosong berarti koreksi administratif.
  customer_return_id uuid,
  credit_date date not null,
  reason text not null,
  -- Nomor nota retur atau dokumen pajak penggantinya.
  tax_note_no text,
  net_amount numeric(18, 2) not null,
  vat_amount numeric(18, 2) not null default 0,
  total_amount numeric(18, 2) not null,
  journal_id uuid,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint credit_note_pkey primary key (id),
  constraint credit_note_organization_id_uk unique (organization_id, id),
  constraint credit_note_customer_invoice_fk foreign key (organization_id, customer_invoice_id)
    references finance.customer_invoice (organization_id, id) on delete restrict on update restrict,
  constraint credit_note_customer_return_fk foreign key (organization_id, customer_return_id)
    references sales.customer_return (organization_id, id) on delete restrict on update restrict,
  constraint credit_note_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint credit_note_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint credit_note_status_ck check (status in ('SUBMITTED', 'POSTED', 'REJECTED', 'CANCELLED')),
  constraint credit_note_total_ck check (net_amount > 0 and vat_amount >= 0 and total_amount = net_amount + vat_amount),
  constraint credit_note_posted_ck check (status <> 'POSTED' or journal_id is not null)
);
create unique index credit_note_note_no_uk on finance.credit_note (organization_id, note_no);
create index credit_note_customer_invoice_ix on finance.credit_note (organization_id, customer_invoice_id);
create index credit_note_customer_return_ix on finance.credit_note (organization_id, customer_return_id);
create index credit_note_journal_ix on finance.credit_note (organization_id, journal_id);
create index credit_note_created_by_ix on finance.credit_note (organization_id, created_by);
create index credit_note_status_ix on finance.credit_note (organization_id, status);
call core.enable_organization_rls('finance.credit_note');
grant select, insert, update on finance.credit_note to mbms_app;

-- Satu retur hanya punya satu nota kredit yang berlaku.
create unique index credit_note_return_uk on finance.credit_note (organization_id, customer_return_id)
  where status in ('SUBMITTED', 'POSTED');

create or replace view finance.customer_invoice_balance with (security_invoker = true) as
select i.organization_id, i.id as customer_invoice_id, i.total_amount,
       (i.total_amount - coalesce(a.received, 0) - coalesce(a.withheld, 0)
         - coalesce(n.credited, 0))::numeric(18, 2) as outstanding,
       coalesce(a.received, 0) as received, coalesce(a.withheld, 0) as withheld,
       coalesce(n.credited, 0) as credited
  from finance.customer_invoice i
  left join lateral (
    select sum(x.amount) as received, sum(x.withheld_amount) as withheld
      from finance.receipt_allocation x
     where x.customer_invoice_id = i.id and x.status = 'POSTED') a on true
  left join lateral (
    select sum(c.total_amount) as credited from finance.credit_note c
     where c.customer_invoice_id = i.id and c.status = 'POSTED') n on true
 where i.status = 'POSTED';
