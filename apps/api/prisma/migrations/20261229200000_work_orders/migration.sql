create table engineering.work_order (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  wo_no text not null,
  type text not null,
  status text not null default 'DRAFT',
  wbs_id uuid not null,
  description text not null,
  start_date date not null,
  end_date date not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint work_order_pkey primary key (id),
  constraint work_order_organization_id_uk unique (organization_id, id),
  constraint work_order_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict,
  constraint work_order_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint work_order_type_ck check (type in ('FABRICATION', 'MACHINING', 'INSTALLATION', 'REWORK')),
  constraint work_order_status_ck check (status in ('DRAFT', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  constraint work_order_dates_ck check (end_date >= start_date)
);
create unique index work_order_wo_no_uk on engineering.work_order (organization_id, wo_no);
create index work_order_wbs_ix on engineering.work_order (organization_id, wbs_id);
create index work_order_created_by_ix on engineering.work_order (organization_id, created_by);
create index work_order_status_ix on engineering.work_order (organization_id, status);
call core.enable_organization_rls('engineering.work_order');
grant select, insert, update on engineering.work_order to mbms_app;

create table engineering.work_order_operation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  work_order_id uuid not null,
  seq_no integer not null,
  name text not null,
  work_center_id uuid not null,
  machine_hours numeric(18, 6) not null,
  labour_hours numeric(18, 6) not null,
  machine_cost numeric(18, 2) not null default 0,
  labour_cost numeric(18, 2) not null default 0,
  overhead_cost numeric(18, 2) not null default 0,
  constraint work_order_operation_pkey primary key (id),
  constraint work_order_operation_organization_id_uk unique (organization_id, id),
  constraint work_order_operation_work_order_fk foreign key (organization_id, work_order_id)
    references engineering.work_order (organization_id, id) on delete restrict on update restrict,
  constraint work_order_operation_work_center_fk foreign key (organization_id, work_center_id)
    references production.work_center (organization_id, id) on delete restrict on update restrict,
  constraint work_order_operation_hours_ck check (machine_hours >= 0 and labour_hours >= 0 and machine_hours + labour_hours > 0)
);
create unique index work_order_operation_seq_no_uk on engineering.work_order_operation (organization_id, work_order_id, seq_no);
create index work_order_operation_work_center_ix on engineering.work_order_operation (organization_id, work_center_id);
call core.enable_organization_rls('engineering.work_order_operation');
grant select, insert, update, delete on engineering.work_order_operation to mbms_app;

create table engineering.work_order_material (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  work_order_id uuid not null,
  item_id uuid not null,
  qty numeric(18, 6) not null,
  constraint work_order_material_pkey primary key (id),
  constraint work_order_material_organization_id_uk unique (organization_id, id),
  constraint work_order_material_work_order_fk foreign key (organization_id, work_order_id)
    references engineering.work_order (organization_id, id) on delete restrict on update restrict,
  constraint work_order_material_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint work_order_material_qty_ck check (qty > 0)
);
create unique index work_order_material_item_uk on engineering.work_order_material (organization_id, work_order_id, item_id);
create index work_order_material_item_ix on engineering.work_order_material (organization_id, item_id);
call core.enable_organization_rls('engineering.work_order_material');
grant select, insert, update, delete on engineering.work_order_material to mbms_app;

create table engineering.work_order_report (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  report_no text not null,
  status text not null default 'POSTED',
  operation_id uuid not null,
  report_date date not null,
  machine_hours numeric(18, 6) not null,
  labour_hours numeric(18, 6) not null,
  machine_cost numeric(18, 2) not null,
  labour_cost numeric(18, 2) not null,
  overhead_cost numeric(18, 2) not null,
  journal_id uuid,
  notes text,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint work_order_report_pkey primary key (id),
  constraint work_order_report_organization_id_uk unique (organization_id, id),
  constraint work_order_report_operation_fk foreign key (organization_id, operation_id)
    references engineering.work_order_operation (organization_id, id) on delete restrict on update restrict,
  constraint work_order_report_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint work_order_report_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint work_order_report_status_ck check (status in ('POSTED', 'CANCELLED')),
  constraint work_order_report_hours_ck check (machine_hours >= 0 and labour_hours >= 0 and machine_hours + labour_hours > 0)
);
create unique index work_order_report_report_no_uk on engineering.work_order_report (organization_id, report_no);
create index work_order_report_operation_ix on engineering.work_order_report (organization_id, operation_id);
create index work_order_report_journal_ix on engineering.work_order_report (organization_id, journal_id);
create index work_order_report_created_by_ix on engineering.work_order_report (organization_id, created_by);
call core.enable_organization_rls('engineering.work_order_report');
grant select, insert, update on engineering.work_order_report to mbms_app;

-- Rencana jam Work Order ikut mengurangi anggaran yang tersedia.
create or replace view engineering.cost_control with (security_invoker = true) as
with requested as (
  select l.id, r.wbs_id, l.item_id, case when i.stockable then 'MATERIAL' else 'SUBCON' end as cost_type
    from procurement.purchase_requisition r
    join procurement.purchase_requisition_line l on l.requisition_id = r.id
    join mdm.item i on i.id = l.item_id
   where r.wbs_id is not null
), received as (
  select q.wbs_id, q.item_id, sum(t.qty) as qty, sum(t.contra_value) as amount
    from requested q
    join procurement.purchase_order_line p on p.requisition_line_id = q.id
    join procurement.goods_receipt_line g on g.order_line_id = p.id
    join inventory.stock_ledger t on t.id = g.ledger_id or t.reversed_ledger_id = g.ledger_id
   group by q.wbs_id, q.item_id
), used as (
  select wbs_id, item_id, -sum(qty) as qty from inventory.stock_ledger
   where wbs_id is not null group by wbs_id, item_id
), amounts as (
  select l.wbs_id, l.cost_type, l.amount as budget, 0 as committed, 0 as in_stock, 0 as actual
    from engineering.budget_line l join engineering.budget b on b.id = l.budget_id
   where b.status = 'APPROVED'
  union all
  select q.wbs_id, q.cost_type, 0, c.open_amount, 0, 0
    from procurement.commitment c
    left join procurement.purchase_order_line p on c.source_type = 'PO' and p.id = c.line_id
    join requested q on q.id = coalesce(p.requisition_line_id, c.line_id)
  union all
  select r.wbs_id, 'MATERIAL', 0, 0,
         round(greatest(r.qty - coalesce(u.qty, 0), 0) * r.amount / nullif(r.qty, 0), 2), 0
    from received r left join used u on u.wbs_id = r.wbs_id and u.item_id = r.item_id
   where r.qty > 0
  union all
  -- Jam kerja Work Order yang direncanakan dan belum dilaporkan.
  select o.wbs_id, k.cost_type, 0, greatest(sum(k.planned) - sum(k.reported), 0), 0, 0
    from engineering.work_order o
    join engineering.work_order_operation p on p.work_order_id = o.id
    left join lateral (
      select coalesce(sum(r.machine_cost), 0) as machine, coalesce(sum(r.labour_cost), 0) as labour,
             coalesce(sum(r.overhead_cost), 0) as overhead
        from engineering.work_order_report r
       where r.operation_id = p.id and r.status = 'POSTED') r on true
   cross join lateral (values ('MACHINE', p.machine_cost, r.machine), ('LABOUR', p.labour_cost, r.labour),
                              ('OVERHEAD', p.overhead_cost, r.overhead)) k (cost_type, planned, reported)
   where o.status in ('RELEASED', 'IN_PROGRESS')
   group by o.id, o.wbs_id, k.cost_type
  having sum(k.planned) > sum(k.reported)
  union all
  select wbs_id, project_cost_type, 0, 0, 0, debit - credit
    from finance.journal_line where wbs_id is not null
)
select w.organization_id, w.project_id, a.wbs_id, a.cost_type, sum(a.budget) as budget,
       sum(a.committed) as committed, sum(a.in_stock) as in_stock, sum(a.actual) as actual,
       sum(a.budget - a.committed - a.in_stock - a.actual) as available
  from amounts a join engineering.wbs w on w.id = a.wbs_id
 group by w.organization_id, w.project_id, a.wbs_id, a.cost_type;
