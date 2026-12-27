create table finance.manual_journal (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  document_no text not null,
  status text not null default 'DRAFT',
  business_unit_id uuid not null,
  journal_date date not null,
  description text not null,
  total numeric(18, 2) not null,
  journal_id uuid,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint manual_journal_pkey primary key (id),
  constraint manual_journal_organization_id_uk unique (organization_id, id),
  constraint manual_journal_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'POSTED', 'CANCELLED')),
  constraint manual_journal_total_ck check (total > 0),
  constraint manual_journal_posted_ck check (status <> 'POSTED' or journal_id is not null)
);
create unique index manual_journal_document_no_uk on finance.manual_journal (organization_id, document_no);
create index manual_journal_business_unit_ix on finance.manual_journal (organization_id, business_unit_id);
create index manual_journal_journal_ix on finance.manual_journal (organization_id, journal_id);
create index manual_journal_created_by_ix on finance.manual_journal (organization_id, created_by);
create index manual_journal_status_ix on finance.manual_journal (organization_id, status);
call core.enable_organization_rls('finance.manual_journal');
grant select, insert, update on finance.manual_journal to mbms_app;

create table finance.manual_journal_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  manual_journal_id uuid not null,
  line_no integer not null,
  account_id uuid not null,
  business_unit_id uuid not null,
  department_id uuid,
  debit numeric(18, 2) not null default 0,
  credit numeric(18, 2) not null default 0,
  constraint manual_journal_line_pkey primary key (id),
  constraint manual_journal_line_organization_id_uk unique (organization_id, id),
  constraint manual_journal_line_manual_journal_fk foreign key (organization_id, manual_journal_id)
    references finance.manual_journal (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_line_account_fk foreign key (organization_id, account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_line_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_line_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint manual_journal_line_amount_ck check (debit >= 0 and credit >= 0 and (debit > 0) <> (credit > 0))
);
create unique index manual_journal_line_line_no_uk on finance.manual_journal_line (organization_id, manual_journal_id, line_no);
create index manual_journal_line_account_ix on finance.manual_journal_line (organization_id, account_id);
create index manual_journal_line_business_unit_ix on finance.manual_journal_line (organization_id, business_unit_id);
create index manual_journal_line_department_ix on finance.manual_journal_line (organization_id, department_id);
call core.enable_organization_rls('finance.manual_journal_line');
grant select, insert, update, delete on finance.manual_journal_line to mbms_app;
