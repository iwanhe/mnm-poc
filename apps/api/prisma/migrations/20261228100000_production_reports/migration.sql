create table production.production_report (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  report_no text not null,
  status text not null default 'POSTED',
  job_id uuid not null,
  operation_id uuid not null,
  report_date date not null,
  shift integer not null,
  qty_good numeric(18, 6) not null,
  qty_reject numeric(18, 6) not null,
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
  constraint production_report_pkey primary key (id),
  constraint production_report_organization_id_uk unique (organization_id, id),
  constraint production_report_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint production_report_operation_fk foreign key (organization_id, operation_id)
    references production.job_operation (organization_id, id) on delete restrict on update restrict,
  constraint production_report_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint production_report_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint production_report_status_ck check (status in ('POSTED', 'CANCELLED')),
  constraint production_report_shift_ck check (shift between 1 and 3),
  constraint production_report_qty_ck check (qty_good >= 0 and qty_reject >= 0 and machine_hours >= 0 and labour_hours >= 0),
  constraint production_report_cost_ck check (machine_cost >= 0 and labour_cost >= 0 and overhead_cost >= 0)
);
create unique index production_report_report_no_uk on production.production_report (organization_id, report_no);
create index production_report_job_ix on production.production_report (organization_id, job_id);
create index production_report_operation_ix on production.production_report (organization_id, operation_id);
create index production_report_journal_ix on production.production_report (organization_id, journal_id);
create index production_report_created_by_ix on production.production_report (organization_id, created_by);
call core.enable_organization_rls('production.production_report');
grant select, insert, update on production.production_report to mbms_app;

create table production.job_cost_estimate (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  job_id uuid not null,
  cost_type text not null,
  amount numeric(18, 2) not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint job_cost_estimate_pkey primary key (id),
  constraint job_cost_estimate_organization_id_uk unique (organization_id, id),
  constraint job_cost_estimate_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint job_cost_estimate_amount_ck check (amount >= 0)
);
create unique index job_cost_estimate_cost_type_uk on production.job_cost_estimate (organization_id, job_id, cost_type);
call core.enable_organization_rls('production.job_cost_estimate');
grant select, insert on production.job_cost_estimate to mbms_app;

-- Biaya konversi yang diserap ke Job tidak mengenal kategori item, sama seperti barang dalam proses.
alter table finance.posting_rule drop constraint posting_rule_wip_ck;
alter table finance.posting_rule add constraint posting_rule_job_ck
  check (purpose not in ('WIP', 'MACHINE_ABSORBED', 'LABOUR_ABSORBED', 'OVERHEAD_ABSORBED')
         or item_category_id is null);
