-- Barang milik kita yang sedang dikerjakan vendor.
alter table mdm.location drop constraint location_type_ck;
alter table mdm.location add constraint location_type_ck check (type in (
  'RM', 'FG', 'FG_INSPECTION', 'WIP_STAGING', 'WASTE', 'AVAL', 'RETUR', 'HOLD', 'SPAREPART',
  'SPAREPART_2ND', 'BBM', 'TRIAL_RND', 'IN_TRANSIT', 'DEPT_LOAN', 'SUBCON', 'GENERAL'));

create table procurement.service_receipt (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  receipt_no text not null,
  status text not null default 'POSTED',
  order_line_id uuid not null,
  job_id uuid not null,
  receipt_date date not null,
  reference text not null,
  qty numeric(18, 6) not null,
  amount numeric(18, 2) not null,
  journal_id uuid not null,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint service_receipt_pkey primary key (id),
  constraint service_receipt_organization_id_uk unique (organization_id, id),
  constraint service_receipt_order_line_fk foreign key (organization_id, order_line_id)
    references procurement.purchase_order_line (organization_id, id) on delete restrict on update restrict,
  constraint service_receipt_job_fk foreign key (organization_id, job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  constraint service_receipt_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint service_receipt_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint service_receipt_status_ck check (status in ('POSTED', 'CANCELLED')),
  constraint service_receipt_qty_ck check (qty > 0 and amount >= 0),
  constraint service_receipt_reference_ck check (btrim(reference) <> '')
);
create unique index service_receipt_receipt_no_uk on procurement.service_receipt (organization_id, receipt_no);
create index service_receipt_order_line_ix on procurement.service_receipt (organization_id, order_line_id);
create index service_receipt_job_ix on procurement.service_receipt (organization_id, job_id);
create index service_receipt_journal_ix on procurement.service_receipt (organization_id, journal_id);
create index service_receipt_created_by_ix on procurement.service_receipt (organization_id, created_by);
call core.enable_organization_rls('procurement.service_receipt');
grant select, insert, update on procurement.service_receipt to mbms_app;
