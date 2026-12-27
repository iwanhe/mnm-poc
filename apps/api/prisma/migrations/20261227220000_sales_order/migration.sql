create table sales.price_agreement (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  doc_no text not null,
  kind text not null,
  status text not null default 'DRAFT',
  sales_type text not null,
  business_unit_id uuid not null,
  -- Kosong di price list berarti berlaku untuk semua customer.
  customer_id uuid,
  valid_from date not null,
  valid_until date,
  -- Hanya agreement: nomor kontrak atau PO dari customer.
  customer_po text,
  payment_term_id uuid,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint price_agreement_pkey primary key (id),
  constraint price_agreement_organization_id_uk unique (organization_id, id),
  constraint price_agreement_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint price_agreement_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint price_agreement_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint price_agreement_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint price_agreement_kind_ck check (kind in ('PRICE_LIST', 'AGREEMENT')),
  constraint price_agreement_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'CLOSED')),
  constraint price_agreement_sales_type_ck check (sales_type in ('101', '102', '103', '104', '105', '201', '202', '203')),
  constraint price_agreement_agreement_ck check (kind = 'PRICE_LIST' or (customer_id is not null and customer_po is not null and valid_until is not null and payment_term_id is not null)),
  constraint price_agreement_valid_ck check (valid_until is null or valid_until >= valid_from)
);
create unique index price_agreement_doc_no_uk on sales.price_agreement (organization_id, doc_no);
create index price_agreement_business_unit_ix on sales.price_agreement (organization_id, business_unit_id);
create index price_agreement_customer_ix on sales.price_agreement (organization_id, customer_id);
create index price_agreement_payment_term_ix on sales.price_agreement (organization_id, payment_term_id);
create index price_agreement_created_by_ix on sales.price_agreement (organization_id, created_by);
create index price_agreement_status_ix on sales.price_agreement (organization_id, kind, status);
call core.enable_organization_rls('sales.price_agreement');
grant select, insert, update on sales.price_agreement to mbms_app;

create table sales.price_agreement_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  agreement_id uuid not null,
  line_no integer not null,
  item_id uuid not null,
  -- Rupiah per satuan stok, tanpa PPN.
  unit_price numeric(18, 6) not null,
  -- Batas qty agreement. Kosong berarti tidak dibatasi.
  max_qty numeric(18, 6),
  constraint price_agreement_line_pkey primary key (id),
  constraint price_agreement_line_organization_id_uk unique (organization_id, id),
  constraint price_agreement_line_agreement_fk foreign key (organization_id, agreement_id)
    references sales.price_agreement (organization_id, id) on delete restrict on update restrict,
  constraint price_agreement_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint price_agreement_line_unit_price_ck check (unit_price > 0),
  constraint price_agreement_line_max_qty_ck check (max_qty > 0)
);
create unique index price_agreement_line_line_no_uk on sales.price_agreement_line (organization_id, agreement_id, line_no);
create unique index price_agreement_line_item_uk on sales.price_agreement_line (organization_id, agreement_id, item_id);
create index price_agreement_line_item_ix on sales.price_agreement_line (organization_id, item_id);
call core.enable_organization_rls('sales.price_agreement_line');
grant select, insert, delete on sales.price_agreement_line to mbms_app;

