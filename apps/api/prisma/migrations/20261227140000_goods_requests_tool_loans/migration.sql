-- Departemen tempat user boleh mengajukan. Untuk supervisor: departemen yang ia setujui.
create table core.user_department (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  user_id uuid not null,
  department_id uuid not null,
  constraint user_department_pkey primary key (id),
  constraint user_department_organization_id_uk unique (organization_id, id),
  constraint user_department_user_fk foreign key (organization_id, user_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint user_department_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict
);
create unique index user_department_key_uk on core.user_department (organization_id, user_id, department_id);
create index user_department_department_ix on core.user_department (organization_id, department_id);
call core.enable_organization_rls('core.user_department');
grant select, insert, delete on core.user_department to mbms_app;

create table inventory.issue_request (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  request_no text not null,
  status text not null default 'DRAFT',
  department_id uuid not null,
  warehouse_id uuid not null,
  need_date date,
  purpose text not null,
  requested_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint issue_request_pkey primary key (id),
  constraint issue_request_organization_id_uk unique (organization_id, id),
  constraint issue_request_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint issue_request_warehouse_fk foreign key (organization_id, warehouse_id)
    references mdm.warehouse (organization_id, id) on delete restrict on update restrict,
  constraint issue_request_requested_by_fk foreign key (organization_id, requested_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint issue_request_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'ISSUED', 'CLOSED')),
  constraint issue_request_purpose_ck check (btrim(purpose) <> '')
);
create unique index issue_request_request_no_uk on inventory.issue_request (organization_id, request_no);
create index issue_request_department_ix on inventory.issue_request (organization_id, department_id);
create index issue_request_warehouse_ix on inventory.issue_request (organization_id, warehouse_id);
create index issue_request_requested_by_ix on inventory.issue_request (organization_id, requested_by);
call core.enable_organization_rls('inventory.issue_request');
grant select, insert, update on inventory.issue_request to mbms_app;

create table inventory.issue_request_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  request_id uuid not null,
  line_no integer not null,
  item_id uuid not null,
  qty_requested numeric(18, 6) not null,
  -- Dijaga check di bawah, supaya pengeluaran bersamaan tidak melebihi permintaan (REQ-5.17).
  qty_issued numeric(18, 6) not null default 0,
  old_part_return boolean not null default false,
  qty_old_returned numeric(18, 6) not null default 0,
  notes text,
  constraint issue_request_line_pkey primary key (id),
  constraint issue_request_line_organization_id_uk unique (organization_id, id),
  constraint issue_request_line_request_fk foreign key (organization_id, request_id)
    references inventory.issue_request (organization_id, id) on delete restrict on update restrict,
  constraint issue_request_line_item_fk foreign key (organization_id, item_id)
    references mdm.item (organization_id, id) on delete restrict on update restrict,
  constraint issue_request_line_qty_ck check (qty_requested > 0 and qty_issued between 0 and qty_requested),
  constraint issue_request_line_old_part_ck check (qty_old_returned = 0 or (old_part_return and qty_old_returned between 0 and qty_issued))
);
create unique index issue_request_line_line_no_uk on inventory.issue_request_line (organization_id, request_id, line_no);
create unique index issue_request_line_item_uk on inventory.issue_request_line (organization_id, request_id, item_id);
create index issue_request_line_item_ix on inventory.issue_request_line (organization_id, item_id);
call core.enable_organization_rls('inventory.issue_request_line');
grant select, insert, update, delete on inventory.issue_request_line to mbms_app;

create table inventory.tool_loan (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  loan_no text not null,
  status text not null default 'DRAFT',
  department_id uuid not null,
  from_location_id uuid not null,
  borrower_name text not null,
  planned_return_date date not null,
  actual_return_date date,
  return_note text,
  requested_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint tool_loan_pkey primary key (id),
  constraint tool_loan_organization_id_uk unique (organization_id, id),
  constraint tool_loan_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint tool_loan_from_location_fk foreign key (organization_id, from_location_id)
    references mdm.location (organization_id, id) on delete restrict on update restrict,
  constraint tool_loan_requested_by_fk foreign key (organization_id, requested_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint tool_loan_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'BORROWED', 'RETURNED', 'CANCELLED')),
  constraint tool_loan_borrower_name_ck check (btrim(borrower_name) <> ''),
  constraint tool_loan_returned_ck check ((actual_return_date is not null) = (status = 'RETURNED'))
);
create unique index tool_loan_loan_no_uk on inventory.tool_loan (organization_id, loan_no);
create index tool_loan_department_ix on inventory.tool_loan (organization_id, department_id);
create index tool_loan_from_location_ix on inventory.tool_loan (organization_id, from_location_id);
create index tool_loan_requested_by_ix on inventory.tool_loan (organization_id, requested_by);
call core.enable_organization_rls('inventory.tool_loan');
grant select, insert, update on inventory.tool_loan to mbms_app;

create table inventory.tool_loan_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  loan_id uuid not null,
  line_no integer not null,
  balance_id uuid not null,
  qty numeric(18, 6) not null,
  condition_note text,
  constraint tool_loan_line_pkey primary key (id),
  constraint tool_loan_line_organization_id_uk unique (organization_id, id),
  constraint tool_loan_line_loan_fk foreign key (organization_id, loan_id)
    references inventory.tool_loan (organization_id, id) on delete restrict on update restrict,
  constraint tool_loan_line_balance_fk foreign key (organization_id, balance_id)
    references inventory.stock_balance (organization_id, id) on delete restrict on update restrict,
  constraint tool_loan_line_qty_ck check (qty > 0)
);
create unique index tool_loan_line_line_no_uk on inventory.tool_loan_line (organization_id, loan_id, line_no);
create unique index tool_loan_line_balance_uk on inventory.tool_loan_line (organization_id, loan_id, balance_id);
create index tool_loan_line_balance_ix on inventory.tool_loan_line (organization_id, balance_id);
call core.enable_organization_rls('inventory.tool_loan_line');
grant select, insert, delete on inventory.tool_loan_line to mbms_app;
