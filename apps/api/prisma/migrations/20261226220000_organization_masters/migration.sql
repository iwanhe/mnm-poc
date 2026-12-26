create table mdm.department (
  id               uuid not null default uuidv7(),
  organization_id  uuid not null,
  code             text not null,
  name             text not null,
  -- Null untuk departemen yang dipakai bersama semua BU.
  business_unit_id uuid,
  active           boolean not null default true,
  version          integer not null default 1,
  created_at       timestamptz(6) not null default current_timestamp,
  updated_at       timestamptz(6) not null default current_timestamp,
  constraint department_pkey primary key (id),
  constraint department_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint department_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint department_name_ck check (btrim(name) <> '')
);
create unique index department_code_uk on mdm.department (organization_id, code);
create unique index department_organization_id_uk on mdm.department (organization_id, id);
create index department_business_unit_ix on mdm.department (organization_id, business_unit_id);

create table mdm.warehouse (
  id               uuid not null default uuidv7(),
  organization_id  uuid not null,
  code             text not null,
  name             text not null,
  business_unit_id uuid not null,
  address          text,
  active           boolean not null default true,
  version          integer not null default 1,
  created_at       timestamptz(6) not null default current_timestamp,
  updated_at       timestamptz(6) not null default current_timestamp,
  constraint warehouse_pkey primary key (id),
  constraint warehouse_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint warehouse_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint warehouse_name_ck check (btrim(name) <> '')
);
create unique index warehouse_code_uk on mdm.warehouse (organization_id, code);
create unique index warehouse_organization_id_uk on mdm.warehouse (organization_id, id);
create index warehouse_business_unit_ix on mdm.warehouse (organization_id, business_unit_id);

create table mdm.location (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  code            text not null,
  name            text not null,
  warehouse_id    uuid not null,
  type            text not null,
  io_code         text,
  bin_control     boolean not null default false,
  active          boolean not null default true,
  version         integer not null default 1,
  created_at      timestamptz(6) not null default current_timestamp,
  updated_at      timestamptz(6) not null default current_timestamp,
  constraint location_pkey primary key (id),
  constraint location_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint location_code_ck check (code ~ '^[A-Z0-9_-]{1,30}$'),
  constraint location_name_ck check (btrim(name) <> ''),
  constraint location_type_ck check (type in (
    'RM', 'FG', 'FG_INSPECTION', 'WIP_STAGING', 'WASTE', 'AVAL', 'RETUR', 'HOLD', 'SPAREPART',
    'SPAREPART_2ND', 'BBM', 'TRIAL_RND', 'IN_TRANSIT', 'DEPT_LOAN', 'GENERAL')),
  constraint location_io_code_ck check (io_code ~ '^[A-Z0-9]{3}$')
);
create unique index location_code_uk on mdm.location (organization_id, code);
create unique index location_organization_id_uk on mdm.location (organization_id, id);
-- Target foreign key bin, lihat bin_location_fk.
create unique index location_bin_control_uk on mdm.location (organization_id, id, bin_control);
create index location_warehouse_ix on mdm.location (organization_id, warehouse_id);

create table mdm.bin (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  code            text not null,
  location_id     uuid not null,
  -- Selalu true. Lewat foreign key di bawah, bin hanya bisa ada di lokasi yang memakai bin,
  -- dan kontrol bin lokasi itu tidak bisa dimatikan selama masih punya bin (REQ-4.5).
  bin_control     boolean not null default true,
  active          boolean not null default true,
  version         integer not null default 1,
  created_at      timestamptz(6) not null default current_timestamp,
  updated_at      timestamptz(6) not null default current_timestamp,
  constraint bin_pkey primary key (id),
  constraint bin_control_ck check (bin_control),
  constraint bin_location_fk foreign key (organization_id, location_id, bin_control)
    references mdm.location (organization_id, id, bin_control)
    on delete restrict on update restrict,
  constraint bin_code_ck check (code ~ '^[A-Z0-9_-]{1,30}$')
);
create unique index bin_code_uk on mdm.bin (organization_id, code);
create unique index bin_organization_id_uk on mdm.bin (organization_id, id);
create index bin_location_ix on mdm.bin (organization_id, location_id);

call core.enable_organization_rls('mdm.department');
call core.enable_organization_rls('mdm.warehouse');
call core.enable_organization_rls('mdm.location');
call core.enable_organization_rls('mdm.bin');

-- Tanpa DELETE: master hanya dinonaktifkan.
grant select, insert, update on mdm.department, mdm.warehouse, mdm.location, mdm.bin to mbms_app;
