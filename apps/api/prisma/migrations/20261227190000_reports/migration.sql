create schema if not exists reporting;
grant usage on schema reporting to mbms_app;

create table finance.stock_reconciliation (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  business_unit_id uuid not null,
  ledger_value numeric(18, 2) not null,
  valuation_value numeric(18, 2) not null,
  gl_value numeric(18, 2) not null,
  -- Jumlah saldo atau item yang qty-nya berbeda dari ledger.
  qty_mismatches integer not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint stock_reconciliation_pkey primary key (id),
  constraint stock_reconciliation_organization_id_uk unique (organization_id, id),
  constraint stock_reconciliation_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict
);
create index stock_reconciliation_business_unit_ix on finance.stock_reconciliation (organization_id, business_unit_id);
create index stock_reconciliation_created_at_ix on finance.stock_reconciliation (organization_id, created_at);
call core.enable_organization_rls('finance.stock_reconciliation');
grant select, insert on finance.stock_reconciliation to mbms_app;

create trigger stock_reconciliation_immutable before update or delete on finance.stock_reconciliation
  for each row execute function core.reject_change();

-- Semua view laporan memuat business_unit_id. API menyaringnya menurut BU yang boleh dibaca user.

create view reporting.stock_on_hand with (security_invoker = true) as
select b.organization_id, w.business_unit_id, u.name as business_unit, w.name as warehouse,
       l.code as location, bin.code as bin, i.code as item_code, i.name as item_name,
       uom.code as uom, lot.lot_no, lot.quality_status, o.name as owner,
       b.qty_on_hand, b.qty_reserved, i.min_stock,
       -- Batas minimum berlaku untuk stok perusahaan di semua BU.
       o.id is null and i.min_stock > 0
         and sum(b.qty_on_hand) filter (where o.id is null)
               over (partition by b.organization_id, b.item_id) < i.min_stock as below_min
  from inventory.stock_balance b
  join mdm.location l on l.id = b.location_id
  join mdm.warehouse w on w.id = l.warehouse_id
  join core.business_unit u on u.id = w.business_unit_id
  join mdm.item i on i.id = b.item_id
  join mdm.uom uom on uom.id = i.uom_id
  left join mdm.bin bin on bin.id = b.bin_id
  left join inventory.item_lot lot on lot.id = b.lot_id
  left join mdm.customer o on o.id = b.owner_customer_id
 where b.qty_on_hand > 0;

-- Termasuk item yang stoknya habis, yang tidak muncul di stock_on_hand.
create view reporting.below_min_stock with (security_invoker = true) as
select i.organization_id, i.code as item_code, i.name as item_name, c.name as category,
       uom.code as uom, i.min_stock
  from mdm.item i
  join mdm.item_category c on c.id = i.item_category_id
  join mdm.uom uom on uom.id = i.uom_id
 where i.active and i.stockable and i.min_stock > 0
   and i.min_stock > (select coalesce(sum(b.qty_on_hand), 0) from inventory.stock_balance b
                       where b.item_id = i.id and b.owner_customer_id is null);

-- Saldo berjalan per BU, item, dan pemilik, menurut urutan posting.
create view reporting.stock_card with (security_invoker = true) as
select t.organization_id, t.business_unit_id, u.name as business_unit, t.id, t.txn_date, t.txn_no,
       t.txn_type, i.code as item_code, i.name as item_name, uom.code as uom,
       l.code as location, bin.code as bin, lot.lot_no, o.name as owner,
       greatest(t.qty, 0) as qty_in, greatest(-t.qty, 0) as qty_out,
       -- Kode dan nama item ikut di partisi supaya pencarian item dikerjakan sebelum menjumlahkan.
       sum(t.qty) over (partition by t.organization_id, t.business_unit_id, t.item_id, i.code, i.name,
                                     t.owner_customer_id
                            order by t.created_at, t.id) as balance,
       coalesce(iq.request_no, tl.loan_no, tr.transfer_no, sc.count_no, av.conversion_no, gr.gr_no)
         as source_no,
       t.reference
  from inventory.stock_ledger t
  join core.business_unit u on u.id = t.business_unit_id
  join mdm.item i on i.id = t.item_id
  join mdm.uom uom on uom.id = i.uom_id
  join mdm.location l on l.id = t.location_id
  left join mdm.bin bin on bin.id = t.bin_id
  left join inventory.item_lot lot on lot.id = t.lot_id
  left join mdm.customer o on o.id = t.owner_customer_id
  left join inventory.issue_request iq on t.source_type = 'IQ' and iq.id = t.source_id
  left join inventory.tool_loan tl on t.source_type = 'TL' and tl.id = t.source_id
  left join inventory.stock_transfer tr on t.source_type = 'TR' and tr.id = t.source_id
  left join inventory.stock_count sc on t.source_type = 'SC' and sc.id = t.source_id
  left join inventory.aval_conversion av on t.source_type = 'AV' and av.id = t.source_id
  left join procurement.goods_receipt gr on t.source_type = 'GR' and gr.id = t.source_id;

