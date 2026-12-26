create table inventory.item_lot (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  item_id uuid not null,
  lot_no text not null,
  quality_status text not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint item_lot_pkey primary key (id),
  constraint item_lot_organization_id_uk unique (organization_id, id),
  constraint item_lot_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint item_lot_lot_no_ck check (btrim(lot_no) <> ''),
  constraint item_lot_quality_status_ck check (quality_status in ('QUARANTINE', 'PASS', 'HOLD', 'REWORK', 'REJECT'))
);
create unique index item_lot_lot_no_uk on inventory.item_lot (organization_id, item_id, lot_no);
call core.enable_organization_rls('inventory.item_lot');
grant select, insert, update on inventory.item_lot to mbms_app;

create table inventory.lot_status_change (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  lot_id uuid not null,
  old_status text not null,
  new_status text not null,
  note text,
  changed_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint lot_status_change_pkey primary key (id),
  constraint lot_status_change_organization_id_uk unique (organization_id, id),
  constraint lot_status_change_lot_fk foreign key (organization_id, lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  constraint lot_status_change_changed_by_fk foreign key (organization_id, changed_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint lot_status_change_status_ck check (old_status <> new_status)
);
create index lot_status_change_lot_ix on inventory.lot_status_change (organization_id, lot_id);
create index lot_status_change_changed_by_ix on inventory.lot_status_change (organization_id, changed_by);
call core.enable_organization_rls('inventory.lot_status_change');
grant select, insert on inventory.lot_status_change to mbms_app;

create table inventory.stock_balance (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  location_id uuid not null,
  bin_id uuid,
  item_id uuid not null,
  lot_id uuid,
  -- Kosong berarti milik perusahaan.
  owner_customer_id uuid,
  qty_on_hand numeric(18, 6) not null,
  constraint stock_balance_pkey primary key (id),
  constraint stock_balance_organization_id_uk unique (organization_id, id),
  constraint stock_balance_location_fk foreign key (organization_id, location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint stock_balance_bin_fk foreign key (organization_id, bin_id)
    references mdm.bin (organization_id, id) on delete restrict on update restrict,
  constraint stock_balance_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint stock_balance_lot_fk foreign key (organization_id, lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  constraint stock_balance_owner_customer_fk foreign key (organization_id, owner_customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint stock_balance_nonneg_ck check (qty_on_hand >= 0)
);
create unique index stock_balance_key_uk on inventory.stock_balance (organization_id, item_id, location_id, bin_id, lot_id, owner_customer_id) nulls not distinct;
create index stock_balance_location_ix on inventory.stock_balance (organization_id, location_id);
create index stock_balance_bin_ix on inventory.stock_balance (organization_id, bin_id);
create index stock_balance_lot_ix on inventory.stock_balance (organization_id, lot_id);
create index stock_balance_owner_customer_ix on inventory.stock_balance (organization_id, owner_customer_id);
call core.enable_organization_rls('inventory.stock_balance');
grant select, insert, update on inventory.stock_balance to mbms_app;

create table inventory.item_valuation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  business_unit_id uuid not null,
  item_id uuid not null,
  qty numeric(18, 6) not null,
  total_value numeric(18, 2) not null,
  constraint item_valuation_pkey primary key (id),
  constraint item_valuation_organization_id_uk unique (organization_id, id),
  constraint item_valuation_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint item_valuation_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint item_valuation_nonneg_ck check (qty >= 0 and total_value >= 0),
  constraint item_valuation_empty_ck check (qty > 0 or total_value = 0)
);
create unique index item_valuation_key_uk on inventory.item_valuation (organization_id, business_unit_id, item_id);
create index item_valuation_item_ix on inventory.item_valuation (organization_id, item_id);
call core.enable_organization_rls('inventory.item_valuation');
grant select, insert, update on inventory.item_valuation to mbms_app;

create table inventory.stock_ledger (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  txn_no text not null,
  txn_type text not null,
  txn_date date not null,
  -- Sama untuk semua baris yang diposting bersama; menjadi sumber jurnalnya.
  posting_id uuid not null,
  item_id uuid not null,
  business_unit_id uuid not null,
  warehouse_id uuid not null,
  location_id uuid not null,
  bin_id uuid,
  lot_id uuid,
  owner_customer_id uuid,
  -- Positif untuk masuk, negatif untuk keluar.
  qty numeric(18, 6) not null,
  -- Perubahan nilai persediaan, bertanda sama dengan qty.
  value numeric(18, 2) not null,
  -- Nilai di akun lawan. Berbeda dari value hanya bila rata-rata sudah bergeser saat dibalik.
  contra_value numeric(18, 2) not null,
  -- False untuk stok milik customer dan lokasi tanpa nilai.
  valued boolean not null,
  reason_code_id uuid,
  department_id uuid,
  -- Akun lawan yang dipakai jurnalnya, supaya transaksi balik kembali ke akun yang sama.
  contra_account_id uuid,
  reference text,
  source_type text,
  source_id uuid,
  reversed_ledger_id uuid,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint stock_ledger_pkey primary key (id),
  constraint stock_ledger_organization_id_uk unique (organization_id, id),
  constraint stock_ledger_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_location_fk foreign key (organization_id, location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_bin_fk foreign key (organization_id, bin_id)
    references mdm.bin (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_lot_fk foreign key (organization_id, lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_owner_customer_fk foreign key (organization_id, owner_customer_id)
    references mdm.customer (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_reason_code_fk foreign key (organization_id, reason_code_id)
    references mdm.reason_code (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_contra_account_fk foreign key (organization_id, contra_account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_reversed_ledger_fk foreign key (organization_id, reversed_ledger_id)
    references inventory.stock_ledger (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint stock_ledger_qty_ck check (qty <> 0),
  constraint stock_ledger_value_ck check (value * qty >= 0 and (valued or value = 0)),
  constraint stock_ledger_source_ck check ((source_type is null) = (source_id is null)),
  constraint stock_ledger_reversal_ck check ((reversed_ledger_id is not null) = (txn_type = 'REVERSAL')),
  constraint stock_ledger_txn_type_ck check (txn_type in ('RECEIPT', 'PROD_RECEIPT', 'ISSUE', 'RETURN', 'MISC_IN', 'MISC_OUT', 'TRANSFER_OUT',
      'TRANSFER_IN', 'CONV_OUT', 'CONV_IN', 'COUNT_ADJ_IN', 'COUNT_ADJ_OUT', 'REVERSAL'))
);
create unique index stock_ledger_txn_no_uk on inventory.stock_ledger (organization_id, txn_no);
create index stock_ledger_business_unit_ix on inventory.stock_ledger (organization_id, business_unit_id);
create index stock_ledger_warehouse_ix on inventory.stock_ledger (organization_id, warehouse_id);
create index stock_ledger_location_ix on inventory.stock_ledger (organization_id, location_id);
create index stock_ledger_bin_ix on inventory.stock_ledger (organization_id, bin_id);
create index stock_ledger_lot_ix on inventory.stock_ledger (organization_id, lot_id);
create index stock_ledger_owner_customer_ix on inventory.stock_ledger (organization_id, owner_customer_id);
create index stock_ledger_reason_code_ix on inventory.stock_ledger (organization_id, reason_code_id);
create index stock_ledger_department_ix on inventory.stock_ledger (organization_id, department_id);
create index stock_ledger_contra_account_ix on inventory.stock_ledger (organization_id, contra_account_id);
create index stock_ledger_reversed_ledger_ix on inventory.stock_ledger (organization_id, reversed_ledger_id);
create index stock_ledger_created_by_ix on inventory.stock_ledger (organization_id, created_by);
create index stock_ledger_card_ix on inventory.stock_ledger (organization_id, item_id, created_at, id);
create index stock_ledger_posting_ix on inventory.stock_ledger (organization_id, posting_id);
create index stock_ledger_source_ix on inventory.stock_ledger (organization_id, source_type, source_id);
create index stock_ledger_date_ix on inventory.stock_ledger (organization_id, txn_date);
call core.enable_organization_rls('inventory.stock_ledger');
grant select, insert on inventory.stock_ledger to mbms_app;

create trigger stock_ledger_immutable before update or delete on inventory.stock_ledger
  for each row execute function core.reject_change();
create trigger lot_status_change_immutable before update or delete on inventory.lot_status_change
  for each row execute function core.reject_change();
