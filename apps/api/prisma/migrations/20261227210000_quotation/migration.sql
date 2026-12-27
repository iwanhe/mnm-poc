create schema if not exists sales;
grant usage on schema sales to mbms_app;

create table sales.inquiry (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  inquiry_no text not null,
  status text not null default 'OPEN',
  -- Kode tipe penjualan FPM OTS; menentukan BU-nya.
  sales_type text not null,
  business_unit_id uuid not null,
  customer_id uuid not null,
  need_date date,
  notes text,
  close_reason text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint inquiry_pkey primary key (id),
  constraint inquiry_organization_id_uk unique (organization_id, id),
  constraint inquiry_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint inquiry_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint inquiry_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint inquiry_status_ck check (status in ('OPEN', 'CLOSED')),
  constraint inquiry_sales_type_ck check (sales_type in ('101', '102', '103', '104', '105', '201', '202', '203')),
  constraint inquiry_close_reason_ck check ((status = 'CLOSED') = (close_reason is not null))
);
create unique index inquiry_inquiry_no_uk on sales.inquiry (organization_id, inquiry_no);
create index inquiry_business_unit_ix on sales.inquiry (organization_id, business_unit_id);
create index inquiry_customer_ix on sales.inquiry (organization_id, customer_id);
create index inquiry_created_by_ix on sales.inquiry (organization_id, created_by);
create index inquiry_status_ix on sales.inquiry (organization_id, status);
call core.enable_organization_rls('sales.inquiry');
grant select, insert, update on sales.inquiry to mbms_app;

create table sales.inquiry_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  inquiry_id uuid not null,
  line_no integer not null,
  -- Kosong selama produknya belum punya kode item.
  item_id uuid,
  description text not null,
  qty numeric(18, 6) not null,
  uom_id uuid not null,
  constraint inquiry_line_pkey primary key (id),
  constraint inquiry_line_organization_id_uk unique (organization_id, id),
  constraint inquiry_line_inquiry_fk foreign key (organization_id, inquiry_id)
    references sales.inquiry (organization_id, id) on delete restrict on update restrict,
  constraint inquiry_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint inquiry_line_uom_fk foreign key (organization_id, uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint inquiry_line_qty_ck check (qty > 0)
);
create unique index inquiry_line_line_no_uk on sales.inquiry_line (organization_id, inquiry_id, line_no);
create index inquiry_line_item_ix on sales.inquiry_line (organization_id, item_id);
create index inquiry_line_uom_ix on sales.inquiry_line (organization_id, uom_id);
call core.enable_organization_rls('sales.inquiry_line');
grant select, insert, delete on sales.inquiry_line to mbms_app;

create table sales.estimate (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  estimate_no text not null,
  inquiry_line_id uuid not null,
  business_unit_id uuid not null,
  item_id uuid not null,
  recipe_version_id uuid not null,
  qty numeric(18, 6) not null,
  total_cost numeric(18, 2) not null,
  notes text,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint estimate_pkey primary key (id),
  constraint estimate_organization_id_uk unique (organization_id, id),
  constraint estimate_inquiry_line_fk foreign key (organization_id, inquiry_line_id)
    references sales.inquiry_line (organization_id, id) on delete restrict on update restrict,
  constraint estimate_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint estimate_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint estimate_recipe_version_fk foreign key (organization_id, recipe_version_id)
    references production.recipe_version (organization_id, id) on delete restrict on update restrict,
  constraint estimate_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint estimate_qty_ck check (qty > 0),
  constraint estimate_total_cost_ck check (total_cost >= 0)
);
create unique index estimate_estimate_no_uk on sales.estimate (organization_id, estimate_no);
create index estimate_inquiry_line_ix on sales.estimate (organization_id, inquiry_line_id);
create index estimate_business_unit_ix on sales.estimate (organization_id, business_unit_id);
create index estimate_item_ix on sales.estimate (organization_id, item_id);
create index estimate_recipe_version_ix on sales.estimate (organization_id, recipe_version_id);
create index estimate_created_by_ix on sales.estimate (organization_id, created_by);
call core.enable_organization_rls('sales.estimate');
grant select, insert on sales.estimate to mbms_app;