create view reporting.customer_stock with (security_invoker = true) as
select b.organization_id, w.business_unit_id, u.name as business_unit, o.code as customer_code,
       o.name as customer, i.code as item_code, i.name as item_name, uom.code as uom,
       l.code as location, lot.lot_no, b.qty_on_hand, last.txn_date as last_received,
       last.reference as last_reference
  from inventory.stock_balance b
  join mdm.customer o on o.id = b.owner_customer_id
  join mdm.location l on l.id = b.location_id
  join mdm.warehouse w on w.id = l.warehouse_id
  join core.business_unit u on u.id = w.business_unit_id
  join mdm.item i on i.id = b.item_id
  join mdm.uom uom on uom.id = i.uom_id
  left join inventory.item_lot lot on lot.id = b.lot_id
  left join lateral (
    select t.txn_date, t.reference from inventory.stock_ledger t
     where t.organization_id = b.organization_id and t.item_id = b.item_id
       and t.owner_customer_id = b.owner_customer_id and t.lot_id is not distinct from b.lot_id
       and t.txn_type = 'MISC_IN'
     order by t.created_at desc, t.id desc limit 1) last on true
 where b.qty_on_hand > 0;

create view reporting.inventory_value with (security_invoker = true) as
select v.organization_id, v.business_unit_id, u.name as business_unit, i.code as item_code,
       i.name as item_name, c.name as category, uom.code as uom, v.qty,
       round(v.total_value / nullif(v.qty, 0), 2) as average_cost, v.total_value
  from inventory.item_valuation v
  join core.business_unit u on u.id = v.business_unit_id
  join mdm.item i on i.id = v.item_id
  join mdm.item_category c on c.id = i.item_category_id
  join mdm.uom uom on uom.id = i.uom_id
 where v.qty > 0 or v.total_value <> 0;

create view reporting.tool_loan with (security_invoker = true) as
select t.organization_id, w.business_unit_id, u.name as business_unit, t.loan_no,
       d.name as department, t.borrower_name, i.code as item_code, i.name as item_name,
       uom.code as uom, n.qty, t.planned_return_date,
       greatest((now() at time zone 'Asia/Jakarta')::date - t.planned_return_date, 0) as days_late
  from inventory.tool_loan t
  join inventory.tool_loan_line n on n.organization_id = t.organization_id and n.loan_id = t.id
  join inventory.stock_balance b on b.id = n.balance_id
  join mdm.item i on i.id = b.item_id
  join mdm.uom uom on uom.id = i.uom_id
  join mdm.department d on d.id = t.department_id
  join mdm.location l on l.id = t.from_location_id
  join mdm.warehouse w on w.id = l.warehouse_id
  join core.business_unit u on u.id = w.business_unit_id
 where t.status = 'BORROWED';

create view reporting.count_variance with (security_invoker = true) as
select c.organization_id, w.business_unit_id, u.name as business_unit, c.count_no, c.month,
       w.name as warehouse, l.code as location, i.code as item_code, i.name as item_name,
       uom.code as uom, lot.lot_no, n.tag_no, n.system_qty, n.counted_qty,
       n.counted_qty - n.system_qty as variance, n.variance_note, c.status
  from inventory.stock_count c
  join inventory.stock_count_line n on n.organization_id = c.organization_id and n.count_id = c.id
  join inventory.stock_balance b on b.id = n.balance_id
  join mdm.item i on i.id = b.item_id
  join mdm.uom uom on uom.id = i.uom_id
  join mdm.location l on l.id = b.location_id
  left join inventory.item_lot lot on lot.id = b.lot_id
  join mdm.warehouse w on w.id = c.warehouse_id
  join core.business_unit u on u.id = w.business_unit_id
 where n.counted_qty <> n.system_qty and c.status <> 'CANCELLED';

