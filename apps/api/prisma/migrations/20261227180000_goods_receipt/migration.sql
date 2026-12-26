alter table mdm.item_category add column over_receipt_pct numeric(5, 2) not null default 0,
  add constraint item_category_over_receipt_pct_ck check (over_receipt_pct between 0 and 100);

-- Bersih setelah retur. Bisa sedikit di atas `qty` bila kategori itemnya punya toleransi.
alter table procurement.purchase_order_line add column qty_received numeric(18, 6) not null default 0,
  add constraint purchase_order_line_qty_received_ck check (qty_received >= 0);
alter table procurement.purchase_order drop constraint purchase_order_status_ck,
  add constraint purchase_order_status_ck check (status in
    ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'RECEIVED', 'CLOSED', 'CANCELLED'));

create table procurement.goods_receipt (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  gr_no text not null,
  order_id uuid not null,
  receipt_date date not null,
  -- Nomor surat jalan vendor.
  delivery_note text not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint goods_receipt_pkey primary key (id),
  constraint goods_receipt_organization_id_uk unique (organization_id, id),
  constraint goods_receipt_order_fk foreign key (organization_id, order_id)
    references procurement.purchase_order (organization_id, id) on delete restrict on update restrict,
  constraint goods_receipt_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create unique index goods_receipt_gr_no_uk on procurement.goods_receipt (organization_id, gr_no);
create index goods_receipt_order_ix on procurement.goods_receipt (organization_id, order_id);
create index goods_receipt_created_by_ix on procurement.goods_receipt (organization_id, created_by);
call core.enable_organization_rls('procurement.goods_receipt');
grant select, insert on procurement.goods_receipt to mbms_app;

create table procurement.goods_receipt_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  receipt_id uuid not null,
  order_line_id uuid not null,
  -- Qty, lokasi, lot, dan nilainya ada di ledger stok.
  ledger_id uuid not null,
  constraint goods_receipt_line_pkey primary key (id),
  constraint goods_receipt_line_organization_id_uk unique (organization_id, id),
  constraint goods_receipt_line_receipt_fk foreign key (organization_id, receipt_id)
    references procurement.goods_receipt (organization_id, id) on delete restrict on update restrict,
  constraint goods_receipt_line_order_line_fk foreign key (organization_id, order_line_id)
    references procurement.purchase_order_line (organization_id, id) on delete restrict on update restrict,
  constraint goods_receipt_line_ledger_fk foreign key (organization_id, ledger_id)
    references inventory.stock_ledger (organization_id, id) on delete restrict on update restrict
);
create unique index goods_receipt_line_ledger_uk on procurement.goods_receipt_line (organization_id, ledger_id);
create index goods_receipt_line_receipt_ix on procurement.goods_receipt_line (organization_id, receipt_id);
create index goods_receipt_line_order_line_ix on procurement.goods_receipt_line (organization_id, order_line_id);
call core.enable_organization_rls('procurement.goods_receipt_line');
grant select, insert on procurement.goods_receipt_line to mbms_app;

create trigger goods_receipt_immutable before update or delete on procurement.goods_receipt
  for each row execute function core.reject_change();
create trigger goods_receipt_line_immutable before update or delete on procurement.goods_receipt_line
  for each row execute function core.reject_change();

create or replace view procurement.commitment with (security_invoker = true) as
select c.organization_id, c.business_unit_id, c.source_type, c.source_id, c.source_no, c.line_id,
       c.item_id, c.amount,
       case when c.live then round(c.qty_open * c.price, 2) else 0 end as open_amount,
       case when c.qty_open = 0 then 'CONVERTED' when c.live then 'OPEN' else 'RELEASED' end as status
  from (
    select r.organization_id, w.business_unit_id, 'PR' as source_type, r.id as source_id,
           r.pr_no as source_no, l.id as line_id, l.item_id, round(l.qty * l.est_price, 2) as amount,
           l.est_price as price, l.qty - l.qty_ordered as qty_open,
           r.status in ('SUBMITTED', 'APPROVED') as live
      from procurement.purchase_requisition r
      join procurement.purchase_requisition_line l
        on l.organization_id = r.organization_id and l.requisition_id = r.id
      join mdm.warehouse w on w.organization_id = r.organization_id and w.id = r.warehouse_id
     where r.status <> 'DRAFT'
    union all
    -- PO sudah dihitung sejak draft, karena sejak itu barisnya keluar dari commitment PR.
    select o.organization_id, w.business_unit_id, 'PO', o.id, o.po_no, l.id, r.item_id,
           round(l.qty * l.unit_price, 2), l.unit_price, greatest(l.qty - l.qty_received, 0),
           o.status not in ('CLOSED', 'CANCELLED')
      from procurement.purchase_order o
      join procurement.purchase_order_line l
        on l.organization_id = o.organization_id and l.order_id = o.id
      join procurement.purchase_requisition_line r
        on r.organization_id = l.organization_id and r.id = l.requisition_line_id
      join mdm.warehouse w on w.organization_id = o.organization_id and w.id = o.warehouse_id
  ) c;
