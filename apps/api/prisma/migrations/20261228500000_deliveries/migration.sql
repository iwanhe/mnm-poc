-- Barang yang diterima customer keluar sebagai harga pokok penjualan.
alter table inventory.stock_ledger drop constraint stock_ledger_txn_type_ck;
alter table inventory.stock_ledger add constraint stock_ledger_txn_type_ck check (txn_type in (
  'RECEIPT', 'PROD_RECEIPT', 'ISSUE', 'RETURN', 'MISC_IN', 'MISC_OUT', 'DELIVERY', 'TRANSFER_OUT',
  'TRANSFER_IN', 'CONV_OUT', 'CONV_IN', 'COUNT_ADJ_IN', 'COUNT_ADJ_OUT', 'REVERSAL'));

-- Bagian lot yang ditolak customer menjadi lot sendiri, supaya sisanya tidak ikut ditahan.
alter table inventory.item_lot add column source_lot_id uuid,
  add constraint item_lot_source_lot_fk foreign key (organization_id, source_lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict;
create index item_lot_source_lot_ix on inventory.item_lot (organization_id, source_lot_id);

create table sales.delivery (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  delivery_no text not null,
  status text not null default 'DRAFT',
  order_id uuid not null,
  warehouse_id uuid,
  vehicle text,
  notes text,
  ship_date date,
  received_date date,
  receiver_name text,
  receipt_notes text,
  journal_id uuid,
  created_by uuid not null,
  confirmed_by uuid,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint delivery_pkey primary key (id),
  constraint delivery_organization_id_uk unique (organization_id, id),
  constraint delivery_order_fk foreign key (organization_id, order_id)
    references sales.sales_order (organization_id, id) on delete restrict on update restrict,
  constraint delivery_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint delivery_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint delivery_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint delivery_confirmed_by_fk foreign key (organization_id, confirmed_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint delivery_status_ck check (status in ('DRAFT', 'SHIPPED', 'CONFIRMED', 'CANCELLED')),
  constraint delivery_shipped_ck check (status not in ('SHIPPED', 'CONFIRMED') or ship_date is not null),
  constraint delivery_received_ck check ((status = 'CONFIRMED') = (received_date is not null) and (received_date is null) = (receiver_name is null)),
  constraint delivery_dates_ck check (received_date >= ship_date)
);
create unique index delivery_delivery_no_uk on sales.delivery (organization_id, delivery_no);
create index delivery_order_ix on sales.delivery (organization_id, order_id);
create index delivery_warehouse_ix on sales.delivery (organization_id, warehouse_id);
create index delivery_journal_ix on sales.delivery (organization_id, journal_id);
create index delivery_created_by_ix on sales.delivery (organization_id, created_by);
create index delivery_confirmed_by_ix on sales.delivery (organization_id, confirmed_by);
create index delivery_status_ix on sales.delivery (organization_id, status);
call core.enable_organization_rls('sales.delivery');
grant select, insert, update on sales.delivery to mbms_app;

create table sales.delivery_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  delivery_id uuid not null,
  order_line_id uuid not null,
  line_no integer not null,
  balance_id uuid,
  transit_balance_id uuid,
  qty numeric(18, 6) not null,
  qty_accepted numeric(18, 6),
  amount numeric(18, 2),
  constraint delivery_line_pkey primary key (id),
  constraint delivery_line_organization_id_uk unique (organization_id, id),
  constraint delivery_line_delivery_fk foreign key (organization_id, delivery_id)
    references sales.delivery (organization_id, id) on delete restrict on update restrict,
  constraint delivery_line_order_line_fk foreign key (organization_id, order_line_id)
    references sales.sales_order_line (organization_id, id) on delete restrict on update restrict,
  constraint delivery_line_balance_fk foreign key (organization_id, balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint delivery_line_transit_balance_fk foreign key (organization_id, transit_balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint delivery_line_qty_ck check (qty > 0 and qty_accepted >= 0 and qty_accepted <= qty),
  constraint delivery_line_amount_ck check (amount >= 0 and (amount is null) = (qty_accepted is null))
);
create unique index delivery_line_line_no_uk on sales.delivery_line (organization_id, delivery_id, line_no);
create index delivery_line_order_line_ix on sales.delivery_line (organization_id, order_line_id);
create index delivery_line_balance_ix on sales.delivery_line (organization_id, balance_id);
create index delivery_line_transit_balance_ix on sales.delivery_line (organization_id, transit_balance_id);
call core.enable_organization_rls('sales.delivery_line');
grant select, insert, update on sales.delivery_line to mbms_app;
