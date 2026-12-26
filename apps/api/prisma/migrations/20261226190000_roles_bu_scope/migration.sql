-- Hak setiap role ditetapkan di kode (src/platform/auth/roles.ts), bukan di tabel,
-- supaya admin sistem tidak bisa memberi hak transaksi atau approval ke role-nya sendiri.
create table core.user_role (
  organization_id uuid not null,
  user_id         uuid not null,
  role_code       text not null,
  created_at      timestamptz(6) not null default current_timestamp,
  constraint user_role_pkey primary key (organization_id, user_id, role_code),
  constraint user_role_user_fk foreign key (organization_id, user_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint user_role_code_ck check (role_code in (
    'SYSTEM_ADMIN', 'SALES', 'PRINTING_MANAGER', 'PRODUCTION_OPERATOR', 'PROJECT_MANAGER',
    'ENGINEERING_MANAGER', 'PROCUREMENT', 'WAREHOUSE', 'FINANCE', 'DIRECTOR', 'AUDITOR',
    'MASTER_DATA', 'PPIC', 'QC', 'DEPT_SUPERVISOR', 'DEPT_USER'))
);

create table core.user_bu_scope (
  organization_id  uuid not null,
  user_id          uuid not null,
  business_unit_id uuid not null,
  created_at       timestamptz(6) not null default current_timestamp,
  constraint user_bu_scope_pkey primary key (organization_id, user_id, business_unit_id),
  constraint user_bu_scope_user_fk foreign key (organization_id, user_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint user_bu_scope_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict
);

call core.enable_organization_rls('core.user_role');
call core.enable_organization_rls('core.user_bu_scope');

-- Riwayat perubahan akses ada di audit.event, jadi baris lama boleh dihapus.
grant select, insert, delete on core.user_role, core.user_bu_scope to mbms_app;
