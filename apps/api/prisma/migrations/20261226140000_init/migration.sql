-- Dijalankan sebagai mbms_owner (lihat scripts/db-bootstrap.ts).

create schema if not exists core;
create schema if not exists mdm;
create schema if not exists inventory;
create schema if not exists workflow;
create schema if not exists audit;
create schema if not exists integration;

grant usage on schema core, mdm, inventory, workflow, audit, integration to mbms_app;

-- Organisasi aktif di transaksi ini; null bila konteks belum dipasang.
create function core.current_organization_id() returns uuid
language sql stable parallel safe
return nullif(current_setting('app.organization_id', true), '')::uuid;

-- Pasang isolasi organisasi. Wajib dipanggil untuk setiap tabel ber-organization_id.
create procedure core.enable_organization_rls(target regclass)
language plpgsql
as $$
begin
  execute format('alter table %s enable row level security', target);
  execute format('alter table %s force row level security', target);
  execute format(
    'create policy organization_isolation on %s
       using (organization_id = (select core.current_organization_id()))
       with check (organization_id = (select core.current_organization_id()))',
    target);
end;
$$;
revoke execute on procedure core.enable_organization_rls(regclass) from public;

create table core.organization (
  id         uuid not null default uuidv7(),
  code       text not null,
  name       text not null,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint organization_pkey primary key (id),
  constraint organization_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint organization_name_ck check (btrim(name) <> '')
);
create unique index organization_code_uk on core.organization (code);

alter table core.organization enable row level security;
alter table core.organization force row level security;
create policy organization_isolation on core.organization
  using (id = (select core.current_organization_id()))
  with check (id = (select core.current_organization_id()));
grant select on core.organization to mbms_app;

create table core.business_unit (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  code            text not null,
  name            text not null,
  active          boolean not null default true,
  version         integer not null default 1,
  created_at      timestamptz(6) not null default current_timestamp,
  updated_at      timestamptz(6) not null default current_timestamp,
  constraint business_unit_pkey primary key (id),
  constraint business_unit_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint business_unit_code_ck check (code ~ '^[A-Z0-9_-]{1,10}$'),
  constraint business_unit_name_ck check (btrim(name) <> '')
);
create unique index business_unit_code_uk on core.business_unit (organization_id, code);
create unique index business_unit_organization_id_uk on core.business_unit (organization_id, id);

call core.enable_organization_rls('core.business_unit');
-- Tanpa DELETE: master hanya dinonaktifkan.
grant select, insert, update on core.business_unit to mbms_app;
