create table engineering.project_estimate (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  project_id uuid not null,
  period date not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint project_estimate_pkey primary key (id),
  constraint project_estimate_organization_id_uk unique (organization_id, id),
  constraint project_estimate_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint project_estimate_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint project_estimate_period_ck check (extract(day from period) = 1)
);
create unique index project_estimate_period_uk on engineering.project_estimate (organization_id, project_id, period);
create index project_estimate_created_by_ix on engineering.project_estimate (organization_id, created_by);
call core.enable_organization_rls('engineering.project_estimate');
grant select, insert, update on engineering.project_estimate to mbms_app;

create table engineering.project_estimate_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  project_estimate_id uuid not null,
  wbs_id uuid not null,
  remaining numeric(18, 2) not null,
  eac numeric(18, 2) not null,
  constraint project_estimate_line_pkey primary key (id),
  constraint project_estimate_line_organization_id_uk unique (organization_id, id),
  constraint project_estimate_line_project_estimate_fk foreign key (organization_id, project_estimate_id)
    references engineering.project_estimate (organization_id, id) on delete restrict on update restrict,
  constraint project_estimate_line_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict,
  constraint project_estimate_line_amounts_ck check (remaining >= 0 and eac >= 0)
);
create unique index project_estimate_line_wbs_uk on engineering.project_estimate_line (organization_id, project_estimate_id, wbs_id);
create index project_estimate_line_wbs_ix on engineering.project_estimate_line (organization_id, wbs_id);
call core.enable_organization_rls('engineering.project_estimate_line');
grant select, insert, update, delete on engineering.project_estimate_line to mbms_app;

-- Biaya akhir yang diperkirakan per pekerjaan. Dasarnya perkiraan terakhir, atau anggaran bila
-- belum pernah diperkirakan, dan tidak pernah lebih kecil dari yang sudah dipakai atau dipesan.
create view engineering.wbs_forecast with (security_invoker = true) as
with latest as (
  select distinct on (project_id) id, project_id from engineering.project_estimate
   order by project_id, period desc
), costs as (
  select wbs_id, sum(budget) as budget, sum(actual) as actual, sum(committed + in_stock) as committed
    from engineering.cost_control group by wbs_id
)
select w.organization_id, w.project_id, w.id as wbs_id, w.code, w.name,
       coalesce(c.budget, 0) as budget, coalesce(c.actual, 0) as actual,
       coalesce(c.committed, 0) as committed,
       case when p.status = 'CLOSED' then coalesce(c.actual, 0)
            else greatest(coalesce(c.actual, 0) + coalesce(c.committed, 0),
                          case when e.id is null then coalesce(c.budget, 0) else coalesce(l.eac, 0) end)
       end as eac
  from engineering.wbs w
  join engineering.project p on p.id = w.project_id
  left join costs c on c.wbs_id = w.id
  left join latest e on e.project_id = w.project_id
  left join engineering.project_estimate_line l on l.project_estimate_id = e.id and l.wbs_id = w.id
 where not exists (select from engineering.wbs k where k.parent_id = w.id);
grant select on engineering.wbs_forecast to mbms_app;
