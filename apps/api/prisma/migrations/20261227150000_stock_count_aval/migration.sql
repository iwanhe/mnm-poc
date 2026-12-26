create table inventory.stock_count (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  count_no text not null,
  status text not null default 'DRAFT',
  -- Tanggal 1 bulan opname.
  month date not null,
  warehouse_id uuid not null,
  -- Kosong berarti semua lokasi gudang.
  location_id uuid,
  snapshot_at timestamptz(6),
  ba_no text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint stock_count_pkey primary key (id),
  constraint stock_count_organization_id_uk unique (organization_id, id),
  constraint stock_count_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint stock_count_location_fk foreign key (organization_id, location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint stock_count_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint stock_count_status_ck check (status in ('DRAFT', 'COUNTING', 'SUBMITTED', 'REJECTED', 'POSTED', 'CANCELLED')),
  constraint stock_count_month_ck check (extract(day from month) = 1),
  constraint stock_count_snapshot_ck check ((snapshot_at is not null) or status in ('DRAFT', 'CANCELLED'))
);
create unique index stock_count_count_no_uk on inventory.stock_count (organization_id, count_no);
create index stock_count_warehouse_ix on inventory.stock_count (organization_id, warehouse_id);
create index stock_count_location_ix on inventory.stock_count (organization_id, location_id);
create index stock_count_created_by_ix on inventory.stock_count (organization_id, created_by);
call core.enable_organization_rls('inventory.stock_count');
grant select, insert, update on inventory.stock_count to mbms_app;

create table inventory.stock_count_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  count_id uuid not null,
  tag_no text not null,
  balance_id uuid not null,
  system_qty numeric(18, 6) not null,
  counted_qty numeric(18, 6),
  variance_note text,
  constraint stock_count_line_pkey primary key (id),
  constraint stock_count_line_organization_id_uk unique (organization_id, id),
  constraint stock_count_line_count_fk foreign key (organization_id, count_id)
    references inventory.stock_count (organization_id, id) on delete restrict on update restrict,
  constraint stock_count_line_balance_fk foreign key (organization_id, balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint stock_count_line_counted_qty_ck check (counted_qty >= 0)
);
create unique index stock_count_line_tag_no_uk on inventory.stock_count_line (organization_id, tag_no);
create unique index stock_count_line_balance_uk on inventory.stock_count_line (organization_id, count_id, balance_id);
create index stock_count_line_balance_ix on inventory.stock_count_line (organization_id, balance_id);
call core.enable_organization_rls('inventory.stock_count_line');
grant select, insert, update on inventory.stock_count_line to mbms_app;

create table inventory.aval_conversion (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  conversion_no text not null,
  conversion_date date not null,
  source_balance_id uuid not null,
  source_qty numeric(18, 6) not null,
  target_item_id uuid not null,
  target_location_id uuid not null,
  target_bin_id uuid,
  target_lot_id uuid,
  weight_kg numeric(18, 6) not null,
  ba_no text not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint aval_conversion_pkey primary key (id),
  constraint aval_conversion_organization_id_uk unique (organization_id, id),
  constraint aval_conversion_source_balance_fk foreign key (organization_id, source_balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint aval_conversion_target_item_fk foreign key (organization_id, target_item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint aval_conversion_target_location_fk foreign key (organization_id, target_location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint aval_conversion_target_bin_fk foreign key (organization_id, target_bin_id)
    references mdm.bin (organization_id, id) on delete restrict on update restrict,
  constraint aval_conversion_target_lot_fk foreign key (organization_id, target_lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  constraint aval_conversion_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint aval_conversion_qty_ck check (source_qty > 0 and weight_kg > 0)
);
create unique index aval_conversion_conversion_no_uk on inventory.aval_conversion (organization_id, conversion_no);
create index aval_conversion_source_balance_ix on inventory.aval_conversion (organization_id, source_balance_id);
create index aval_conversion_target_item_ix on inventory.aval_conversion (organization_id, target_item_id);
create index aval_conversion_target_location_ix on inventory.aval_conversion (organization_id, target_location_id);
create index aval_conversion_target_bin_ix on inventory.aval_conversion (organization_id, target_bin_id);
create index aval_conversion_target_lot_ix on inventory.aval_conversion (organization_id, target_lot_id);
create index aval_conversion_created_by_ix on inventory.aval_conversion (organization_id, created_by);
call core.enable_organization_rls('inventory.aval_conversion');
grant select, insert on inventory.aval_conversion to mbms_app;

-- REQ-4.25: satu opname per gudang per bulan. Yang dibatalkan boleh diulang.
create unique index stock_count_month_uk on inventory.stock_count
  (organization_id, warehouse_id, month) where status <> 'CANCELLED';
create trigger aval_conversion_immutable before update or delete on inventory.aval_conversion
  for each row execute function core.reject_change();
