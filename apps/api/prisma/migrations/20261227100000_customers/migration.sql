create table mdm.customer (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  code            text not null,
  name            text not null,
  -- Hanya angka. NPWP perorangan sama dengan NIK, jadi diperlakukan sebagai data pribadi.
  npwp            text,
  nitku           text,
  address         text,
  city            text,
  contact_person  text,
  phone           text,
  email           text,
  payment_term_id uuid not null,
  active          boolean not null default true,
  version         integer not null default 1,
  created_at      timestamptz(6) not null default current_timestamp,
  updated_at      timestamptz(6) not null default current_timestamp,
  constraint customer_pkey primary key (id),
  constraint customer_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint customer_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint customer_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint customer_name_ck check (btrim(name) <> ''),
  constraint customer_npwp_ck check (npwp ~ '^[0-9]{15,16}$'),
  constraint customer_nitku_ck check (nitku ~ '^[0-9]{22}$')
);
create unique index customer_code_uk on mdm.customer (organization_id, code);
create unique index customer_organization_id_uk on mdm.customer (organization_id, id);
create index customer_payment_term_ix on mdm.customer (organization_id, payment_term_id);

create table mdm.customer_request (
  id               uuid not null default uuidv7(),
  organization_id  uuid not null,
  request_no       text not null,
  type             text not null,
  status           text not null default 'DRAFT',
  -- UPDATE: customer yang diubah. NEW: customer yang terbentuk, diisi saat disetujui.
  customer_id      uuid,
  -- Versi customer saat request UPDATE dibuat, untuk menolak usulan dari data usang.
  customer_version integer,
  name             text not null,
  npwp             text,
  nitku            text,
  address          text,
  city             text,
  contact_person   text,
  phone            text,
  email            text,
  payment_term_id  uuid not null,
  requested_by     uuid not null,
  version          integer not null default 1,
  created_at       timestamptz(6) not null default current_timestamp,
  updated_at       timestamptz(6) not null default current_timestamp,
  constraint customer_request_pkey primary key (id),
  constraint customer_request_customer_fk foreign key (organization_id, customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint customer_request_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint customer_request_requested_by_fk foreign key (organization_id, requested_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint customer_request_type_ck check (type in ('NEW', 'UPDATE')),
  constraint customer_request_status_ck
    check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPLIED')),
  constraint customer_request_customer_ck
    check ((customer_id is not null) = (type = 'UPDATE' or status = 'APPLIED')),
  constraint customer_request_version_ck check ((customer_version is not null) = (type = 'UPDATE')),
  constraint customer_request_name_ck check (btrim(name) <> '')
);
create unique index customer_request_request_no_uk
  on mdm.customer_request (organization_id, request_no);
create unique index customer_request_organization_id_uk on mdm.customer_request (organization_id, id);
create index customer_request_customer_ix on mdm.customer_request (organization_id, customer_id);
create index customer_request_payment_term_ix
  on mdm.customer_request (organization_id, payment_term_id);
create index customer_request_requested_by_ix
  on mdm.customer_request (organization_id, requested_by);

call core.enable_organization_rls('mdm.customer');
call core.enable_organization_rls('mdm.customer_request');

grant select, insert, update on mdm.customer, mdm.customer_request to mbms_app;
