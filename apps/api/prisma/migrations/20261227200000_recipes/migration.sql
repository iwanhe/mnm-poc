create schema if not exists production;
grant usage on schema production to mbms_app;

-- Role yang sama menyetujui Job di Printing dan Lem, jadi namanya tidak lagi menyebut Printing.
alter table core.user_role drop constraint user_role_code_ck;
-- Pemilik tabel ikut dibatasi RLS, jadi tanpa ini barisnya tidak terlihat.
alter table core.user_role no force row level security;
alter table workflow.approval_step no force row level security;
update core.user_role set role_code = 'PRODUCTION_MANAGER' where role_code = 'PRINTING_MANAGER';
update workflow.approval_step set role_code = 'PRODUCTION_MANAGER' where role_code = 'PRINTING_MANAGER';
alter table core.user_role force row level security;
alter table workflow.approval_step force row level security;
alter table core.user_role add constraint user_role_code_ck check (role_code in (
  'SYSTEM_ADMIN', 'SALES', 'PRODUCTION_MANAGER', 'PRODUCTION_OPERATOR', 'PROJECT_MANAGER',
  'ENGINEERING_MANAGER', 'PROCUREMENT', 'WAREHOUSE', 'FINANCE', 'DIRECTOR', 'AUDITOR',
  'MASTER_DATA', 'PPIC', 'QC', 'DEPT_SUPERVISOR', 'DEPT_USER'));

-- Rincian biaya estimasi, dan approval tambahan material: kertas punya penyetuju sendiri.
alter table mdm.item_category add column material_group text not null default 'OTHER',
  add constraint item_category_material_group_ck
    check (material_group in ('PAPER', 'INK', 'PLATE', 'OTHER'));

create table production.work_center (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  business_unit_id uuid not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint work_center_pkey primary key (id),
  constraint work_center_organization_id_uk unique (organization_id, id),
  constraint work_center_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint work_center_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$')
);
create unique index work_center_code_uk on production.work_center (organization_id, code);
create index work_center_business_unit_ix on production.work_center (organization_id, business_unit_id);
call core.enable_organization_rls('production.work_center');
grant select, insert, update on production.work_center to mbms_app;

create table production.work_rate (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  work_center_id uuid not null,
  valid_from date not null,
  -- Rupiah per jam mesin, per jam orang, dan overhead per jam mesin.
  machine_rate numeric(18, 2) not null,
  labour_rate numeric(18, 2) not null,
  overhead_rate numeric(18, 2) not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint work_rate_pkey primary key (id),
  constraint work_rate_organization_id_uk unique (organization_id, id),
  constraint work_rate_work_center_fk foreign key (organization_id, work_center_id)
    references production.work_center (organization_id, id) on delete restrict on update restrict,
  constraint work_rate_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint work_rate_rates_ck check (machine_rate >= 0 and labour_rate >= 0 and overhead_rate >= 0)
);
create index work_rate_created_by_ix on production.work_rate (organization_id, created_by);
create index work_rate_valid_from_ix on production.work_rate (organization_id, work_center_id, valid_from);
call core.enable_organization_rls('production.work_rate');
grant select, insert, update on production.work_rate to mbms_app;

create table production.recipe (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  recipe_no text not null,
  item_id uuid not null,
  business_unit_id uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint recipe_pkey primary key (id),
  constraint recipe_organization_id_uk unique (organization_id, id),
  constraint recipe_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint recipe_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict
);
create unique index recipe_recipe_no_uk on production.recipe (organization_id, recipe_no);
create unique index recipe_item_uk on production.recipe (organization_id, item_id);
create index recipe_business_unit_ix on production.recipe (organization_id, business_unit_id);
call core.enable_organization_rls('production.recipe');
grant select, insert, update on production.recipe to mbms_app;

create table production.recipe_version (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  recipe_id uuid not null,
  version_no integer not null,
  status text not null default 'DRAFT',
  -- Jumlah hasil baik yang dibuat dengan qty material di versi ini.
  output_qty numeric(18, 6) not null,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint recipe_version_pkey primary key (id),
  constraint recipe_version_organization_id_uk unique (organization_id, id),
  constraint recipe_version_recipe_fk foreign key (organization_id, recipe_id)
    references production.recipe (organization_id, id) on delete restrict on update restrict,
  constraint recipe_version_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint recipe_version_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'OBSOLETE')),
  constraint recipe_version_output_qty_ck check (output_qty > 0)
);
create unique index recipe_version_version_no_uk on production.recipe_version (organization_id, recipe_id, version_no);
create index recipe_version_created_by_ix on production.recipe_version (organization_id, created_by);
call core.enable_organization_rls('production.recipe_version');
grant select, insert, update on production.recipe_version to mbms_app;

