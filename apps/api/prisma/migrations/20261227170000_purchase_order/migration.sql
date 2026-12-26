create table procurement.rfq (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  rfq_no text not null,
  status text not null default 'OPEN',
  warehouse_id uuid not null,
  due_date date not null,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint rfq_pkey primary key (id),
  constraint rfq_organization_id_uk unique (organization_id, id),
  constraint rfq_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint rfq_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint rfq_status_ck check (status in ('OPEN', 'AWARDED', 'CANCELLED'))
);
create unique index rfq_rfq_no_uk on procurement.rfq (organization_id, rfq_no);
create index rfq_warehouse_ix on procurement.rfq (organization_id, warehouse_id);
create index rfq_created_by_ix on procurement.rfq (organization_id, created_by);
call core.enable_organization_rls('procurement.rfq');
grant select, insert, update on procurement.rfq to mbms_app;

create table procurement.rfq_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  rfq_id uuid not null,
  line_no integer not null,
  requisition_line_id uuid not null,
  qty numeric(18, 6) not null,
  constraint rfq_line_pkey primary key (id),
  constraint rfq_line_organization_id_uk unique (organization_id, id),
  constraint rfq_line_rfq_fk foreign key (organization_id, rfq_id)
    references procurement.rfq (organization_id, id) on delete restrict on update restrict,
  constraint rfq_line_requisition_line_fk foreign key (organization_id, requisition_line_id)
    references procurement.purchase_requisition_line (organization_id, id) on delete restrict on update restrict,
  constraint rfq_line_qty_ck check (qty > 0)
);
create unique index rfq_line_line_no_uk on procurement.rfq_line (organization_id, rfq_id, line_no);
create unique index rfq_line_requisition_line_uk on procurement.rfq_line (organization_id, rfq_id, requisition_line_id);
create index rfq_line_requisition_line_ix on procurement.rfq_line (organization_id, requisition_line_id);
call core.enable_organization_rls('procurement.rfq_line');
grant select, insert on procurement.rfq_line to mbms_app;

create table procurement.vendor_quotation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  rfq_id uuid not null,
  vendor_id uuid not null,
  quote_no text,
  valid_until date,
  notes text,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint vendor_quotation_pkey primary key (id),
  constraint vendor_quotation_organization_id_uk unique (organization_id, id),
  constraint vendor_quotation_rfq_fk foreign key (organization_id, rfq_id)
    references procurement.rfq (organization_id, id) on delete restrict on update restrict,
  constraint vendor_quotation_vendor_fk foreign key (organization_id, vendor_id)
    references mdm.vendor (organization_id, id) on delete restrict on update restrict
);
create unique index vendor_quotation_vendor_uk on procurement.vendor_quotation (organization_id, rfq_id, vendor_id);
create index vendor_quotation_vendor_ix on procurement.vendor_quotation (organization_id, vendor_id);
call core.enable_organization_rls('procurement.vendor_quotation');
grant select, insert, update on procurement.vendor_quotation to mbms_app;

create table procurement.vendor_quotation_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  quotation_id uuid not null,
  rfq_line_id uuid not null,
  unit_price numeric(18, 6) not null,
  constraint vendor_quotation_line_pkey primary key (id),
  constraint vendor_quotation_line_organization_id_uk unique (organization_id, id),
  constraint vendor_quotation_line_quotation_fk foreign key (organization_id, quotation_id)
    references procurement.vendor_quotation (organization_id, id) on delete restrict on update restrict,
  constraint vendor_quotation_line_rfq_line_fk foreign key (organization_id, rfq_line_id)
    references procurement.rfq_line (organization_id, id) on delete restrict on update restrict,
  constraint vendor_quotation_line_unit_price_ck check (unit_price > 0)
);
create unique index vendor_quotation_line_rfq_line_uk on procurement.vendor_quotation_line (organization_id, quotation_id, rfq_line_id);
create index vendor_quotation_line_rfq_line_ix on procurement.vendor_quotation_line (organization_id, rfq_line_id);
call core.enable_organization_rls('procurement.vendor_quotation_line');
grant select, insert, delete on procurement.vendor_quotation_line to mbms_app;

