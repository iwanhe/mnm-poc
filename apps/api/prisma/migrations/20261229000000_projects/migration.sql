create schema if not exists engineering;
grant usage on schema engineering to mbms_app;

create table engineering.project (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  project_no text not null,
  status text not null default 'PLANNING',
  business_unit_id uuid not null,
  quotation_id uuid not null,
  customer_id uuid not null,
  payment_term_id uuid not null,
  name text not null,
  contract_no text not null,
  contract_date date not null,
  -- Nilai quotation, tanpa PPN.
  contract_value numeric(18, 2) not null,
  retention_pct numeric(5, 2) not null,
  maintenance_months integer not null,
  start_date date not null,
  end_date date not null,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint project_pkey primary key (id),
  constraint project_organization_id_uk unique (organization_id, id),
  constraint project_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint project_quotation_fk foreign key (organization_id, quotation_id)
    references sales.quotation (organization_id, id) on delete restrict on update restrict,
  constraint project_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint project_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint project_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint project_status_ck check (status in ('PLANNING', 'ACTIVE', 'CLOSED', 'CANCELLED')),
  constraint project_terms_ck check (retention_pct between 0 and 100 and maintenance_months between 0 and 120),
  constraint project_dates_ck check (end_date >= start_date),
  constraint project_value_ck check (contract_value > 0)
);
create unique index project_project_no_uk on engineering.project (organization_id, project_no);
create index project_business_unit_ix on engineering.project (organization_id, business_unit_id);
create index project_quotation_ix on engineering.project (organization_id, quotation_id);
create index project_customer_ix on engineering.project (organization_id, customer_id);
create index project_payment_term_ix on engineering.project (organization_id, payment_term_id);
create index project_created_by_ix on engineering.project (organization_id, created_by);
create index project_status_ix on engineering.project (organization_id, status);
call core.enable_organization_rls('engineering.project');
grant select, insert, update on engineering.project to mbms_app;

create table engineering.wbs (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  project_id uuid not null,
  parent_id uuid,
  code text not null,
  name text not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint wbs_pkey primary key (id),
  constraint wbs_organization_id_uk unique (organization_id, id),
  constraint wbs_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint wbs_parent_fk foreign key (organization_id, parent_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict
);
create unique index wbs_code_uk on engineering.wbs (organization_id, project_id, code);
create index wbs_parent_ix on engineering.wbs (organization_id, parent_id);
call core.enable_organization_rls('engineering.wbs');
grant select, insert, update, delete on engineering.wbs to mbms_app;

create table engineering.boq_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  project_id uuid not null,
  line_no integer not null,
  wbs_id uuid not null,
  item_id uuid,
  description text not null,
  qty numeric(18, 6) not null,
  uom_id uuid not null,
  -- Milimeter, dan kilogram per meter kubik.
  length_mm numeric(18, 6),
  width_mm numeric(18, 6),
  thickness_mm numeric(18, 6),
  density numeric(18, 6),
  constraint boq_line_pkey primary key (id),
  constraint boq_line_organization_id_uk unique (organization_id, id),
  constraint boq_line_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint boq_line_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict,
  constraint boq_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint boq_line_uom_fk foreign key (organization_id, uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint boq_line_qty_ck check (qty > 0),
  constraint boq_line_size_ck check (num_nonnulls(length_mm, width_mm, thickness_mm, density) in (0, 4) and coalesce(least(length_mm, width_mm, thickness_mm, density), 1) > 0)
);
create unique index boq_line_line_no_uk on engineering.boq_line (organization_id, project_id, line_no);
create index boq_line_wbs_ix on engineering.boq_line (organization_id, wbs_id);
create index boq_line_item_ix on engineering.boq_line (organization_id, item_id);
create index boq_line_uom_ix on engineering.boq_line (organization_id, uom_id);
call core.enable_organization_rls('engineering.boq_line');
grant select, insert, update, delete on engineering.boq_line to mbms_app;

create table engineering.budget (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  project_id uuid not null,
  version_no integer not null,
  status text not null default 'DRAFT',
  reason text not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint budget_pkey primary key (id),
  constraint budget_organization_id_uk unique (organization_id, id),
  constraint budget_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint budget_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint budget_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'SUPERSEDED'))
);
create unique index budget_version_no_uk on engineering.budget (organization_id, project_id, version_no);
create index budget_created_by_ix on engineering.budget (organization_id, created_by);
call core.enable_organization_rls('engineering.budget');
grant select, insert, update on engineering.budget to mbms_app;

create table engineering.budget_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  budget_id uuid not null,
  wbs_id uuid not null,
  cost_type text not null,
  amount numeric(18, 2) not null,
  constraint budget_line_pkey primary key (id),
  constraint budget_line_organization_id_uk unique (organization_id, id),
  constraint budget_line_budget_fk foreign key (organization_id, budget_id)
    references engineering.budget (organization_id, id) on delete restrict on update restrict,
  constraint budget_line_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict,
  constraint budget_line_cost_type_ck check (cost_type in ('MATERIAL', 'SUBCON', 'LABOUR', 'MACHINE', 'OVERHEAD')),
  constraint budget_line_amount_ck check (amount > 0)
);
create unique index budget_line_cost_uk on engineering.budget_line (organization_id, budget_id, wbs_id, cost_type);
create index budget_line_wbs_ix on engineering.budget_line (organization_id, wbs_id);
call core.enable_organization_rls('engineering.budget_line');
grant select, insert, delete on engineering.budget_line to mbms_app;

-- Satu quotation hanya menjadi satu proyek.
create unique index project_quotation_uk on engineering.project (organization_id, quotation_id)
  where status <> 'CANCELLED';
-- Hanya satu versi yang berlaku, dan hanya satu yang sedang disiapkan.
create unique index budget_approved_uk on engineering.budget (organization_id, project_id)
  where status = 'APPROVED';
create unique index budget_open_uk on engineering.budget (organization_id, project_id)
  where status in ('DRAFT', 'SUBMITTED', 'REJECTED');

-- Isi anggaran yang sudah diajukan atau disetujui tidak bisa berubah, dari jalur mana pun.
create function engineering.guard_budget_content() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from engineering.budget b
     where b.id = coalesce(new.budget_id, old.budget_id) and b.status in ('DRAFT', 'REJECTED')
  ) then
    raise exception 'Versi anggaran ini sudah diajukan atau disetujui' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger budget_line_guard before insert or update or delete on engineering.budget_line
  for each row execute function engineering.guard_budget_content();
