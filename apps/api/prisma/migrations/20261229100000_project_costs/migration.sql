-- Pembelian, pemakaian barang, dan jurnal bisa ditanggung satu pekerjaan proyek.
alter table procurement.purchase_requisition add column wbs_id uuid,
  add constraint purchase_requisition_target_ck check (num_nonnulls(job_id, wbs_id) <= 1),
  add constraint purchase_requisition_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict;
create index purchase_requisition_wbs_ix on procurement.purchase_requisition (organization_id, wbs_id);
alter table inventory.stock_ledger add column wbs_id uuid,
  add constraint stock_ledger_target_ck check (num_nonnulls(job_id, wbs_id) <= 1),
  add constraint stock_ledger_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict;
create index stock_ledger_wbs_ix on inventory.stock_ledger (organization_id, wbs_id);
alter table procurement.service_receipt add column wbs_id uuid,
  alter column job_id drop not null,
  add constraint service_receipt_target_ck check (num_nonnulls(job_id, wbs_id) = 1),
  add constraint service_receipt_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict;
create index service_receipt_wbs_ix on procurement.service_receipt (organization_id, wbs_id);
alter table finance.journal_line add column wbs_id uuid,
  add column project_cost_type text,
  add constraint journal_line_project_ck check (
    (wbs_id is null) = (project_cost_type is null) and num_nonnulls(job_id, wbs_id) <= 1
    and project_cost_type in ('MATERIAL', 'SUBCON', 'LABOUR', 'MACHINE', 'OVERHEAD')),
  add constraint journal_line_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict;
create index journal_line_wbs_ix on finance.journal_line (organization_id, wbs_id);

-- Anggaran dibandingkan dengan biaya di buku besar, commitment, dan barang yang sudah diterima
-- untuk proyek tetapi belum dipakai. Tanpa yang terakhir, anggarannya tampak longgar lagi antara
-- penerimaan dan pemakaian.
create view engineering.cost_control with (security_invoker = true) as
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
  select wbs_id, project_cost_type, 0, 0, 0, debit - credit
    from finance.journal_line where wbs_id is not null
)
select w.organization_id, w.project_id, a.wbs_id, a.cost_type, sum(a.budget) as budget,
       sum(a.committed) as committed, sum(a.in_stock) as in_stock, sum(a.actual) as actual,
       sum(a.budget - a.committed - a.in_stock - a.actual) as available
  from amounts a join engineering.wbs w on w.id = a.wbs_id
 group by w.organization_id, w.project_id, a.wbs_id, a.cost_type;
grant select on engineering.cost_control to mbms_app;
