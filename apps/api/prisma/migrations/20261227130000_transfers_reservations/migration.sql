-- Stok yang dipesan dokumen tertentu tidak bisa dikeluarkan dokumen lain.
alter table inventory.stock_balance
  add column qty_reserved numeric(18, 6) not null default 0,
  add constraint stock_balance_reserved_ck check (qty_reserved between 0 and qty_on_hand);

create table inventory.stock_transfer (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  transfer_no text not null,
  type text not null,
  status text not null default 'DRAFT',
  -- Diambil dari baris; semua baris harus dari lokasi yang sama.
  from_location_id uuid not null,
  to_location_id uuid not null,
  to_bin_id uuid,
  need_date date,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint stock_transfer_pkey primary key (id),
  constraint stock_transfer_organization_id_uk unique (organization_id, id),
  constraint stock_transfer_from_location_fk foreign key (organization_id, from_location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint stock_transfer_to_location_fk foreign key (organization_id, to_location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint stock_transfer_to_bin_fk foreign key (organization_id, to_bin_id)
    references mdm.bin (organization_id, id) on delete restrict on update restrict,
  constraint stock_transfer_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint stock_transfer_type_ck check (type in ('INTERNAL', 'TO_PRODUCTION', 'PRODUCTION_RETURN', 'INTER_WAREHOUSE')),
  constraint stock_transfer_status_ck check (status in ('DRAFT', 'RESERVED', 'IN_TRANSIT', 'POSTED', 'RECEIVED', 'CANCELLED')),
  constraint stock_transfer_need_date_ck check (type <> 'TO_PRODUCTION' or need_date is not null)
);
create unique index stock_transfer_transfer_no_uk on inventory.stock_transfer (organization_id, transfer_no);
create index stock_transfer_from_location_ix on inventory.stock_transfer (organization_id, from_location_id);
create index stock_transfer_to_location_ix on inventory.stock_transfer (organization_id, to_location_id);
create index stock_transfer_to_bin_ix on inventory.stock_transfer (organization_id, to_bin_id);
create index stock_transfer_created_by_ix on inventory.stock_transfer (organization_id, created_by);
call core.enable_organization_rls('inventory.stock_transfer');
grant select, insert, update on inventory.stock_transfer to mbms_app;

create table inventory.stock_transfer_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  transfer_id uuid not null,
  line_no integer not null,
  -- Saldo asal menentukan item, bin, lot, dan pemilik.
  balance_id uuid not null,
  qty numeric(18, 6) not null,
  constraint stock_transfer_line_pkey primary key (id),
  constraint stock_transfer_line_organization_id_uk unique (organization_id, id),
  constraint stock_transfer_line_transfer_fk foreign key (organization_id, transfer_id)
    references inventory.stock_transfer (organization_id, id) on delete restrict on update restrict,
  constraint stock_transfer_line_balance_fk foreign key (organization_id, balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint stock_transfer_line_qty_ck check (qty > 0)
);
create unique index stock_transfer_line_line_no_uk on inventory.stock_transfer_line (organization_id, transfer_id, line_no);
create unique index stock_transfer_line_balance_uk on inventory.stock_transfer_line (organization_id, transfer_id, balance_id);
create index stock_transfer_line_balance_ix on inventory.stock_transfer_line (organization_id, balance_id);
call core.enable_organization_rls('inventory.stock_transfer_line');
grant select, insert, delete on inventory.stock_transfer_line to mbms_app;

create table inventory.stock_reservation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  balance_id uuid not null,
  source_type text not null,
  source_id uuid not null,
  qty numeric(18, 6) not null,
  status text not null default 'ACTIVE',
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint stock_reservation_pkey primary key (id),
  constraint stock_reservation_organization_id_uk unique (organization_id, id),
  constraint stock_reservation_balance_fk foreign key (organization_id, balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint stock_reservation_qty_ck check (qty > 0),
  constraint stock_reservation_status_ck check (status in ('ACTIVE', 'CONSUMED', 'RELEASED'))
);
create index stock_reservation_balance_ix on inventory.stock_reservation (organization_id, balance_id);
create index stock_reservation_source_ix on inventory.stock_reservation (organization_id, source_type, source_id);
call core.enable_organization_rls('inventory.stock_reservation');
grant select, insert, update on inventory.stock_reservation to mbms_app;
