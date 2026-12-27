alter table core.user_role drop constraint user_role_code_ck;
alter table core.user_role add constraint user_role_code_ck check (role_code in (
  'SYSTEM_ADMIN', 'SALES', 'PRODUCTION_MANAGER', 'PRODUCTION_OPERATOR', 'PROJECT_MANAGER',
  'ENGINEERING_MANAGER', 'PROCUREMENT', 'WAREHOUSE', 'QC', 'QC_SUPERVISOR', 'FINANCE',
  'DIRECTOR', 'AUDITOR', 'MASTER_DATA', 'PPIC', 'DEPT_SUPERVISOR', 'DEPT_USER'));

create table inventory.qc_spec (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  item_id uuid not null,
  version_no integer not null,
  notes text,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint qc_spec_pkey primary key (id),
  constraint qc_spec_organization_id_uk unique (organization_id, id),
  constraint qc_spec_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint qc_spec_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint qc_spec_version_ck check (version_no > 0)
);
create unique index qc_spec_version_uk on inventory.qc_spec (organization_id, item_id, version_no);
create index qc_spec_created_by_ix on inventory.qc_spec (organization_id, created_by);
call core.enable_organization_rls('inventory.qc_spec');
grant select, insert on inventory.qc_spec to mbms_app;

create table inventory.qc_spec_parameter (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  spec_id uuid not null,
  line_no integer not null,
  name text not null,
  unit text,
  min_value numeric(18, 6),
  max_value numeric(18, 6),
  constraint qc_spec_parameter_pkey primary key (id),
  constraint qc_spec_parameter_organization_id_uk unique (organization_id, id),
  constraint qc_spec_parameter_spec_fk foreign key (organization_id, spec_id)
    references inventory.qc_spec (organization_id, id) on delete restrict on update restrict,
  constraint qc_spec_parameter_name_ck check (btrim(name) <> ''),
  constraint qc_spec_parameter_limits_ck check (min_value is null or max_value is null or min_value <= max_value)
);
create unique index qc_spec_parameter_line_no_uk on inventory.qc_spec_parameter (organization_id, spec_id, line_no);
call core.enable_organization_rls('inventory.qc_spec_parameter');
grant select, insert on inventory.qc_spec_parameter to mbms_app;

create table inventory.inspection (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  inspection_no text not null,
  lot_id uuid not null,
  spec_id uuid,
  passed boolean not null,
  decision text,
  decision_note text,
  sample_ledger_id uuid,
  notes text,
  inspected_by uuid not null,
  decided_by uuid,
  decided_at timestamptz(6),
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint inspection_pkey primary key (id),
  constraint inspection_organization_id_uk unique (organization_id, id),
  constraint inspection_lot_fk foreign key (organization_id, lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  constraint inspection_spec_fk foreign key (organization_id, spec_id)
    references inventory.qc_spec (organization_id, id) on delete restrict on update restrict,
  constraint inspection_sample_ledger_fk foreign key (organization_id, sample_ledger_id)
    references inventory.stock_ledger (organization_id, id) on delete restrict on update restrict,
  constraint inspection_inspected_by_fk foreign key (organization_id, inspected_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint inspection_decided_by_fk foreign key (organization_id, decided_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint inspection_decision_ck check (decision in ('PASS', 'PASS_WITH_NOTE', 'HOLD', 'REWORK', 'REJECT')),
  constraint inspection_decided_ck check ((decision is null) = (decided_at is null) and (decided_by is null or decision is not null)),
  constraint inspection_separation_ck check (decided_by is null or decided_by <> inspected_by)
);
create unique index inspection_inspection_no_uk on inventory.inspection (organization_id, inspection_no);
create index inspection_lot_ix on inventory.inspection (organization_id, lot_id);
create index inspection_spec_ix on inventory.inspection (organization_id, spec_id);
create index inspection_sample_ledger_ix on inventory.inspection (organization_id, sample_ledger_id);
create index inspection_inspected_by_ix on inventory.inspection (organization_id, inspected_by);
create index inspection_decided_by_ix on inventory.inspection (organization_id, decided_by);
call core.enable_organization_rls('inventory.inspection');
grant select, insert, update on inventory.inspection to mbms_app;

create table inventory.inspection_result (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  inspection_id uuid not null,
  parameter_id uuid,
  line_no integer not null,
  value numeric(18, 6),
  ok boolean not null,
  note text,
  constraint inspection_result_pkey primary key (id),
  constraint inspection_result_organization_id_uk unique (organization_id, id),
  constraint inspection_result_inspection_fk foreign key (organization_id, inspection_id)
    references inventory.inspection (organization_id, id) on delete restrict on update restrict,
  constraint inspection_result_parameter_fk foreign key (organization_id, parameter_id)
    references inventory.qc_spec_parameter (organization_id, id) on delete restrict on update restrict
);
create unique index inspection_result_line_no_uk on inventory.inspection_result (organization_id, inspection_id, line_no);
create index inspection_result_parameter_ix on inventory.inspection_result (organization_id, parameter_id);
call core.enable_organization_rls('inventory.inspection_result');
grant select, insert on inventory.inspection_result to mbms_app;