create table sales.estimate_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  estimate_id uuid not null,
  line_no integer not null,
  cost_type text not null,
  -- Item yang dibuat di tingkat ini, untuk recipe bertingkat.
  made_item_id uuid not null,
  item_id uuid,
  work_center_id uuid,
  description text not null,
  -- Qty material, atau jam.
  qty numeric(18, 6) not null,
  unit_cost numeric(18, 8) not null,
  -- True bila harganya diisi sendiri karena belum ada harga rata-rata.
  manual_price boolean not null default false,
  amount numeric(18, 2) not null,
  constraint estimate_line_pkey primary key (id),
  constraint estimate_line_organization_id_uk unique (organization_id, id),
  constraint estimate_line_estimate_fk foreign key (organization_id, estimate_id)
    references sales.estimate (organization_id, id) on delete restrict on update restrict,
  constraint estimate_line_made_item_fk foreign key (organization_id, made_item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint estimate_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint estimate_line_work_center_fk foreign key (organization_id, work_center_id)
    references production.work_center (organization_id, id) on delete restrict on update restrict,
  constraint estimate_line_cost_type_ck check (cost_type in ('PAPER', 'INK', 'PLATE', 'OTHER', 'LABOUR', 'MACHINE', 'SUBCON', 'OVERHEAD')),
  constraint estimate_line_qty_ck check (qty >= 0 and unit_cost >= 0 and amount >= 0)
);
create unique index estimate_line_line_no_uk on sales.estimate_line (organization_id, estimate_id, line_no);
create index estimate_line_made_item_ix on sales.estimate_line (organization_id, made_item_id);
create index estimate_line_item_ix on sales.estimate_line (organization_id, item_id);
create index estimate_line_work_center_ix on sales.estimate_line (organization_id, work_center_id);
call core.enable_organization_rls('sales.estimate_line');
grant select, insert on sales.estimate_line to mbms_app;

create table sales.quotation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  quotation_no text not null,
  status text not null default 'DRAFT',
  inquiry_id uuid not null,
  payment_term_id uuid not null,
  valid_until date not null,
  notes text,
  -- Jawaban customer: nomor referensinya, atau alasan menolak.
  response text,
  responded_at timestamptz(6),
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint quotation_pkey primary key (id),
  constraint quotation_organization_id_uk unique (organization_id, id),
  constraint quotation_inquiry_fk foreign key (organization_id, inquiry_id)
    references sales.inquiry (organization_id, id) on delete restrict on update restrict,
  constraint quotation_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint quotation_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint quotation_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'SENT', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
  constraint quotation_response_ck check ((status in ('ACCEPTED', 'DECLINED')) = (responded_at is not null and response is not null))
);
create unique index quotation_quotation_no_uk on sales.quotation (organization_id, quotation_no);
create index quotation_inquiry_ix on sales.quotation (organization_id, inquiry_id);
create index quotation_payment_term_ix on sales.quotation (organization_id, payment_term_id);
create index quotation_created_by_ix on sales.quotation (organization_id, created_by);
create index quotation_status_ix on sales.quotation (organization_id, status);
call core.enable_organization_rls('sales.quotation');
grant select, insert, update on sales.quotation to mbms_app;

create table sales.quotation_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  quotation_id uuid not null,
  line_no integer not null,
  inquiry_line_id uuid not null,
  -- Rupiah per satuan, tanpa PPN.
  unit_price numeric(18, 6) not null,
  estimate_id uuid,
  -- Pengganti estimasi untuk pekerjaan tanpa recipe.
  manual_cost numeric(18, 2),
  cost_note text,
  constraint quotation_line_pkey primary key (id),
  constraint quotation_line_organization_id_uk unique (organization_id, id),
  constraint quotation_line_quotation_fk foreign key (organization_id, quotation_id)
    references sales.quotation (organization_id, id) on delete restrict on update restrict,
  constraint quotation_line_inquiry_line_fk foreign key (organization_id, inquiry_line_id)
    references sales.inquiry_line (organization_id, id) on delete restrict on update restrict,
  constraint quotation_line_estimate_fk foreign key (organization_id, estimate_id)
    references sales.estimate (organization_id, id) on delete restrict on update restrict,
  constraint quotation_line_unit_price_ck check (unit_price > 0),
  constraint quotation_line_cost_ck check ((estimate_id is not null and manual_cost is null and cost_note is null) or (estimate_id is null and manual_cost >= 0 and cost_note is not null))
);
create unique index quotation_line_inquiry_line_uk on sales.quotation_line (organization_id, quotation_id, inquiry_line_id);
create unique index quotation_line_line_no_uk on sales.quotation_line (organization_id, quotation_id, line_no);
create index quotation_line_inquiry_line_ix on sales.quotation_line (organization_id, inquiry_line_id);
create index quotation_line_estimate_ix on sales.quotation_line (organization_id, estimate_id);
call core.enable_organization_rls('sales.quotation_line');
grant select, insert, delete on sales.quotation_line to mbms_app;

create trigger estimate_immutable before update or delete on sales.estimate
  for each row execute function core.reject_change();
create trigger estimate_line_immutable before update or delete on sales.estimate_line
  for each row execute function core.reject_change();

-- Harga yang sudah diajukan tidak bisa berubah, dari jalur mana pun.
create function sales.guard_quotation_line() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from sales.quotation q
     where q.id = coalesce(new.quotation_id, old.quotation_id) and q.status in ('DRAFT', 'REJECTED')
  ) then
    raise exception 'Quotation ini sudah diajukan' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger quotation_line_guard before insert or update or delete on sales.quotation_line
  for each row execute function sales.guard_quotation_line();