create view reporting.open_purchase_order with (security_invoker = true) as
select o.organization_id, w.business_unit_id, u.name as business_unit, o.po_no, v.name as vendor,
       w.name as warehouse, i.code as item_code, i.name as item_name, uom.code as uom,
       l.qty, l.qty_received, l.qty - l.qty_received as qty_open, o.expected_date,
       greatest((now() at time zone 'Asia/Jakarta')::date - o.expected_date, 0) as days_late,
       round((l.qty - l.qty_received) * l.unit_price, 2) as open_amount
  from procurement.purchase_order o
  join procurement.purchase_order_line l on l.organization_id = o.organization_id and l.order_id = o.id
  join procurement.purchase_requisition_line r on r.id = l.requisition_line_id
  join mdm.item i on i.id = r.item_id
  join mdm.uom uom on uom.id = i.uom_id
  join mdm.vendor v on v.id = o.vendor_id
  join mdm.warehouse w on w.id = o.warehouse_id
  join core.business_unit u on u.id = w.business_unit_id
 where o.status = 'APPROVED' and l.qty > l.qty_received;

-- Tiga sumber yang harus sama: ledger stok, nilai per item, dan akun persediaan di GL.
create view reporting.stock_gl_reconciliation with (security_invoker = true) as
select u.organization_id, u.id as business_unit_id, u.name as business_unit,
       ledger.value as ledger_value, valuation.value as valuation_value, gl.value as gl_value,
       greatest(ledger.value, valuation.value, gl.value)
         - least(ledger.value, valuation.value, gl.value) as difference,
       (balance.mismatches + item.mismatches)::int as qty_mismatches
  from core.business_unit u
  cross join lateral (select coalesce(sum(t.value), 0) as value from inventory.stock_ledger t
                       where t.business_unit_id = u.id) ledger
  cross join lateral (select coalesce(sum(v.total_value), 0) as value from inventory.item_valuation v
                       where v.business_unit_id = u.id) valuation
  cross join lateral (
    select coalesce(sum(n.debit - n.credit), 0) as value from finance.journal_line n
     where n.business_unit_id = u.id
       and n.account_id in (select p.account_id from finance.posting_rule p
                             where p.purpose = 'INVENTORY')) gl
  cross join lateral (
    select count(*) as mismatches from (
      select key.item_id from (
        select b.item_id, b.location_id, b.bin_id, b.lot_id, b.owner_customer_id, b.qty_on_hand as qty
          from inventory.stock_balance b
          join mdm.location l on l.id = b.location_id
          join mdm.warehouse w on w.id = l.warehouse_id
         where w.business_unit_id = u.id
        union all
        select t.item_id, t.location_id, t.bin_id, t.lot_id, t.owner_customer_id, -t.qty
          from inventory.stock_ledger t where t.business_unit_id = u.id
      ) key group by key.item_id, key.location_id, key.bin_id, key.lot_id, key.owner_customer_id
      having sum(key.qty) <> 0) wrong) balance
  cross join lateral (
    select count(*) as mismatches from (
      select key.item_id from (
        select v.item_id, v.qty from inventory.item_valuation v where v.business_unit_id = u.id
        union all
        select t.item_id, -t.qty from inventory.stock_ledger t
         where t.business_unit_id = u.id and t.valued
      ) key group by key.item_id having sum(key.qty) <> 0) wrong) item;

create view reporting.stock_reconciliation_history with (security_invoker = true) as
select r.organization_id, r.business_unit_id, u.name as business_unit, r.created_at,
       r.ledger_value, r.valuation_value, r.gl_value,
       greatest(r.ledger_value, r.valuation_value, r.gl_value)
         - least(r.ledger_value, r.valuation_value, r.gl_value) as difference,
       r.qty_mismatches
  from finance.stock_reconciliation r
  join core.business_unit u on u.id = r.business_unit_id;

grant select on all tables in schema reporting to mbms_app;
