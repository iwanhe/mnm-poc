create schema if not exists procurement;
grant usage on schema procurement to mbms_app;

create table procurement.purchase_requisition (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  pr_no text not null,
  status text not null default 'DRAFT',
  department_id uuid not null,
  -- Gudang yang akan menerima barangnya; BU dokumen ini mengikuti gudang.
  warehouse_id uuid not null,
  purpose text not null,
  need_date date not null,
  requested_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint purchase_requisition_pkey primary key (id),
  constraint purchase_requisition_organization_id_uk unique (organization_id, id),
  constraint purchase_requisition_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint purchase_requisition_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint purchase_requisition_requested_by_fk foreign key (organization_id, requested_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint purchase_requisition_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'ORDERED', 'CLOSED'))
);
create unique index purchase_requisition_pr_no_uk on procurement.purchase_requisition (organization_id, pr_no);
create index purchase_requisition_department_ix on procurement.purchase_requisition (organization_id, department_id);
create index purchase_requisition_warehouse_ix on procurement.purchase_requisition (organization_id, warehouse_id);
create index purchase_requisition_requested_by_ix on procurement.purchase_requisition (organization_id, requested_by);
create index purchase_requisition_status_ix on procurement.purchase_requisition (organization_id, status);
call core.enable_organization_rls('procurement.purchase_requisition');
grant select, insert, update on procurement.purchase_requisition to mbms_app;

create table procurement.purchase_requisition_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  requisition_id uuid not null,
  line_no integer not null,
  item_id uuid not null,
  qty numeric(18, 6) not null,
  -- Perkiraan harga satuan dalam Rupiah, tanpa PPN dan ongkos kirim.
  est_price numeric(18, 6) not null,
  -- Yang sudah dimasukkan ke PO.
  qty_ordered numeric(18, 6) not null default 0,
  notes text,
  constraint purchase_requisition_line_pkey primary key (id),
  constraint purchase_requisition_line_organization_id_uk unique (organization_id, id),
  constraint purchase_requisition_line_requisition_fk foreign key (organization_id, requisition_id)
    references procurement.purchase_requisition (organization_id, id) on delete restrict on update restrict,
  constraint purchase_requisition_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint purchase_requisition_line_qty_ck check (qty > 0 and qty_ordered between 0 and qty),
  constraint purchase_requisition_line_est_price_ck check (est_price > 0)
);
create unique index purchase_requisition_line_line_no_uk on procurement.purchase_requisition_line (organization_id, requisition_id, line_no);
create unique index purchase_requisition_line_item_uk on procurement.purchase_requisition_line (organization_id, requisition_id, item_id);
create index purchase_requisition_line_item_ix on procurement.purchase_requisition_line (organization_id, item_id);
call core.enable_organization_rls('procurement.purchase_requisition_line');
grant select, insert, update, delete on procurement.purchase_requisition_line to mbms_app;

-- Nilai yang sudah direncanakan tetapi belum menjadi stok. Dihitung dari dokumennya, bukan disimpan,
-- jadi tidak mungkin tertinggal atau terhitung dua kali.
create view procurement.commitment with (security_invoker = true) as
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
  ) c;
grant select on procurement.commitment to mbms_app;