create table sales.sales_order (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  order_no text not null,
  status text not null default 'DRAFT',
  sales_type text not null,
  business_unit_id uuid not null,
  customer_id uuid not null,
  -- Nomor PO customer.
  customer_po text not null,
  payment_term_id uuid not null,
  quotation_id uuid,
  agreement_id uuid,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint sales_order_pkey primary key (id),
  constraint sales_order_organization_id_uk unique (organization_id, id),
  constraint sales_order_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_quotation_fk foreign key (organization_id, quotation_id)
    references sales.quotation (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_agreement_fk foreign key (organization_id, agreement_id)
    references sales.price_agreement (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_status_ck check (status in ('DRAFT', 'CONFIRMED', 'CLOSED', 'CANCELLED')),
  constraint sales_order_sales_type_ck check (sales_type in ('101', '102', '103', '104', '105', '201', '202', '203')),
  constraint sales_order_source_ck check (quotation_id is null or agreement_id is null)
);
create unique index sales_order_order_no_uk on sales.sales_order (organization_id, order_no);
create index sales_order_business_unit_ix on sales.sales_order (organization_id, business_unit_id);
create index sales_order_customer_ix on sales.sales_order (organization_id, customer_id);
create index sales_order_payment_term_ix on sales.sales_order (organization_id, payment_term_id);
create index sales_order_quotation_ix on sales.sales_order (organization_id, quotation_id);
create index sales_order_agreement_ix on sales.sales_order (organization_id, agreement_id);
create index sales_order_created_by_ix on sales.sales_order (organization_id, created_by);
create index sales_order_status_ix on sales.sales_order (organization_id, status);
call core.enable_organization_rls('sales.sales_order');
grant select, insert, update on sales.sales_order to mbms_app;

create table sales.sales_order_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  order_id uuid not null,
  line_no integer not null,
  item_id uuid,
  description text not null,
  uom_id uuid not null,
  qty numeric(18, 6) not null,
  unit_price numeric(18, 6) not null,
  due_date date not null,
  -- Toleransi kirim lebih dan kurang (K-06).
  over_pct numeric(5, 2) not null default 0,
  under_pct numeric(5, 2) not null default 0,
  quotation_line_id uuid,
  agreement_line_id uuid,
  constraint sales_order_line_pkey primary key (id),
  constraint sales_order_line_organization_id_uk unique (organization_id, id),
  constraint sales_order_line_order_fk foreign key (organization_id, order_id)
    references sales.sales_order (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_line_uom_fk foreign key (organization_id, uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_line_quotation_line_fk foreign key (organization_id, quotation_line_id)
    references sales.quotation_line (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_line_agreement_line_fk foreign key (organization_id, agreement_line_id)
    references sales.price_agreement_line (organization_id, id) on delete restrict on update restrict,
  constraint sales_order_line_qty_ck check (qty > 0),
  constraint sales_order_line_unit_price_ck check (unit_price > 0),
  constraint sales_order_line_tolerance_ck check (over_pct between 0 and 100 and under_pct between 0 and 100),
  constraint sales_order_line_price_source_ck check (num_nonnulls(quotation_line_id, agreement_line_id) = 1)
);
create unique index sales_order_line_line_no_uk on sales.sales_order_line (organization_id, order_id, line_no);
create index sales_order_line_item_ix on sales.sales_order_line (organization_id, item_id);
create index sales_order_line_uom_ix on sales.sales_order_line (organization_id, uom_id);
create index sales_order_line_quotation_line_ix on sales.sales_order_line (organization_id, quotation_line_id);
create index sales_order_line_agreement_line_ix on sales.sales_order_line (organization_id, agreement_line_id);
call core.enable_organization_rls('sales.sales_order_line');
grant select, insert, delete on sales.sales_order_line to mbms_app;

create function sales.guard_agreement_line() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from sales.price_agreement a
     where a.id = coalesce(new.agreement_id, old.agreement_id) and a.status in ('DRAFT', 'REJECTED')
  ) then
    raise exception 'Harga ini sudah diajukan' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger price_agreement_line_guard before insert or update or delete on sales.price_agreement_line
  for each row execute function sales.guard_agreement_line();

create function sales.guard_order_line() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from sales.sales_order o
     where o.id = coalesce(new.order_id, old.order_id) and o.status = 'DRAFT'
  ) then
    raise exception 'Sales Order ini sudah dikonfirmasi' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger sales_order_line_guard before insert or update or delete on sales.sales_order_line
  for each row execute function sales.guard_order_line();
