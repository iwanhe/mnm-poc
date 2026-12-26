create table mdm.item (
  id               uuid not null default uuidv7(),
  organization_id  uuid not null,
  -- AA.BBB.CCCCCCCCCC: kode tipe, kode kategori, nomor urut 10 digit.
  code             text not null,
  name             text not null,
  item_category_id uuid not null,
  uom_id           uuid not null,
  stockable        boolean not null,
  lot_control      boolean not null,
  cost_class       text not null,
  min_stock        numeric(18, 6) not null default 0,
  erp_item_code    text,
  active           boolean not null default true,
  version          integer not null default 1,
  created_at       timestamptz(6) not null default current_timestamp,
  updated_at       timestamptz(6) not null default current_timestamp,
  constraint item_pkey primary key (id),
  constraint item_item_category_fk foreign key (organization_id, item_category_id)
    references mdm.item_category (organization_id, id) on delete restrict on update restrict,
  constraint item_uom_fk foreign key (organization_id, uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint item_code_ck check (code ~ '^[A-Z0-9]{2}\.[A-Z0-9]{3}\.[0-9]{10}$'),
  constraint item_name_ck check (btrim(name) <> ''),
  constraint item_lot_ck check (stockable or not lot_control),
  constraint item_cost_class_ck check (cost_class ~ '^[A-Z0-9_-]{1,20}$'),
  constraint item_min_stock_ck check (min_stock >= 0)
);
create unique index item_code_uk on mdm.item (organization_id, code);
create unique index item_organization_id_uk on mdm.item (organization_id, id);
create unique index item_erp_item_code_uk on mdm.item (organization_id, erp_item_code);
create index item_item_category_ix on mdm.item (organization_id, item_category_id);
create index item_uom_ix on mdm.item (organization_id, uom_id);

-- Nomor urut terakhir per kategori. Kategori sudah menentukan tipenya.
create table mdm.item_sequence (
  organization_id  uuid not null,
  item_category_id uuid not null,
  last_no          integer not null,
  constraint item_sequence_pkey primary key (organization_id, item_category_id),
  constraint item_sequence_item_category_fk foreign key (organization_id, item_category_id)
    references mdm.item_category (organization_id, id) on delete restrict on update restrict
);

create table mdm.item_request (
  id               uuid not null default uuidv7(),
  organization_id  uuid not null,
  request_no       text not null,
  status           text not null default 'DRAFT',
  item_name        text not null,
  item_category_id uuid not null,
  uom_id           uuid not null,
  stockable        boolean not null,
  purpose          text not null,
  requested_by     uuid not null,
  item_id          uuid,
  version          integer not null default 1,
  created_at       timestamptz(6) not null default current_timestamp,
  updated_at       timestamptz(6) not null default current_timestamp,
  constraint item_request_pkey primary key (id),
  constraint item_request_item_category_fk foreign key (organization_id, item_category_id)
    references mdm.item_category (organization_id, id) on delete restrict on update restrict,
  constraint item_request_uom_fk foreign key (organization_id, uom_id)
    references mdm.uom (organization_id, id) on delete restrict on update restrict,
  constraint item_request_requested_by_fk foreign key (organization_id, requested_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint item_request_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint item_request_status_ck
    check (status in ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ITEM_CREATED')),
  constraint item_request_item_ck check ((status = 'ITEM_CREATED') = (item_id is not null)),
  constraint item_request_name_ck check (btrim(item_name) <> ''),
  constraint item_request_purpose_ck check (btrim(purpose) <> '')
);
create unique index item_request_request_no_uk on mdm.item_request (organization_id, request_no);
create unique index item_request_organization_id_uk on mdm.item_request (organization_id, id);
create unique index item_request_item_uk on mdm.item_request (organization_id, item_id);
create index item_request_requested_by_ix on mdm.item_request (organization_id, requested_by);
create index item_request_item_category_ix on mdm.item_request (organization_id, item_category_id);

-- Konversi khusus item. Null berarti konversi standar.
alter table mdm.uom_conversion add column item_id uuid;
alter table mdm.uom_conversion add constraint uom_conversion_item_fk
  foreign key (organization_id, item_id)
  references mdm.item (organization_id, id) on delete restrict on update restrict;
create index uom_conversion_item_ix on mdm.uom_conversion (organization_id, item_id);
drop index mdm.uom_conversion_pair_uk;
create unique index uom_conversion_pair_uk on mdm.uom_conversion
  (organization_id, item_id, least(from_uom_id, to_uom_id), greatest(from_uom_id, to_uom_id))
  nulls not distinct;

call core.enable_organization_rls('mdm.item');
call core.enable_organization_rls('mdm.item_sequence');
call core.enable_organization_rls('mdm.item_request');

grant select, insert, update on mdm.item, mdm.item_sequence, mdm.item_request to mbms_app;