create table production.recipe_component (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  version_id uuid not null,
  line_no integer not null,
  kind text not null,
  item_id uuid not null,
  -- Untuk output_qty di versinya. By-product: qty yang dihasilkan.
  qty numeric(18, 6) not null,
  scrap_pct numeric(5, 2) not null,
  -- Dipakai sekali per Job, berapa pun jumlahnya.
  setup_qty numeric(18, 6) not null,
  constraint recipe_component_pkey primary key (id),
  constraint recipe_component_organization_id_uk unique (organization_id, id),
  constraint recipe_component_version_fk foreign key (organization_id, version_id)
    references production.recipe_version (organization_id, id) on delete restrict on update restrict,
  constraint recipe_component_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint recipe_component_kind_ck check (kind in ('MATERIAL', 'BY_PRODUCT')),
  constraint recipe_component_qty_ck check (qty >= 0 and setup_qty >= 0 and qty + setup_qty > 0),
  constraint recipe_component_scrap_pct_ck check (scrap_pct >= 0 and scrap_pct < 100),
  constraint recipe_component_by_product_ck check (kind = 'MATERIAL' or (scrap_pct = 0 and setup_qty = 0))
);
create unique index recipe_component_line_no_uk on production.recipe_component (organization_id, version_id, line_no);
create unique index recipe_component_item_uk on production.recipe_component (organization_id, version_id, kind, item_id);
create index recipe_component_item_ix on production.recipe_component (organization_id, item_id);
call core.enable_organization_rls('production.recipe_component');
grant select, insert, delete on production.recipe_component to mbms_app;

create table production.recipe_operation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  version_id uuid not null,
  seq_no integer not null,
  name text not null,
  -- Kosong berarti dikerjakan vendor.
  work_center_id uuid,
  setup_hours numeric(18, 6) not null,
  -- Hasil per jam mesin, dalam satuan item yang dibuat.
  output_per_hour numeric(18, 6),
  workers integer not null,
  -- Perkiraan harga vendor per satuan hasil.
  subcon_price numeric(18, 6),
  constraint recipe_operation_pkey primary key (id),
  constraint recipe_operation_organization_id_uk unique (organization_id, id),
  constraint recipe_operation_version_fk foreign key (organization_id, version_id)
    references production.recipe_version (organization_id, id) on delete restrict on update restrict,
  constraint recipe_operation_work_center_fk foreign key (organization_id, work_center_id)
    references production.work_center (organization_id, id) on delete restrict on update restrict,
  constraint recipe_operation_kind_ck check ((work_center_id is not null and output_per_hour > 0 and subcon_price is null) or (work_center_id is null and output_per_hour is null and subcon_price > 0 and setup_hours = 0 and workers = 0)),
  constraint recipe_operation_setup_hours_ck check (setup_hours >= 0),
  constraint recipe_operation_workers_ck check (workers between 0 and 99)
);
create unique index recipe_operation_seq_no_uk on production.recipe_operation (organization_id, version_id, seq_no);
create index recipe_operation_work_center_ix on production.recipe_operation (organization_id, work_center_id);
call core.enable_organization_rls('production.recipe_operation');
grant select, insert, delete on production.recipe_operation to mbms_app;

create trigger work_rate_immutable before update or delete on production.work_rate
  for each row execute function core.reject_change();

-- Hanya satu versi yang berlaku, dan hanya satu yang sedang disiapkan.
create unique index recipe_version_approved_uk on production.recipe_version (organization_id, recipe_id)
  where status = 'APPROVED';
create unique index recipe_version_open_uk on production.recipe_version (organization_id, recipe_id)
  where status in ('DRAFT', 'SUBMITTED', 'REJECTED');

-- Isi versi yang sudah diajukan atau disetujui tidak bisa berubah, dari jalur mana pun.
create function production.guard_recipe_content() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from production.recipe_version v
     where v.id = coalesce(new.version_id, old.version_id) and v.status in ('DRAFT', 'REJECTED')
  ) then
    raise exception 'Versi recipe ini sudah diajukan atau disetujui' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger recipe_component_guard before insert or update or delete on production.recipe_component
  for each row execute function production.guard_recipe_content();
create trigger recipe_operation_guard before insert or update or delete on production.recipe_operation
  for each row execute function production.guard_recipe_content();
