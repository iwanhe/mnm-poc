-- Master referensi berlaku se-organisasi, tidak per Business Unit.

create table mdm.uom (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint uom_pkey primary key (id),
  constraint uom_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint uom_code_ck check (code ~ '^[A-Z0-9_-]{1,10}$'),
  constraint uom_name_ck check (btrim(name) <> '')
);
create unique index uom_code_uk on mdm.uom (organization_id, code);
create unique index uom_organization_id_uk on mdm.uom (organization_id, id);
call core.enable_organization_rls('mdm.uom');

create table mdm.uom_conversion (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  from_uom_id uuid not null,
  to_uom_id uuid not null,
  -- 1 satuan asal = factor x satuan tujuan.
  factor numeric(18, 8) not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint uom_conversion_pkey primary key (id),
  constraint uom_conversion_from_uom_fk foreign key (organization_id, from_uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint uom_conversion_to_uom_fk foreign key (organization_id, to_uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint uom_conversion_factor_ck check (factor > 0),
  constraint uom_conversion_pair_ck check (from_uom_id <> to_uom_id)
);
create unique index uom_conversion_organization_id_uk on mdm.uom_conversion (organization_id, id);
-- Satu konversi per pasangan, ke arah mana pun, supaya dua faktor tidak saling bertentangan.
create unique index uom_conversion_pair_uk on mdm.uom_conversion
  (organization_id, least(from_uom_id, to_uom_id), greatest(from_uom_id, to_uom_id));
create index uom_conversion_from_ix on mdm.uom_conversion (organization_id, from_uom_id);
create index uom_conversion_to_ix on mdm.uom_conversion (organization_id, to_uom_id);
call core.enable_organization_rls('mdm.uom_conversion');

create table mdm.item_type (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  -- Segmen AA di kode item.
  code text not null,
  name text not null,
  stockable boolean not null default true,
  lot_control boolean not null default false,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint item_type_pkey primary key (id),
  constraint item_type_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint item_type_code_ck check (code ~ '^[A-Z0-9]{2}$'),
  constraint item_type_name_ck check (btrim(name) <> '')
);
create unique index item_type_code_uk on mdm.item_type (organization_id, code);
create unique index item_type_organization_id_uk on mdm.item_type (organization_id, id);
call core.enable_organization_rls('mdm.item_type');

create table mdm.item_category (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  item_type_id uuid not null,
  -- Segmen BBB di kode item, unik per tipe.
  code text not null,
  name text not null,
  default_lot_status text not null default 'PASS',
  cost_class text not null default 'UNM',
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint item_category_pkey primary key (id),
  constraint item_category_item_type_fk foreign key (organization_id, item_type_id)
    references mdm.item_type (organization_id, id) on delete restrict on update restrict,
  constraint item_category_code_ck check (code ~ '^[A-Z0-9]{3}$'),
  constraint item_category_name_ck check (btrim(name) <> ''),
  constraint item_category_lot_status_ck check (default_lot_status in ('QUARANTINE', 'PASS')),
  constraint item_category_cost_class_ck check (cost_class ~ '^[A-Z0-9_-]{1,20}$')
);
create unique index item_category_code_uk on mdm.item_category (organization_id, item_type_id, code);
create unique index item_category_organization_id_uk on mdm.item_category (organization_id, id);
call core.enable_organization_rls('mdm.item_category');

create table mdm.reason_code (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  direction text not null default 'BOTH',
  zero_value boolean not null default false,
  customer_owned boolean not null default false,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint reason_code_pkey primary key (id),
  constraint reason_code_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint reason_code_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint reason_code_name_ck check (btrim(name) <> ''),
  constraint reason_code_direction_ck check (direction in ('IN', 'OUT', 'BOTH')),
  -- Stok milik customer bukan aset perusahaan, jadi tidak boleh punya nilai.
  constraint reason_code_customer_owned_ck check (zero_value or not customer_owned)
);
create unique index reason_code_code_uk on mdm.reason_code (organization_id, code);
create unique index reason_code_organization_id_uk on mdm.reason_code (organization_id, id);
call core.enable_organization_rls('mdm.reason_code');

create table mdm.currency (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  -- Kode ISO 4217.
  code text not null,
  name text not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint currency_pkey primary key (id),
  constraint currency_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint currency_code_ck check (code ~ '^[A-Z]{3}$'),
  constraint currency_name_ck check (btrim(name) <> '')
);
create unique index currency_code_uk on mdm.currency (organization_id, code);
create unique index currency_organization_id_uk on mdm.currency (organization_id, id);
call core.enable_organization_rls('mdm.currency');

create table mdm.payment_term (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  days integer not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint payment_term_pkey primary key (id),
  constraint payment_term_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint payment_term_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint payment_term_name_ck check (btrim(name) <> ''),
  constraint payment_term_days_ck check (days between 0 and 365)
);
create unique index payment_term_code_uk on mdm.payment_term (organization_id, code);
create unique index payment_term_organization_id_uk on mdm.payment_term (organization_id, id);
call core.enable_organization_rls('mdm.payment_term');

create table mdm.vendor (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  type text not null,
  -- Hanya angka. NPWP perorangan sama dengan NIK, jadi diperlakukan sebagai data pribadi.
  npwp text,
  city text,
  phone text,
  payment_term_id uuid,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint vendor_pkey primary key (id),
  constraint vendor_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint vendor_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint vendor_code_ck check (code ~ '^[A-Z0-9_-]{1,20}$'),
  constraint vendor_name_ck check (btrim(name) <> ''),
  constraint vendor_type_ck check (type in ('GOODS', 'SUBCON', 'SERVICE')),
  constraint vendor_npwp_ck check (npwp ~ '^[0-9]{15,16}$')
);
create unique index vendor_code_uk on mdm.vendor (organization_id, code);
create unique index vendor_organization_id_uk on mdm.vendor (organization_id, id);
create index vendor_payment_term_ix on mdm.vendor (organization_id, payment_term_id);
call core.enable_organization_rls('mdm.vendor');

-- Tanpa DELETE: master hanya dinonaktifkan.
grant select, insert, update on
  mdm.uom,
  mdm.uom_conversion,
  mdm.item_type,
  mdm.item_category,
  mdm.reason_code,
  mdm.currency,
  mdm.payment_term,
  mdm.vendor
to mbms_app;
