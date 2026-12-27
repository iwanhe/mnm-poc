create table production.standard_cost (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  item_id uuid not null,
  business_unit_id uuid not null,
  recipe_version_id uuid not null,
  year integer not null,
  batch_qty numeric(18, 6) not null,
  -- Material tanpa harga dan mesin tanpa tarif, yang dihitung nol.
  unpriced text,
  calculated_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint standard_cost_pkey primary key (id),
  constraint standard_cost_organization_id_uk unique (organization_id, id),
  constraint standard_cost_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint standard_cost_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint standard_cost_recipe_version_fk foreign key (organization_id, recipe_version_id)
    references production.recipe_version (organization_id, id) on delete restrict on update restrict,
  constraint standard_cost_calculated_by_fk foreign key (organization_id, calculated_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint standard_cost_year_ck check (year between 2020 and 2100),
  constraint standard_cost_batch_ck check (batch_qty > 0)
);
create unique index standard_cost_item_year_uk on production.standard_cost (organization_id, item_id, year);
create index standard_cost_business_unit_ix on production.standard_cost (organization_id, business_unit_id);
create index standard_cost_recipe_version_ix on production.standard_cost (organization_id, recipe_version_id);
create index standard_cost_calculated_by_ix on production.standard_cost (organization_id, calculated_by);
call core.enable_organization_rls('production.standard_cost');
grant select, insert, update on production.standard_cost to mbms_app;

create table production.standard_cost_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  standard_cost_id uuid not null,
  cost_type text not null,
  unit_cost numeric(18, 6) not null,
  constraint standard_cost_line_pkey primary key (id),
  constraint standard_cost_line_organization_id_uk unique (organization_id, id),
  constraint standard_cost_line_standard_cost_fk foreign key (organization_id, standard_cost_id)
    references production.standard_cost (organization_id, id) on delete restrict on update restrict,
  constraint standard_cost_line_unit_cost_ck check (unit_cost >= 0),
  constraint standard_cost_line_cost_type_ck check (cost_type in ('PAPER', 'INK', 'PLATE', 'OTHER', 'LABOUR', 'MACHINE', 'SUBCON', 'OVERHEAD'))
);
create unique index standard_cost_line_cost_type_uk on production.standard_cost_line (organization_id, standard_cost_id, cost_type);
call core.enable_organization_rls('production.standard_cost_line');
grant select, insert, delete on production.standard_cost_line to mbms_app;

-- Standar, estimasi, dan aktual per jenis biaya, untuk qty yang direncanakan (REQ-19.10).
create view reporting.job_cost_detail with (security_invoker = true) as
select j.organization_id, j.business_unit_id, u.name as business_unit, j.id as job_id, j.job_no,
       j.type, j.status, (j.created_at at time zone 'Asia/Jakarta')::date as job_date,
       i.code as item_code, i.name as item_name, t.line_no, t.cost_type,
       round(l.unit_cost * j.qty, 2) as standard,
       e.amount as estimate, coalesce(a.amount, 0) as actual,
       coalesce(a.amount, 0) - e.amount as difference
  from production.job j
  join core.business_unit u on u.id = j.business_unit_id
  join mdm.item i on i.id = j.item_id
 cross join unnest(array['PAPER', 'INK', 'PLATE', 'OTHER', 'LABOUR', 'MACHINE', 'SUBCON',
                         'OVERHEAD']) with ordinality t (cost_type, line_no)
  left join production.standard_cost s
    on s.item_id = j.item_id
   and s.year = extract(year from j.created_at at time zone 'Asia/Jakarta')
  left join production.standard_cost_line l on l.standard_cost_id = s.id and l.cost_type = t.cost_type
  left join production.job_cost_estimate e on e.job_id = j.id and e.cost_type = t.cost_type
  left join reporting.job_cost a on a.job_id = j.id and a.cost_type = t.cost_type
 where j.status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED')
   and (l.unit_cost is not null or e.amount <> 0 or a.amount <> 0);
grant select on reporting.job_cost_detail to mbms_app;

create view reporting.job_cost_summary with (security_invoker = true) as
select j.organization_id, j.business_unit_id, u.name as business_unit, j.job_no, j.type, j.status,
       (j.created_at at time zone 'Asia/Jakarta')::date as job_date, c.closing_date,
       i.code as item_code, i.name as item_name, uom.code as uom, j.qty as qty_planned,
       coalesce(r.qty, 0) as qty_received, d.standard, d.estimate, coalesce(d.actual, 0) as actual,
       coalesce(d.actual, 0) - d.estimate as difference,
       round(d.actual / nullif(r.qty, 0), 2) as actual_unit_cost
  from production.job j
  join core.business_unit u on u.id = j.business_unit_id
  join mdm.item i on i.id = j.item_id
  join mdm.uom uom on uom.id = i.uom_id
  left join production.job_closing c on c.job_id = j.id and c.status = 'POSTED'
  left join lateral (
    select sum(x.standard) as standard, sum(x.estimate) as estimate, sum(x.actual) as actual
      from reporting.job_cost_detail x where x.job_id = j.id) d on true
  left join lateral (
    select sum(t.qty) as qty from inventory.stock_ledger t
      left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
     where t.job_id = j.id and coalesce(o.txn_type, t.txn_type) = 'PROD_RECEIPT'
       and coalesce(o.source_type, t.source_type) = 'JO') r on true
 where j.status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED');
grant select on reporting.job_cost_summary to mbms_app;
