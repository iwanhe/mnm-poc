-- Barang dalam proses punya satu akun per BU, supaya WIP setiap Job bisa menjadi nol.
alter table finance.posting_rule no force row level security;
delete from finance.posting_rule where purpose = 'PROD_RECEIPT' and item_category_id is not null;
update finance.posting_rule set purpose = 'WIP' where purpose = 'PROD_RECEIPT';
alter table finance.posting_rule force row level security;
alter table finance.posting_rule add constraint posting_rule_wip_ck
  check (purpose <> 'WIP' or item_category_id is null);

alter table finance.journal_line add column job_id uuid,
  add constraint journal_line_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict;
create index journal_line_job_ix on finance.journal_line (organization_id, job_id);
alter table inventory.stock_ledger add column job_id uuid,
  add constraint stock_ledger_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict;
create index stock_ledger_job_ix on inventory.stock_ledger (organization_id, job_id);
alter table procurement.purchase_requisition add column job_id uuid,
  add constraint purchase_requisition_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict;
create index purchase_requisition_job_ix on procurement.purchase_requisition (organization_id, job_id);

create table production.material_addition (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  addition_no text not null,
  status text not null default 'SUBMITTED',
  job_id uuid not null,
  item_id uuid not null,
  qty numeric(18, 6) not null,
  reason text not null,
  requested_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint material_addition_pkey primary key (id),
  constraint material_addition_organization_id_uk unique (organization_id, id),
  constraint material_addition_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint material_addition_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint material_addition_requested_by_fk foreign key (organization_id, requested_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint material_addition_status_ck check (status in ('SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  constraint material_addition_qty_ck check (qty > 0)
);
create unique index material_addition_addition_no_uk on production.material_addition (organization_id, addition_no);
create index material_addition_job_ix on production.material_addition (organization_id, job_id);
create index material_addition_item_ix on production.material_addition (organization_id, item_id);
create index material_addition_requested_by_ix on production.material_addition (organization_id, requested_by);
call core.enable_organization_rls('production.material_addition');
grant select, insert, update on production.material_addition to mbms_app;