create table procurement.purchase_order (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  po_no text not null,
  status text not null default 'DRAFT',
  -- Bertambah setiap kali PO yang sudah disetujui diubah.
  revision integer not null default 0,
  vendor_id uuid not null,
  warehouse_id uuid not null,
  payment_term_id uuid not null,
  expected_date date not null,
  rfq_id uuid,
  -- Wajib bila tanpa RFQ, atau bila vendornya bukan yang termurah.
  vendor_reason text,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint purchase_order_pkey primary key (id),
  constraint purchase_order_organization_id_uk unique (organization_id, id),
  constraint purchase_order_vendor_fk foreign key (organization_id, vendor_id)
    references mdm.vendor (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_payment_term_fk foreign key (organization_id, payment_term_id)
    references mdm.payment_term (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_rfq_fk foreign key (organization_id, rfq_id)
    references procurement.rfq (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'CANCELLED')),
  constraint purchase_order_vendor_reason_ck check (rfq_id is not null or vendor_reason is not null)
);
create unique index purchase_order_po_no_uk on procurement.purchase_order (organization_id, po_no);
create unique index purchase_order_rfq_uk on procurement.purchase_order (organization_id, rfq_id);
create index purchase_order_vendor_ix on procurement.purchase_order (organization_id, vendor_id);
create index purchase_order_warehouse_ix on procurement.purchase_order (organization_id, warehouse_id);
create index purchase_order_payment_term_ix on procurement.purchase_order (organization_id, payment_term_id);
create index purchase_order_created_by_ix on procurement.purchase_order (organization_id, created_by);
create index purchase_order_status_ix on procurement.purchase_order (organization_id, status);
call core.enable_organization_rls('procurement.purchase_order');
grant select, insert, update on procurement.purchase_order to mbms_app;

create table procurement.purchase_order_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  order_id uuid not null,
  line_no integer not null,
  requisition_line_id uuid not null,
  qty numeric(18, 6) not null,
  -- Rupiah, tanpa PPN dan ongkos kirim.
  unit_price numeric(18, 6) not null,
  constraint purchase_order_line_pkey primary key (id),
  constraint purchase_order_line_organization_id_uk unique (organization_id, id),
  constraint purchase_order_line_order_fk foreign key (organization_id, order_id)
    references procurement.purchase_order (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_line_requisition_line_fk foreign key (organization_id, requisition_line_id)
    references procurement.purchase_requisition_line (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_line_qty_ck check (qty > 0),
  constraint purchase_order_line_unit_price_ck check (unit_price > 0)
);
create unique index purchase_order_line_requisition_line_uk on procurement.purchase_order_line (organization_id, order_id, requisition_line_id);
create index purchase_order_line_requisition_line_ix on procurement.purchase_order_line (organization_id, requisition_line_id);
call core.enable_organization_rls('procurement.purchase_order_line');
grant select, insert, update, delete on procurement.purchase_order_line to mbms_app;

create table procurement.purchase_order_revision (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  order_id uuid not null,
  revision integer not null,
  content jsonb not null,
  reason text not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint purchase_order_revision_pkey primary key (id),
  constraint purchase_order_revision_organization_id_uk unique (organization_id, id),
  constraint purchase_order_revision_order_fk foreign key (organization_id, order_id)
    references procurement.purchase_order (organization_id, id) on delete restrict on update restrict,
  constraint purchase_order_revision_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create unique index purchase_order_revision_revision_uk on procurement.purchase_order_revision (organization_id, order_id, revision);
create index purchase_order_revision_created_by_ix on procurement.purchase_order_revision (organization_id, created_by);
call core.enable_organization_rls('procurement.purchase_order_revision');
grant select, insert on procurement.purchase_order_revision to mbms_app;

create trigger purchase_order_revision_immutable before update or delete
  on procurement.purchase_order_revision for each row execute function core.reject_change();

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
           round(l.qty * l.unit_price, 2), l.unit_price, l.qty, o.status <> 'CANCELLED'
      from procurement.purchase_order o
      join procurement.purchase_order_line l
        on l.organization_id = o.organization_id and l.order_id = o.id
      join procurement.purchase_requisition_line r
        on r.organization_id = l.organization_id and r.id = l.requisition_line_id
      join mdm.warehouse w on w.organization_id = o.organization_id and w.id = o.warehouse_id
  ) c;
