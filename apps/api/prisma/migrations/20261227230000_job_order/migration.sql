create table production.job (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  job_no text not null,
  type text not null,
  status text not null default 'DRAFT',
  business_unit_id uuid not null,
  -- Lokasi staging; kode IO-nya menjadi bagian nomor Job.
  location_id uuid not null,
  item_id uuid not null,
  recipe_version_id uuid not null,
  qty numeric(18, 6) not null,
  due_date date not null,
  sales_order_line_id uuid,
  -- Hanya Job proof: dibuat sebelum PO customer.
  quotation_line_id uuid,
  parent_job_id uuid,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint job_pkey primary key (id),
  constraint job_organization_id_uk unique (organization_id, id),
  constraint job_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint job_location_fk foreign key (organization_id, location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint job_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint job_recipe_version_fk foreign key (organization_id, recipe_version_id)
    references production.recipe_version (organization_id, id) on delete restrict on update restrict,
  constraint job_sales_order_line_fk foreign key (organization_id, sales_order_line_id)
    references sales.sales_order_line (organization_id, id) on delete restrict on update restrict,
  constraint job_quotation_line_fk foreign key (organization_id, quotation_line_id)
    references sales.quotation_line (organization_id, id) on delete restrict on update restrict,
  constraint job_parent_job_fk foreign key (organization_id, parent_job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint job_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint job_type_ck check (type in ('REGULAR', 'PROOF', 'SERVICE', 'INTERNAL', 'TRIAL', 'REWORK')),
  constraint job_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED')),
  constraint job_qty_ck check (qty > 0),
  constraint job_source_ck check ((type in ('REGULAR', 'SERVICE') and (sales_order_line_id is not null or parent_job_id is not null) and quotation_line_id is null) or (type = 'PROOF' and sales_order_line_id is null and (quotation_line_id is not null or parent_job_id is not null)) or (type in ('INTERNAL', 'TRIAL', 'REWORK') and sales_order_line_id is null and quotation_line_id is null))
);
create unique index job_job_no_uk on production.job (organization_id, job_no);
create index job_business_unit_ix on production.job (organization_id, business_unit_id);
create index job_location_ix on production.job (organization_id, location_id);
create index job_item_ix on production.job (organization_id, item_id);
create index job_recipe_version_ix on production.job (organization_id, recipe_version_id);
create index job_sales_order_line_ix on production.job (organization_id, sales_order_line_id);
create index job_quotation_line_ix on production.job (organization_id, quotation_line_id);
create index job_parent_job_ix on production.job (organization_id, parent_job_id);
create index job_created_by_ix on production.job (organization_id, created_by);
create index job_status_ix on production.job (organization_id, status);
call core.enable_organization_rls('production.job');
grant select, insert, update on production.job to mbms_app;

create table production.job_material (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  job_id uuid not null,
  line_no integer not null,
  item_id uuid not null,
  qty_required numeric(18, 6) not null,
  -- Job turunan yang membuat material ini. Kosong: diambil dari stok.
  made_by_job_id uuid,
  constraint job_material_pkey primary key (id),
  constraint job_material_organization_id_uk unique (organization_id, id),
  constraint job_material_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint job_material_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint job_material_made_by_job_fk foreign key (organization_id, made_by_job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint job_material_qty_required_ck check (qty_required > 0)
);
create unique index job_material_line_no_uk on production.job_material (organization_id, job_id, line_no);
create unique index job_material_item_uk on production.job_material (organization_id, job_id, item_id);
create index job_material_item_ix on production.job_material (organization_id, item_id);
create index job_material_made_by_job_ix on production.job_material (organization_id, made_by_job_id);
call core.enable_organization_rls('production.job_material');
grant select, insert, update, delete on production.job_material to mbms_app;

create table production.job_operation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  job_id uuid not null,
  seq_no integer not null,
  name text not null,
  -- Kosong berarti dikerjakan vendor.
  work_center_id uuid,
  machine_hours numeric(18, 6) not null,
  labour_hours numeric(18, 6) not null,
  subcon_price numeric(18, 6),
  constraint job_operation_pkey primary key (id),
  constraint job_operation_organization_id_uk unique (organization_id, id),
  constraint job_operation_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint job_operation_work_center_fk foreign key (organization_id, work_center_id)
    references production.work_center (organization_id, id) on delete restrict on update restrict,
  constraint job_operation_hours_ck check (machine_hours >= 0 and labour_hours >= 0)
);
create unique index job_operation_seq_no_uk on production.job_operation (organization_id, job_id, seq_no);
create index job_operation_work_center_ix on production.job_operation (organization_id, work_center_id);
call core.enable_organization_rls('production.job_operation');
grant select, insert, delete on production.job_operation to mbms_app;
